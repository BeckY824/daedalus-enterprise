/**
 * T-0722 改节点分段计时：单步 >= 500ms 才记一行结构化日志（步名、毫秒、projectId），快步不记，不带业务内容；不改结果。
 * 计时器和输出口全是注入的，不依赖真实时间；测试数据都是编的。
 */
import { afterAll, describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 事务超时错误, 库忙错误, 库忙话 } from "@/lib/check-then-write";
import { 改节点 } from "@/lib/project/db";
import { 计步, 设计时注入, 慢步毫秒, type 慢步记录 } from "@/lib/project/step-timing";
import { invalidateSettingsCache } from "@/lib/settings";

let 乙: { id: string; name: string; role: string };
let 客户: string;
const 行们: 慢步记录[] = [];
/** 每次读计时器前进 步长 毫秒：没嵌套的一步 = 起止两次读 = 耗时恰好 步长；有嵌套的外层步更大（读得更多）；步长 0 = 钟不走 */
let 钟 = 0;
const 注入 = (步长: number) => { 钟 = 0; 设计时注入({ 计时器: () => { const v = 钟; 钟 += 步长; return v; }, 输出: (r) => 行们.push(r) }); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  行们.length = 0;
  const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13800000003", salesOwnerId: 乙.id } })).id;
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); 设计时注入(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("计步（纯）", () => {
  it("边界：499 不记、500 记、501 记；返回值原样", async () => {
    for (const [耗时, 该记] of [[慢步毫秒 - 1, false], [慢步毫秒, true], [慢步毫秒 + 1, true]] as const) {
      行们.length = 0; 注入(耗时);
      expect(await 计步("某步", "p1", async () => 42), `耗时 ${耗时}`).toBe(42);
      expect(行们.length, `耗时 ${耗时} 期望${该记 ? "记" : "不记"}一行，实际 ${JSON.stringify(行们)}`).toBe(该记 ? 1 : 0);
      if (该记) expect(行们[0]).toEqual({ 事件: "改节点慢步", 步名: "某步", 毫秒: 耗时, projectId: "p1" });
    }
  });
  it("步抛错：照抛、慢也记", async () => {
    注入(900);
    await expect(计步("坏步", "p2", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(行们).toEqual([{ 事件: "改节点慢步", 步名: "坏步", 毫秒: 900, projectId: "p2" }]);
  });
  it("输出口自己抛错也不影响业务", async () => {
    设计时注入({ 计时器: (() => { let t = 0; return () => (t += 1000); })(), 输出: () => { throw new Error("日志坏了"); } });
    expect(await 计步("某步", "p3", async () => "ok")).toBe("ok");
  });
});

describe("改节点事务内各步", () => {
  const 点交付 = (id: string) => 改节点(乙, id, { phase: "订单", node: "尾款结算", result: "交付结清" });
  const 建 = () => prisma.project.create({ data: { name: "编造订单丙", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true } });
  it("每步都慢：记下事务里各步，只有步名、毫秒、项目编号、第几轮，不含项目名 / 客户名 / 号码；结果照常落库", async () => {
    const p = await 建(); 注入(600);
    expect(await 点交付(p.id)).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).result).toBe("交付结清");
    const 步名们 = 行们.map((r) => r.步名);
    for (const 要 of ["事务外读", "整笔", "读项目", "被并项目拦", "等复核拦", "改项目节点", "改项目节点·写项目", "改项目节点·写节点变更"]) expect(步名们, `缺步 ${要}，实际 ${步名们.join("、")}`).toContain(要);
    for (const r of 行们) {
      expect(Object.keys(r).filter((k) => k !== "第几轮").sort(), JSON.stringify(r)).toEqual(["projectId", "事件", "步名", "毫秒"]);
      if ("第几轮" in r) expect(r.第几轮, JSON.stringify(r)).toBe(1);
      expect(r.projectId).toBe(p.id);
      expect(r.毫秒, JSON.stringify(r)).toBeGreaterThanOrEqual(600);
    }
    const 整串 = JSON.stringify(行们);
    for (const 业务 of ["编造订单丙", "编造客户丙", "13800000003", "乙"]) expect(整串, `不该带业务内容 ${业务}`).not.toContain(业务);
  });
  it("提成待判定的项目交付结清：提交后发提醒慢，记「发待判定提醒」；没标待判定的不记", async () => {
    for (const 待判定 of [true, false]) {
      const p = await 建();
      if (待判定) await prisma.project.update({ where: { id: p.id }, data: { commissionOfflinePendingAt: new Date(0) } });
      行们.length = 0; 注入(600);
      expect(await 点交付(p.id), `待判定 ${待判定}`).toMatchObject({ ok: true, 变了: true });
      expect(行们.some((r) => r.步名 === "发待判定提醒"), `待判定 ${待判定}，实际 ${行们.map((r) => r.步名)}`).toBe(待判定);
    }
  });
  it("每步都快（钟不走）：一行都不记；结果照常", async () => {
    const p = await 建(); 注入(0);
    expect(await 点交付(p.id)).toMatchObject({ ok: true, 变了: true });
    expect(行们, `快步不该记，实际 ${JSON.stringify(行们)}`).toEqual([]);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).result).toBe("交付结清");
  });
});

/** 钟自己不走，只在用例里往前拨：哪一段慢由用例说了算 */
const 手拨 = () => { 钟 = 0; 设计时注入({ 计时器: () => 钟, 输出: (r) => 行们.push(r) }); };
const 简 = () => 行们.map((r) => [r.步名, r.毫秒, r.第几轮 ?? null]);
type 回调 = (tx: unknown) => Promise<unknown>;
/** 换掉底层开事务：第 n 次开事务走 fn（开 = 真的开一次）。打在底层连接上（prisma 是转发的代理） */
const 换事务 = (fn: (n: number, 开: (包?: (做: 回调) => 回调) => Promise<unknown>) => Promise<unknown>) => {
  const 原 = defaultClient.$transaction as unknown as (...a: unknown[]) => Promise<unknown>;
  let n = 0;
  vi.spyOn(defaultClient, "$transaction").mockImplementation(((...a: unknown[]) =>
    typeof a[0] !== "function" ? 原.apply(defaultClient, a) : fn(++n, (包) => 原.apply(defaultClient, [包 ? 包(a[0] as 回调) : a[0], ...a.slice(1)]))) as never);
  return () => n;
};
const 码错 = (code: string, 话: string) => Object.assign(new Error(话), { code });
const 没开成 = () => 码错("P2028", "Transaction API error: Unable to start a transaction in the given time.");
const 建丙 = () => prisma.project.create({ data: { name: "编造订单丙", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true } });
const 结清 = (id: string, 选项?: Parameters<typeof 改节点>[4]) => 改节点(乙, id, { phase: "订单", node: "尾款结算", result: "交付结清" }, undefined, 选项);
const 没动 = async (id: string) => {
  expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
  expect(await prisma.projectNodeLog.count({ where: { projectId: id } })).toBe(0);
};

describe("等开事务、重来、整笔（T-0722 补盲区）", () => {
  it("只有等开事务慢：记「等开事务」和「整笔」，事务里的步一行没有", async () => {
    const p = await 建丙(); 手拨();
    换事务(async (_n, 开) => { 钟 += 9000; return 开(); });
    expect(await 结清(p.id)).toMatchObject({ ok: true, 变了: true });
    expect(简()).toEqual([["等开事务", 9000, 1], ["整笔", 9000, 1]]);
  });
  it("第一轮没开成（P2028）、第二轮成：结果照常、只落库一次、整笔只一行，等的时间都算上", async () => {
    const p = await 建丙(); 手拨();
    const 次 = 换事务(async (n, 开) => { 钟 += n === 1 ? 10_000 : 200; if (n === 1) throw 没开成(); return 开(); });
    expect(await 结清(p.id)).toMatchObject({ ok: true, 变了: true });
    expect(次()).toBe(2);
    expect(await prisma.projectNodeLog.count({ where: { projectId: p.id } })).toBe(1);
    expect(简()).toEqual([["等开事务", 10_200, 1], ["整笔", 10_200, 1]]);
  });
  it("跑完一轮撞锁（P2034）重来：第二轮的等从上一轮回调结束算起，记第 2 轮；只落库一次", async () => {
    const p = await 建丙(); 手拨();
    换事务(async (n, 开) => {
      if (n === 1) return 开((做) => async (tx) => { await 做(tx); throw 码错("P2034", "write conflict"); });
      钟 += 700; return 开();
    });
    const r = await 结清(p.id, { 同事务: async () => { 钟 += 600; return null; } });
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect(await prisma.projectNodeLog.count({ where: { projectId: p.id } })).toBe(1);
    expect(简()).toEqual([["同事务钩子", 600, 1], ["等开事务", 700, 2], ["同事务钩子", 600, 2], ["整笔", 1900, 2]]);
  });
  it("三轮都没开成：抛的还是「系统正忙」那个错，等和整笔都记，库没变", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await 建丙(); 手拨();
    const 末 = 没开成();
    换事务(async (n) => { 钟 += 10_000; throw n === 3 ? 末 : 没开成(); });
    const e = await 结清(p.id).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(库忙错误); expect(e).not.toBeInstanceOf(事务超时错误);
    expect((e as Error).message).toBe(库忙话); expect((e as Error).cause).toBe(末);
    expect(简()).toEqual([["等开事务", 30_000, 1], ["整笔", 30_000, 1]]);
    vi.restoreAllMocks(); await 没动(p.id);
  });
  it("事务跑超时：抛的还是事务超时错误（cause 是原来那个），不重来，慢的那步和整笔都记，库没变", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await 建丙(); 手拨();
    const 原错 = 码错("P2028", "Transaction already closed: A query cannot be executed on an expired transaction.");
    const 次 = 换事务((_n, 开) => 开());
    const e = await 结清(p.id, { 同事务: async () => { 钟 += 15_000; throw 原错; } }).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(事务超时错误); expect((e as Error).cause).toBe(原错);
    expect(次()).toBe(1);
    expect(简()).toEqual([["同事务钩子", 15_000, 1], ["整笔", 15_000, 1]]);
    vi.restoreAllMocks(); await 没动(p.id);
  });
  it("提交那一下才超时：不误记成「等开事务」，整笔照记，照抛事务超时错误", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await 建丙(); 手拨();
    const 原错 = 码错("P2028", "Transaction already closed: A commit cannot be executed on an expired transaction.");
    换事务((_n, 开) => 开((做) => async (tx) => { await 做(tx); 钟 += 15_000; throw 原错; }));
    const e = await 结清(p.id).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(事务超时错误); expect((e as Error).cause).toBe(原错);
    expect(简()).toEqual([["整笔", 15_000, 1]]);
    vi.restoreAllMocks(); await 没动(p.id);
  });
  it("事务里抛错：抛出来的就是原来那个对象，整笔照记，库没变；输出口坏了也不盖住原错", async () => {
    const p = await 建丙(); const 原错 = new Error("编造的错");
    const 跑 = () => 结清(p.id, { 同事务: async () => { 钟 += 800; throw 原错; } }).then(() => null, (x: unknown) => x);
    手拨();
    expect(await 跑()).toBe(原错);
    expect(简()).toEqual([["同事务钩子", 800, 1], ["整笔", 800, 1]]);
    设计时注入({ 计时器: () => 钟, 输出: () => { throw new Error("日志坏了"); } });
    expect(await 跑()).toBe(原错);
    await 没动(p.id);
  });
});

describe("被拦、撤销再推：计时不改结果", () => {
  const 首款 = { phase: "商机", node: "首款到账", result: null }, 备货 = { phase: "订单", node: "生产备货", result: null }, 物流 = { phase: "订单", node: "物流运输", result: null }, 安装 = { phase: "订单", node: "安装实施", result: null };
  const 按必填 = async () => { await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 生产备货: ["备货状态"] }, 生效于: null, 范围: "全部" } }); invalidateSettingsCache(); };
  const 建 = (补: object) => prisma.project.create({ data: { name: "编造项目丁", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, amount: 1000, currency: "CNY", signDate: new Date(1_900_000_000_000), ...补 } as never });
  const 有步 = (名: string) => expect(行们.map((r) => r.步名), 名).toContain(名);

  it("缺必填：记「缺必填话」，照样拦", async () => {
    await 按必填();
    const p = await 建(备货); 注入(600);
    const r = await 改节点(乙, p.id, 物流);
    expect(r.ok, JSON.stringify(r)).toBe(false);
    有步("缺必填话"); 有步("整笔");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("生产备货");
  });
  it("财务拦下：记「财务拦下」；拦截记录一条、回滚后提醒财务一条，日志不带提醒里的字", async () => {
    await 按必填();
    const f = await prisma.user.create({ data: { email: "fin-t", name: "测试财务丁", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: f.id, bizRole: "admin" } });
    开票列表财务.add(f.id);
    try {
      await setSetting(可标已开票键, [f.id]);
      for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof"] as const) await 写能力开关(k, true);
      invalidateSettingsCache();
      const p = await 建(首款); 注入(600);
      const r = await 改节点(乙, p.id, 备货);
      expect(r).toMatchObject({ ok: false }); expect((r as { error: string }).error).toContain("首款回款财务确认");
      有步("财务拦下"); 有步("整笔"); 有步("发财务提醒");
      await 等通知推完();
      expect(await prisma.entNotice.count({ where: { userId: f.id, kind: "财务待办" } })).toBe(1);
      expect(await prisma.entRequiredBlock.count({ where: { projectId: p.id } })).toBe(1);
      expect(JSON.stringify(行们)).not.toMatch(/编造项目丁|编造客户丙|测试财务丁|首款回款/);
      await 没动(p.id);
    } finally { 开票列表财务.delete(f.id); }
  });
  it("推过去、撤销、再推：节点变更正好 3 条；每步都慢和钟不走，通知条数一样", async () => {
    const 数 = [];
    for (const 步长 of [0, 600]) {
      const p = await 建(物流); 注入(步长);
      expect(await 改节点(乙, p.id, 安装)).toMatchObject({ ok: true, 变了: true });
      expect(await 改节点(乙, p.id, 物流, undefined, { 期望在: 安装 })).toMatchObject({ ok: true, 变了: true });
      expect(await 改节点(乙, p.id, 安装)).toMatchObject({ ok: true, 变了: true });
      await 等通知推完();
      expect(await prisma.projectNodeLog.count({ where: { projectId: p.id } })).toBe(3);
      数.push(await prisma.entNotice.count({ where: { link: { contains: p.id } } }));
      if (步长) expect(行们.filter((r) => r.步名 === "整笔")).toHaveLength(3); else expect(行们).toEqual([]);
    }
    expect(数[1]).toBe(数[0]);
  });
});
