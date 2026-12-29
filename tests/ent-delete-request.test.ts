/** T-1025 删客户、删项目改申请（服务端）：走法、提交、撤回、同意、拒绝、作废、并发；开关关着时照旧。时钟由测试注入，名字都是编造的 */
import { 种消息, 读了 } from "./helpers/notice-wiring";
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

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 冷却过完 } from "./helpers/cooldown-elapsed";
import { invalidateSettingsCache } from "@/lib/settings";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 现状放行新增, 能力表 } from "@/lib/capability";
import { 新功能默认关 } from "@/lib/capability-data";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能删除 } from "@/lib/enterprise/permissions";
import { 删除走法 } from "@/lib/enterprise/permissions-delete";
import { 客户进公海清负责人 } from "@/lib/enterprise/pool-link";
import { 恢复, 彻底删除, 清过期 } from "@/lib/enterprise/soft-delete";
import { 有低价记录话 } from "@/lib/enterprise/confirmed-payment-guard";
import { deleteCustomers, 客户删除预检 } from "@/app/(app)/customers/actions";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";
import { DELETE as 删附件接口 } from "@/app/api/attachments/[id]/route";
import { 合并客户, 合并项目 } from "@/app/(app)/customers/merge-actions";
import { deleteContact, deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 项目换客户 } from "@/lib/enterprise/project-move-customer";
import { 处理页列们 } from "@/lib/enterprise/delete-request-list";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
import { 删除项目 } from "@/app/(app)/projects/actions";
import { 申请删除, 同意删除, 拒绝删除, 撤回我的删除申请 } from "@/app/(app)/delete-requests/actions";
import { 这一家的工具 } from "@/lib/agent/run";
import { 作废失效申请, 待处理的删除申请, 我提交的删除申请, 对象的删除申请, 申请话, 提交删除申请, 拒绝删除申请, 申请预检 } from "@/lib/enterprise/delete-request";
import { 要走申请话 } from "@/lib/enterprise/delete-request-core";
import { 原负责人不能领回提示 } from "@/lib/enterprise/pool-rules";
import { 详情能删客户 } from "@/lib/enterprise/customer-delete-entry";
import { 读处理页, 读删除待办, 读可改类别 } from "@/app/(app)/delete-requests/load";
import { 读删除头, 带删除标 } from "@/app/(app)/delete-requests/setting";
import { 归原因, 设归类调度 } from "@/lib/enterprise/reason-class-run";
import { 指纹 } from "@/lib/enterprise/ai-judge";

type 人 = { id: string; name: string; role: string };
let 管: 人, 管2: 人, 销管: 人, 乙: 人, 丙: 人, 渠运: 人, 教练: 人, 只读: 人, 条线: 人;
const T0 = new Date(992_570_400_000); // 注入给函数的固定时钟
const 原因 = "重复建档了两次需要删掉多出来的一个";
async function 造人(email: string, name: string, role: string, bizRole: string, 另: { managerId?: string; line?: string } = {}): Promise<人> {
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
  条线 = await 造人("t@x", "条线某", "MANAGER", "director", { line: "外贸" });
  await 开关(true);
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });

it("同意删客户：一起进回收站的同事项目，告诉项目负责人；申请人不再多收一条（T-1604）", async () => {
  const c = await 客户(乙);
  const p = await 项目(c.id, 丙);
  await raw.project.update({ where: { id: p.id }, data: { result: "丢单" } });
  const [号] = await 交(乙, "customer", c.id);
  await 以(管, () => 同意删除([号]));
  expect(await 客删了(c.id)).toBe(true);
  const 回收 = (人: 人) => raw.entNotice.findMany({ where: { userId: 人.id, kind: "回收" } });
  expect((await 回收(丙)).map((n) => n.title)).toEqual([`管理甲 删除了你负责的项目「${p.name}」`]);
  expect(await 回收(乙)).toEqual([]);
  expect(await 通知们(乙)).toHaveLength(1);
});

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
    // 消息联动：整批处理完才标本批那条
    const 键 = [`delete-request:${(await raw.entDeleteRequest.findUniqueOrThrow({ where: { id } })).batchId}`, "delete-request:别的批"];
    await raw.entDeleteRequest.create({ data: { ...(await raw.entDeleteRequest.findUniqueOrThrow({ where: { id } })), id: "别的批行", batchId: "别的批", targetId: "别的对象" } });
    await 种消息(管.id, ...键);
    expect(await 以(管, () => 同意删除([id]))).toMatchObject({ ok: true, 成的: [{ id }] });
    expect(await 客删了(c0.id)).toBe(true);
    expect(await 读了(...键)).toEqual([true, false]);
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
    const 荐 = await 客户(乙); await raw.customer.update({ where: { id: (await 客户(丙)).id }, data: { referrerCustomerId: 荐.id } });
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
    const 系p = await 项目(系.id, 乙); // 客户收回后负责人一格是占位账号，申请人自己的项目不能算成「同事在推」
    const [a, b, d] = await 交(乙, "customer", 系.id, 本.id, 代.id);
    await 进公海(系, null); await 进公海(本, 乙.id); await 进公海(代, 销管.id);
    expect(await 作废失效申请(T0)).toBe(2);
    expect((await 行(a)).status).toBe("待处理");
    for (const id of [b, d]) expect(await 行(id)).toMatchObject({ status: "已作废", note: "已经退回公海", decidedAt: T0 });
    expect(await 通知们(乙)).toHaveLength(1);
    expect(await 以(管, () => 同意删除([a]))).toMatchObject({ 成的: [{ id: a }], 没成的: [] });
    expect([await 客删了(系.id), await 项删了(系p.id)]).toEqual([true, true]);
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
    await raw.entMember.update({ where: { userId: 乙.id }, data: { line: "外贸" } });
    await raw.entMember.update({ where: { userId: 丙.id }, data: { line: "内贸" } });
    await raw.entMember.update({ where: { userId: 只读.id }, data: { line: "外贸" } });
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
    const 另 = await 客户(乙);
    expect(await 以(乙, () => 申请删除("customer", [另.id], 原因))).toMatchObject({ ok: false });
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

describe("处理页的列、预检、X³ 删客户卡", () => {
  const 列表 = (u: 人) => 以(u, async () => (await 待处理的删除申请(u, await 权限组织(), T0))!);
  const 问题 = `把测试客户删了，${原因}`;
  const 出卡 = async (u: 人, c: { id: string }, reason: string, 话 = 问题) => {
    const ctx = { userId: u.id, userName: u.name, 问题: 话, b: await getBusiness(), recordOffset: 0, proposals: [] as unknown[] };
    const r = await 以(u, () => TOOL_MAP.get("propose_customer_delete")!.run({ id: c.id, reason }, ctx as never));
    return { r, 卡: ctx.proposals[0] as never };
  };
  const 确认 = async (u: 人, 卡: never) => { const b = await getBusiness(); return 以(u, () => 做项目卡(卡, u, b)); };
  it("列表带回款、合同、名下项目数、公海；并入过客户的标出来，A 的申请不作废", async () => {
    const a = await 客户(乙), 海 = await 客户(乙), 旧并 = await 客户(乙);
    const p = await 项目(a.id, 乙), q = await 项目(a.id, 乙);
    await raw.project.update({ where: { id: p.id }, data: { contractAmount: 300, contractCurrency: "USD" } });
    await raw.entProjectPayment.createMany({ data: [{ projectId: p.id, paidAt: T0, currency: "USD", amount: 100 }, { projectId: q.id, paidAt: T0, currency: "USD", amount: 50 }] });
    const 并单 = { kind: "客户", byUserId: 乙.id, fromName: "测试", detail: "{}" };
    await raw.entCustomerMerge.create({ data: { ...并单, fromId: "早并的", intoId: 旧并.id, at: T0 } });
    const [ia, ih, io] = await 交(乙, "customer", a.id, 海.id, 旧并.id), [ip] = await 交(乙, "project", q.id).catch(() => [""]);
    await 进公海(海, null);
    const b = await 客户(乙);
    expect(await 以(乙, () => 合并客户(a.id, b.id, { 已核对: true }))).toMatchObject({ ok: true });
    expect(await 客删了(b.id)).toBe(true);
    for (const u of [管, 只读]) {
      const 表 = new Map((await 列表(u)).map((r) => [r.id, r]));
      expect(表.get(ia), u.name).toMatchObject({ 已失效: null, 名下项目数: 2, 公海: false, 并入过客户: true, 类别: null, 金额: { 回款: [{ 币种: "USD", 合计: 150 }], 合同: [{ 币种: "USD", 合计: 300 }] } });
      expect(表.get(ih), u.name).toMatchObject({ 已失效: null, 公海: true, 并入过客户: false });
      expect(表.get(io), u.name).toMatchObject({ 并入过客户: false });
    }
    expect(ip).toBe(""); // 客户已申请，名下项目不另收
  });
  it("看不到其中一个项目金额的人：金额整格不给", async () => {
    const c = await 客户(乙); await 项目(c.id, 乙); const [id] = await 交(乙, "customer", c.id);
    const org = await 以(管, () => 权限组织()); const r = await 行(id);
    expect((await 处理页列们(丙, org, [r])).get(id)).toMatchObject({ 金额: null, 名下项目数: 1 });
    expect((await 处理页列们(管, org, [r])).get(id)!.金额).toEqual({ 回款: [], 合同: [] });
  });
  it("预检：公海、验证中、已申请过先拦；系统管理员和开关关着不多拦", async () => {
    const 验 = await 客户(乙), 申 = await 客户(乙), 好 = await 客户(乙); const vp = await 项目(验.id, 乙);
    await raw.entLeadVerify.create({ data: { projectId: vp.id, pending: "市场复核" } });
    await 交(乙, "customer", 申.id);
    const 海 = await 客户(乙); await raw.customerPool.create({ data: { customerId: 海.id } }); // 进公海不清负责人的设置下，负责人还是他
    expect(await 以(乙, () => 客户删除预检([海.id]))).toEqual({ ok: false, error: 申请话.公海里 });
    expect(await 以(乙, () => 客户删除预检([验.id]))).toEqual({ ok: false, error: 申请话.验证中 });
    expect(await 以(乙, () => 客户删除预检([申.id]))).toEqual({ ok: false, error: 申请话.客户已申请 });
    expect(await 以(乙, () => 客户删除预检([好.id, 申.id]))).toEqual({ ok: true }); // 批量里在途的跳过，别的照交
    expect(await 以(乙, () => 客户删除预检([好.id]))).toEqual({ ok: true });
    expect(await 以(管, () => 客户删除预检([验.id, 申.id]))).toEqual({ ok: true });
    await 开关(false);
    expect(await 以(乙, () => 客户删除预检([验.id, 申.id]))).toEqual({ ok: true });
  });
  it("X³ 开：原因必须是人的原话；销售确认变成申请、管理员带原因直接删；老卡请重新发起", async () => {
    const c = await 客户(乙), d = await 客户(乙);
    expect((await 出卡(乙, c, "这位客户长期没有跟进价值不大建议删除")).卡).toBeUndefined();
    const { 卡 } = await 出卡(乙, c, 原因);
    expect(卡).toMatchObject({ kind: "customer_delete", 原因 });
    expect(await 确认(乙, 卡)).toMatchObject({ ok: true, message: expect.stringContaining("等系统管理员同意") });
    expect(await 客删了(c.id)).toBe(false);
    expect(await raw.entDeleteRequest.findFirstOrThrow()).toMatchObject({ targetId: c.id, reason: 原因, status: "待处理" });
    const 管卡 = (await 出卡(管, d, 原因)).卡;
    expect(await 确认(管, { ...(管卡 as object), 原因: undefined } as never)).toMatchObject({ ok: false, error: expect.stringContaining("重新说一遍") });
    expect(await 确认(管, 管卡)).toMatchObject({ ok: true });
    expect(await 客删了(d.id)).toBe(true);
  });
  it("X³ 话术分开关：开着时申请人的卡带「走申请」、工具说明说提交申请；系统管理员直接删的不带；关着一字不变", async () => {
    const 说明 = () => 这一家的工具({ projectMode: true }, true).TOOL_MAP.get("propose_customer_delete")!.description;
    const c = await 客户(乙), d = await 客户(乙);
    expect(说明()).toContain("提交申请，系统管理员同意后才删；处理前可撤回");
    expect((await 出卡(乙, c, 原因)).卡).toMatchObject({ 走申请: true });
    expect((await 出卡(管, d, 原因)).卡).not.toHaveProperty("走申请");
    await 开关(false);
    expect(说明()).toBe("建议删除一位客户（进回收站，联系人、项目、沟通记录一起进，30 天内能在回收站恢复）。只在人明确要删时用。只出建议卡，人确认后才删。");
    expect((await 出卡(乙, c, "没价值", "")).卡).not.toHaveProperty("走申请");
  });
  it("X³ 关：AI 写的理由照旧能出卡、卡上不带原因，确认就删", async () => {
    await 开关(false);
    const c = await 客户(乙); const { 卡 } = await 出卡(乙, c, "没价值", "");
    expect(卡).not.toHaveProperty("原因");
    expect(await 确认(乙, 卡)).toEqual({ ok: true, message: `已删除客户「${c.name}」（进了回收站，30 天内能恢复）` });
    expect(await 客删了(c.id)).toBe(true);
  });
});

describe("在途变化和不改的几种删除（实跑）", () => {
  it("项目被并：作废；项目换客户：保留，同意时按新客户重查最后一个项目", async () => {
    const c = await 客户(乙), 新 = await 客户(乙); const [留, 并, 换] = [await 项目(c.id, 乙), await 项目(c.id, 乙), await 项目(c.id, 乙)];
    const [i并, i换] = await 交(乙, "project", 并.id, 换.id);
    expect(await 以(乙, () => 合并项目(留.id, 并.id, true))).toMatchObject({ ok: true });
    expect(await 以(乙, () => 项目换客户(prisma, 换.id, 新.id, 乙, T0))).toMatchObject({ ok: true });
    expect(await 作废失效申请(T0)).toBe(1);
    expect(await 行(i并)).toMatchObject({ status: "已作废", note: `已并入「${留.name}」` });
    expect(await 以(管, () => 同意删除([i换]))).toMatchObject({ 成的: [], 没成的: [{ 原因: expect.stringContaining("最后一个项目") }] });
    expect((await 行(i换)).status).toBe("待处理");
    await 项目(新.id, 乙);
    expect(await 以(管, () => 同意删除([i换]))).toMatchObject({ 成的: [{ id: i换 }] });
  });
  it("系统收回后走真领取：本人领不回、申请保留；同事领走就作废；系统管理员冷却内分不回本人、冷却过了分回去的保留", async () => {
    await raw.entMember.update({ where: { userId: 乙.id }, data: { line: "内贸" } }); 忘掉企业版范围(); // 分配要求接手人和客户同一条业务线
    const [自, 同事, 分回] = [await 客户(乙), await 客户(乙), await 客户(乙)];
    const [i自, i同事, i分回] = await 交(乙, "customer", 自.id, 同事.id, 分回.id);
    for (const c of [自, 同事, 分回]) await 进公海(c, null);
    expect(await 以(乙, () => 领取([自.id]))).toEqual({ ok: false, error: 原负责人不能领回提示 });
    expect(await 以(丙, () => 领取([同事.id]))).toMatchObject({ ok: true });
    expect(await 以(管, () => 分配公海([分回.id], 乙.id))).toMatchObject({ ok: false, error: expect.stringContaining("天内不能回到") }); // 上级分配也受公海转回冷却管
    await 冷却过完(raw);
    const 分 = await 以(管, () => 分配公海([分回.id], 乙.id));
    expect(分.ok ? "" : 分.error).toBe("");
    const 主 = async (id: string) => { const c = await raw.customer.findUniqueOrThrow({ where: { id }, include: { pool: true } }); return [c.salesOwnerId, !!c.pool]; };
    expect([await 主(同事.id), await 主(分回.id)]).toEqual([[丙.id, false], [乙.id, false]]);
    expect(await 作废失效申请(T0)).toBe(1);
    expect(await 行(i同事)).toMatchObject({ status: "已作废", note: "已经换了负责人" });
    for (const id of [i自, i分回]) expect((await 行(id)).status).toBe("待处理");
  });
  it.each([true, false])("删附件不走申请（开关开 = %s）：负责人本人直接删掉，不记申请；别的销售删不了", async (开) => {
    await 开关(开);
    const c = await 客户(乙); const 联 = await raw.contact.create({ data: { name: "测试联系人", customerId: c.id } });
    const a = await raw.attachment.create({ data: { contactId: 联.id, userId: 乙.id, name: "测试.pdf", mime: "application/pdf", size: 1, sha256: "ab12" } });
    const 删它 = (u: 人) => 以(u, () => 删附件接口(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: a.id }) }));
    expect((await 删它(丙)).ok).toBe(false);
    expect(await raw.attachment.count({ where: { id: a.id } })).toBe(1);
    expect((await 删它(乙)).status).toBe(200);
    expect([await raw.attachment.count({ where: { id: a.id } }), await raw.entDeleteRequest.count()]).toEqual([0, 0]);
  });
  it("合并客户、换客户、删沟通、删联系人：开关开着关着结果一样，都不走申请", async () => {
    const 跑 = async () => {
      const a = await 客户(乙), b = await 客户(乙), 新 = await 客户(乙); await 项目(a.id, 乙); const p = await 项目(a.id, 乙);
      const 人 = await raw.contact.create({ data: { name: "测试联系人", customerId: a.id } }); await raw.contact.create({ data: { name: "测试联系人二", customerId: a.id } });
      const f = await raw.followUp.create({ data: { customerId: a.id, ownerId: 乙.id, type: "PHONE", title: "测试沟通", content: "测试沟通", status: "已完成", occurredAt: T0 } });
      const 出 = [
        await 以(管, () => deleteFollowUp(f.id, a.id)) /* 沟通只有管理能删，销售本人删不了 */, await 以(乙, () => deleteContact(人.id)),
        await 以(乙, () => 项目换客户(prisma, p.id, 新.id, 乙, T0)), await 以(乙, () => 合并客户(a.id, b.id, { 已核对: true })),
      ].map((r) => (r as { ok?: boolean } | undefined)?.ok ?? r);
      const 沟 = await raw.followUp.findUnique({ where: { id: f.id } }), 联 = await raw.contact.findUnique({ where: { id: 人.id } });
      return { 出, 沟没了: !沟 || !!沟.deletedAt, 联没了: !联 || !!联.deletedAt, 换了: (await raw.project.findUniqueOrThrow({ where: { id: p.id } })).customerId === 新.id, 并了: await 客删了(b.id), 申请: await raw.entDeleteRequest.count() };
    };
    const 开着 = await 跑(); await 开关(false); const 关着 = await 跑();
    expect(开着).toEqual(关着);
    expect(关着).toMatchObject({ 沟没了: true, 联没了: true, 换了: true, 并了: true, 申请: 0 });
  });
});

describe("审后修：自己提的不能处理、批量中途库出错", () => {
  // 用触发器造「某一条写库就出错」
  const 拦库 = (表: string, 列: string, 值: string, 事: string) => raw.$executeRawUnsafe(`CREATE TRIGGER zz_probe BEFORE ${事} ON "${表}" WHEN NEW."${列}" = '${值}' BEGIN SELECT RAISE(ABORT, 'probe boom'); END`);
  afterEach(async () => { await raw.$executeRawUnsafe("DROP TRIGGER IF EXISTS zz_probe"); });

  it("提交后升成系统管理员（兼销售）：同意、拒绝自己提的都不许（单条、批量），别人提的照常；撤回后直接删", async () => {
    const a = await 客户(乙), b = await 客户(丙);
    const [mine] = await 交(乙, "customer", a.id), [theirs] = await 交(丙, "customer", b.id);
    await raw.user.update({ where: { id: 乙.id }, data: { role: "ADMIN" } });
    await raw.entMember.update({ where: { userId: 乙.id }, data: { bizRole: "director,sales" } });
    忘掉企业版范围();
    const 升 = { ...乙, role: "ADMIN" };
    const 不许 = { id: mine, 原因: "不能处理自己提的，撤回后可直接删" };
    expect(await 以(升, () => 同意删除([mine]))).toMatchObject({ ok: true, 成的: [], 没成的: [不许] });
    expect(await 以(升, () => 拒绝删除([mine], "不删了"))).toMatchObject({ ok: true, 成的: [], 没成的: [不许] });
    expect([(await 行(mine)).status, await 客删了(a.id)]).toEqual(["待处理", false]);
    expect(await 以(升, async () => 对象的删除申请(升, await 权限组织(), "customer", a.id))).toMatchObject({ 能撤回: true, 能处理: false });
    expect(await 以(升, async () => 对象的删除申请(升, await 权限组织(), "customer", b.id))).toMatchObject({ 能处理: true });
    const 页 = (await 以(升, async () => 待处理的删除申请(升, await 权限组织(), T0)))!;
    expect(Object.fromEntries(页.map((x) => [x.id, x.自己提的]))).toEqual({ [mine]: true, [theirs]: false });
    expect(await 以(升, () => 同意删除([mine, theirs]))).toMatchObject({ ok: true, 成的: [{ id: theirs }], 没成的: [不许] });
    expect(await 以(升, () => 撤回我的删除申请(mine))).toEqual({ ok: true });
    expect(await 以(升, () => deleteCustomers([a.id], 原因))).toMatchObject({ ok: true, deleted: 1 });
  });
  it("批量同意中途库出错：其余照做，申请人收到通知，逐条说明", async () => {
    const a = await 客户(乙), b = await 客户(乙), c = await 客户(乙); const ids = await 交(乙, "customer", a.id, b.id, c.id);
    await 拦库("Customer", "id", b.id, "UPDATE");
    const r = await 以(管, () => 同意删除(ids));
    expect(r).toMatchObject({ ok: true, 成的: [{ id: ids[0] }, { id: ids[2] }], 没成的: [{ id: ids[1], 原因: expect.stringContaining("出错") }] });
    expect([await 客删了(a.id), await 客删了(b.id), await 客删了(c.id)]).toEqual([true, false, true]);
    expect((await 行(ids[1])).status).toBe("待处理");
    expect(await 通知们(乙)).toHaveLength(1);
  });
  it("批量拒绝中途库出错：其余照做，申请人收到通知", async () => {
    const a = await 客户(乙), b = await 客户(乙); const ids = await 交(乙, "customer", a.id, b.id);
    await 拦库("EntDeleteRequest", "id", ids[0], "UPDATE");
    expect(await 以(管, () => 拒绝删除(ids, "先留着"))).toMatchObject({ ok: true, 成的: [{ id: ids[1] }], 没成的: [{ id: ids[0], 原因: expect.stringContaining("出错") }] });
    expect(await 通知们(乙)).toHaveLength(1);
  });
  it("批量提交中途库出错：其余照交，有操作日志和管理员通知", async () => {
    const a = await 客户(乙), b = await 客户(乙), c = await 客户(乙);
    await 拦库("EntDeleteRequest", "targetId", b.id, "INSERT");
    const r = await 以(乙, () => 申请删除("customer", [a.id, b.id, c.id], 原因));
    expect(r).toMatchObject({ ok: true, 成的: [{ targetId: a.id }, { targetId: c.id }], 没成的: [{ targetId: b.id, 名: b.name, 原因: expect.stringContaining("出错") }] });
    expect(await raw.entDeleteRequest.count()).toBe(2);
    expect(await raw.auditLog.count({ where: { action: "delete-request" } })).toBe(1);
    expect(await 通知们(管)).toHaveLength(1);
  });
  it("连着出错停下：没轮到的每条带名字、写「还没处理」（提交、同意、拒绝）", async () => {
    const 们: Awaited<ReturnType<typeof 客户>>[] = [];
    for (let i = 0; i < 5; i++) 们.push(await 客户(乙));
    const 尾 = (号: string[]) => [3, 4].map((i) => ({ id: 号[i], 名: 们[i].name, 原因: expect.stringContaining("还没处理") }));
    await 拦库("EntDeleteRequest", "kind", "customer", "INSERT");
    const r = await 以(乙, () => 申请删除("customer", 们.map((c) => c.id), 原因));
    for (const i of [3, 4]) expect(r.ok ? "" : r.error).toContain(`「${们[i].name}」连着出错，这一条还没处理`);
    await raw.$executeRawUnsafe("DROP TRIGGER zz_probe");
    const ids = await 交(乙, "customer", ...们.map((c) => c.id));
    await 拦库("EntDeleteRequest", "status", "已拒绝", "UPDATE");
    expect(await 以(管, () => 拒绝删除(ids, "先留着"))).toMatchObject({ ok: true, 成的: [], 没成的: [{}, {}, {}, ...尾(ids)] });
    await raw.$executeRawUnsafe("DROP TRIGGER zz_probe");
    await 拦库("EntDeleteRequest", "status", "已同意", "UPDATE");
    expect(await 以(管, () => 同意删除(ids))).toMatchObject({ ok: true, 成的: [], 没成的: [{}, {}, {}, ...尾(ids)] });
  });
  it("拒绝也在写之前重读组织：点下去到写之间处理人被撤了管理员，不落库", async () => {
    const c = await 客户(乙); const [id] = await 交(乙, "customer", c.id);
    const 旧 = await 以(管, () => 权限组织());
    await raw.entMember.update({ where: { userId: 管.id }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    expect(await 以(管, () => 拒绝删除申请(管, 旧, [id], "先留着", T0))).toMatchObject({ ok: true, 成的: [], 没成的: [{ id, 原因: 申请话.不能处理 }] });
    expect((await 行(id)).status).toBe("待处理");
  });
});

describe("页面取数和详情删除入口（界面）", () => {
  it("详情页摆不摆删除：开关关着只给系统管理员；开着负责人也摆（申请）；切换视角都收", async () => {
    const 摆 = async (u: 人, 视?: boolean) => 详情能删客户(视 ? { ...u, 视图由: {} } : u, await 以(u, () => 权限组织()), { salesOwnerId: 乙.id, 在公海: false });
    expect([await 摆(管), await 摆(乙), await 摆(丙), await 摆(只读), await 摆(管, true), await 摆(乙, true)]).toEqual([true, true, false, false, false, false]);
    await 开关(false);
    expect([await 摆(管), await 摆(乙), await 摆(管, true)]).toEqual([true, false, false]);
  });
  it("处理页：系统管理员有键，只读管理员没有键，销售只看自己的；首页待办给看得到处理页的人；开关关着都没有", async () => {
    const c = await 客户(乙); const [id] = await 交(乙, "customer", c.id);
    const 页 = async (u: 人) => 以(u, async () => 读处理页(u, await 权限组织(), T0));
    const 办 = async (u: 人) => 以(u, async () => 读删除待办(u, await 权限组织(), T0));
    const 管页 = await 页(管);
    expect(管页).toMatchObject({ 能处理: true, 能撤: true, 待处理: [{ id, 申请人: "销售乙", 名: c.name }] });
    expect(typeof 管页!.待处理![0].提交时间).toBe("string");
    expect(await 页(只读)).toMatchObject({ 能处理: false, 待处理: [{ id }] });
    expect(await 页(乙)).toMatchObject({ 能处理: false, 待处理: null, 我的: [{ id, 能撤回: true }] });
    expect(await 页(教练)).toMatchObject({ 待处理: null, 我的: [] });
    expect((await 办(管)).map((x) => x.id)).toEqual([id]);
    expect(await 办(只读)).toMatchObject([{ id }]);
    for (const u of [乙, 教练]) expect(await 办(u)).toEqual([]);
    await 开关(false);
    expect(await 页(管)).toBeNull();
    expect(await 办(管)).toEqual([]);
  });
});

describe("详情页头读在途申请", () => {
  const 头 = async (u: 人, id: string) => 以(u, async () => 读删除头(u, await 权限组织(), "customer", id));
  it("本人能撤、申请中不再出「申请删除」；系统管理员看得到那行、照旧能直接删；撤回后没有", async () => {
    const c = await 客户(乙);
    expect(await 头(乙, c.id)).toMatchObject({ 在途删除: undefined, 不出删除: false });
    const [id] = await 交(乙, "customer", c.id);
    const 本人 = await 头(乙, c.id);
    expect(本人).toMatchObject({ 在途删除: { id }, 不出删除: true });
    expect(本人.在途删除?.撤回).toBeTypeOf("function");
    expect(await 头(管, c.id)).toMatchObject({ 在途删除: { id }, 不出删除: false });
    expect((await 头(管, c.id)).在途删除?.撤回).toBeUndefined();
    await 以(乙, () => 撤回我的删除申请(id));
    expect(await 头(乙, c.id)).toMatchObject({ 在途删除: undefined, 不出删除: false });
  });
  it("换了负责人、旧申请还挂着：新负责人看不到在途那行、入口和预检照常；点申请时旧的当场作废、原申请人收一条，两次同时点只成一条", async () => {
    const c = await 客户(乙); const [旧] = await 交(乙, "customer", c.id);
    await raw.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    expect(await 以(丙, async () => 读删除头(丙, await 权限组织(), "customer", c.id))).toMatchObject({ 在途删除: undefined, 不出删除: false });
    expect(await 以(丙, async () => 申请预检(丙, await 权限组织(), [c.id]))).toBeNull();
    const 两次 = await Promise.all([1, 2].map(() => 以(丙, () => 申请删除("customer", [c.id], 原因))));
    expect(两次.filter((r) => r.ok)).toHaveLength(1);
    expect(两次.find((r) => !r.ok)).toEqual({ ok: false, error: 申请话.客户已申请 });
    expect(await 行(旧)).toMatchObject({ status: "已作废", note: "负责人已换，自动作废" });
    expect(await raw.entDeleteRequest.findMany({ where: { status: "待处理" }, select: { byUserId: true } })).toEqual([{ byUserId: 丙.id }]);
    expect((await 通知们(乙)).map((n) => n.body)).toEqual([expect.stringContaining("负责人已换，自动作废")]);
  });
  it("项目同样：换了项目负责人、连客户一起换了，旧的项目申请、客户申请都不挡新负责人", async () => {
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    const [旧项] = await 交(乙, "project", p.id);
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 丙.id } });
    忘掉企业版范围();
    const [新项] = await 交(丙, "project", p.id);
    expect((await 行(旧项)).note).toBe("负责人已换，自动作废");
    await 以(丙, () => 撤回我的删除申请(新项));
    const c2 = await 客户(乙); await 项目(c2.id, 乙); const p2 = await 项目(c2.id, 乙);
    const [旧客] = await 交(乙, "customer", c2.id);
    await raw.project.update({ where: { id: p2.id }, data: { ownerId: 丙.id } });
    忘掉企业版范围();
    expect(await 以(丙, () => 申请删除("project", [p2.id], 原因))).toEqual({ ok: false, error: 申请话.项目随客户 });
    await raw.customer.update({ where: { id: c2.id }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    await 交(丙, "project", p2.id);
    expect((await 行(旧客)).note).toBe("负责人已换，自动作废");
  });
  it("开关关着：不给那行，已有的申请也不读", async () => {
    const c = await 客户(乙);
    await 交(乙, "customer", c.id);
    await 开关(false);
    expect(await 头(乙, c.id)).toEqual({ 删除设定: null, 在途删除: undefined, 不出删除: false });
  });
});

describe("T-1025 建议补", () => {
  it("批量里有在途的：只建其余的，在途那位标成已申请；全在途一条不建", async () => {
    const 申 = await 客户(乙), 好 = await 客户(乙), 申2 = await 客户(乙);
    await 交(乙, "customer", 申.id, 申2.id);
    expect(await 以(乙, () => 客户删除预检([申.id, 申2.id]))).toMatchObject({ ok: false, error: expect.stringContaining(申请话.客户已申请) });
    const r = await 以(乙, () => 申请删除("customer", [申.id, 好.id], 原因));
    expect(r).toMatchObject({ ok: true, 成的: [{ targetId: 好.id }], 没成的: [{ targetId: 申.id, 已申请: true }] });
    expect((await 以(乙, () => 申请删除("customer", [申.id, 申2.id], 原因))).ok).toBe(false);
    expect(await raw.entDeleteRequest.count()).toBe(3);
  });
  it("客户在途时名下项目的删除框先给提示；换了负责人的旧申请、系统管理员不拦", async () => {
    const c = await 客户(乙); await 项目(c.id, 乙); const p = await 项目(c.id, 乙);
    const 头 = (u: 人) => 以(u, async () => 读删除头(u, await 权限组织(), "project", p.id));
    expect((await 头(乙)).删除设定?.挡).toBeUndefined();
    await 交(乙, "customer", c.id);
    expect((await 头(乙)).删除设定?.挡).toBe("这位客户已申请删除，等系统管理员处理");
    expect((await 头(管)).删除设定?.挡).toBeUndefined();
    await raw.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 丙.id } });
    忘掉企业版范围();
    expect((await 头(丙)).删除设定?.挡).toBeUndefined();
  });
  it.each(["管理员先点", "新负责人先点"])("旧申请挂着时新负责人提交和系统管理员同意同时发生（%s）：只成一边，客户不删", async (序) => {
    const c = await 客户(乙); const [旧] = await 交(乙, "customer", c.id);
    await raw.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    const 批 = () => 以(管, () => 同意删除([旧]));
    const 提 = () => 以(丙, () => 申请删除("customer", [c.id], 原因));
    const 两 = 序 === "管理员先点" ? [批(), 提()] : [提(), 批()];
    const 全 = await Promise.all(两);
    const [批果, 提果] = (序 === "管理员先点" ? 全 : [...全].reverse()) as [Awaited<ReturnType<typeof 批>>, Awaited<ReturnType<typeof 提>>];
    expect(提果.ok).toBe(true);
    const 话 = 批果.ok ? 批果.没成的.map((x) => x.原因).join() : 批果.error;
    expect(批果.ok ? 批果.成的 : []).toEqual([]);
    expect([申请话.刚处理过, "这条申请已作废：已经换了负责人"]).toContain(话);
    expect(await 客删了(c.id)).toBe(false);
    expect((await 行(旧)).status).toBe("已作废");
    expect(await raw.entDeleteRequest.findMany({ where: { status: "待处理" }, select: { byUserId: true } })).toEqual([{ byUserId: 丙.id }]);
    expect(await 通知们(乙)).toHaveLength(1);
  });
});

describe("接上归类（T-1041）", () => {
  const 类行们 = () => raw.entReasonClass.findMany({ where: { source: "删除" }, orderBy: { at: "asc" } });
  const 页类别 = async () => (await 以(管, async () => 待处理的删除申请(管, await 权限组织(), T0)))!.map((x) => x.类别);
  let 请过: string[][] = [];
  beforeEach(async () => {
    请过 = [];
    设归类调度((ids) => { 请过.push([...ids]); });
    await 写能力开关(能力表.原因填写, true);
    await 载入能力开关();
  });
  afterEach(() => 设归类调度(null));

  it("提交：每条申请记一行待归，提交后请归一次；归上后处理页出类别，原因对不上的、没归上的是 null", async () => {
    const 交的 = await 交(乙, "customer", (await 客户(乙)).id, (await 客户(乙)).id);
    const 类 = await 类行们();
    expect(类.map((r) => r.sourceId).sort()).toEqual([...交的].sort());
    for (const r of 类) expect(r).toMatchObject({ status: "待归纳", hash: 指纹(原因), authorId: 乙.id });
    expect(请过).toEqual([类.map((r) => r.id)]);
    expect(await 页类别()).toEqual([null, null]);
    expect(await 归原因(null, { 现在: T0, 判官: async () => "重复了" })).toEqual({ 问了: 1, 归了: 2 });
    expect(await 页类别()).toEqual(["重复了", "重复了"]);
    await raw.entReasonClass.update({ where: { source_sourceId: { source: "删除", sourceId: 交的[0] } }, data: { hash: "旧的" } });
    expect((await 页类别()).sort()).toEqual([null, "重复了"].sort());
  });
  it("系统管理员直接删客户、删项目：同样记一行、提交后请归；归类出错不挡删除", async () => {
    设归类调度((ids) => { 请过.push([...ids]); throw new Error("归类坏了"); });
    const c = await 客户(乙), c2 = await 客户(乙), p = await 项目(c2.id, 乙);
    await 项目(c2.id, 乙); // 最后一个项目不能单删
    expect(await 以(管, () => deleteCustomers([c.id], 原因))).toMatchObject({ ok: true });
    expect(await 以(管, () => 删除项目(p.id, 原因))).toMatchObject({ ok: true });
    const 直 = await raw.entDeleteRequest.findMany({ where: { status: "直接删除" }, orderBy: { kind: "asc" } });
    const 类 = await 类行们();
    expect(类.map((r) => r.sourceId).sort()).toEqual(直.map((r) => r.id).sort());
    expect(请过.flat().sort()).toEqual(类.map((r) => r.id).sort());
    expect([await 客删了(c.id), await 项删了(p.id)]).toEqual([true, true]);
    // AI 没开：一次不算，删除已经生效
    expect(await 归原因(null, { 现在: T0 })).toMatchObject({ 问了: 0, 停因: "AI没开" });
  });
  it("删除申请开关关着的直接删不记行", async () => {
    await 开关(false);
    expect(await 以(管, async () => deleteCustomers([(await 客户(乙)).id]))).toMatchObject({ ok: true });
    expect([await 类行们(), 请过]).toEqual([[], []]);
  });
});

describe("删除申请 + 录过低价成交", () => {
  it("同意只进回收站；之后手动彻底删、到期自动清都过不去，低价记录还在", async () => {
    const 单删 = await 客户(乙); await 项目(单删.id, 乙); const p = await 项目(单删.id, 乙);
    const 整户 = await 客户(乙); const q = await 项目(整户.id, 乙);
    for (const projectId of [p.id, q.id]) await raw.entPriceLog.create({ data: { projectId, kind: "低价", price: 888, currency: "CNY", quotedBy: "编造报价人", dealAmount: 700, reason: "编造原因", byUserId: 乙.id } });
    const ids = [...await 交(乙, "project", p.id), ...await 交(乙, "customer", 整户.id)];
    expect(await 以(管, () => 同意删除(ids))).toMatchObject({ ok: true, 没成的: [] });
    expect([await 项删了(p.id), await 客删了(整户.id), await 项删了(q.id)]).toEqual([true, true, true]);
    expect(await 以(管, () => 彻底删除(管, "Project", p.id))).toEqual({ ok: false, error: 有低价记录话 });
    expect(await 以(管, () => 彻底删除(管, "Customer", 整户.id))).toEqual({ ok: false, error: 有低价记录话 });
    // 同意时记的是现在的钟：把进回收站的时刻拨回固定钟，再按固定钟过 40 天
    await raw.project.updateMany({ where: { id: { in: [p.id, q.id] } }, data: { deletedAt: T0 } });
    await raw.customer.updateMany({ where: { id: 整户.id }, data: { deletedAt: T0 } });
    await 清过期(new Date(T0.getTime() + 40 * 86_400_000));
    expect(await raw.project.count({ where: { id: { in: [p.id, q.id] } } })).toBe(2);
    expect(await raw.customer.count({ where: { id: 整户.id } })).toBe(1);
    expect(await raw.entPriceLog.count({ where: { kind: "低价" } })).toBe(2);
  });
});

describe("T-1087 删除申请尾巴", () => {
  const 标 = (u: 人, ...ids: string[]) => 以(u, async () => (await 带删除标(u, await 权限组织(), ids.map((id) => ({ id })))).map((x) => !!(x as { 待删?: boolean }).待删));
  it("列表行的在途标：本人、系统管理员有，别人没有；换了负责人的旧申请不标；开关关着原样", async () => {
    const c = await 客户(乙), 另 = await 客户(乙);
    await 交(乙, "customer", c.id);
    expect(await 标(乙, c.id, 另.id)).toEqual([true, false]);
    expect(await 标(管, c.id, 另.id)).toEqual([true, false]);
    expect(await 标(销管, c.id)).toEqual([false]);
    await raw.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    expect(await 标(丙, c.id)).toEqual([false]);
    expect(await 标(管, c.id)).toEqual([false]);
    await 开关(false);
    const 行们 = [{ id: c.id }];
    expect(await 以(乙, async () => 带删除标(乙, await 权限组织(), 行们))).toBe(行们);
  });
  it("客户名下最后一个项目：开框前就给挡话和怎么办，走申请、直接删都给；还有别的项目不挡；开关关着没有设定", async () => {
    const c = await 客户(乙), p = await 项目(c.id, 乙);
    const 头 = (u: 人, id = p.id) => 以(u, async () => 读删除头(u, await 权限组织(), "project", id));
    const 话 = "这是客户名下最后一个项目，不能单删；要删就删客户";
    expect((await 头(乙)).删除设定?.挡).toBe(`${话}：点「更多操作」里的「申请删除客户」`);
    expect((await 头(管)).删除设定?.挡).toBe(`${话}：点「更多操作」里的「删除客户」`);
    await raw.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    expect((await 头(乙)).删除设定?.挡).toBe(`${话}，请让客户负责人申请`);
    await 项目(c.id, 乙);
    expect((await 头(乙)).删除设定?.挡).toBeUndefined();
    expect((await 头(管)).删除设定?.挡).toBeUndefined();
    await 开关(false);
    expect((await 头(乙)).删除设定).toBeNull();
  });
  it("处理页的改类别：系统管理员拿得到，只读管理员拿不到；原因填写没开不给", async () => {
    const c = await 客户(乙);
    const [id] = await 交(乙, "customer", c.id);
    const 类行 = { source: "删除", sourceId: id, hash: 指纹(原因)!, status: "归不出", authorId: 乙.id }; // 提申请时已登了一行待归纳（T-1086），改成归不出
    await raw.entReasonClass.upsert({ where: { source_sourceId: { source: "删除", sourceId: id } }, create: 类行, update: 类行 });
    const 读 = (u: 人) => 以(u, async () => 读可改类别(u, await 权限组织(), [{ id }]));
    await 写能力开关(能力表.原因填写, true); await 载入能力开关();
    expect((await 读(管))[id]).toMatchObject({ 能改: true, sourceId: id });
    expect(await 读(只读)).toEqual({});
    await 写能力开关(能力表.原因填写, false); await 载入能力开关();
    expect(await 读(管)).toEqual({});
  });
});
