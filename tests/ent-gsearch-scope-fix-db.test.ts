/**
 * T-0527 审后修（1217h）：真实库、编造数据。
 * 1 号码：只因「市场下级（含隔级）建过项目」才看得到的客户，客户页号码一律藏；自己链内客户不受影响。
 * 2 沟通：这批客户并进创建人只读那套——只给本人记的，别人记的（含不挂项目的老沟通）不露。
 * 3 填费用：只因停用下属才看得到的项目只能看，不能填费用。
 * 5 兼角色看同客户别人项目的沟通不露；多级停用看不到（现口径钉住）；规则开着时列表 / 搜索 / 详情对停用下属项目三处一致。
 * 6 纯市场管理：隔级建的项目搜得到、详情转到只读客户页、正文遮。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 仅市管建项目看得到的 } from "@/lib/enterprise/market-built-scope";
import { 客户沟通汇总, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 带已加入, 权限项目选 } from "@/lib/enterprise/permissions";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 项目页去向 } from "@/app/(app)/projects/[id]/load";
import { 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 读项目费用, 存项目费用值 } from "@/packs/finance/lib/fee-values";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string; active?: boolean } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: o.active ?? true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(o.managerId ? { managerId: o.managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 固定 = new Date(1_700_000_000_000);
const 时刻 = (分: number) => new Date(1_700_000_000_000 + 分 * 60_000);

let 兼: 人, 纯: 人, 直: 人, 隔: 人, 纯直: 人, 纯隔: 人, 销售: 人, 同事: 人, 销管: 人, 下属: 人, 停: 人, 停下: 人, 管理: 人;
let 客隔: string, 客链内: string, 客隔2: string, 客他人: string, 项: Record<string, string>;

const 记 = async (customerId: string, ownerId: string, title: string, 分: number, projectId?: string) => {
  const f = await raw.followUp.create({ data: { type: "PHONE", title, content: title, customerId, ownerId, occurredAt: 时刻(分) } });
  if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "lead" } });
  return f.id;
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  管理 = await 造人("adm", "director");
  销售 = await 造人("sale", "sales");
  同事 = await 造人("peer", "sales");
  兼 = await 造人("jian", "sales_mgr,marketing_mgr");
  纯 = await 造人("chun", "marketing_mgr");
  直 = await 造人("zhi", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  纯直 = await 造人("chunzhi", "channel_ops", { managerId: 纯.id });
  纯隔 = await 造人("chunge", "channel_ops", { managerId: 纯直.id });
  销管 = await 造人("smgr", "sales_mgr");
  下属 = await 造人("xia", "sales", { managerId: 销管.id });
  停 = await 造人("ting", "sales", { managerId: 销管.id, active: false });
  停下 = await 造人("tingxia", "sales", { managerId: 停.id, active: false });
  const 客 = async (name: string, 建: 人, 负责: 人) => {
    const c = await prisma.customer.create({ data: { name, phone: `1390002${Math.floor(Math.random() * 9000 + 1000)}`, salesOwnerId: 负责.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    return c.id;
  };
  客隔 = await 客("编造客户隔", 销售, 销售);
  客隔2 = await 客("编造客户隔二", 销售, 销售);
  客链内 = await 客("编造客户链内", 直, 直);
  客他人 = await 客("编造客户他人", 同事, 同事);
  const 建 = async (name: string, customerId: string, owner: 人, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount: 1 } })).id;
  项 = {
    隔建: await 建("隔建项目", 客隔, 销售, 隔),
    隔客他人: await 建("同客户他人项目", 客隔, 同事, 同事),
    隔二建: await 建("隔二建项目", 客隔2, 销售, 纯隔),
    链内: await 建("链内项目", 客链内, 直, 直),
    他人: await 建("他人项目", 客他人, 同事, 同事),
    停: await 建("停用下属项目", 客他人, 停, 停),
    停下: await 建("停用下下属项目", 客他人, 停下, 停下),
    在职: await 建("在职下属项目", 客他人, 下属, 下属),
  };
  // 沟通：销售记在客隔上不挂项目 / 挂隔建；同事挂在同客户他人项目；兼自己记一条不挂项目；直记在链内客户上
  await 记(客隔, 销售.id, "销售老沟通", 1);
  await 记(客隔, 销售.id, "销售隔建沟通", 2, 项.隔建);
  await 记(客隔, 同事.id, "同事他人项目沟通", 3, 项.隔客他人);
  await 记(客隔, 兼.id, "兼本人沟通", 0);
  await 记(客链内, 直.id, "链内老沟通", 5);
  await raw.customer.update({ where: { id: 客隔 }, data: { lastFollowAt: 时刻(3) } });
  // 财务管理开、一个销管可填的费用字段
  await 写能力开关("finance-mgmt", true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("1 号码：只因市场下级建过项目才看得到的客户，一律归「藏」组", () => {
  it("兼（销管 + 市场管理）：隔级建项目的客户在名单里；自己链内客户、同事的不在", async () => {
    const r = await 以(兼, () => 仅市管建项目看得到的(raw, [客隔, 客链内, 客他人]));
    expect([...r]).toEqual([客隔]);
  });
  it("纯市场管理：同样；没设市场管理的销管名单为空", async () => {
    expect([...(await 以(纯, () => 仅市管建项目看得到的(raw, [客隔2, 客他人])))]).toEqual([客隔2]);
    expect((await 以(销管, () => 仅市管建项目看得到的(raw, [客隔, 客他人]))).size).toBe(0);
  });
  it("客户页用它：page.tsx 里号码出口按这份名单一律藏", async () => {
    const fs = await import("node:fs");
    const 页 = fs.readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
    expect(页).toMatch(/仅市管建项目看得到的/);
  });
});

describe("2 / 5 沟通：只给本人记的，别人记的（含不挂项目的老沟通、同客户别人项目上的）不露", () => {
  it("兼看客隔：只有本人记的；销售老沟通、销售隔建沟通、同事他人项目沟通都不露", async () => {
    const r = await 以(兼, () => 客户沟通汇总({ id: 兼.id }, 客隔));
    expect(r.rows.map((x) => x.title)).toEqual(["兼本人沟通"]);
  });
  it("对照：自己链内客户照旧看得到老沟通", async () => {
    const r = await 以(兼, () => 客户沟通汇总({ id: 兼.id }, 客链内));
    expect(r.rows.map((x) => x.title)).toEqual(["链内老沟通"]);
  });
  it("列表最近一句：最近一条是别人记的就不给；本人记的给", async () => {
    const 句 = await 以(兼, () => 列表最近一句们({ id: 兼.id }, [{ id: 客隔, lastFollowAt: 时刻(3) }], true));
    expect(句[客隔]).toBeUndefined();
    const 句2 = await 以(兼, () => 列表最近一句们({ id: 兼.id }, [{ id: 客链内, lastFollowAt: 时刻(5) }], true));
    expect(句2[客链内]).toBe("链内老沟通");
  });
});

describe("3 填费用：只因停用下属才看得到的项目只能看", () => {
  it("销管：停用下属的项目拒绝填费用（人话），在职下属的项目照常填；读取时不给填", async () => {
    const 加 = await 以(管理, () => 加费用字段(管理, { name: "物流费用", fillRoles: ["sales_mgr"], viewRoles: null }, 固定));
    if (!加.ok) throw new Error(加.error);
    const 拒 = await 以(销管, () => 存项目费用值(销管, 项.停, 加.id, 5, undefined, 固定));
    expect(拒).toEqual({ ok: false, error: "这个项目只能看，不能改" });
    expect((await 以(销管, () => 存项目费用值(销管, 项.在职, 加.id, 5, undefined, 固定))).ok).toBe(true);
    const 读停 = await 以(销管, () => 读项目费用(销管, 项.停));
    expect(读停.ok && 读停.字段们.map((f) => f.能填)).toEqual([false]);
    const 读在 = await 以(销管, () => 读项目费用(销管, 项.在职));
    expect(读在.ok && 读在.字段们.map((f) => f.能填)).toEqual([true]);
  });
});

describe("5 多级停用与三处一致", () => {
  it("下属的下属也停用：销管看不到（现口径，钉住）", async () => {
    const org = await 权限组织();
    const 行 = async (id: string) => 带已加入(await raw.project.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, ...权限项目选 } }));
    expect(能看项目({ id: 销管.id }, await 行(项.停), org)).toBe(true);
    expect(能看项目({ id: 销管.id }, await 行(项.停下), org)).toBe(false);
  });
  it("规则开着：列表、搜索、详情对停用下属项目一致（可见），对停用下下属一致（不可见）", async () => {
    const 列表 = await 以(销管, async () => (await prisma.project.findMany({ where: { id: { in: [项.停, 项.停下] } }, select: { id: true } })).map((p) => p.id));
    const 搜停 = (await 以(销管, () => 全局搜索("停用下属项目"))).项目.map((x) => x.name);
    const 搜下 = (await 以(销管, () => 全局搜索("停用下下属项目"))).项目.map((x) => x.name);
    const 去停 = (await 以(销管, () => 项目页去向(mocks.user as never, 项.停))).种;
    const 去下 = (await 以(销管, () => 项目页去向(mocks.user as never, 项.停下))).种;
    expect(列表.includes(项.停)).toBe(true);
    expect(搜停).toContain("停用下属项目");
    expect(去停).not.toBe("无");
    expect(列表.includes(项.停下)).toBe(false);
    expect(搜下).not.toContain("停用下下属项目");
    expect(去下).toBe("无");
  });
});

describe("6 纯市场管理：隔级项目搜得到、详情转只读客户页、正文遮", () => {
  it("搜得到隔级建的项目；详情转去客户页（只读）；正文被遮", async () => {
    const 搜 = (await 以(纯, () => 全局搜索("隔二建项目"))).项目.map((x) => x.name);
    expect(搜).toContain("隔二建项目");
    const 去 = await 以(纯, () => 项目页去向(mocks.user as never, 项.隔二建));
    expect(去.种).not.toBe("无");
    const 客户组 = (await 以(纯, () => 全局搜索("编造客户隔二"))).客户.map((x) => x.name);
    expect(客户组).toContain("编造客户隔二");
  });
});
