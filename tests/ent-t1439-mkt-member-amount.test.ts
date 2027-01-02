/**
 * T-1439：市场管理兼项目组员，别人的项目加入了才看得到金额（公海的也是）。数据全是编的。
 * 项目合并 / 撤回合并没有单独用例：遮不遮只读留下那个项目此刻的组员名单（同「移出就遮」那条）。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 权限组织 } from "@/lib/biz-core/org";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 项目金额遮, 金额遮角色, 金额遮的项目ids, 新增金额遮名单, 新增金额遮条件 } from "@/lib/project/amount-mask";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 可标已开票键 } from "@/lib/project-core/org-core";
import { 金额能按列排 } from "@/lib/project/sort-extra";
import { 客户材料金额遮 } from "@/lib/project/customer-money-mask";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, active = true): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

let 兼: 人, 市管: 人, 运组: 人, 组员: 人, 渠运: 人, 下: 人, 停用下: 人, 销售: 人;
const 兼别的: 人[] = [];
let 客户: string;
const 项: Record<string, string> = {};
/** 兼组员眼里该遮的（其余四个看得到） */
const 该遮 = ["下建别人负责", "邀请未接受", "公海未加入", "停用下级建"];

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  兼 = await 造人("jian", "marketing_mgr,project_ops");
  市管 = await 造人("shiguan", "marketing_mgr");
  运组 = await 造人("yunzu", "channel_ops,project_ops");
  组员 = await 造人("zuyuan", "project_ops");
  渠运 = await 造人("quyun", "channel_ops");
  下 = await 造人("xiaji", "market", 兼.id);
  停用下 = await 造人("xiajioff", "market", 兼.id, false);
  销售 = await 造人("sale", "sales");
  for (const r of ["sales", "sales_mgr", "director", "admin", "coach"]) 兼别的.push(await 造人(`j${r}`, `marketing_mgr,project_ops,${r}`));
  客户 = (await prisma.customer.create({ data: { name: "样本客户甲", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  const 建 = async (名: string, ownerId: string, creatorId: string, amount: number, 公海 = false, 邀请 = "JOINED" as string | null) => {
    项[名] = (await prisma.project.create({ data: {
      customerId: 客户, name: 名, phase: "订单", node: "生产备货", currency: "CNY", ownerId, creatorId, amount,
      ...(公海 ? { pooledAt: new Date(0), poolPrevOwnerId: ownerId } : {}),
      ...(邀请 ? { members: { create: { userId: 兼.id, inviteStatus: 邀请 } } } : {}),
    } })).id;
  };
  await 建("下建别人负责", 销售.id, 下.id, 1, false, null);
  await 建("下建别人负责已加入", 销售.id, 下.id, 2);
  await 建("邀请未接受", 销售.id, 下.id, 4, false, "INVITED");
  await 建("公海未加入", 销售.id, 销售.id, 8, true, null);
  await 建("公海已加入", 销售.id, 销售.id, 16, true);
  await 建("下建下负责", 下.id, 下.id, 32, false, null);
  await 建("我负责", 兼.id, 下.id, 64, false, null);
  await 建("停用下级建", 销售.id, 停用下.id, 128, false, null);
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 全部行 = async () => (await prisma.project.findMany({ include: { members: { where: { inviteStatus: "JOINED" } } } }))
  .map((p) => ({ ...p, 已加入: p.members.map((m) => m.userId) }));
const 名们 = (ids: Iterable<string>) => { const s = new Set(ids); return Object.keys(项).filter((k) => s.has(项[k])).sort(); };
const 逐行遮 = async (u: 人) => { const org = await 权限组织(); return 名们((await 全部行()).filter((p) => 项目金额遮(u, org, p)).map((p) => p.id)); };
const 库遮 = (u: 人) => 以(u, async () => {
  const 条 = 新增金额遮条件(await 新增金额遮名单(u));
  return 条 ? 名们((await prisma.project.findMany({ where: 条, select: { id: true } })).map((p) => p.id)) : [];
});

describe("逐行判和库条件", () => {
  it("兼组员：没加入的遮，已加入 / 下级自己负责 / 我负责的看得到；两边一个结果", async () => {
    expect(金额遮角色(await 权限组织(), 兼.id)).toEqual({ 市场管理: true, 渠道运营: false, 兼组员: true });
    expect(await 逐行遮(兼)).toEqual([...该遮].sort());
    expect(await 库遮(兼)).toEqual([...该遮].sort());
    expect(名们(await 以(兼, () => 金额遮的项目ids(兼, Object.values(项))))).toEqual([...该遮].sort());
  });
  it("只有市场管理 / 渠道运营 / 项目组员、渠道运营兼组员：和原来一样，两边一致", async () => {
    for (const u of [市管, 渠运]) {
      expect(await 逐行遮(u), u.name).toEqual(["公海已加入", "公海未加入"].sort());
      expect(await 库遮(u), u.name).toEqual(["公海已加入", "公海未加入"].sort());
    }
    for (const u of [组员, 运组]) { expect(金额遮角色(await 权限组织(), u.id), u.name).toBeNull(); expect(await 库遮(u), u.name).toEqual([]); }
  });
  it("还兼销售 / 销售管理 / 总管理 / 管理员 / 教练：不遮", async () => {
    for (const u of 兼别的) expect(金额遮角色(await 权限组织(), u.id), u.name).toBeNull();
  });
});

describe("各入口", () => {
  it("列表行和合计：被遮的记 0、不算进合计", async () => {
    const d = await 以(兼, () => 读项目列表(兼, {}, 公海超时收回, undefined, { 每列: true, 要列表页: true }));
    const 行 = d.看板合计.reduce((n, g) => n + g.amount, 0);
    const 列 = (await 以(兼, () => 读项目列表(兼, {}, 公海超时收回))).行;
    expect(列.map((r) => r.name)).toContain("下建别人负责已加入");
    for (const r of 列) expect(r.amount === 0, r.name).toBe(该遮.includes(r.name));
    expect(行).toBe(列.filter((r) => !项目公海(r.name)).reduce((n, r) => n + r.amount, 0));
  });
  it("合同：已加入、我负责的看得到，没加入的看不了（含下级自己负责的）", async () => {
    const org = await 权限组织();
    const 看得到 = 名们((await 全部行()).filter((p) => 能看合同(兼, org, p)).map((p) => p.id));
    expect(看得到).toEqual(["下建别人负责已加入", "公海已加入", "我负责"].sort());
  });
  it("在财务名单里：不遮、合同看得到（要核回款）；移出名单又遮", async () => {
    const 数 = async (u: 人) => { const org = await 权限组织(), 行 = await 全部行(); return [行.filter((p) => 项目金额遮(u, org, p)).length, 行.filter((p) => 能看合同(u, org, p)).length]; };
    for (const u of [兼, 市管]) {
      const 前 = await 数(u);
      expect(前[0]).toBeGreaterThan(0);
      开票列表财务.add(u.id);
      await setSetting(可标已开票键, [u.id]); invalidateSettingsCache(); 忘掉企业版范围();
      try { expect((await 数(u))[0]).toBe(0); expect((await 数(u))[1]).toBeGreaterThan(前[1]); } finally { 开票列表财务.delete(u.id); await setSetting(可标已开票键, []); invalidateSettingsCache(); 忘掉企业版范围(); }
      expect(await 数(u)).toEqual(前);
    }
  });
  it("按金额排序：兼组员不能排", async () => {
    expect(await 以(兼, () => 金额能按列排(兼.id))).toBe(false);
  });
  it("X³ 客户材料：客户挂着没加入的项目就抹钱", async () => {
    expect(await 以(兼, () => 客户材料金额遮(兼, 客户, []))).toBe(true);
  });
  it("移出项目马上又遮，换负责人还在组里照旧看得到", async () => {
    const 遮着 = () => 以(兼, async () => 名们(await 金额遮的项目ids(兼, [项["公海已加入"], 项["下建别人负责已加入"]])));
    await prisma.project.update({ where: { id: 项["下建别人负责已加入"] }, data: { ownerId: 组员.id } });
    expect(await 遮着()).toEqual([]);
    await prisma.projectMember.deleteMany({ where: { userId: 兼.id, projectId: { in: [项["公海已加入"], 项["下建别人负责已加入"]] } } });
    expect(await 遮着()).toEqual(["下建别人负责已加入", "公海已加入"].sort());
    expect(await 库遮(兼)).toEqual([...该遮, "下建别人负责已加入", "公海已加入"].sort());
  });
});
const 项目公海 = (名: string) => 名.startsWith("公海");
