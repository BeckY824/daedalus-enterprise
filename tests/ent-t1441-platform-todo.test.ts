/**
 * T-1441 / T-1442：平台单待核取消、待确认退货进财务待办和通知。数据都是编的，时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 读待办详情 } from "@/packs/finance/lib/board/todo-detail";
import { 平台待核取消SQL, 平台待确认退货SQL } from "@/packs/finance/lib/board/platform-rule.mjs";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import * as 退动 from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 登记话 } from "@/packs/finance/lib/board/refund-new";
import * as 平台 from "@/packs/finance/ui/projects/id/finance/platform-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 财二: 人, 生产: 人, 发运: 人, 项目id = "", 客户id = "";
const T0 = new Date(1_900_000_000_000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 新项目 = async (名: string, 补: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY", ...补 } })).id;

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 财二 = await 造人("fin2", "SALES", "admin");
  生产 = await 造人("p1", "SALES", "admin"); 发运 = await 造人("y1", "SALES", "sales");
  开票列表财务.add(财务.id); 开票列表财务.add(财二.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 财二.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = await 新项目("编造订单甲");
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  忘掉企业版范围();
  await 开(true);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); 开票列表财务.delete(财二.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await prisma.$disconnect(); });

// 直接改库以总监身份做：企业版的范围限定对写也生效，没身份就改不到
const 改库 = <T,>(fn: () => PromiseLike<T>) => 以(管, async () => await fn());
const 节点 = { phase: "订单", node: "生产备货" } as const;
const 成 = async <T extends { ok: boolean }>(r: Promise<T>) => { const x = await r; expect(x, JSON.stringify(x)).toMatchObject({ ok: true }); return x as Extract<T, { ok: true }>; };
const 标 = async (id = 项目id) => { await 成(以(销售, () => 平台.标平台单Action(id, true))); await 成(以(销售, () => 平台.填订单金额Action(id, { amount: 10000, currency: "CNY" }))); };
const 取消 = (id = 项目id) => 成(以(销售, () => 改项目节点(id, { ...节点, result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造原因" })));
const 改回 = () => 成(以(销售, () => 改项目节点(项目id, { ...节点, result: null })));
const 核 = (keep = 0) => 成(以(财务, () => 平台.确认平台单取消Action(项目id, keep === 0 ? { keep, 清掉: true } : { keep })));
const 批 = async () => (await 成(以(财务, () => 平台.建批次Action({ platform: "编造平台", currency: "CNY", projectIds: [项目id] })))).id!;
const 退 = (批号: string, n: number | null, u: 人 = 销售) => 成(以(u, () => 平台.填退货Action(批号, 项目id, n)));
const 待办 = async (u: 人 = 财务) => (await 以(u, () => 读财务待办(u, new Date())))!;
const 信 = (头: "plat-cancel" | "plat-return") => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `${头}:` } } });
const 未读 = async (头: "plat-cancel" | "plat-return") => (await 信(头)).filter((x) => !x.readAt).map((x) => x.userId).sort();
const 两位 = () => [财务.id, 财二.id].sort();
const 过一会 = () => vi.setSystemTime(new Date(Date.now() + 60_000));

describe("平台单待核取消", () => {
  it("转取消：待办一行点到平台单卡，财务每人一条", async () => {
    await 标(); await 取消();
    const t = await 待办();
    expect(t.取消).toHaveLength(1);
    expect(t.取消[0]).toMatchObject({ id: 项目id, 平台单: true, 能办: true });
    expect(t.取消[0].链).toContain("project-platform");
    expect(await 未读("plat-cancel")).toEqual(两位());
  });
  it("财务确认后待办没了、通知已读", async () => {
    await 标(); await 取消(); await 核();
    expect((await 待办()).取消).toHaveLength(0);
    expect(await 未读("plat-cancel")).toEqual([]);
  });
  it("改回进行中没了；又取消一次再列再发", async () => {
    await 标(); await 取消(); 过一会(); await 改回();
    expect((await 待办()).取消).toHaveLength(0);
    expect(await 未读("plat-cancel")).toEqual([]);
    过一会(); await 取消();
    expect((await 待办()).取消).toHaveLength(1);
    expect(await 未读("plat-cancel")).toEqual(两位());
  });
  it("丢单的平台单不进待办、不发", async () => {
    await 标();
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } }));
    expect((await 待办()).取消).toHaveLength(0);
    expect(await 信("plat-cancel")).toHaveLength(0);
  });
  it("普通单取消和原来一样，只一行、不带平台标记", async () => {
    await 取消();
    const t = await 待办();
    expect(t.取消).toHaveLength(1);
    expect(t.取消[0].平台单).toBeUndefined();
    expect(await 信("plat-cancel")).toHaveLength(0);
  });
  it("回收站里的不列；公海里的照列", async () => {
    await 标(); await 取消();
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } }));
    expect((await 待办()).取消).toHaveLength(1);
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date() } }));
    expect((await 待办()).取消).toHaveLength(0);
  });
  it("停用的财务不发", async () => {
    await prisma.user.update({ where: { id: 财二.id }, data: { active: false } });
    await 标(); await 取消();
    expect(await 未读("plat-cancel")).toEqual([财务.id]);
  });
  it("财务板块关着：待办、通知都没有", async () => {
    await 标(); await 开(false); await 取消();
    expect(await 以(财务, () => 读财务待办(财务, new Date()))).toBeNull();
    expect(await 信("plat-cancel")).toHaveLength(0);
  });
});

describe("平台单待确认退货", () => {
  it("负责人填退货：一行、每人一条", async () => {
    await 标(); const b = await 批(); await 退(b, 100);
    const t = await 待办();
    expect(t.退货).toHaveLength(1);
    expect(t.退货[0]).toMatchObject({ 金额: 100, 币种: "CNY" });
    expect(t.退货[0].链).toContain("project-platform");
    expect(await 未读("plat-return")).toEqual(两位());
  });
  it("改数换新条；清空就没了", async () => {
    await 标(); const b = await 批(); await 退(b, 100); 过一会(); await 退(b, 200);
    expect((await 待办()).退货.map((r) => r.金额)).toEqual([200]);
    expect(await 未读("plat-return")).toEqual(两位());
    expect((await 信("plat-return")).filter((x) => x.readAt)).toHaveLength(2);
    过一会(); await 退(b, null);
    expect((await 待办()).退货).toHaveLength(0);
    expect(await 未读("plat-return")).toEqual([]);
  });
  it("确认退货后没了、已读", async () => {
    await 标(); const b = await 批(); await 退(b, 100);
    await 成(以(财务, () => 平台.确认退货Action(b, 项目id, 100)));
    expect((await 待办()).退货).toHaveLength(0);
    expect(await 未读("plat-return")).toEqual([]);
  });
  it("批次作废没了、已读", async () => {
    await 标(); const b = await 批(); await 退(b, 100);
    await 成(以(财务, () => 平台.作废批次Action(b, "编造原因")));
    expect((await 待办()).退货).toHaveLength(0);
    expect(await 未读("plat-return")).toEqual([]);
  });
  it("同一单又取消又有退货：两行各办各的", async () => {
    await 标(); const b = await 批(); await 退(b, 100); await 取消();
    const t = await 待办();
    expect([t.取消.length, t.退货.length]).toEqual([1, 1]);
    await 核();
    const t2 = await 待办();
    expect([t2.取消.length, t2.退货.length]).toEqual([0, 1]);
  });
  it("财务自己填的退货不发通知", async () => {
    await 标(); const b = await 批(); await 退(b, 100, 财务);
    expect(await 未读("plat-return")).toEqual([]);
    expect((await 待办(财二)).退货).toHaveLength(1);
  });
});

describe("待确认的退款谁能撤", () => {
  let 接手: 人, 单 = "";
  const 撤 = (u: 人) => 以(u, () => 退动.撤回退款Action(单));
  beforeEach(async () => {
    接手 = await 造人("s2", "SALES", "sales");
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 100 } }));
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, currency: "CNY", amount: 500, userId: 销售.id } });
    await 成(以(财务, () => 确认回款(财务, 款.id, T0, "cash")));
    await 成(以(销售, () => 退动.发起退款Action(项目id, { paymentId: 款.id, amount: 100, currency: "CNY", reason: "客户多付了" })));
    单 = (await prisma.entRefund.findFirstOrThrow()).id;
  });
  const 转给接手 = async () => { await 改库(() => prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 接手.id } })); await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 接手.id } })); };
  /** 转走项目后原提交人只剩创建人只读、看不到金额；要「还看得到项目」就让他看全部 */
  const 升总监 = async () => { await 改库(() => prisma.entMember.update({ where: { userId: 销售.id }, data: { bizRole: "director" } })); 忘掉企业版范围(); };
  it("项目组员撤不了", async () => {
    await 改库(() => prisma.projectMember.create({ data: { projectId: 项目id, userId: 接手.id } }));
    忘掉企业版范围();
    expect(await 撤(接手)).toEqual({ ok: false, error: 登记话.只发起人 });
  });
  it("财务先确认了再撤：撤不成", async () => {
    await 成(以(财务, () => 退动.确认退款(单)));
    expect(await 撤(销售)).toEqual({ ok: false, error: 登记话.别人先点 });
  });
  it("转交后新负责人能撤", async () => {
    await 转给接手();
    expect(await 撤(接手)).toEqual({ ok: true });
  });
  it("转交后原提交人还看得到项目就能撤", async () => {
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 接手.id } }));
    await 升总监();
    expect(await 撤(销售)).toEqual({ ok: true });
  });
  it("别的销售撤不了", async () => {
    expect(await 撤(接手)).toEqual({ ok: false, error: 登记话.只发起人 });
  });
  it("确认过的撤不了", async () => {
    await prisma.entRefund.update({ where: { id: 单 }, data: { status: "已确认" } });
    await 转给接手();
    expect(await 撤(接手)).toEqual({ ok: false, error: 登记话.别人先点 });
  });
  it("两人同时撤只成一个", async () => {
    await 改库(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 接手.id } }));
    await 升总监();
    const 两 = [await 撤(销售), await 撤(接手)];
    expect(两.filter((r) => r.ok)).toHaveLength(1);
    expect(两.find((r) => !r.ok)).toEqual({ ok: false, error: 登记话.别人先点 });
  });
});

describe("T-1441 四：在财务名单里、打不开项目的人", () => {
  let 外: 人;
  beforeEach(async () => {
    外 = await 造人("out", "SALES", "sales");
    开票列表财务.add(外.id);
    await setSetting(可标已开票键, [财务.id, 外.id]);
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  afterEach(() => { 开票列表财务.delete(外.id); });
  const 外待办 = async () => (await 以(外, () => 读财务待办(外)))!;

  it("平台单取消：面板里读得到、办得成，办完那条没了；不带客户号码", async () => {
    await 标(); await 取消();
    const 行 = (await 外待办()).取消;
    expect(行.map((x) => [x.链, x.能办, x.平台单])).toEqual([["", true, true]]);
    const 详 = await 以(外, () => 读待办详情(外, "取消", 项目id));
    expect(详).toMatchObject({ ok: true, 现: { 金额: 10000, 币种: "CNY" } });
    expect(JSON.stringify([行, 详])).not.toContain("13900000001");
    await 成(以(外, () => 平台.确认平台单取消Action(项目id, { keep: 100, currency: "CNY" })));
    expect((await 外待办()).取消).toEqual([]);
  });

  it("退货：面板里读得到、确认得成，办完那条没了", async () => {
    await 标(); const 批号 = await 批(); await 退(批号, 300);
    const [行] = (await 外待办()).退货;
    expect(行).toMatchObject({ 链: "", 能办: true, 批: 批号, 金额: 300 });
    expect(await 以(外, () => 读待办详情(外, "退货", 行.id))).toMatchObject({ ok: true, 现: { 金额: 300, 币种: "CNY" } });
    await 成(以(外, () => 平台.确认退货Action(行.批!, 项目id, 300)));
    expect((await 外待办()).退货).toEqual([]);
    expect(await 以(外, () => 读待办详情(外, "退货", 行.id))).toMatchObject({ ok: false });
  });

  it("不在财务名单的人照样被拒", async () => {
    await 标(); await 取消();
    开票列表财务.delete(外.id);
    await setSetting(可标已开票键, [财务.id]); invalidateSettingsCache();
    expect((await 以(外, () => 平台.确认平台单取消Action(项目id, { keep: 0, 清掉: true }))).ok).toBe(false);
    expect(await 以(外, () => 读待办详情(外, "取消", 项目id))).toMatchObject({ ok: false });
  });

  it("两个脚本的条件和待办数相等", async () => {
    await 标(); const 批号 = await 批(); await 退(批号, 300); await 取消();
    const t = await 外待办();
    const 数 = async (sql: string) => (await prisma.$queryRawUnsafe<unknown[]>(sql)).length;
    expect([await 数(平台待核取消SQL), await 数(平台待确认退货SQL)]).toEqual([t.取消.length, t.退货.length]);
    const 库 = process.env.DATABASE_URL!.replace(/^file:/, "");
    const 出 = execFileSync(process.execPath, ["--no-warnings", "scripts/finance-inflight-count.mjs", path.resolve(existsSync(库) ? 库 : path.join("prisma", 库))], { encoding: "utf8" });
    expect(出).toContain("待确认的订单取消：1");
    expect(出).toContain("待确认的平台退货：1");
  });
});
