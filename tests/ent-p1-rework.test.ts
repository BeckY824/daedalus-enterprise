/**
 * 1214A p1 返工（审出 3 必改 + 顺手 2 条）：
 *   1. 项目详情「领取」跟服务端同一把尺（能领公海）：渠道运营、市场管理读公海项目不给领取；渠道运营兼销售、销售照给
 *   2. 新线索页已分给销售的行：看的人能转让项目才收「分配」，转不了的（市场管理）带 能转让 缺席，界面留单条「改派」；提示末句按能不能转让分两种
 *   3. 保存时撞上公海客户：不能就地领的角色不再说「可去公海领取」，市场成员（能走自动分配）保持原话；共用 公海提示按能领 / 公海话按角色
 *   4. 单条 / 批量自动分配也带「原待分配」：别人刚分好 = 不覆盖、说清现在在谁名下；仍是待分配（负责人是建的人）用通用那句
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 市场成员key } from "@/lib/enterprise/market";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 读项目列表 } from "@/lib/project/list";
import { 分配线索, 自动分配线索, 批量自动分配 } from "@/app/(app)/leads/assign-actions";
import { 客户电话撞号 } from "@/lib/enterprise/customer-phone-db";
import { 撞号说法详 } from "@/lib/enterprise/dupe-say";
import { 查重提示 } from "@/lib/enterprise/contact-format";
import { 公海提示按能领, 公海话按角色 } from "@/lib/enterprise/pool-say";
import { 号键 } from "@/lib/phone";
import { 补内贸线 } from "./helpers/seed-line";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 老板: 人, 市管: 人, 渠运: 人, 渠运兼销售: 人, 销管: 人, 小王: 人, 小张: 人, 项目运营: 人;
let 序 = 0;

const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: bizRole.includes("mgr") ? "MANAGER" : "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

async function 线索项目(ownerId: string, 建的人: string, 另: { 待分配?: boolean; 公海?: boolean } = {}) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 建的人 } })).id;
  const p = (await prisma.project.create({
    data: {
      name: `项目${序}`, customerId: c, ownerId: 另.公海 ? "" : ownerId, creatorId: 建的人, phase: "线索",
      ...(另.待分配 ? { awaitAssignAt: new Date(0) } : {}), ...(另.公海 ? { pooledAt: new Date(0) } : {}),
    },
  })).id;
  return { c, p };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  老板 = await 造人("boss", "director");
  市管 = await 造人("mkt", "marketing_mgr");
  渠运 = await 造人("chan", "channel_ops");
  渠运兼销售 = await 造人("chans", "channel_ops,sales");
  项目运营 = await 造人("pops", "project_ops");
  销管 = await 造人("smgr", "sales_mgr");
  小王 = await 造人("s1", "sales", 销管.id);
  小张 = await 造人("s2", "sales", 销管.id);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(市场成员key, [市管.id]);
  忘掉企业版范围();
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("1 项目详情领取跟服务端同一把尺（能领公海）", () => {
  const 读 = async (u: 人, id: string) => {
    const r = await 以(u, () => 读项目详情(mocks.user as never, id));
    if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
    return r.props.p;
  };
  it("销售、渠道运营兼销售：摆领取；渠道运营、市场管理：不摆（领取不给也空，页上说请找销售或销售管理）", async () => {
    const { p } = await 线索项目("", 老板.id, { 公海: true });
    expect((await 读(小王, p)).能领取).toBe(true);
    expect((await 读(渠运兼销售, p)).能领取).toBe(true);
    for (const u of [渠运, 市管]) {
      const 看 = await 读(u, p);
      expect(看.能领取).toBe(false);
      expect(看.领取不给).toBeNull();
    }
  });
});

describe("2 新线索页已分给销售的行：能转让才收按钮", () => {
  const 行们 = async (u: 人) => (await 以(u, () => 读项目列表(mocks.user as never, { pageSize: "100" }, "线索"))).行;
  it("市场管理（不是直属上级）：已分给销售标在、能转让缺席（界面留「改派」）；直属上级销售管理：标在、能转让 = true（界面收按钮）", async () => {
    const { p } = await 线索项目(小王.id, 市管.id);
    const 市场看 = (await 行们(市管)).find((r) => r.id === p);
    expect(市场看).toMatchObject({ 已分给销售: true });
    expect(市场看?.能转让).toBeUndefined();
    const 上级看 = (await 行们(销管)).find((r) => r.id === p);
    expect(上级看).toMatchObject({ 已分给销售: true, 能转让: true });
  });
  it("没分给销售的行（待分配）：两个标都没有", async () => {
    const { p } = await 线索项目(市管.id, 市管.id, { 待分配: true });
    const 行 = (await 行们(市管)).find((r) => r.id === p);
    expect(行?.已分给销售).toBeUndefined();
    expect(行?.能转让).toBeUndefined();
  });
  it("提示末句按能不能转让分两种：能转让的说去项目详情转让；转不了的说点「改派」", async () => {
    const { p } = await 线索项目(小张.id, 市管.id);
    const 市场 = await 以(市管, () => 分配线索({ projectId: p, toUserId: 小王.id, 原负责人: 小王.id }));
    expect(市场).toMatchObject({ ok: false, 已被分配: true });
    expect((市场 as { error: string }).error).toContain("刚被分给「s2」");
    expect((市场 as { error: string }).error).toContain("「改派」");
    expect((市场 as { error: string }).error).not.toContain("项目详情里转让");
    const 上级 = await 以(销管, () => 分配线索({ projectId: p, toUserId: 小王.id, 原负责人: 小王.id }));
    expect((上级 as { error: string }).error).toContain("项目详情里转让");
    expect((上级 as { error: string }).error).not.toContain("「改派」");
  });
});

describe("3 保存时撞公海客户：按能不能领换说法", () => {
  const 造公海号 = async () => {
    const c = await prisma.customer.create({ data: { name: "公海客户", phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 老板.id } });
    await prisma.contact.create({ data: { customerId: c.id, name: "", phone: "13900000101", isPrimary: true } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    return c;
  };
  const 撞 = async (u: 人) => 客户电话撞号(prisma, undefined, { 值: "13900000101", 键: 号键("13900000101") ?? "13900000101" }, u.id, null);
  it("共用函数：不能领换说法，能领 / 不是这一句的原样", () => {
    expect(公海提示按能领(查重提示.公海待捞, false)).toBe(查重提示.公海待捞找人);
    expect(公海提示按能领(查重提示.公海待捞, true)).toBe(查重提示.公海待捞);
    expect(公海提示按能领(查重提示.已标无效, false)).toBe(查重提示.已标无效);
  });
  it("按角色（拿不到号）：销售、渠道运营兼销售原话；渠道运营、市场管理、项目运营都换说法（只按能领公海判）", async () => {
    for (const u of [小王, 渠运兼销售]) expect(await 公海话按角色(查重提示.公海待捞, u)).toBe(查重提示.公海待捞);
    for (const u of [渠运, 市管, 项目运营]) expect(await 公海话按角色(查重提示.公海待捞, u)).toBe(查重提示.公海待捞找人);
  });
  it("按角色（拿得到号）：渠道运营、市场管理按号判查重可领，号还撞在公海里原话、撞不到了换说法；项目运营始终换说法", async () => {
    await 造公海号();
    const 号 = { 类型: "手机号", 值: "13900000101" };
    for (const u of [渠运, 市管]) expect(await 公海话按角色(查重提示.公海待捞, u, 号)).toBe(查重提示.公海待捞);
    for (const u of [渠运, 市管]) expect(await 公海话按角色(查重提示.公海待捞, u, { 类型: "手机号", 值: "13900000999" })).toBe(查重提示.公海待捞找人);
    expect(await 公海话按角色(查重提示.公海待捞, 项目运营, 号)).toBe(查重提示.公海待捞找人);
  });
  it("保存撞号（客户电话撞号）：项目运营说找销售或销售管理，销售、渠道运营、市场管理（号撞在公海）保持原话", async () => {
    await 造公海号();
    expect(await 撞(项目运营)).toContain("请找销售或销售管理领取");
    expect(await 撞(项目运营)).not.toContain("可去公海领取");
    for (const u of [小王, 渠运, 市管]) expect(await 撞(u)).toContain("可去公海领取");
  });
  it("撞号说法详（客户页 / 向导保存）：同上", async () => {
    const c = await 造公海号();
    const dup = { id: c.id, name: c.name, shortName: null, customerNo: null, salesOwnerId: c.salesOwnerId, channelOwnerId: null, pool: { customerId: c.id }, salesOwner: { name: "boss" } };
    expect((await 撞号说法详("手机号 13900000101", dup as never, null, "客户", 项目运营.id)).话).toContain("请找销售或销售管理领取");
    expect((await 撞号说法详("手机号 13900000101", dup as never, null, "客户", 小王.id)).话).toContain("可去公海领取");
    // 拿不到号（没带键）：渠道运营、市场管理只按能领公海判，换说法；带上号按查重可领判，原话
    for (const u of [渠运, 市管]) expect((await 撞号说法详("手机号 13900000101", dup as never, null, "客户", u.id)).话).toContain("请找销售或销售管理领取");
    for (const u of [渠运, 市管]) expect((await 撞号说法详("手机号 13900000101", dup as never, null, "客户", u.id, { 类型: "手机号", 值: "13900000101" })).话).toContain("可去公海领取");
  });
});

describe("4 自动分配带原待分配", () => {
  it("单条：界面看到待分配、现在已被别人分好（负责人没变也算）：不覆盖、说清现在在谁名下；原负责人对不上也说在谁名下", async () => {
    const { p } = await 线索项目(小王.id, 市管.id); // 已不是待分配，现负责人 小王
    const r = await 以(销管, () => 自动分配线索(p, { 项目: true, 原负责人: 市管.id, 原待分配: true }));
    expect(r).toMatchObject({ ok: false, 已被分配: true });
    expect((r as { error: string }).error).toContain("刚被分给「s1」");
    expect((await 项目归(p))).toBe(小王.id);
    const 同 = await 以(销管, () => 自动分配线索(p, { 项目: true, 原负责人: 小王.id, 原待分配: true }));
    expect((同 as { error: string }).error).toContain("刚被分给「s1」");
  });
  it("批量：同一条规矩逐条判", async () => {
    const { p } = await 线索项目(小王.id, 市管.id);
    const r = await 以(销管, () => 批量自动分配([p], { 项目: true, 原负责人们: { [p]: 小王.id }, 原待分配们: { [p]: true } }));
    expect(r.ok).toBe(true);
    const 行 = (r as { 结果: { error?: string }[] }).结果[0];
    expect(行.error).toContain("刚被分给「s1」");
  });
  it("仍是待分配、负责人就是建的人：用通用那句，不说「刚被分给」建的人", async () => {
    const { p } = await 线索项目(市管.id, 市管.id, { 待分配: true });
    const r = await 以(销管, () => 分配线索({ projectId: p, toUserId: 小王.id, 原负责人: 小张.id, 原待分配: true }));
    expect(r).toMatchObject({ ok: false, 已被分配: true });
    expect((r as { error: string }).error).toContain("刚才有人先分走了");
    expect((r as { error: string }).error).not.toContain("刚被分给");
  });
  it("没带原待分配（老界面）：照旧不判待分配，能分", async () => {
    const { p } = await 线索项目(市管.id, 市管.id, { 待分配: true });
    expect(await 以(销管, () => 分配线索({ projectId: p, toUserId: 小王.id, 原负责人: 市管.id, 原待分配: true }))).toEqual({ ok: true });
  });
});

const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
