/**
 * T-1429 情况表补格（一）改地址（二）到账（三）撤回和其他。造数同 ent-t1429-after-release.test.ts
 */
import { 去编号 } from "./helpers/strip-ids";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/write", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/write")>();
  const 插队 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return {
    ...m,
    按身份写: async (...a: Parameters<typeof m.按身份写>) => { await 插队(); return m.按身份写(...a); },
    按单办: async (...a: Parameters<typeof m.按单办>) => { await 插队(); return m.按单办(...a); },
  };
});
/** 客户退回写库走这个口：同样能在写之前插一步 */
vi.mock("@/lib/team-scope", async (orig) => {
  const m = await orig<typeof import("@/lib/team-scope")>();
  return { ...m, 系统写: (async (fn: () => Promise<unknown>) => { const f = 写前.fn; 写前.fn = null; await f?.(); return m.系统写(fn); }) as typeof m.系统写 };
});
/** 「以他人视角看」 */
const 看别人 = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/enterprise/view-as", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图中跳过: async () => 看别人.on || m.视图中跳过() };
});
/** 单子读完、还没写：改地址走裸事务，从单开头最后读组织那一步插 */
const 读完后 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/enterprise/org", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/org")>();
  return { ...m, 读组织: (async (...a: Parameters<typeof m.读组织>) => { const f = 读完后.fn; 读完后.fn = null; await f?.(); return m.读组织(...a); }) as typeof m.读组织 };
});
/** 切换视图那一例往里放真的会话票、视图票；别的例子是空的 */
const 罐 = vi.hoisted(() => new Map<string, string>());
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (罐.has(n) ? { name: n, value: 罐.get(n)! } : undefined) }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 撤销已发货, 撤发话 } from "@/packs/finance/lib/board/shipment-unship";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 读组织 } from "@/lib/enterprise/org";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 阶段和钱拦 } from "@/lib/enterprise/project-merge";
import { 钱 as 合并数钱 } from "@/packs/finance/lib/board/merge-money";
import { 读发货卡 } from "@/packs/finance/lib/board/shipment-card";
import { SignJWT } from "jose";
import { readSecret } from "@/lib/secret";
import { 视图票, 签视图票 } from "@/lib/enterprise/view-as";
import { 收件串 } from "@/packs/finance/lib/board/receiver-key";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 主管: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };

const 表单 = (补: Record<string, unknown> = {}) => ({ expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套", ...补 });
const 申请 = (u: 人 = 销售, 补: Record<string, unknown> = {}) => 以(u, () => 货.需要发货(u, 项目id, 表单(补), T0));
const 申请好 = async (补: Record<string, unknown> = {}) => { const r = await 申请(销售, 补); if (!r.ok) throw new Error(r.error); return r.id; };
const 单 = (id: string) => 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } }));
const 项 = () => 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));
const 版 = async (id: string) => 内容版本(await 单(id));
const 备好 = async (id: string, u: 人 = 生产) => { const x = await 看全部(() => prisma.entShipment.findUnique({ where: { id } })); const version = x ? 内容版本(x) : ""; return 以(u, () => 货.货已备好(u, id, version, T0)); };
/** 默认带上页面看到的那一版、判不了时的确认（T-1056 修审：没付款阶段的单张同意要带确认） */
const 放行 = async (id: string, x: Record<string, unknown> = { verdict: "同意" }, u: 人 = 财务) => { const version = await 版(id); return 以(u, () => 货.放行发货(u, id, { version, confirmUnjudged: true, ...x }, T0)); };

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  主管 = await 造人("m1", "测试主管", "SALES", "manager");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
  await 开(true);
});

const 成 = (r: { ok: boolean; error?: string }) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); };
const 发 = async (id: string) => { 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号1" }, T0))); };
const 发一张 = async () => { const id = await 申请好(); await 发(id); return id; };
/** 动钱和节点的那几项：退回、补发前后都不该变 */
const 后 = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const 发于 = async (t: Date) => { const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号" + t.getTime() }, t))); return id; };
const 卡 = (u: 人 = 销售) => 以(u, () => 读发货卡(u as never, 项目id));

/** 现取：在没改的源码上跑时，每格红在自己身上 */
const 财务撤 = async (id: string, 原因 = "钱没到齐", u: 人 = 财务) => 以(u, () => 货.财务撤回放行(u, id, 原因, 后(1)));
const 改 = (id: string, 补: Record<string, unknown>, u: 人 = 销售) => 以(u, () => 货.改发货申请(u, id, 表单(补), 后(1)));
const 放行好 = async () => { const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id)); return id; };
const 通知 = (前缀: string) => 看全部(() => prisma.entNotice.findMany({ where: { OR: [{ title: { contains: 前缀 } }] }, orderBy: { id: "asc" } }));
const 收人 = async (词: string) => (await 通知(词)).map((x) => x.userId).sort();
const 到账 = (确认于: Date) => 看全部(() => 系统写(() => prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, amount: 5000, currency: "CNY", confirmedAt: 确认于, confirmedById: 财务.id } })));
const 撤到账 = async (pid: string) => { const { 撤销回款确认 } = await import("@/packs/finance/lib/proof-db"); 成(await 以(管, () => 撤销回款确认({ ...管 }, pid, "记错了一笔到账", 后(2)))); };
const 撤账话 = "到账撤销了确认";

const 安排好 = async () => { const id = await 放行好(); 成(await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "编造单号2" }, 后(1)))); return id; };
describe("改地址补格", () => {
  it("已安排时改：状态、叫车安排都不动，发运一条", async () => {
    const id = await 安排好(); const 前 = await 单(id);
    成(await 改(id, { receiverName: "收货乙" }));
    expect(await 单(id)).toMatchObject({ status: "已安排", receiverName: "收货乙", verdict: 前.verdict, pickupAt: 前.pickupAt, arrangedById: 发运.id, trackingNo: "编造单号2" });
    expect(await 收人("的收货信息改了")).toEqual([发运.id]);
  });
  it("放行前改照旧：能改货，不发收货信息那条", async () => {
    const id = await 申请好(); 成(await 备好(id));
    成(await 改(id, { address: "编造新地址", content: "别的设备" }));
    expect(await 单(id)).toMatchObject({ address: "编造新地址", content: "别的设备", status: "待备货" });
    expect(await 通知("的收货信息改了")).toEqual([]);
  });
  it("已发货、已签收后改：拒", async () => {
    const id = await 发一张();
    for (const status of ["已发货", "已签收"]) {
      await 看全部(() => 系统写(() => prisma.entShipment.update({ where: { id }, data: { status } })));
      const 前 = await 单(id);
      expect((await 改(id, { address: "编造新地址" })).ok).toBe(false);
      expect(await 单(id)).toEqual(前);
    }
  });
  it("改方式、改期望时间：拒", async () => {
    const id = await 放行好(); const 前 = await 单(id);
    for (const 补 of [{ method: "自提" }, { expectedDay: 北京日(后(3)) }]) expect(await 改(id, 补)).toMatchObject({ error: expect.stringContaining("只能改收货地址") });
    expect(await 单(id)).toEqual(前);
  });
  it("改地址写之前货发出去了：改的那个提示已变动", async () => {
    const id = await 放行好();
    读完后.fn = (async () => { 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号3" }, 后(1)))); mocks.user = { ...销售 }; });
    const r = await 改(id, { address: "编造新地址" });
    expect(r.ok).toBe(false);
    expect(r).toMatchObject({ error: expect.stringMatching(/变|处理/) });
    expect(await 单(id)).toMatchObject({ status: "已发货", address: "编造地址" });
    expect(await 通知("的收货信息改了")).toEqual([]);
  });
});

describe("到账撤销提醒补格", () => {
  const 第二个管 = () => 造人("dir2", "测试管乙", "ADMIN", "director");
  const 撤 = async (pid: string, u: 人) => { const { 撤销回款确认 } = await import("@/packs/finance/lib/proof-db"); 成(await 以(u, () => 撤销回款确认({ ...u }, pid, "记错了一笔到账", 后(2)))); };
  it("货已发出后撤销：不发", async () => {
    const 款 = await 到账(后(-1)); await 发一张();
    await 撤到账(款.id);
    expect(await 通知(撤账话)).toEqual([]);
  });
  it("撤了再确认、再撤：能再收到一条", async () => {
    const 款 = await 到账(后(-2)); await 放行好();
    await 撤到账(款.id);
    await 看全部(() => 系统写(() => prisma.entProjectPayment.update({ where: { id: 款.id }, data: { confirmedAt: 后(-1), confirmedById: 财务.id } })));
    await 撤到账(款.id);
    expect((await 收人(撤账话)).filter((x) => x === 销售.id).length).toBe(2);
  });
  // 撤销回款确认只有系统管理员能点，所以让这位财务同时是系统管理员
  it("操作的财务自己不收", async () => {
    const 款 = await 到账(后(-1)); await 放行好();
    await 看全部(() => prisma.user.update({ where: { id: 财务.id }, data: { role: "ADMIN" } }));
    await 看全部(() => prisma.entMember.update({ where: { userId: 财务.id }, data: { bizRole: "director" } })); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 撤(款.id, { ...财务, role: "ADMIN" });
    expect(await 收人(撤账话)).toEqual([销售.id]);
  });
  // 现有退路：名单没人时系统管理员收的是「财务名单是空的」那条总的，不是按单那条
  it("财务名单没人能收：系统管理员收到现有那条告知", async () => {
    const 管乙 = await 第二个管();
    const 款 = await 到账(后(-1)); await 放行好();
    开票列表财务.delete(财务.id); await setSetting(可标已开票键, []); 刷(); await 载入能力开关();
    await 撤(款.id, 管乙);
    expect(await 收人(撤账话)).toEqual([销售.id]);
    const 告 = await 看全部(() => prisma.entNotice.findMany({ where: { link: "/settings" } }));
    expect(告.map((n) => n.userId)).toContain(管.id);
  });
});

const 改项目 = (data: Record<string, unknown>) => 看全部(() => 系统写(() => prisma.project.update({ where: { id: 项目id }, data })));

describe("财务撤回补格", () => {
  it("撤已安排：回已备好，叫车安排清掉", async () => {
    const id = await 安排好(); 成(await 财务撤(id));
    expect(await 单(id)).toMatchObject({ status: "已备好", arrangedById: null, pickupAt: null, trackingNo: null });
  });
  it("没写原因拒；撤过再点提示已处理", async () => {
    const id = await 放行好();
    expect(await 财务撤(id, "  ")).toMatchObject({ error: "写撤回原因" });
    成(await 财务撤(id));
    expect((await 财务撤(id)).ok).toBe(false);
    expect((await 通知("财务撤回了")).length).toBe(1);
  });
  it("财务就是负责人：自己不收那条", async () => {
    await 改项目({ ownerId: 财务.id });
    // 业务角色只读的人当不了负责人，这格里让他是销售角色（能办财务看的是名单）
    await 看全部(() => prisma.entMember.update({ where: { userId: 财务.id }, data: { bizRole: "sales" } })); 刷(); 忘掉企业版范围(); await 载入能力开关();
    const r = await 申请(财务); if (!r.ok) throw new Error(r.error); const id = r.id;
    成(await 备好(id)); 成(await 放行(id)); 成(await 财务撤(id));
    expect(await 通知("财务撤回了")).toEqual([]);
  });
  it("撤回写之前货刚发出：拒，提示已变动", async () => {
    const id = await 放行好();
    写前.fn = async () => { 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号4" }, 后(1)))); mocks.user = { ...财务 }; };
    const r = await 财务撤(id);
    expect(r).toMatchObject({ error: expect.stringMatching(/变|处理/) });
    expect((await 单(id)).status).toBe("已发货");
    expect(await 通知("财务撤回了")).toEqual([]);
  });
  it("销售、生产、发运点财务撤回：拒，钮不出", async () => {
    const id = await 放行好();
    for (const u of [销售, 生产, 发运]) {
      expect((await 财务撤(id, "钱没到齐", u)).ok).toBe(false);
      expect((await 卡(u))?.能.财务撤回 ?? false).toBe(false);
    }
    expect((await 单(id)).status).toBe("已放行");
  });
});

describe("其他补格", () => {
  it("换了负责人：新的能改、能收，原来的不能改", async () => {
    const 款 = await 到账(后(-1)); const id = await 放行好();
    await 改项目({ ownerId: 别的销售.id });
    expect((await 改(id, { address: "编造新地址" })).ok).toBe(false);
    成(await 改(id, { address: "编造新地址" }, 别的销售));
    await 撤到账(款.id);
    expect(await 收人(撤账话)).toEqual([财务.id, 别的销售.id].sort());
  });
  it("负责人停用：财务照样收到，停用的人不收", async () => {
    const 款 = await 到账(后(-1)); await 放行好();
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } });
    await 撤到账(款.id);
    const 收 = await 收人(撤账话);
    expect(收).toContain(财务.id);
    expect(收).not.toContain(销售.id);
  });
  it("项目进了公海：负责人改不了，财务撤回拒", async () => {
    const id = await 放行好(); const 前 = await 单(id);
    await 改项目({ pooledAt: T0 });
    expect((await 改(id, { address: "编造新地址" })).ok).toBe(false);
    expect(await 财务撤(id)).toMatchObject({ error: "公海里的项目不能改" });
    expect(await 单(id)).toEqual(前);
  });
  it("板块关着：拒，不发通知", async () => {
    const id = await 放行好(); const 前 = await 单(id);
    await 开(false);
    expect((await 改(id, { address: "编造新地址" })).ok).toBe(false);
    expect((await 财务撤(id)).ok).toBe(false);
    expect(await 单(id)).toEqual(前);
    expect([...(await 通知("的收货信息改了")), ...(await 通知("财务撤回了"))]).toEqual([]);
  });
  // 有发货单的项目两边都并不了，「合并后再撤回」走不到这一步
  it("项目合并：有发货单的项目并不了，单子和到账原地不动", async () => {
    await 到账(后(-1)); const id = await 放行好();
    const 数 = await 合并数钱(prisma, 项目id);
    for (const 角色 of ["留下", "并掉"] as const) expect(阶段和钱拦({ name: "编造项目甲", phase: "线索" }, 角色, 数).join()).toContain("有财务记录，不能合并");
    expect((await 单(id)).projectId).toBe(项目id);
  });
  it("发运、生产的通知和待办里没有金额", async () => {
    const id = await 放行好();
    成(await 改(id, { address: "编造新地址" })); 成(await 财务撤(id));
    const 文 = await 看全部(() => prisma.entNotice.findMany({ where: { userId: { in: [生产.id, 发运.id] } }, select: { title: true, body: true } }));
    expect(文.length).toBeGreaterThan(0);
    const org = await 读组织();
    const 待办 = [await 岗位发货单们("生产", 生产, org), await 岗位发货单们("发运", 发运, org)];
    expect(去编号([文, 待办])).not.toMatch(/10000|10,000|owed|amount|金额|[¥￥]/i);
  });
});

describe("审查必改和视图补格", () => {
  it("自提单没填地址，原样再存：不发、没日志", async () => {
    const 补 = { method: "自提", address: "" };
    const id = await 申请好(补); 成(await 备好(id)); 成(await 放行(id));
    const 日志数 = () => 看全部(() => prisma.auditLog.count());
    const 前 = await 日志数();
    成(await 改(id, 补));
    expect(await 通知("的收货信息改了")).toEqual([]);
    expect(await 日志数()).toBe(前);
  });
  it("撤、放行后重新确认、再撤：第二次也发", async () => {
    const 款 = await 到账(后(-1)); await 放行好();
    await 撤到账(款.id);
    // 通知建立时刻走数据库真钟，对齐到注入的时钟（放行 T0 之后）
    await 看全部(() => prisma.entNotice.updateMany({ where: { dedupeKey: { startsWith: "ship-unpaid:" } }, data: { createdAt: 后(2) } }));
    await 看全部(() => 系统写(() => prisma.entProjectPayment.update({ where: { id: 款.id }, data: { confirmedAt: 后(3), confirmedById: 财务.id } })));
    await 撤到账(款.id);
    expect(await 收人(撤账话)).toEqual([财务.id, 财务.id, 销售.id, 销售.id].sort());
  });
  it("打开页面后收货信息改了：拒一次，看过新的再点能发；旧页面不传照旧", async () => {
    const id = await 放行好(); const 旧 = 收件串(await 单(id));
    成(await 改(id, { address: "编造新地址" }));
    const 点 = (看过收件?: string) => 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号8", 看过收件 }, 后(2)));
    expect(await 点(旧)).toMatchObject({ ok: false, error: "收货信息刚改过，请看过新地址再点" });
    expect((await 单(id)).status).toBe("已放行");
    成(await 点(收件串(await 单(id))));
    const 二 = await 放行好(); 成(await 改(二, { address: "编造新地址" }));
    成(await 以(发运, () => 货.点已发货(发运, 二, { trackingNo: "编造单号9" }, 后(2))));
  });
  it("切换视图里撤回放行、改收货信息：拒，不写不通知", async () => {
    const id = await 放行好(); const 前单 = await 单(id);
    const 数 = () => 看全部(async () => [await prisma.entNotice.count(), await prisma.auditLog.count({ where: { NOT: { action: { startsWith: "view-as" } } } })]);
    const 前 = await 数();
    const 钥 = new TextEncoder().encode(readSecret());
    罐.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(管.id).setIssuedAt().setExpirationTime("1h").sign(钥));
    try {
      for (const [谁, 做] of [[财务, () => 财务撤(id)], [销售, () => 改(id, { address: "编造新地址" })]] as const) {
        罐.set(视图票, await 签视图票(管.id, 谁.id));
        const r = await 做().catch((e: Error) => ({ ok: false, error: e.message }));
        expect(r.ok).toBe(false);
      }
    } finally { 罐.clear(); }
    expect(await 单(id)).toEqual(前单);
    expect(await 数()).toEqual(前);
  });
});
