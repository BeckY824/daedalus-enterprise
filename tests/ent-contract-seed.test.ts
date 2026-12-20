/**
 * 金额四开关打开前的准备·把现有订单带入合同表（T-0399，src/lib/project/contract-seed.ts、scripts/ent-contract-seed.ts）：
 *   只数不写（范围：订单带、商机 / 线索 / 非两位小数 / 币种不认得待定单列、已删只数、已有合同行不动）；写入缺备份标志 / 期望数 / 清单 / 操作人就停；
 *   写入（合同 id 带来源前缀、操作人、固定时钟、每项目一条留痕、项目上那一格不动、清单权限 600 不覆盖）；重复写幂等；按批事务（一批失败只回滚这一批）；
 *   撤回（只撤没被改过的；改过 / 作废 / 项目另有合同的跳过分类；重复撤回 0）；前后一致性（差为 0；检查器真能抓到不一致）。
 * 数据全是编的；时间一律用注入的固定时钟（基 + 分钟），不依赖今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, statSync, existsSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关 } from "@/lib/capability-store";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 带入动作, 撤回动作, 合同id前缀, 系统操作人, 跑带入, 跑撤回, 前后对比, 读范围, 分类, type 带入选项 } from "@/lib/project/contract-seed";

const 基 = 1_950_000_000_000; // 固定的一个毫秒时刻（只当「基准」用，不代表哪一天）
const 时 = (分: number) => new Date(基 + 分 * 60_000);
const 写入时刻 = 时(10);

let 客户id = "", 销售id = "", 管id = "", 目录 = "";
const ids: Record<string, string> = {};
const 项 = async (键: string, extra: Record<string, unknown>) => {
  const p = await prisma.project.create({ data: { name: `编造项目${键}`, customerId: 客户id, ownerId: 销售id, creatorId: 销售id, phase: "订单", node: "生产备货", currency: "CNY", ...extra } });
  ids[键] = p.id;
  return p;
};
const 读 = (键: string) => prisma.project.findUniqueOrThrow({ where: { id: ids[键] } });
const 项目快照 = async () => JSON.stringify(await prisma.project.findMany({ orderBy: { id: "asc" } }));
const 全库快照 = async () => JSON.stringify({ p: await prisma.project.findMany({ orderBy: { id: "asc" } }), c: await prisma.entProjectContract.findMany({ orderBy: { id: "asc" } }), a: await prisma.auditLog.count() });
const 清单路径 = () => path.join(目录, "撤回清单.json");
const 写批 = (额外: Partial<带入选项> = {}) =>
  跑带入({ 现在: 写入时刻, apply: true, 期望: 4, 清单路径: 清单路径(), 批次: "t-batch", 依据: "E-1", 操作: { id: 管id, name: "测试管" }, 已备份: "bk-test-1", ...额外 });
const 撤批 = (额外: Partial<Parameters<typeof 跑撤回>[0]> = {}) =>
  跑撤回({ 现在: 时(20), 清单路径: 清单路径(), apply: true, 期望清单数: 4, 批次: "t-rev", 依据: "E-1", 操作: { id: 管id, name: "测试管" }, 已备份: "bk-test-2", ...额外 });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  目录 = mkdtempSync(path.join(os.tmpdir(), "contract-seed-"));
  管id = (await prisma.user.create({ data: { email: "dir@x", name: "测试管", title: "", role: "ADMIN", password: "x" } })).id;
  销售id = (await prisma.user.create({ data: { email: "s1@x", name: "测试销售甲", title: "", role: "SALES", password: "x" } })).id;
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售id } })).id;
  // 带入 4 个：人民币 / 美元合同币种不同于项目币种 / 合同币种空取项目币种（带结局）/ 已确认结算（展示取结算，合同那格仍带入）
  await 项("o1", { amount: 110000, contractAmount: 120000, contractCurrency: "CNY" });
  await 项("o2", { amount: 300000, contractAmount: 46350, contractCurrency: "USD" });
  await 项("o3", { amount: 1, contractAmount: 80000.5, result: "异常" });
  await 项("o4", { amount: 1, contractAmount: 100000, contractCurrency: "CNY", settleStatus: "已确认", settleAmount: 90000, settleCurrency: "CNY", settleSource: "财务填" });
  // 待定：商机、线索、金额非两位小数、币种不认得
  await 项("x-商机", { phase: "商机", node: "方案敲定", contractAmount: 5000, contractCurrency: "CNY" });
  await 项("x-线索", { phase: "线索", node: "潜客培育", contractAmount: 3000, contractCurrency: "CNY" });
  await 项("x-小数", { contractAmount: 100.005, contractCurrency: "CNY" });
  await 项("x-币种", { contractAmount: 1000, contractCurrency: "RMB" });
  // 范围外：已删、合同金额 0 / 空、已有合同行
  await 项("x-删", { contractAmount: 7000, contractCurrency: "CNY", deletedAt: 时(-5) });
  await 项("x-零", { contractAmount: 0 });
  await 项("x-空", { amount: 500 });
  await 项("x-已有", { contractAmount: 5000, contractCurrency: "CNY" });
  await prisma.entProjectContract.create({ data: { projectId: ids["x-已有"], kind: "主合同", amount: 7000, currency: "CNY", createdById: 销售id } });
  invalidateSettingsCache();
  // 带入前要先开财务管理与多合同（写之前读库核）；个别用例自己再关
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("multi-contract", true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); if (目录) rmSync(目录, { recursive: true, force: true }); });

describe("一、只数不写、范围", () => {
  it("分类：纯判断（阶段、金额、币种）", () => {
    const 基行 = { id: "a", phase: "订单", result: null, contractAmount: 100, contractCurrency: "CNY", currency: "CNY" };
    expect("带" in 分类(基行)).toBe(true);
    expect(分类({ ...基行, phase: "商机" })).toEqual({ 待: { id: "a", 原因: "商机阶段" } });
    expect(分类({ ...基行, phase: "线索" })).toEqual({ 待: { id: "a", 原因: "线索阶段" } });
    expect(分类({ ...基行, phase: "怪阶段" })).toEqual({ 待: { id: "a", 原因: "其他阶段" } });
    expect(分类({ ...基行, contractAmount: 1.234 })).toEqual({ 待: { id: "a", 原因: "金额非两位小数或超限" } });
    expect(分类({ ...基行, contractAmount: 2e12 })).toEqual({ 待: { id: "a", 原因: "金额非两位小数或超限" } });
    expect(分类({ ...基行, contractCurrency: "rmb" })).toEqual({ 待: { id: "a", 原因: "币种不认得" } });
    const 空币 = 分类({ ...基行, contractCurrency: null, currency: "USD" });
    expect("带" in 空币 && 空币.带.币种).toBe("USD");
  });

  it("读范围：带入 4、待定 4（商机 / 线索 / 非两位小数 / 币种不认得）、已删 1、已有合同行 1；已有合同行的、合同金额 0 / 空的不在里面", async () => {
    const r = await 读范围(prisma);
    expect(r.带入.map((x) => x.项目id).sort()).toEqual([ids.o1, ids.o2, ids.o3, ids.o4].sort());
    expect(Object.fromEntries(r.待定.map((x) => [x.id, x.原因]))).toEqual({
      [ids["x-商机"]]: "商机阶段", [ids["x-线索"]]: "线索阶段", [ids["x-小数"]]: "金额非两位小数或超限", [ids["x-币种"]]: "币种不认得",
    });
    expect(r.已删跳过).toBe(1);
    expect(r.已有合同行项目数).toBe(1);
    const o3 = r.带入.find((x) => x.项目id === ids.o3)!;
    expect(o3.币种).toBe("CNY"); // 合同币种空 → 项目币种
    expect(o3.合同id).toBe(`${合同id前缀}${ids.o3}`);
  });

  it("默认只数：数对、前 5、前后一致性模拟过（结算开 / 关两种口径）；库一格不动、没有留痕、没落清单", async () => {
    const 前 = await 全库快照();
    const r = await 跑带入({ 现在: 写入时刻 });
    expect(r.状态).toBe("只数");
    if (r.状态 !== "只数") return;
    expect(r.数.带入数).toBe(4);
    expect(r.数.带入按币种["CNY"]).toEqual({ 个数: 3, 合计: 300000.5 });
    expect(r.数.带入按币种["USD"]).toEqual({ 个数: 1, 合计: 46350 });
    expect(r.数.带入按结局).toEqual({ 无结局: 3, 异常: 1 });
    expect(r.数.待定按原因).toEqual({ 商机阶段: 1, 线索阶段: 1, 金额非两位小数或超限: 1, 币种不认得: 1 });
    expect(r.前5.length).toBe(4);
    expect(r.对比.length).toBe(2);
    for (const c of r.对比) { expect(c.过).toBe(true); expect(c.带入项目数).toBe(4); expect(c.排除的原有合同行项目数).toBe(1); expect(c.逐项差异数).toBe(0); }
    expect(await 全库快照()).toBe(前);
    expect(existsSync(清单路径())).toBe(false);
  });

  it("只数时给了不存在的操作人：停", async () => {
    const r = await 跑带入({ 现在: 写入时刻, 操作: { id: "没这个人", name: "x" } });
    expect(r.状态).toBe("停");
  });
});

describe("二、写入前的闸门", () => {
  it("缺期望数 / 清单路径 / 批次 / 操作人 / 备份标志（含空白）：停，什么都不写", async () => {
    const 前 = await 全库快照();
    for (const 额外 of [{ 期望: undefined }, { 清单路径: undefined }, { 批次: undefined }, { 操作: undefined }, { 已备份: undefined }, { 已备份: "   " }] as const) {
      const r = await 写批(额外 as never);
      expect(r.状态).toBe("停");
    }
    expect(await 全库快照()).toBe(前);
    expect(existsSync(清单路径())).toBe(false);
  });

  it("没备份标志的原因话里写明「备份」", async () => {
    const r = await 写批({ 已备份: undefined });
    expect(r.状态 === "停" && r.原因.join("\n")).toContain("备份");
  });

  it("期望数对不上：停，不写、不落清单；操作人不是库里的账号：停", async () => {
    const 前 = await 全库快照();
    const r = await 写批({ 期望: 5 });
    expect(r.状态 === "停" && r.原因.join("\n")).toContain("期望");
    const r2 = await 写批({ 操作: { id: "没这个人", name: "x" } });
    expect(r2.状态).toBe("停");
    expect(await 全库快照()).toBe(前);
    expect(existsSync(清单路径())).toBe(false);
  });

  it("清单文件已存在：停，不覆盖", async () => {
    await 写批();
    await prisma.entProjectContract.deleteMany({ where: { id: { startsWith: 合同id前缀 } } });
    const r = await 写批();
    expect(r.状态 === "停" && r.原因.join("\n")).toContain("已存在");
  });
});

describe("三、写入、幂等、清单", () => {
  it("写入：4 份合同（id 带来源前缀、主合同、生效、金额币种对、操作人、固定时钟）；项目上那一格不动；每项目一条留痕；清单权限 600", async () => {
    const 项目前 = await 项目快照();
    const r = await 写批();
    expect(r.状态).toBe("已写");
    if (r.状态 !== "已写") return;
    expect(r.写了).toBe(4);
    expect(await 项目快照()).toBe(项目前);
    const 们 = await prisma.entProjectContract.findMany({ where: { id: { startsWith: 合同id前缀 } }, orderBy: { id: "asc" } });
    expect(们.length).toBe(4);
    for (const c of 们) {
      expect(c.kind).toBe("主合同"); expect(c.status).toBe("生效"); expect(c.contractNo).toBeNull();
      expect(c.createdById).toBe(管id); expect(c.createdAt.getTime()).toBe(写入时刻.getTime());
    }
    const o2 = 们.find((c) => c.projectId === ids.o2)!;
    expect([o2.amount, o2.currency]).toEqual([46350, "USD"]);
    const o3 = 们.find((c) => c.projectId === ids.o3)!;
    expect([o3.amount, o3.currency]).toEqual([80000.5, "CNY"]);
    const 日志 = await prisma.auditLog.findMany({ where: { action: 带入动作 } });
    expect(日志.length).toBe(4);
    for (const l of 日志) {
      expect(l.userId).toBe(管id); expect(l.at.getTime()).toBe(写入时刻.getTime());
      expect(l.summary).toContain("t-batch"); expect(l.summary).toContain("E-1");
      const d = JSON.parse(l.detail!);
      expect(d.批次).toBe("t-batch"); expect(d.已备份).toBe("bk-test-1"); expect(d.来源).toBe("带入现有单合同");
    }
    expect(statSync(清单路径()).mode & 0o777).toBe(0o600);
    const 单 = JSON.parse(readFileSync(清单路径(), "utf8"));
    expect(单.行.length).toBe(4); expect(单.已备份).toBe("bk-test-1");
    // 没被碰的
    expect(await prisma.entProjectContract.count({ where: { projectId: ids["x-已有"] } })).toBe(1);
    for (const k of ["x-商机", "x-线索", "x-小数", "x-币种", "x-删", "x-零", "x-空"]) expect(await prisma.entProjectContract.count({ where: { projectId: ids[k] } })).toBe(0);
  });

  it("写后前后一致：各币种合计差为 0、逐项差异 0（结算开 / 关）", async () => {
    const r = await 写批();
    if (r.状态 !== "已写") throw new Error("没写成");
    for (const c of r.写后对比) {
      expect(c.过).toBe(true);
      expect(c.差).toEqual({ 展示: {}, 合计: {} });
      expect(c.带入项目数).toBe(4);
      expect(c.逐项差异数).toBe(0);
    }
    // 展示金额合计和直接按项目算的一致：结算开时 o4 取结算 90000，不取合同 100000
    const 开 = r.写后对比[0];
    expect(开.结算开).toBe(true);
    expect(开.前.展示["CNY"]).toBe(开.后.展示["CNY"]);
  });

  it("重复写：幂等（再跑 --expect 0 = 写 0 条，不多写、不多留痕、不落新清单）；期望还写 4 = 停", async () => {
    await 写批();
    const 后 = await 全库快照();
    const r = await 写批({ 期望: 0, 清单路径: path.join(目录, "第二份.json") });
    expect(r.状态 === "已写" && r.写了).toBe(0);
    expect(await 全库快照()).toBe(后);
    expect(existsSync(path.join(目录, "第二份.json"))).toBe(false);
    const r2 = await 写批({ 清单路径: path.join(目录, "第三份.json") });
    expect(r2.状态).toBe("停");
    expect(await 全库快照()).toBe(后);
    const 数 = await 跑带入({ 现在: 写入时刻 });
    expect(数.数.带入数).toBe(0);
  });

  it("按批事务：批大小 2、第 2 批失败 → 第 1 批已提交（2 条）、第 2 批整批回滚（没有半批）；清单仍覆盖全部 4 条", async () => {
    const 序 = (await 读范围(prisma)).带入.map((x) => x.项目id);
    const 坏 = 序[3];
    const r = await 写批({
      批大小: 2,
      写法: { 加前缀: (s) => s, 加详情: (d, id) => { if (id === 坏) throw new Error("编造的写入失败"); return d; } },
    });
    expect(r.状态).toBe("部分");
    if (r.状态 !== "部分") return;
    expect([r.写了, r.已写批数, r.总批数]).toEqual([2, 1, 2]);
    expect(r.失败原因).toContain("编造的写入失败");
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { action: 带入动作 } })).toBe(2);
    expect(JSON.parse(readFileSync(清单路径(), "utf8")).行.length).toBe(4);
    // 重新跑：只剩 2 个没带，期望写 2；写完共 4 份
    const r2 = await 写批({ 期望: 2, 清单路径: path.join(目录, "补.json") });
    expect(r2.状态 === "已写" && r2.写了).toBe(2);
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(4);
  });

  it("项目上先冒出合同行：范围里没它了，期望 4 对不上就停；改期望 3 只写另外 3 个，那个项目的合同行不动", async () => {
    await prisma.entProjectContract.create({ data: { projectId: ids.o1, kind: "主合同", amount: 1, currency: "CNY", createdById: 销售id } });
    const r = await 写批();
    expect(r.状态).toBe("停");
    const r2 = await 写批({ 期望: 3 });
    expect(r2.状态 === "已写" && r2.写了).toBe(3);
    expect(await prisma.entProjectContract.count({ where: { projectId: ids.o1 } })).toBe(1);
  });
});

describe("四、撤回", () => {
  it("撤回只数不写；撤回写入：4 份都删、项目不动、每项目一条撤回留痕；重复撤回 0（全是合同不在）", async () => {
    await 写批();
    const 项目前 = await 项目快照();
    const 数 = await 撤批({ apply: false });
    expect(数.状态 === "只数" && 数.可撤).toBe(4);
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(4);
    const r = await 撤批();
    expect(r.状态 === "已撤" && r.撤了).toBe(4);
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(0);
    expect(await 项目快照()).toBe(项目前);
    expect(await prisma.auditLog.count({ where: { action: 撤回动作 } })).toBe(4);
    expect(await prisma.entProjectContract.count({ where: { projectId: ids["x-已有"] } })).toBe(1);
    const 再 = await 撤批();
    expect(再.状态 === "已撤" && 再.撤了).toBe(0);
    expect(再.状态 === "已撤" && 再.跳过).toEqual({ 合同不在: 4 });
    expect(await prisma.auditLog.count({ where: { action: 撤回动作 } })).toBe(4);
    // 撤回后能再带入（回到起点）
    const 又 = await 写批({ 清单路径: path.join(目录, "又.json") });
    expect(又.状态 === "已写" && 又.写了).toBe(4);
  });

  it("撤回缺备份标志 / 期望清单行数 / 对不上 / 清单坏了：停；跳过分类（改过金额、作废、项目另录了补充协议）", async () => {
    await 写批();
    const 前 = await 全库快照();
    expect((await 撤批({ 已备份: undefined })).状态).toBe("停");
    expect((await 撤批({ 期望清单数: undefined })).状态).toBe("停");
    expect((await 撤批({ 期望清单数: 9 })).状态).toBe("停");
    expect((await 撤批({ 清单路径: path.join(目录, "不存在.json") })).状态).toBe("停");
    expect(await 全库快照()).toBe(前);
    await prisma.entProjectContract.update({ where: { id: `${合同id前缀}${ids.o1}` }, data: { amount: 130000 } });
    await prisma.entProjectContract.update({ where: { id: `${合同id前缀}${ids.o2}` }, data: { status: "作废", voidedAt: 时(15) } });
    await prisma.entProjectContract.create({ data: { projectId: ids.o3, kind: "补充协议", amount: 500, currency: "CNY", createdById: 销售id } });
    const r = await 撤批();
    expect(r.状态).toBe("已撤");
    if (r.状态 !== "已撤") return;
    expect(r.撤了).toBe(1); // 只剩 o4
    expect(r.跳过).toEqual({ 合同被改过: 2, 项目另有别的合同行: 1 });
    expect(Object.fromEntries(r.跳过ids.map((s) => [s.id, s.原因]))).toEqual({ [ids.o1]: "合同被改过", [ids.o2]: "合同被改过", [ids.o3]: "项目另有别的合同行" });
    expect(await prisma.entProjectContract.count({ where: { id: `${合同id前缀}${ids.o4}` } })).toBe(0);
    expect(await prisma.entProjectContract.count({ where: { id: `${合同id前缀}${ids.o1}` } })).toBe(1);
  });
});

describe("六、审后修复 2（开关顺序、撤回只认带入的行、撤回部分、导入撤回）", () => {
  it("开关没都开：--apply 停、一行不写、不落清单（没开多合同 / 没开财务管理 / 都没开各一遍）；只数不受限", async () => {
    for (const [财, 多] of [[true, false], [false, true], [false, false]] as const) {
      await 写能力开关("finance-mgmt", 财); await 写能力开关("multi-contract", 多);
      const 前 = await 全库快照();
      const r = await 写批();
      expect(r.状态).toBe("停");
      expect(r.状态 === "停" && r.原因.join("")).toContain("先开多合同与财务管理");
      expect(existsSync(清单路径())).toBe(false);
      expect(await 全库快照()).toBe(前);
      expect((await 跑带入({ 现在: 写入时刻 })).状态).toBe("只数");
    }
  });

  it("撤回逐条核：清单里的合同 id 不是「cseed-」+项目 id（或没有带入留痕）就跳过并报，真合同不删", async () => {
    await 写批();
    await prisma.entProjectContract.create({ data: { id: "real-1", projectId: ids.o1, kind: "主合同", amount: 120000, currency: "CNY", createdById: 销售id } });
    const 清 = JSON.parse(readFileSync(清单路径(), "utf8"));
    清.行.find((x: { 项目id: string }) => x.项目id === ids.o1).合同id = "real-1";
    (await import("node:fs")).writeFileSync(清单路径(), JSON.stringify(清));
    const r = await 撤批();
    expect(r.状态 === "已撤" && r.撤了).toBe(3);
    expect(r.状态 === "已撤" && r.跳过).toEqual({ 清单与来源对不上: 1 });
    expect(await prisma.entProjectContract.count({ where: { id: "real-1" } })).toBe(1);
    // 没有带入留痕的 cseed- 行也不撤
    await prisma.auditLog.deleteMany({ where: { action: 带入动作, entityId: ids.o1 } });
    const 数 = await 撤批({ apply: false });
    expect(数.状态 === "只数" && 数.跳过).toMatchObject({ 清单与来源对不上: 1 });
  });

  it("撤回某批失败：返回「部分」（已撤几批 / 共几批）、只回滚失败那批；同一份清单再跑续撤完", async () => {
    await 写批();
    const 序 = JSON.parse(readFileSync(清单路径(), "utf8")).行.map((x: { 项目id: string }) => x.项目id);
    const 坏 = 序[3];
    const r = await 撤批({ 批大小: 2, 写法: { 加前缀: (s) => s, 加详情: (d, id) => { if (id === 坏) throw new Error("编造的撤回失败"); return d; } } });
    expect(r.状态).toBe("部分");
    if (r.状态 !== "部分") return;
    expect([r.撤了, r.已撤批数, r.总批数]).toEqual([2, 1, 2]);
    expect(r.失败原因).toContain("编造的撤回失败");
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(2);
    const r2 = await 撤批({ 批大小: 2 });
    expect(r2.状态 === "已撤" && r2.撤了).toBe(2);
    expect(r2.状态 === "已撤" && r2.跳过).toEqual({ 合同不在: 2 });
    expect(await prisma.entProjectContract.count({ where: { id: { startsWith: 合同id前缀 } } })).toBe(0);
  });

  it("导入批次撤回：只带入的、没被动过的合同行不挡；改过 / 另有真合同的照旧挡（「项目下录过合同」）", async () => {
    await 写批();
    const 话 = (id: string) => prisma.$transaction((tx) => 项目挂件(tx, id, "批次不存在"));
    expect(await 话(ids.o1)).not.toBe("项目下录过合同");
    await prisma.entProjectContract.update({ where: { id: `${合同id前缀}${ids.o2}` }, data: { amount: 1 } });
    expect(await 话(ids.o2)).toBe("项目下录过合同");
    await prisma.entProjectContract.create({ data: { projectId: ids.o3, kind: "补充协议", amount: 500, currency: "CNY", createdById: 销售id } });
    expect(await 话(ids.o3)).toBe("项目下录过合同");
    expect(await 话(ids["x-已有"])).toBe("项目下录过合同");
  });
});

describe("五、前后一致性检查器本身会红", () => {
  it("带入的合同行金额和项目上不一致：带入项目逐项差异 > 0、不通过；原本就有合同行的项目被排除、只计入「全部逐项差异」", async () => {
    await 写批();
    const 好 = await 前后对比(prisma, true);
    expect(好.过).toBe(true);
    expect(好.全部逐项差异数).toBe(1); // x-已有：合同行 7000 ≠ 项目上 5000，但它是原本就有的行，不算带入的差
    expect(好.排除的原有合同行项目数).toBe(1);
    await prisma.entProjectContract.update({ where: { id: `${合同id前缀}${ids.o1}` }, data: { amount: 119999 } });
    const 坏 = await 前后对比(prisma, true);
    // 改了金额的带入行：仍是带入 id，所以算带入的差
    expect(坏.过).toBe(false);
    expect(坏.逐项差异数).toBe(1);
    expect(坏.差异ids).toEqual([ids.o1]);
    expect(坏.差.展示["CNY"]).toBe(-100);
    // 币种不同也抓得到
    await prisma.entProjectContract.update({ where: { id: `${合同id前缀}${ids.o1}` }, data: { amount: 120000, currency: "USD" } });
    const 币 = await 前后对比(prisma, true);
    expect(币.过).toBe(false);
    expect(Object.keys(币.差.展示).sort()).toEqual(["CNY", "USD"]);
  });

  it("系统操作人常量：id system、名字不是某个账号的真名", () => {
    expect(系统操作人.id).toBe("system");
    expect(系统操作人.name).toContain("服务商");
  });
});
