/**
 * 财务板块打开脚本的撤回（T-1056）：只还原脚本自己开的键、打开后改过就停、有没处理完的单或在职岗位账号时拒、启用时间有业务就留。
 * 脚本另起进程真跑；人和数据都是编的；时刻取脚本自己记下的启用时间再加减，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 两道拦老单 } from "@/lib/project/finance-board/order-age-db";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织 } from "@/lib/enterprise/org";
import { 记推过, 记放行时已过 } from "@/lib/project/finance-board/shipment-push";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 启用时间键, 读低价办法, 两道拦怎么拦, 设低价办法, 设两道拦 } from "@/lib/project/finance-board/settings";
import { 不能彻底删话, 有已确认回款话 } from "@/lib/enterprise/confirmed-payment-guard";

const 库文件 = () => process.env.DATABASE_URL!.replace(/^file:/, "");
const 临时 = mkdtempSync(path.join(tmpdir(), "T-1056-"));
const 备份 = path.join(临时, "bk.db"), 空备份 = path.join(临时, "empty.db");
writeFileSync(备份, "x"); writeFileSync(空备份, "");
const 批 = ["--依据", "E-测试", "--批准人", "测试批准人"];
const 跑 = (...参: string[]) => {
  const r = spawnSync("node_modules/.bin/tsx", ["scripts/finance-open-switches.ts", 库文件(), ...参], { encoding: "utf8" });
  return { 码: r.status, 出: r.stdout + r.stderr };
};
const 开写 = () => 跑("--write", "--已备份", 备份, ...批);
const 撤 = (...参: string[]) => 跑("--revert", ...参, "--write", "--已备份", 备份, ...批);
const 键 = (k: string) => `enterprise.cap.${k}`;
const 快照 = () => prisma.setting.findMany({ where: { OR: [{ key: { startsWith: "enterprise.cap." } }, { key: 启用时间键 }] }, orderBy: { key: "asc" }, select: { key: true, value: true } });
const 值 = async (k: string) => (await prisma.setting.findUnique({ where: { key: k } }))?.value ?? null;
const 清 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 打开 = () => { const r = 开写(); expect(r.码, r.出).toBe(0); 清(); };
/** 打开那一刻之后一分钟 */
const 打开后 = async () => new Date(Date.parse(JSON.parse((await 值(启用时间键))!) as string) + 60_000);

const 造项目 = async () => {
  const u = await prisma.user.create({ data: { email: "s@x", name: "测试销售甲", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: u.id } });
  return prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", currency: "CNY" } });
};

let 财务: string;
const 造财务 = async (n: string, bizRole: string, active = true) => {
  const u = await prisma.user.create({ data: { email: `${n}@x`, name: `测试${n}`, title: "财务", role: "SALES", password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};

beforeEach(async () => {
  await resetDb(); 清(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 写能力开关("finance-mgmt", true);
  财务 = await 造财务("fin", "admin");
  await setSetting(指定人键, { 财务: [财务] });
});
afterEach(() => { vi.unstubAllEnvs(); 清(); });
afterAll(async () => { rmSync(临时, { recursive: true, force: true }); await prisma.$disconnect(); });

describe("撤回", () => {
  it("① 零业务：逐键回到打开前、删启用时间；看模式不写；撤过再开再撤照样成", async () => {
    await 写能力开关("invoice-by-amount", false);
    const 前 = await 快照();
    打开();
    const 开着 = await 快照();
    const 看 = 跑("--revert");
    expect(看.码, 看.出).toBe(0);
    expect(看.出).toContain("只看，没写");
    expect(await 快照()).toEqual(开着);
    const r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(await 快照()).toEqual(前);
    // 撤过再跑什么都不动；再打开、再撤照样成
    expect(撤().出).toContain("没有要撤的");
    打开();
    expect(撤().码).toBe(0);
    expect(await 快照()).toEqual(前);
    // 日志带来源，发票识别一次都没写过
    expect(await prisma.auditLog.count({ where: { entityId: 键("invoice-ocr") } })).toBe(0);
  });
  it("② 打开前就开着的键，撤回后仍开", async () => {
    await 写能力开关("finance-proof", true);
    await 写能力开关("invoice-by-amount", true);
    const 前 = await 快照();
    打开();
    const r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(await 快照()).toEqual(前);
    expect(r.出).toContain("不是这个脚本打开的，不动");
  });
  it("③ 打开后设置页改过的键，撤回停下、一行不写", async () => {
    打开();
    // 设置页关了又开：值还是 true，updatedAt 比脚本日志新
    await new Promise((好) => setTimeout(好, 5));
    await 写能力开关("finance-proof", false);
    await 写能力开关("finance-proof", true);
    const 前 = await 快照(), 志 = await prisma.auditLog.count();
    const r = 撤();
    expect(r.码, r.出).toBe(1);
    expect(r.出).toContain("打开之后有人改过");
    expect(await 快照()).toEqual(前);
    expect(await prisma.auditLog.count()).toBe(志);
  });
  it("④ 有待确认退款 / 在途发货单：--write 拒，库一行没变", async () => {
    打开();
    const p = await 造项目();
    const 退 = await prisma.entRefund.create({ data: { projectId: p.id, kind: "退多付", paymentId: "无", amount: 1, currency: "CNY", byUserId: p.ownerId } });
    const 拒 = async (含: string) => {
      const 前 = await 快照(), 志 = await prisma.auditLog.count();
      const r = 撤();
      expect(r.码, r.出).toBe(1);
      expect(r.出).toContain(含);
      expect(r.出).not.toMatch(/编造|测试销售/);
      expect(await 快照()).toEqual(前);
      expect(await prisma.auditLog.count()).toBe(志);
    };
    await 拒("待确认退款单 1");
    await prisma.entRefund.update({ where: { id: 退.id }, data: { status: "已撤回" } });
    const 单 = await prisma.entShipment.create({ data: { projectId: p.id, status: "待放行", requestedAt: await 打开后() } });
    await 拒("没走完的发货单 1");
    await prisma.entShipment.update({ where: { id: 单.id }, data: { status: "已取消" } });
    // 系统自动建、没人动过的那张不挡
    await prisma.entShipment.create({ data: { projectId: p.id, seq: 2, createdById: "系统:进生产备货" } });
    expect(撤().码).toBe(0);
  });
  it("⑤ 有已确认回款：可撤、确认仍锁、项目不能彻底删、启用时间保留", async () => {
    打开();
    const p = await 造项目();
    const 时 = await 打开后();
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 时, currency: "CNY", amount: 100, createdAt: 时, confirmedAt: 时, confirmedById: "财" } });
    const 启 = await 值(启用时间键);
    const r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(r.出).toContain("已确认回款（确认仍锁着）：1");
    expect(r.出).toContain("保留");
    expect(await 值(启用时间键)).toBe(启);
    expect((await prisma.entProjectPayment.findFirstOrThrow()).confirmedAt).toEqual(时);
    expect(await prisma.$transaction((tx) => 不能彻底删话(tx, "项目", [p.id]))).toBe(有已确认回款话);
    // 再打开：启用时间还是第一次那个
    打开();
    expect(await 值(启用时间键)).toBe(启);
  });
  it("发货带动节点次数只数真推了节点的；放行时已过、上一批物流两种留痕不算（T-1265）", async () => {
    打开();
    const p = await 造项目();
    const me = { id: 财务, name: "测试fin" };
    await 记推过(prisma, me, p.id, "FH-1", { phase: "订单", node: "生产备货" }, { phase: "订单", node: "发货" });
    await 记放行时已过(prisma, me, p.id, "FH-2", await 打开后());
    // 上一批物流那种留痕（记放行前货写的样子）
    await prisma.auditLog.create({ data: { userId: me.id, userName: me.name, action: "shipment-push", entity: "Project", entityId: p.id, summary: "放行时记下上一批的物流状态和单号", detail: JSON.stringify({ 来由: "before:FH-3:0", 物流: null, 单号: null }) } });
    expect(跑("--revert").出).toContain("发货带动过节点推进（次）：1");
  });
  it("打开后记的待确认回款挡住撤回；打开前记的不挡", async () => {
    打开();
    const p = await 造项目();
    const 时 = await 打开后(), 早 = new Date(时.getTime() - 3_600_000);
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 早, currency: "CNY", amount: 1, createdAt: 早 } });
    expect(跑("--revert").出).toContain("打开后记的、待确认的回款：0");
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 时, currency: "CNY", amount: 1, createdAt: 时 } });
    const r = 撤();
    expect(r.码, r.出).toBe(1);
    expect(r.出).toContain("打开后记的、待确认的回款 1");
  });
  it("⑥ 备份没带 / 不存在 / 是空的、没写依据批准人都拒；参数写错不跑", async () => {
    打开();
    const 前 = await 快照();
    for (const 参 of [[...批], ["--已备份", path.join(临时, "没有.db"), ...批], ["--已备份", 空备份, ...批], ["--已备份", 备份]]) {
      const r = 跑("--revert", "--write", ...参);
      expect(r.码, r.出).toBe(1);
      expect(r.出).toContain("什么都没写");
    }
    for (const 参 of [["--all"], ["--revert", "--all"], ["--仍撤", "1"], ["--revert", "--仍撤"], ["--revert", "--仍撤", "一"], ["--revert", "--已备份"], ["--revert", "--al"]]) expect(跑(...参).码, 参.join(" ")).toBe(2);
    expect(await 快照()).toEqual(前);
  });
  it("⑧ --仍撤：件数对不上拒；对上放行、日志记件数、数据不动，再打开还在", async () => {
    打开();
    const p = await 造项目();
    await prisma.entRefund.create({ data: { projectId: p.id, kind: "退多付", paymentId: "无", amount: 1, currency: "CNY", byUserId: p.ownerId } });
    await prisma.entShipment.create({ data: { projectId: p.id, status: "待放行", requestedAt: await 打开后() } });
    const 数据 = async () => [await prisma.entRefund.findMany(), await prisma.entShipment.findMany()];
    const 前 = await 快照(), 原数据 = await 数据();
    expect(跑("--revert").出).toContain("--仍撤 2");
    for (const n of ["1", "3", "0"]) {
      const r = 撤("--仍撤", n);
      expect(r.码, r.出).toBe(1);
      expect(r.出).toContain("2 件不一样");
    }
    expect(await 快照()).toEqual(前);
    const r = 撤("--仍撤", "2");
    expect(r.码, r.出).toBe(0);
    expect(await 值(键("finance-board"))).toBeNull();
    expect(await 数据()).toEqual(原数据);
    const 志 = (await prisma.auditLog.findMany({ where: { entityId: 键("finance-board") } })).map((x) => JSON.parse(x.detail!) as Record<string, unknown>).find((x) => x.动作 === "撤回")!;
    expect(志.仍撤件数).toBe(2);
    打开();
    expect(await 数据()).toEqual(原数据);
  });
  it("⑨ 已发货未签收、旧勾选没勾只报数不拦；回收站项目的单另报、不拦", async () => {
    打开();
    const p = await 造项目();
    await prisma.entShipment.create({ data: { projectId: p.id, status: "已发货", requestedAt: await 打开后() } });
    await prisma.entProjectInvoice.create({ data: { projectId: p.id, invoiceDate: await 打开后(), currency: "CNY", amount: 100, confirmedAt: await 打开后() } as never });
    const 删 = await prisma.project.create({ data: { name: "编造回收", customerId: p.customerId, ownerId: p.ownerId, creatorId: p.ownerId, phase: "订单", node: "生产备货", currency: "CNY", deletedAt: await 打开后() } });
    await prisma.entRefund.create({ data: { projectId: 删.id, kind: "退多付", paymentId: "无", amount: 1, currency: "CNY", byUserId: p.ownerId } });
    const r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(r.出).toContain("已发货未签收（项目负责人签收）：1");
    expect(r.出).toContain("回收站里项目的上述单据（页面打不开）：1");
    expect(r.出).toContain("旧勾选没勾：1 单，撤后请财务核，别重开");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).invoiced).toBeFalsy();
  });
  it("⑩ 启用时间：应用记的（含提醒扫描补记）保留；日志一键一条、操作人和依据照写库规矩", async () => {
    const 原 = JSON.stringify(new Date(1_700_000_000_000).toISOString());
    await prisma.setting.create({ data: { key: 启用时间键, value: 原 } });
    打开(); 
    expect(撤().码).toBe(0);
    expect(await 值(启用时间键)).toBe(原);
    const 志 = await prisma.auditLog.findMany();
    expect(志).toHaveLength(6);
    for (const x of 志) {
      expect(x.userName).toBe("Becky（服务方）");
      expect(x.userId).toBe("system");
      expect(JSON.parse(x.detail!)).toMatchObject({ 批准人: "测试批准人", 依据: "E-测试", 已备份: 备份 });
    }
  });
  it("⑦ 有在职岗位账号时拒（数的和应用认的一样）；停用后可撤", async () => {
    打开();
    const 造 = async (n: string, bizRole: string | null, active = true) => {
      const u = await prisma.user.create({ data: { email: `${n}@x`, name: `测试${n}`, role: "SALES", password: "x", active } });
      if (bizRole !== null) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
      return u.id;
    };
    const 岗 = await 造("a", ""), 无行 = await 造("b", null), 有角色 = await 造("c", "sales"), 停 = await 造("d", "", false), 拿掉 = await 造("e", "");
    await setSetting(指定人键, { 财务: [], 生产: [岗, 有角色, 停], 发运: [无行], 拿掉的: [拿掉] });
    清();
    const 应用认 = (await 读组织()).岗位账号!.size;
    const 前 = await 快照();
    const r = 撤();
    expect(r.码, r.出).toBe(1);
    expect(r.出).toContain(`在职岗位账号 ${应用认}`);
    expect(应用认).toBeGreaterThan(0);
    // 急撤也不能跳过：件数写对、写成别的都拒
    for (const n of [应用认, 0]) {
      const 急 = 撤("--仍撤", String(n));
      expect(急.码, 急.出).toBe(1);
      expect(急.出).toContain("急撤也不能跳过");
    }
    expect(跑("--revert").出).toContain("急撤也不能跳过");
    expect(await 快照()).toEqual(前);
    await prisma.user.updateMany({ where: { id: { in: [岗, 无行, 拿掉] } }, data: { active: false } });
    expect(撤().码).toBe(0);
  });
  for (const 表 of ["回款", "发票"] as const) it(`⑪ 急撤带着只有待确认${表}的单：启用时间保留，再打开还是新单`, async () => {
    打开(); 清(); await 载入能力开关();
    const p = await 造项目(), 时 = await 打开后();
    await prisma.project.update({ where: { id: p.id }, data: { createdAt: 时 } });
    if (表 === "回款") await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 时, currency: "CNY", amount: 100, createdAt: 时 } });
    else await prisma.entProjectInvoice.create({ data: { projectId: p.id, invoiceDate: 时, currency: "CNY", amount: 100, createdAt: 时 } });
    const 启 = await 值(启用时间键);
    const r = 撤("--仍撤", "1");
    expect(r.码, r.出).toBe(0);
    expect(await 值(启用时间键)).toBe(启);
    打开(); 清(); await 载入能力开关();
    expect(await 值(启用时间键)).toBe(启);
    expect(await prisma.$transaction((tx) => 两道拦老单(p.id, tx))).toBe(false);
  });
  for (const 做 of ["录合同", "推进订单", "推进首款"] as const) it(`⑪ 打开后只${做}、没有钱的单：照样撤，启用时间保留，再打开还是新单`, async () => {
    打开(); 清(); await 载入能力开关();
    const p = await 造项目(), 时 = await 打开后();
    await prisma.project.update({ where: { id: p.id }, data: { createdAt: 时 } });
    if (做 === "录合同") await prisma.entProjectContract.create({ data: { projectId: p.id, createdAt: 时, kind: "主合同", currency: "CNY", amount: 100 } as never });
    else await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: p.ownerId!, at: 时, kind: "node", fromPhase: "商机", fromNode: "方案敲定", toPhase: 做 === "推进首款" ? "商机" : "订单", toNode: 做 === "推进首款" ? "首款到账" : "生产备货" } as never });
    const 启 = await 值(启用时间键), r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(await 值(启用时间键)).toBe(启);
    打开(); 清(); await 载入能力开关();
    expect(await prisma.$transaction((tx) => 两道拦老单(p.id, tx))).toBe(false);
  });
  it("⑫ 板块原来就开着、脚本只开了另两个：撤回不关板块，在职岗位账号不挡", async () => {
    await 写能力开关("finance-board", true);
    打开();
    const u = await prisma.user.create({ data: { email: "g@x", name: "测试岗", role: "SALES", password: "x" } });
    await setSetting(指定人键, { 财务: [], 生产: [u.id], 发运: [], 拿掉的: [] });
    const r = 撤();
    expect(r.码, r.出).toBe(0);
    expect(JSON.parse((await 值("enterprise.cap.finance-board"))!)).toBe(true);
  });
  it("⑬ 拿库文件自己当备份：拒，什么都没写", async () => {
    const 前 = await 快照(), 硬 = path.join(临时, "hard.db"), 软 = path.join(临时, "soft.db");
    symlinkSync(path.resolve(库文件()), 软);
    try { linkSync(库文件(), 硬); } catch { symlinkSync(path.resolve(库文件()), 硬); } // 临时目录在别的盘时建不了硬链接
    for (const 备 of [库文件(), 软, 硬]) {
      const r = 跑("--write", "--已备份", 备, ...批);
      expect(r.码, r.出).toBe(1);
      expect(r.出).toContain("不算备份");
    }
    expect(await 快照()).toEqual(前);
  });
});

describe("打开脚本", () => {
  it("发票识别已经开着：--write 停下，一行不写", async () => {
    await 写能力开关("invoice-ocr", true);
    const 前 = await 快照();
    const r = 开写();
    expect(r.码, r.出).toBe(1);
    expect(r.出).toContain("invoice-ocr");
    expect(await 快照()).toEqual(前);
  });
  it("看模式打出低价和两道拦的现值：和口径一样不提示，明确存成别的醒目提示、不代改", async () => {
    expect(跑().出).not.toContain("!!!");
    await setSetting("enterprise.finance_low_price", "附同意可继续");
    await setSetting("enterprise.finance_gate_first", "照旧拦");
    const 出 = 跑().出;
    expect(出.match(/!!! 注意/g)).toHaveLength(2);
    expect(await 值("enterprise.finance_gate_first")).toBe(JSON.stringify("照旧拦"));
  });
});

describe("打开前核对", () => {
  const 拒 = async (含: RegExp) => {
    const 看 = 跑();
    expect(看.码, 看.出).toBe(0);
    expect(看.出).toMatch(含);
    expect(看.出).toContain("现在 --write 会拒");
    const r = 开写();
    expect(r.码, r.出).toBe(1);
    expect(r.出).not.toMatch(/编造|测试/);
    expect(await 快照()).toEqual(前);
    expect(await prisma.auditLog.count()).toBe(0);
  };
  let 前: Awaited<ReturnType<typeof 快照>>;
  beforeEach(async () => { 前 = await 快照(); });
  it("四条都过：逐条打「过」", () => {
    expect(跑().出.match(/^ {2}过 {2}/gm)).toHaveLength(4);
  });
  it("名单空 / 名单里的人停用了", async () => {
    await setSetting(指定人键, { 财务: [] });
    await 拒(/没过 {2}财务名单里至少一位在职：在职 0 位/);
    await setSetting(指定人键, { 财务: [await 造财务("off", "admin", false)] });
    await 拒(/在职 0 位/);
  });
  it("名单里有一位看不到全部项目", async () => {
    await setSetting(指定人键, { 财务: [财务, await 造财务("f2", "sales")] });
    await 拒(/没过 {2}名单里在职财务都看得到全部项目：看不全 1 位/);
  });
  it("勾过已开票没填金额；外币回款缺汇率且汇率没开", async () => {
    const p = await 造项目();
    await prisma.project.update({ where: { id: p.id }, data: { invoiced: true } });
    await 拒(/没过 {2}勾过「已开票」没填金额的项目：1 件/);
    await prisma.project.update({ where: { id: p.id }, data: { invoiced: false } });
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(1_700_000_000_000), currency: "USD", amount: 1 } });
    await 拒(/没过 {2}外币回款缺汇率、回款汇率又没开：1 件/);
    await 写能力开关("payment-fx", true); 清();
    // 12-27 正式库踩过：回款汇率开着时原来恒写「0 件」，其实有几笔没汇率，差点照着写进给客户的信。开着也要报实际笔数，不挡
    const 出 = 跑().出;
    expect(出).toMatch(/过 {2}外币回款缺汇率：1 笔（回款汇率已开，不挡；财务确认前要先补）/);
    expect(出).not.toMatch(/缺汇率[^\n]*：0/);
  });
});

describe("默认值（E-1631）", () => {
  const 现 = async () => [await 读低价办法(), await 两道拦怎么拦("首款到账"), await 两道拦怎么拦("交付结清")];
  const 开板块 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); invalidateSettingsCache(); };
  it("板块开着、没设过：一律不能低于、两道拦提醒；明确存了另一种照样生效", async () => {
    await 开板块(true);
    expect(await 现()).toEqual(["一律不能低于", "提醒", "提醒"]);
    await 设低价办法("附同意可继续");
    await 设两道拦("首款到账", "照旧拦");
    await 设两道拦("交付结清", "照旧拦");
    expect(await 现()).toEqual(["附同意可继续", "照旧拦", "照旧拦"]);
  });
  it("板块关着：两道拦一律照旧拦，低价办法没设过照旧", async () => {
    await 开板块(false);
    expect(await 现()).toEqual(["附同意可继续", "照旧拦", "照旧拦"]);
  });
});
