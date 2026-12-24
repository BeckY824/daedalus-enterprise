/** T-1025 删客户、删项目改申请（服务端）：走法、提交、撤回、同意、拒绝、作废、并发；开关关着时照旧。时钟由测试注入，名字都是编造的 */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ me: { id: "", name: "", role: "" } }));
const 视图 = vi.hoisted(() => ({ 中: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.me, getCurrentUser: async () => 登录.me }));
vi.mock("@/lib/enterprise/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图写拦: async () => { if (视图.中) throw new m.视图只读错误(); }, 视图中跳过: async () => 视图.中 };
});
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 现状放行新增, 能力表 } from "@/lib/capability";
import { 新功能默认关 } from "@/lib/capability-data";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能删除 } from "@/lib/enterprise/permissions";
import { 删除走法 } from "@/lib/enterprise/permissions-delete";
import { 客户进公海清负责人 } from "@/lib/enterprise/pool-link";
import { 恢复 } from "@/lib/enterprise/soft-delete";
import { deleteCustomers } from "@/app/(app)/customers/actions";
import { 删除项目 } from "@/app/(app)/projects/actions";
import { 申请删除, 同意删除, 拒绝删除, 撤回我的删除申请 } from "@/app/(app)/delete-requests/actions";
import { 作废失效申请, 待处理的删除申请, 我提交的删除申请, 对象的删除申请, 申请话, 提交删除申请 } from "@/lib/enterprise/delete-request";
import { 要走申请话 } from "@/lib/enterprise/delete-request-core";

type 人 = { id: string; name: string; role: string };
let 管: 人, 管2: 人, 销管: 人, 乙: 人, 丙: 人, 渠运: 人, 教练: 人, 只读: 人, 条线: 人;
const T0 = new Date(Date.UTC(2001, 5, 15, 2)); // 注入给函数的固定时钟
const 原因 = "重复建档了两次需要删掉多出来的一个";
async function 造人(email: string, name: string, role: string, bizRole: string, 另: { managerId?: string; bizLine?: string } = {}): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, ...另 } });
  return { id: u.id, name, role };
}
const 以 = <T,>(u: 人, fn: () => Promise<T>) => { 登录.me = u; return 以谁的身份(u.id, fn); };
let 序 = 0;
const 客户 = (主: 人) => raw.customer.create({ data: { name: `测试客户${++序}`, phone: "", salesOwnerId: 主.id } });
const 项目 = (customerId: string, 主: 人) => raw.project.create({ data: { name: `测试项目${++序}`, customerId, ownerId: 主.id, creatorId: 主.id } });
const 交 = async (u: 人, kind: "customer" | "project", ...ids: string[]) => {
  const r = await 以(u, () => 申请删除(kind, ids, 原因));
  if (!r.ok) throw new Error(r.error);
  return r.成的.map((x) => x.id);
};
const 行 = (id: string) => raw.entDeleteRequest.findUniqueOrThrow({ where: { id } });
const 客删了 = async (id: string) => !!(await raw.customer.findUniqueOrThrow({ where: { id } })).deletedAt;
const 项删了 = async (id: string) => !!(await raw.project.findUniqueOrThrow({ where: { id } })).deletedAt;
const 进公海 = (c: { id: string; salesOwnerId: string }, 操作人: string | null) => raw.$transaction(async (tx) => {
  await tx.customerPool.create({ data: { customerId: c.id, userId: 操作人, reason: "测试" } });
  await 客户进公海清负责人(tx, [c], 操作人);
});
const 通知们 = (人: 人) => raw.entNotice.findMany({ where: { userId: 人.id, kind: "删除申请" } });
const 开关 = async (开: boolean) => { await 写能力开关(能力表.删除申请, 开); await 载入能力开关(); 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb();
  视图.中 = false;
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("a1@x", "管理甲", "ADMIN", "director");
  管2 = await 造人("a2@x", "管理乙", "ADMIN", "director");
  销管 = await 造人("m@x", "销管某", "MANAGER", "sales_mgr", { managerId: 管.id });
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", { managerId: 销管.id });
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", { managerId: 销管.id });
  渠运 = await 造人("q@x", "渠运某", "SALES", "channel_ops");
  教练 = await 造人("j@x", "教练某", "SALES", "coach");
  只读 = await 造人("r@x", "只读某", "SALES", "admin");
  条线 = await 造人("t@x", "条线某", "MANAGER", "director", { bizLine: "外贸" });
  await 开关(true);
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });

describe("开关、走法、直接删", () => {
  it("开关三处登记、默认关；迁移可重复跑、只加，待处理唯一由库挡", async () => {
    expect(现状放行新增).toContain("delete-request");
    expect(新功能默认关).toContain("delete-request");
    const sql = readFileSync("migrations/20261224110000-ent-delete-request.sql", "utf8").replace(/^--.*$/gm, "");
    expect(sql).not.toMatch(/\bINSERT\b|\bUPDATE\b|\bDROP\b|\bALTER\b/i);
    for (let i = 0; i < 2; i++) for (const s of sql.split(";").map((x) => x.trim()).filter(Boolean)) await raw.$executeRawUnsafe(s);
    const d = { batchId: "b", kind: "customer", targetId: "c", targetName: "测试", customerId: "c", byUserId: "u", reason: "r" };
    await raw.entDeleteRequest.create({ data: { ...d, status: "已拒绝" } });
    await raw.entDeleteRequest.create({ data: d });
    await expect(raw.entDeleteRequest.create({ data: d })).rejects.toThrow();
  });
  it("开：销售、销管、渠运直接调删除被拒、对象还在；系统管理员没原因被拒，写了能删并记一行", async () => {
    for (const u of [乙, 销管, 渠运]) {
      const c = await 客户(u); await 项目(c.id, u); const p = await 项目(c.id, u);
      expect(await 以(u, () => deleteCustomers([c.id], 原因))).toEqual({ ok: false, error: 要走申请话 });
      expect(await 以(u, () => 删除项目(p.id, 原因))).toEqual({ ok: false, error: 要走申请话 });
      expect([await 客删了(c.id), await 项删了(p.id)]).toEqual([false, false]);
    }
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    expect(await 以(管, () => 删除项目(p.id))).toMatchObject({ ok: false });
    expect(await 以(管, () => deleteCustomers([c.id], "太短"))).toMatchObject({ ok: false });
    expect([await 客删了(c.id), await 项删了(p.id)]).toEqual([false, false]);
    expect(await 以(管, () => 删除项目(p.id, 原因))).toEqual({ ok: true });
    expect(await 以(管, () => deleteCustomers([c.id], 原因))).toMatchObject({ ok: true, deleted: 1 });
    expect((await raw.entDeleteRequest.findMany({ orderBy: { kind: "asc" } })).map((r) => [r.kind, r.status, r.reason, r.byUserId])).toEqual([["customer", "直接删除", 原因, 管.id], ["project", "直接删除", 原因, 管.id]]);
  });
  it("关：谁能删照旧直接删、不要原因、不记行；提交被拒；已有的申请照样能处理", async () => {
    const c0 = await 客户(乙); const [id] = await 交(乙, "customer", c0.id);
    await 开关(false);
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    expect(await 以(乙, () => 删除项目(p.id))).toEqual({ ok: true });
    expect(await 以(乙, () => deleteCustomers([c.id]))).toMatchObject({ ok: true, deleted: 1 });
    expect(await raw.entDeleteRequest.count()).toBe(1);
    expect(await 以(乙, () => 申请删除("customer", [c0.id], 原因))).toEqual({ ok: false, error: 申请话.没开 });
    expect(await 以(管, () => 同意删除([id]))).toMatchObject({ ok: true, 成的: [{ id }] });
    expect(await 客删了(c0.id)).toBe(true);
  });
  it("能删除 不受开关影响：借用它的合并、换客户、删沟通照旧；走法只在开着时变", async () => {
    const org = await 以(管, () => 权限组织());
    for (const 开 of [true, false]) {
      await 开关(开);
      expect([乙, 丙, 销管, 渠运, 教练, 只读, 条线, 管].map((u) => 能删除(u, org, 乙.id))).toEqual([true, false, false, false, false, false, false, true]);
      expect([乙, 丙, 管].map((u) => 删除走法(u, org, 乙.id))).toEqual([开 ? "申请" : "直接", "不能", "直接"]);
    }
  });
});

describe("提交", () => {
  it("记下申请人、原文、时刻，一批同号；通知所有系统管理员一批一条；对象还在", async () => {
    const a = await 客户(乙), b = await 客户(乙), 别 = await 客户(丙);
    const r = await 以(乙, async () => 提交删除申请(乙, await 权限组织(), "customer", [a.id, b.id, 别.id], 原因, T0));
    expect(r).toMatchObject({ ok: true, 成的: [{ targetId: a.id }, { targetId: b.id }], 没成的: [{ targetId: 别.id }] });
    const 们 = await raw.entDeleteRequest.findMany();
    expect(new Set(们.map((x) => x.batchId)).size).toBe(1);
    expect(们[0]).toMatchObject({ byUserId: 乙.id, reason: 原因, status: "待处理", createdAt: T0 });
    for (const u of [管, 管2]) expect(await 通知们(u)).toHaveLength(1);
    for (const u of [只读, 条线, 教练, 销管]) expect(await 通知们(u)).toHaveLength(0);
    expect(await 客删了(a.id)).toBe(false);
  });
  it("别人的、条线总管理、教练、只读、系统管理员、原因太短：都不收", async () => {
    const c = await 客户(乙);
    for (const u of [丙, 销管, 条线, 教练, 只读, 管]) expect(await 以(u, () => 申请删除("customer", [c.id], 原因)), u.name).toMatchObject({ ok: false });
    expect(await 以(乙, () => 申请删除("customer", [c.id], "不要了"))).toMatchObject({ ok: false });
    expect(await raw.entDeleteRequest.count()).toBe(0);
  });
  it("拦法：公海、交接中、验证中、同事在推、推荐来源、最后一个项目", async () => {
    const 不收 = async (kind: "customer" | "project", id: string, 含: string) => expect(await 以(乙, () => 申请删除(kind, [id], 原因))).toMatchObject({ ok: false, error: expect.stringContaining(含) });
    const 海 = await 客户(乙); await raw.customerPool.create({ data: { customerId: 海.id } });
    await 不收("customer", 海.id, "公海");
    const 同 = await 客户(乙); await 项目(同.id, 丙);
    await 不收("customer", 同.id, "先转走或让负责人删");
    const 荐 = await 客户(乙); await raw.customer.update({ where: { id: (await 客户(丙)).id }, data: { referrerId: 荐.id } });
    await 不收("customer", 荐.id, "推荐来源");
    const 验 = await 客户(乙); const 验p = await 项目(验.id, 乙); await raw.entLeadVerify.create({ data: { projectId: 验p.id, pending: "市场复核" } });
    await 不收("customer", 验.id, "验证");
    await 不收("project", 验p.id, "验证");
    const 单 = await 客户(乙); const 单p = await 项目(单.id, 乙);
    await 不收("project", 单p.id, "最后一个项目");
    const 接 = await 客户(乙); await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 乙.id, customerIds: JSON.stringify([接.id]), status: "待确认" } });
    await 不收("customer", 接.id, "交接中");
    expect(await raw.entDeleteRequest.count()).toBe(0);
  });
  it("并发交两次只有一行；客户待处理时名下项目不另收；撤回后能再交，别人撤不了", async () => {
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    const 两 = await Promise.all([以(乙, () => 申请删除("customer", [c.id], 原因)), 以(乙, () => 申请删除("customer", [c.id], 原因))]);
    expect(两.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(两.find((r) => !r.ok)).toEqual({ ok: false, error: 申请话.客户已申请 });
    expect(await 以(乙, () => 申请删除("project", [p.id], 原因))).toEqual({ ok: false, error: 申请话.项目随客户 });
    const { id } = await raw.entDeleteRequest.findFirstOrThrow();
    expect(await 以(丙, () => 撤回我的删除申请(id))).toMatchObject({ ok: false });
    expect(await 以(乙, () => 撤回我的删除申请(id))).toEqual({ ok: true });
    expect((await 行(id)).status).toBe("已撤回");
    await 交(乙, "customer", c.id);
  });
});

describe("作废", () => {
  it("系统收回公海的保留、仍能同意；本人退、上级代退的作废", async () => {
    const [系, 本, 代] = [await 客户(乙), await 客户(乙), await 客户(乙)];
    const [a, b, d] = await 交(乙, "customer", 系.id, 本.id, 代.id);
    await 进公海(系, null); await 进公海(本, 乙.id); await 进公海(代, 销管.id);
    expect(await 作废失效申请(T0)).toBe(2);
    expect((await 行(a)).status).toBe("待处理");
    for (const id of [b, d]) expect(await 行(id)).toMatchObject({ status: "已作废", note: "已经退回公海", decidedAt: T0 });
    expect(await 通知们(乙)).toHaveLength(1);
    expect(await 以(管, () => 同意删除([a]))).toMatchObject({ 成的: [{ id: a }], 没成的: [] });
    expect(await 客删了(系.id)).toBe(true);
  });
  it("转走、并掉、已删、申请人停用、改成只读都作废，理由分得清", async () => {
    const 们 = [await 客户(乙), await 客户(乙), await 客户(乙)]; const 停 = await 客户(丙), 改 = await 客户(渠运), 留 = await 客户(乙);
    const [转, 并, 删] = await 交(乙, "customer", ...们.map((c) => c.id));
    const [停id] = await 交(丙, "customer", 停.id), [改id] = await 交(渠运, "customer", 改.id);
    await raw.customer.update({ where: { id: 们[0].id }, data: { salesOwnerId: 丙.id } });
    await raw.customer.updateMany({ where: { id: { in: [们[1].id, 们[2].id] } }, data: { deletedAt: T0 } });
    await raw.entCustomerMerge.create({ data: { kind: "客户", fromId: 们[1].id, intoId: 留.id, byUserId: 乙.id, fromName: "测试", detail: "{}" } as never });
    await raw.user.update({ where: { id: 丙.id }, data: { active: false } });
    await raw.entMember.update({ where: { userId: 渠运.id }, data: { bizRole: "admin" } });
    忘掉企业版范围();
    expect(await 作废失效申请(T0)).toBe(5);
    expect(await Promise.all([转, 并, 删, 停id, 改id].map(async (x) => (await 行(x)).note))).toEqual(["已经换了负责人", `已并入「${留.name}」`, "已经删除了", "申请人已停用", "申请人现在的角色不能删除"]);
    expect(await 通知们(丙)).toHaveLength(0);
  });
  it("只读管理员打开处理页：不报错、清得动、不受范围影响；教练看不到；切换视角不写库但照样显示已失效", async () => {
    const a = await 客户(乙), b = await 客户(乙);
    const [x, y] = await 交(乙, "customer", a.id, b.id);
    await raw.customer.update({ where: { id: a.id }, data: { salesOwnerId: 丙.id } });
    视图.中 = true;
    expect((await 以(管, async () => 待处理的删除申请(管, await 权限组织(), T0)))!.map((r) => [r.id, r.已失效])).toEqual(expect.arrayContaining([[x, "已经换了负责人"], [y, null]]));
    expect((await 行(x)).status).toBe("待处理");
    视图.中 = false;
    expect((await 以(只读, async () => 待处理的删除申请(只读, await 权限组织(), T0)))!.map((r) => r.id)).toEqual([y]);
    expect((await 行(x)).status).toBe("已作废");
    for (const u of [教练, 乙, 销管, 条线]) expect(await 以(u, async () => 待处理的删除申请(u, await 权限组织(), T0)), u.name).toBeNull();
    expect((await 以(乙, () => 我提交的删除申请(乙))).map((r) => r.id).sort()).toEqual([x, y].sort());
    expect(await 以(丙, async () => 对象的删除申请(丙, await 权限组织(), "customer", b.id))).toBeNull();
    expect(await 以(乙, async () => 对象的删除申请(乙, await 权限组织(), "customer", b.id))).toMatchObject({ id: y, 能撤回: true, 能处理: false });
  });
  it("设了业务线的只读管理员只看得到本线的人提交的", async () => {
    await raw.entMember.update({ where: { userId: 乙.id }, data: { bizLine: "外贸" } });
    await raw.entMember.update({ where: { userId: 丙.id }, data: { bizLine: "内贸" } });
    await raw.entMember.update({ where: { userId: 只读.id }, data: { bizLine: "外贸" } });
    忘掉企业版范围();
    const [x] = await 交(乙, "customer", (await 客户(乙)).id); await 交(丙, "customer", (await 客户(丙)).id);
    expect((await 以(只读, async () => 待处理的删除申请(只读, await 权限组织(), T0)))!.map((r) => r.id)).toEqual([x]);
  });
  it("系统管理员直接删客户：客户和名下项目的待处理申请一起作废", async () => {
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    const [px] = await 交(乙, "project", p.id), [cx] = await 交(乙, "customer", c.id);
    expect(await 以(管, () => deleteCustomers([c.id], 原因))).toMatchObject({ ok: true });
    for (const id of [px, cx]) expect(await 行(id)).toMatchObject({ status: "已作废", note: "已被 管理甲 删除" });
  });
});

describe("同意和拒绝", () => {
  it("只有系统管理员能处理；切换视角里提交、同意、拒绝都拒，库不变", async () => {
    const c = await 客户(乙); const [id] = await 交(乙, "customer", c.id);
    for (const u of [乙, 销管, 条线, 教练, 只读]) {
      expect(await 以(u, () => 同意删除([id])), u.name).toMatchObject({ ok: false });
      expect(await 以(u, () => 拒绝删除([id], "不行")), u.name).toMatchObject({ ok: false });
    }
    视图.中 = true;
    expect(await 以(管, () => 同意删除([id]))).toMatchObject({ ok: false });
    expect(await 以(管, () => 拒绝删除([id], "不行"))).toMatchObject({ ok: false });
    expect(await 以(乙, () => 申请删除("customer", [(await 客户(乙)).id], 原因))).toMatchObject({ ok: false });
    expect((await 行(id)).status).toBe("待处理");
    expect(await raw.entDeleteRequest.count()).toBe(1);
  });
  it("提交后才有同事在推的项目 / 进了交接 / 占着待分配：管理员点同意也不删，申请还在、说清原因", async () => {
    const 同 = await 客户(乙), 接 = await 客户(乙), 待 = await 客户(乙); await 项目(待.id, 乙); const 待p = await 项目(待.id, 乙);
    const [a, b] = await 交(乙, "customer", 同.id, 接.id), [d] = await 交(乙, "project", 待p.id);
    const 同p = await 项目(同.id, 丙);
    await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 乙.id, customerIds: JSON.stringify([接.id]), status: "待确认" } });
    await raw.project.update({ where: { id: 待p.id }, data: { awaitAssignAt: T0 } });
    const r = await 以(管, () => 同意删除([a, b, d]));
    expect(r).toMatchObject({ ok: true, 成的: [], 没成的: [{ id: a, 原因: expect.stringContaining("先转走") }, { id: b, 原因: expect.stringContaining("交接中") }, { id: d, 原因: expect.stringContaining("等分配") }] });
    for (const id of [a, b, d]) expect(await 行(id)).toMatchObject({ status: "待处理", decidedById: null });
    expect([await 客删了(同.id), await 客删了(接.id), await 项删了(待p.id), await 项删了(同p.id)]).toEqual([false, false, false, false]);
    expect(await 通知们(乙)).toHaveLength(0);
  });
  it("两位管理员同时：同意＋同意、同意＋拒绝，都只有一个结果、一条通知、最多一条删除日志", async () => {
    for (const 二 of ["同意", "拒绝"]) {
      const c = await 客户(乙); const [id] = await 交(乙, "customer", c.id);
      await raw.entNotice.deleteMany(); await raw.auditLog.deleteMany();
      const org = await 以(管, () => 权限组织()); void org;
      登录.me = 管;
      const 甲做 = 以谁的身份(管.id, () => 同意删除([id]));
      const 乙做 = 以谁的身份(管2.id, () => (二 === "同意" ? 同意删除([id]) : 拒绝删除([id], "先留着")));
      const 们 = await Promise.all([甲做, 乙做]);
      expect(们.map((r) => (r.ok ? r.成的.length : -1)).sort()).toEqual([0, 1]);
      const 终 = (await 行(id)).status;
      expect(await 客删了(c.id)).toBe(终 === "已同意");
      expect(await 通知们(乙)).toHaveLength(1);
      expect(await raw.auditLog.count({ where: { action: "delete", entityId: c.id } })).toBe(终 === "已同意" ? 1 : 0);
    }
  });
  it("批量 3 条里 1 条已失效：其余照删，那条说明原因；恢复后客户和项目一起回来", async () => {
    const 们 = [await 客户(乙), await 客户(乙), await 客户(乙)]; const p = await 项目(们[0].id, 乙);
    const ids = await 交(乙, "customer", ...们.map((c) => c.id));
    await raw.customer.update({ where: { id: 们[1].id }, data: { salesOwnerId: 丙.id } });
    const r = await 以(管, () => 同意删除(ids));
    expect(r).toMatchObject({ ok: true, 成的: [{ id: ids[0] }, { id: ids[2] }], 没成的: [{ id: ids[1], 原因: expect.stringContaining("已经换了负责人") }] });
    expect(await Promise.all(们.map((c) => 客删了(c.id)))).toEqual([true, false, true]);
    expect(await 项删了(p.id)).toBe(true);
    await 以(管, () => 恢复(管 as never, "Customer", 们[0].id));
    expect([await 客删了(们[0].id), await 项删了(p.id)]).toEqual([false, false]);
  });
  it("拒绝要写理由；拒绝后对象还在、申请人收到理由、能再申请", async () => {
    const c = await 客户(乙); const [id] = await 交(乙, "customer", c.id);
    expect(await 以(管, () => 拒绝删除([id], " "))).toMatchObject({ ok: false });
    expect(await 以(管, () => 拒绝删除([id], "先留着"))).toMatchObject({ ok: true, 成的: [{ id }] });
    expect(await 行(id)).toMatchObject({ status: "已拒绝", note: "先留着", decidedById: 管.id });
    expect((await 通知们(乙))[0].body).toContain("先留着");
    expect(await 客删了(c.id)).toBe(false);
    await 交(乙, "customer", c.id);
  });
});
