/**
 * E-857 / E-858 / E-861（Even 12-04）：「创建人可见自己建的项目」只按业务角色认市场成员——
 *   - 兼销售管理的市场管理（marketing_mgr + sales_mgr）自己建、转出的项目：靠创建人这条看不到（列表 / 详情）；
 *     「市场全看」（市场管理看直属下级建的）是管理职权、不收，照旧看得到；纯市场管理自己建的照旧看得到
 *   - 「只看某人」账号：本人是创建人这一半撤掉，自建转出后本人看不到；那个人负责 / 建的、本人进组的照旧
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 创建人只读看 } from "@/lib/enterprise/permissions";
import { 规则 } from "@/lib/enterprise/rules";
import { 建组织世界, 冻钟 } from "./fixtures/org-world";

const 人们: Record<string, string> = {};
let 客户id: string;

async function 造人(key: string, bizRole: string, managerId?: string) {
  const u = await prisma.user.create({ data: { email: key, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  人们[key] = u.id;
}
const 建 = (名: string, 创: string, 负责: string) =>
  prisma.project.create({ data: { name: 名, customerId: 客户id, creatorId: 人们[创], ownerId: 人们[负责], phase: "线索", node: "潜客培育" } as never });
const 列表看得到 = (谁: string, id: string) =>
  以谁的身份(人们[谁], async () => !!(await prisma.project.findFirst({ where: { id }, select: { id: true } })));
const 详情看得到 = async (谁: string, id: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
  const org = await 权限组织();
  return 能看项目({ id: 人们[谁], role: "SALES" } as never, { ownerId: p.ownerId, creatorId: p.creatorId, pooledAt: p.pooledAt, 已加入: p.members.map((m) => m.userId) }, org);
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("管", "director");
  await 造人("乙", "sales");
  await 造人("纯市管", "marketing_mgr");
  await 造人("兼销管市管", "marketing_mgr,sales_mgr");
  await 造人("市管下级", "sales", undefined);
  await prisma.entMember.update({ where: { userId: 人们["市管下级"] }, data: { managerId: 人们["兼销管市管"] } });
  await 造人("目标", "sales");
  await 造人("只看人", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(只看某人键, { [人们["只看人"]]: 人们["目标"] });
  invalidateSettingsCache();
  忘掉企业版范围();
  客户id = (await prisma.customer.create({ data: { name: "客户一", phone: "13800000003", salesOwnerId: 人们["乙"] } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("E-858 兼销售管理的市场管理：创建人这条不给", () => {
  // T-0568 示范：改用 org-world 夹具造人（断言口径不变），把用例里的角色名对到夹具里的人
  beforeEach(async () => {
    const 世 = await 建组织世界(prisma as never, new Date(1_700_000_000_000));
    Object.assign(人们, { 管: 世.人.总管.id, 乙: 世.人.销一.id, 纯市管: 世.人.市管.id, 兼销管市管: 世.人.兼管.id, 市管下级: 世.人.兼管下属.id });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    客户id = (await prisma.customer.create({ data: { name: "客户一", phone: "13800000003", salesOwnerId: 人们["乙"] } })).id;
  });
  it("自己建、转给乙：列表 / 详情都看不到（总管理、负责人靠自己的路径看得到）；创建人只读看也不算", async () => {
    const p = await 建("兼销管市管建的", "兼销管市管", "乙");
    expect(await 列表看得到("兼销管市管", p.id)).toBe(false);
    expect(await 详情看得到("兼销管市管", p.id)).toBe(false);
    expect(创建人只读看({ id: 人们["兼销管市管"], role: "SALES" } as never, { ownerId: 人们["乙"], creatorId: 人们["兼销管市管"] }, await 权限组织())).toBe(false);
    expect(await 列表看得到("乙", p.id)).toBe(true); // 负责人
    expect(await 列表看得到("管", p.id)).toBe(true); // 总管理（单独放行的路径）
  });

  it("「市场全看」不收：他直属下级建的、转给乙，照旧看得到（管理职权，列表 / 详情）", async () => {
    const p = await 建("下级建的", "市管下级", "乙");
    expect(await 列表看得到("兼销管市管", p.id)).toBe(true);
    expect(await 详情看得到("兼销管市管", p.id)).toBe(true);
  });

  it("纯市场管理自己建、转出的照旧看得到（创建人这条，只读）", async () => {
    const p = await 建("纯市管建的", "纯市管", "乙");
    expect(await 列表看得到("纯市管", p.id)).toBe(true);
    expect(await 详情看得到("纯市管", p.id)).toBe(true);
  });
});

describe("E-861 「只看某人」账号：本人是创建人这一半撤掉", () => {
  it("自己建、转给乙：列表 / 详情都看不到；那个人负责的、那个人建的照旧看得到", async () => {
    const 自建 = await 建("只看人自建", "只看人", "乙");
    const 目标负责 = await 建("目标负责的", "乙", "目标");
    const 目标建的 = await 建("目标建的", "目标", "乙");
    expect(await 列表看得到("只看人", 自建.id)).toBe(false);
    expect(await 详情看得到("只看人", 自建.id)).toBe(false);
    expect(await 列表看得到("只看人", 目标负责.id)).toBe(true);
    expect(await 详情看得到("只看人", 目标负责.id)).toBe(true);
    expect(await 列表看得到("只看人", 目标建的.id)).toBe(true);
    expect(await 详情看得到("只看人", 目标建的.id)).toBe(true);
  });

  it("同一账号自建转出、但自己是组员：照旧看得到", async () => {
    const 自建 = await 建("只看人自建且进组", "只看人", "乙");
    await prisma.projectMember.create({ data: { projectId: 自建.id, userId: 人们["只看人"], inviteStatus: "JOINED" } });
    expect(await 列表看得到("只看人", 自建.id)).toBe(true);
    expect(await 详情看得到("只看人", 自建.id)).toBe(true);
  });
});

describe("org-world 公海回避（T-0568 必改 1 / 4）：原负责人退到公海后客户和项目都看不到，且对时钟敏感", () => {
  const 现在 = new Date(1_700_000_000_000);
  const 看 = async (冻: boolean) => {
    if (冻) 冻钟(现在);
    try {
      await resetDb();
      忘掉企业版范围();
      vi.stubEnv("CRM_ENTERPRISE", "1");
      const 世 = await 建组织世界(prisma as never, 现在);
      await setSetting(规则.按组织看客户.key, true);
      invalidateSettingsCache();
      忘掉企业版范围();
      return await 以谁的身份(世.人.销三.id, async () => ({
        客户: !!(await prisma.customer.findFirst({ where: { id: 世.客户.公海 }, select: { id: true } })),
        项目: !!(await prisma.project.findFirst({ where: { id: 世.项目.公海[0] }, select: { id: true } })),
      }));
    } finally { vi.useRealTimers(); }
  };
  it("冻钟：销三看不到自己放进公海的客户和它的项目", async () => {
    expect(await 看(true)).toEqual({ 客户: false, 项目: false });
  });
  it("不冻钟：系统时钟比夹具 now 晚了几年，冷却早满，回避不触发（证明用例对时钟敏感）", async () => {
    const r = await 看(false);
    expect(r.客户 || r.项目).toBe(true);
  });
});
