/**
 * 客户页「范围」筛选（客户 11-18 第 12 题：「把客户的页签直接加一个筛选项：我负责的、我参与的、我可见的（给管理用）」）：
 * - 我负责的 = 客户负责人是我；我参与的 = 我是这位客户名下某个项目的组员（点了同意）、客户不是我负责的；我可见的 = 按权限能看到的全部
 * - 销售默认「我负责的」（列表总数 = 设置里他的客户数，不再多算组员客户）；有管理范围的默认「我可见的」，只有他们有这一项
 * - 地址栏 scope=mine / joined / visible 记选中项；没这一项的人带了 visible 当默认
 * - 带关键词（快路径）同样按范围筛；导出、看板拿到的条件里带着同一个范围
 * - 客户详情左侧名单：销售默认停在「我的」，「我的」的总数 = 我负责的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 在请求: false, 看法: undefined as string | undefined }));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: (k: string) => (k === "customers-view" && mocks.看法 ? { name: k, value: mocks.看法 } : undefined) };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 客户单, 单已合并 } from "@/lib/enterprise/merge-kinds";
import CustomersPage from "@/app/(app)/customers/page";
import { 学员名单 } from "@/app/(app)/@pane/roster-panes";
import type { CustomerRosterData } from "@/components/CustomerRoster";
import { 待跟客户ids } from "@/lib/enterprise/customer-due";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 分组 } from "@/lib/plans-groups";
import { GET as 下一位路由 } from "@/app/api/customers/due-next/route";
import { 挑下一位 } from "@/lib/next-due";
import { NextRequest } from "next/server";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 生效客户范围, 客户范围选项, 名单底句 } from "@/lib/enterprise/customer-scope";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: key, email: `${key}@x`, role: "SALES", title: "", avatar: null };
};
let 序 = 0;
const 建客户 = async (owner: 人, 名 = "范围客户") => {
  序 += 1;
  return prisma.customer.create({ data: { name: `${名}${序}`, phone: `1370000${String(序).padStart(4, "0")}`, salesOwnerId: owner.id } });
};
const 挂项目 = async (customerId: string, owner: 人, 组员?: { 人: 人; 状态: string }) => {
  const p = await prisma.project.create({ data: { name: `项目${序}`, customerId, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育" } });
  if (组员) await prisma.projectMember.create({ data: { projectId: p.id, userId: 组员.人.id, inviteStatus: 组员.状态 } });
  return p;
};

type 页属性 = { total: number; filters: Record<string, string>; rows: { id: string }[]; 仅项目行?: { id: string }[]; 客户范围?: { 值: string; 默认: string; 选项: string[] } };
/** 「我待跟的」后面的个数：页面出来后另取的那个小请求 */
const 问个数 = (谁: 人) => {
  mocks.user = { ...谁 };
  忘掉企业版范围();
  return 以谁的身份(谁.id, async () => ((await (await 下一位路由(new NextRequest("http://x/api/customers/due-next?count=1"))).json()) as { 数: number }).数);
};
const 打开 = async (谁: 人, sp: Record<string, string> = {}): Promise<页属性> => {
  mocks.user = { ...谁 };
  mocks.在请求 = true;
  try {
    const el = (await 以谁的身份(谁.id, () => CustomersPage({ searchParams: Promise.resolve(sp) } as never))) as ReactElement<页属性>;
    return el.props;
  } finally {
    mocks.在请求 = false;
  }
};

let 经理: 人, 甲: 人, 乙: 人;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true);
  序 = 0;
  经理 = await 造人("jl", "sales_mgr");
  甲 = await 造人("jia", "sales", 经理.id);
  乙 = await 造人("yi", "sales");
  // 甲负责 3 位；乙负责 3 位，其中 1 位挂着甲已加入的项目、1 位挂着甲只是被邀请（没同意）的项目
  for (let i = 0; i < 3; i++) await 挂项目((await 建客户(甲)).id, 甲);
  const 参与 = await 建客户(乙, "参与客户");
  await 挂项目(参与.id, 乙, { 人: 甲, 状态: "JOINED" });
  const 邀请 = await 建客户(乙);
  await 挂项目(邀请.id, 乙, { 人: 甲, 状态: "INVITED" });
  await 建客户(乙);
  // 甲负责、又是组员的（自己负责的项目上也挂着自己）：只算「我负责的」
  const 自己 = await 建客户(甲);
  await 挂项目(自己.id, 甲, { 人: 甲, 状态: "JOINED" });
  mocks.看法 = undefined;
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("纯函数：默认值和选项", () => {
  it("销售：默认我负责的，只有负责 / 参与两项；地址栏带 visible 当默认", () => {
    expect(客户范围选项(false)).toEqual(["mine", "joined", "due"]);
    expect(生效客户范围(undefined, false)).toBe("mine");
    expect(生效客户范围("joined", false)).toBe("joined");
    expect(生效客户范围("visible", false)).toBe("mine");
    expect(生效客户范围("乱写", false)).toBe("mine");
  });
  it("有管理范围：默认我可见的，三项都有", () => {
    expect(客户范围选项(true)).toEqual(["mine", "joined", "due", "visible"]);
    expect(生效客户范围(undefined, true)).toBe("visible");
    expect(生效客户范围("mine", true)).toBe("mine");
  });
});

describe("客户页按范围筛（企业版项目模式）", () => {
  it("销售默认「我负责的」：列表总数 = 自己负责的 4 位（= 设置里的客户数），不含参与项目的客户", async () => {
    const p = await 打开(甲);
    expect(p.filters.scope).toBe("mine");
    expect(p.客户范围).toMatchObject({ 值: "mine", 默认: "mine", 选项: ["mine", "joined", "due"] });
    expect(p.total).toBe(4);
    expect(p.total).toBe(await prisma.customer.count({ where: { salesOwnerId: 甲.id, pool: { is: null } } }));
  });
  it("销售选「我参与的」：只有挂着他已加入项目、不是他负责的那 1 位（被邀请没同意的不算）", async () => {
    const p = await 打开(甲, { scope: "joined" });
    expect(p.filters.scope).toBe("joined");
    expect(p.total).toBe(1);
  });
  it("带关键词（快路径）也按范围筛", async () => {
    expect((await 打开(甲, { keyword: "参与客户" })).total).toBe(0);
    expect((await 打开(甲, { keyword: "参与客户", scope: "joined" })).total).toBe(1);
    expect((await 打开(甲, { keyword: "范围客户", scope: "mine" })).total).toBe(4);
  });
  it("销售带 scope=visible：没有这一项，按默认「我负责的」", async () => {
    const p = await 打开(甲, { scope: "visible" });
    expect(p.filters.scope).toBe("mine");
    expect(p.total).toBe(4);
  });
  it("销售管理默认「我可见的」（下属的都在）；切「我负责的」只剩自己的", async () => {
    const p = await 打开(经理);
    expect(p.filters.scope).toBe("visible");
    expect(p.客户范围).toMatchObject({ 值: "visible", 默认: "visible", 选项: ["mine", "joined", "due", "visible"] });
    // 下属负责的 4 位都在（下属加入的项目挂着的客户按原可见规则也可能在，不钉死）
    expect(p.total).toBeGreaterThanOrEqual(4);
    expect((await 打开(经理, { scope: "mine" })).total).toBe(0);
  });
});

describe("市场管理在客户列表（P-界面-51，3703 实操发现）", () => {
  it("记着「我分出去的」或没记过：地址带 scope（客户详情左侧名单「我负责的 N 位在表格里 ›」）进客户列表、只列本人负责的；不带 scope 照旧进我分出去的，带 hl 的一律进我分出去的", async () => {
    const 市管 = await 造人("mm0", "marketing_mgr");
    await 建客户(市管, "市管自己的");
    const 下属 = await 造人("mm0x", "sales", 市管.id);
    await 建客户(下属, "市场下属的");
    忘掉企业版范围();
    const 是我分出去的 = (p: unknown) => (p as { 换回客户列表?: boolean }).换回客户列表 === true;
    for (const 记 of [undefined, "board"]) {
      mocks.看法 = 记;
      expect(是我分出去的(await 打开(市管)), String(记)).toBe(false);
      expect(是我分出去的(await 打开(市管, { view: "out" })), String(记)).toBe(true);
      const 我的 = await 打开(市管, { scope: "mine" });
      expect(是我分出去的(我的), String(记)).toBe(false);
      expect(我的.filters.scope, String(记)).toBe("mine");
      expect(我的.total, String(记)).toBe(1);
      // 列表里搜：filters 里留着 scope（useUrlFilters 照它拼地址），带关键词照样只列我负责的
      const 搜 = await 打开(市管, { scope: "mine", keyword: "市" });
      expect(搜.filters.scope, String(记)).toBe("mine");
      expect(搜.total, String(记)).toBe(1);
      // 「我可见的」也是列表那一项
      expect((await 打开(市管, { scope: "visible" })).total, String(记)).toBe(2);
      // 认不出的 scope 当没带
      expect(是我分出去的(await 打开(市管, { scope: "乱写" })), String(记)).toBe(false);
      expect(是我分出去的(await 打开(市管, { scope: "乱写", view: "out" })), String(记)).toBe(true);
      expect(是我分出去的(await 打开(市管, { scope: "mine", hl: "x" })), String(记)).toBe(true);
    }
  });
  it("从客户列表切到「我分出去的」：地址去掉 scope（不然又按列表画、切不过去）；项目模式别的人切看板留着 scope", async () => {
    const { 换客户页看法 } = await import("@/lib/customers-view-pref");
    const 去过: string[] = [];
    const 去 = { push: (u: string) => { 去过.push(u); }, refresh: () => { 去过.push("refresh"); } };
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("location", { pathname: "/customers", search: "?scope=mine&keyword=%E5%B8%82&page=2" });
    try {
      换客户页看法("board", 去, ["scope"]);
      换客户页看法("board", 去);
      expect(去过).toEqual([`/customers?${new URLSearchParams({ keyword: "市" })}`, `/customers?${new URLSearchParams({ scope: "mine", keyword: "市" })}`]);
      expect(document.cookie).toContain("customers-view=board");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("「我可见的」里有别人负责的；选「我负责的」只列本人负责的，带关键词照样按范围筛、条件里留着 scope", async () => {
    const 市管 = await 造人("mm", "marketing_mgr");
    await 建客户(市管, "市管自己的");
    // 市管手下一位销售负责的客户：按组织架构市管看得到这位，但负责人不是他
    const 下属 = await 造人("mmx", "sales", 市管.id);
    await 建客户(下属, "市场下属的");
    忘掉企业版范围();
    mocks.看法 = "list";
    const 全 = await 打开(市管);
    expect(全.filters.scope).toBe("visible");
    expect(全.total).toBe(2);
    const 我的 = await 打开(市管, { scope: "mine" });
    expect(我的.filters.scope).toBe("mine");
    expect(我的.total).toBe(1);
    for (const keyword of ["市", "市管自己的"]) {
      const 搜 = await 打开(市管, { scope: "mine", keyword });
      expect(搜.filters.scope, keyword).toBe("mine");
      expect(搜.total, keyword).toBe(1);
    }
  });
  it("在市场部门里（市场相关客户放开读、关键词走老路）：「我负责的」同样只列本人负责的，搜索也是", async () => {
    const 部 = await prisma.entDept.create({ data: { name: "市场部" } });
    const 市管 = await 造人("mm2", "marketing_mgr");
    await prisma.entMember.update({ where: { userId: 市管.id }, data: { deptId: 部.id } });
    await 建客户(市管, "市管自己的");
    // 市管建档、负责人是乙：按「市场相关客户」市管看得到（只读）
    const 建的 = await 建客户(乙, "市管建的");
    await prisma.customerCreator.create({ data: { customerId: 建的.id, userId: 市管.id } });
    忘掉企业版范围();
    mocks.看法 = "list";
    expect((await 打开(市管)).total).toBe(2);
    expect((await 打开(市管, { scope: "mine" })).total).toBe(1);
    const 搜 = await 打开(市管, { scope: "mine", keyword: "市管" });
    expect(搜.filters.scope).toBe("mine");
    expect(搜.total).toBe(1);
  });
});

describe("客户详情左侧名单：和「我负责的」对齐", () => {
  it("销售默认停在「我的」，「我的」总数 = 自己负责的；管理默认停在「全部」", async () => {
    mocks.user = { ...甲 };
    const 甲的 = ((await 以谁的身份(甲.id, () => 学员名单())) as ReactElement<{ data: CustomerRosterData; 默认页签?: string }>).props;
    expect(甲的.默认页签).toBe("我的");
    expect(甲的.data.mineTotal).toBe(4);
    mocks.user = { ...经理 };
    const 经理的 = ((await 以谁的身份(经理.id, () => 学员名单())) as ReactElement<{ data: CustomerRosterData; 默认页签?: string }>).props;
    expect(经理的.默认页签).toBe("全部");
  });
});

describe("左侧名单底下那句：写的数 = 点过去表格里的数", () => {
  it("销售停在「全部」（负责 + 参与，客户页没有一项能一次显示）：链到我负责的、数写我负责的", () => {
    expect(名单底句({ 页签: "全部", 默认页签: "我的", 全部总数: 60, 全部条数: 50, 我负责总数: 30, 我的条数: 30 })).toEqual({ href: "/customers?scope=mine", 条: 50, 名: "我负责的", 总: 30 });
    // 名单里已经摆全了：不写
    expect(名单底句({ 页签: "全部", 默认页签: "我的", 全部总数: 40, 全部条数: 40, 我负责总数: 30, 我的条数: 30 })).toBeNull();
  });
  it("销售停在「我的」：只在我负责的多于摆出来的时候写", () => {
    expect(名单底句({ 页签: "我的", 默认页签: "我的", 全部总数: 120, 全部条数: 50, 我负责总数: 80, 我的条数: 50 })).toEqual({ href: "/customers?scope=mine", 条: 50, 名: "我负责的", 总: 80 });
    expect(名单底句({ 页签: "我的", 默认页签: "我的", 全部总数: 120, 全部条数: 50, 我负责总数: 30, 我的条数: 30 })).toBeNull();
  });
  it("有管理范围：「全部」链 /customers（默认我可见的）写全部总数；「我的」链我负责的", () => {
    expect(名单底句({ 页签: "全部", 默认页签: "全部", 全部总数: 900, 全部条数: 50, 我负责总数: 3, 我的条数: 3 })).toEqual({ href: "/customers?scope=visible", 条: 50, 名: "全部", 总: 900 });
    expect(名单底句({ 页签: "我的", 默认页签: "全部", 全部总数: 900, 全部条数: 50, 我负责总数: 70, 我的条数: 50 })).toEqual({ href: "/customers?scope=mine", 条: 50, 名: "我负责的", 总: 70 });
  });
  it("连库对拍：销售名单「全部」那句落到的范围，客户页的总数 = 名单给的数；管理「全部」落到默认，总数 = 名单全部总数", async () => {
    type 名单属性 = { data: CustomerRosterData; 默认页签: "全部" | "我的" };
    for (const [谁, 页签] of [[甲, "全部"], [甲, "我的"], [经理, "全部"]] as const) {
      mocks.user = { ...谁 };
      const r = ((await 以谁的身份(谁.id, () => 学员名单())) as ReactElement<名单属性>).props;
      // 摆出来的条数当 0：逼它一定写这一句，只看数和链接对不对得上
      const 句 = 名单底句({ 页签, 默认页签: r.默认页签, 全部总数: r.data.total, 全部条数: 0, 我负责总数: r.data.mineTotal, 我的条数: 0 })!;
      const sp = Object.fromEntries(new URLSearchParams(句.href.split("?")[1] ?? ""));
      expect((await 打开(谁, sp)).total, `${谁.name} ${页签}`).toBe(句.总);
    }
  });
});

describe("市场视图下「重置」留着默认范围（#395 审查必修）", () => {
  it("重置在市场视图分支里带 scope 回列表，不走裸 reset", async () => {
    const { readFile } = await import("node:fs/promises");
    const v = await readFile("src/app/(app)/customers/CustomersView.tsx", "utf8");
    expect(v).toMatch(/市场视图 \? apply\(\{ \.\.\.\(Object\.fromEntries[^\n]*scope: 客户范围\?\.默认 \|\| "visible" \}\)/);
  });
});

describe("渠道运营没下属的没有「我可见的」（E-1618）", () => {
  const 范围格 = async (谁: 人) => (await 打开(谁)).客户范围!;
  it("各角色能选哪几项和默认", async () => {
    const 渠运 = await 造人("qy", "channel_ops");
    await 建客户(渠运);
    const 带人 = await 造人("qyd", "channel_ops");
    await 造人("qydx", "sales", 带人.id);
    const 市管 = await 造人("sg", "marketing_mgr");
    const 空手 = await 造人("ks", "sales");
    忘掉企业版范围();
    expect(await 范围格(渠运)).toMatchObject({ 选项: ["mine", "joined", "due"], 默认: "mine" });
    expect(await 范围格(空手)).toMatchObject({ 选项: ["mine", "joined", "due"], 默认: "joined" });
    expect(await 范围格(带人)).toMatchObject({ 默认: "visible" });
    expect(await 范围格(市管)).toMatchObject({ 默认: "visible" });
    expect((await 打开(渠运, { scope: "visible" })).filters.scope).toBe("mine");
  });
  it("原来「我可见的」里的客户逐位都在 我负责的 ∪ 我参与的 里（含自己建的、合并后留下的）", async () => {
    const 渠运 = await 造人("qy2", "channel_ops");
    await 建客户(渠运, "自己负责");
    const 建的 = await 建客户(乙, "我建给别人的");
    await prisma.customerCreator.create({ data: { customerId: 建的.id, userId: 渠运.id } });
    const 留下 = await 建客户(乙, "合并后留下的");
    await prisma.entCustomerMerge.create({ data: { kind: 客户单, status: 单已合并, fromId: "gone", intoId: 留下.id, fromCreatorId: 渠运.id, byUserId: 乙.id, fromName: "被并走的", detail: "{}" } });
    const 组 = await 建客户(乙, "进组的");
    await 挂项目(组.id, 乙, { 人: 渠运, 状态: "JOINED" });
    忘掉企业版范围();
    const 号 = (scope: string) => 以谁的身份(渠运.id, async () =>
      (await prisma.customer.findMany({ where: await 客户筛选条件({ scope }, 渠运.id), select: { id: true } })).map((r) => r.id));
    const 可见 = await 号("visible");
    const 两项 = new Set([...(await 号("mine")), ...(await 号("joined"))]);
    expect(可见.length).toBe(4);
    expect(可见.filter((i) => !两项.has(i))).toEqual([]);
  });
});

/** 待跟按「今天」算：两组用固定时钟，不跟着跑测试那天走 */
const 基 = new Date("2000-03-15T10:00:00+08:00").getTime();
const 拨钟 = () => { beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基); }); afterEach(() => { vi.useRealTimers(); }); };

describe("我待跟的（E-1615 / E-1618）", () => {
  拨钟();
  const 天 = 24 * 3600_000;
  const 排 = (customerId: string, owner: 人, 偏: number, done = false) =>
    prisma.followPlan.create({ data: { subject: "回访", plannedAt: new Date(基 + 偏 * 天), customerId, ownerId: owner.id, done } });
  const 列 = (谁: 人) => 以谁的身份(谁.id, async () =>
    (await prisma.customer.findMany({ where: await 客户筛选条件({ scope: "due" }, 谁.id), select: { id: true } })).map((r) => r.id).sort());
  /** 右上角名单「只看我的」里逾期和今天的客户 */
  const 名单 = async (谁: 人) => {
    mocks.user = { ...谁 };
    const p = await 以谁的身份(谁.id, () => 取计划页属性(mocks.user as never, { scope: "mine" }));
    const 事 = [...p.plans.map((x) => ({ c: x.customerId, o: x.ownerId, 时间: x.plannedAt })),
      ...p.tasks.map((x) => ({ c: x.customerId, o: x.ownerId, 时间: x.dueAt }))].filter((x) => x.o === 谁.id);
    const 行 = await prisma.project.findMany({ where: { id: { in: (p.项目下一步 ?? []).filter((x) => x.ownerId === 谁.id && !x.在公海).map((x) => x.id) } }, select: { customerId: true, nextStepAt: true } });
    const 组 = 分组([...事, ...行.map((x) => ({ c: x.customerId, 时间: x.nextStepAt!.toISOString() }))]);
    return [...new Set([...组.逾期, ...组.今天].map((x) => x.c!))].sort();
  };
  it("和名单「只看我的」同一批客户：过期和今天的算、一位一次；以后的、做完的、别人的不算；公海页看得到的带出", async () => {
    const [过期, 今天, 以后, 做完, 别人的事, 别人客户, 项目到期, 公海] = [await 建客户(甲), await 建客户(甲), await 建客户(甲), await 建客户(甲), await 建客户(甲), await 建客户(乙), await 建客户(甲), await 建客户(乙)];
    await 排(过期.id, 甲, -2);
    await 排(过期.id, 甲, -1);
    await prisma.task.create({ data: { title: "寄样", dueAt: new Date(基), customerId: 今天.id, ownerId: 甲.id } });
    await 排(以后.id, 甲, 3);
    await 排(做完.id, 甲, -1, true);
    await 排(别人的事.id, 乙, -1);
    // 别人负责、甲进了组看得到的客户上，甲自己的计划：算他的
    await 挂项目(别人客户.id, 乙, { 人: 甲, 状态: "JOINED" });
    await 排(别人客户.id, 甲, -1);
    await prisma.project.update({ where: { id: (await 挂项目(项目到期.id, 甲)).id }, data: { nextStepAt: new Date(基 - 天) } });
    await prisma.customerPool.create({ data: { customerId: 公海.id, reason: "手动" } });
    await 排(公海.id, 甲, -1);
    忘掉企业版范围();
    const 应 = [过期, 今天, 别人客户, 项目到期, 公海].map((c) => c.id).sort();
    expect(await 列(甲)).toEqual(应);
    expect(await 名单(甲)).toEqual(应);
    expect((await 打开(甲, { scope: "due" })).total).toBe(5);
    expect(await 问个数(甲)).toBe(5);
    // 页面不带这个数（客户页一次打开的查询条数上限），四个页签都靠上面那个小请求
    for (const scope of ["due", "mine"]) expect((await 打开(甲, { scope })).客户范围).not.toHaveProperty("待跟数");
    // 时钟可注入：拨到四天后，「以后」那位也到期了
    expect(await 以谁的身份(甲.id, () => 待跟客户ids(甲.id, new Date(基 + 4 * 天)))).toContain(以后.id);
    // 别线公海不带出
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: "内贸" } });
    await prisma.customer.update({ where: { id: 公海.id }, data: { bizLine: "外贸" } });
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { line: "外贸" } });
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 列(甲)).toEqual(应.filter((i) => i !== 公海.id));
  });

  it("只看得到项目、看不到客户的到期：「我待跟的」用仅项目小列表摆出、到期最久在前，个数按客户算、和名单对得上；不进接力", async () => {
    const [自己的, 旧, 新, 没到] = [await 建客户(甲), await 建客户(乙, "别家"), await 建客户(乙, "别家"), await 建客户(乙, "别家")];
    await 排(自己的.id, 甲, -1);
    const 到期项目 = async (customerId: string, 偏: number) =>
      prisma.project.update({ where: { id: (await 挂项目(customerId, 甲)).id }, data: { nextStepAt: new Date(基 + 偏 * 天), nextStepText: "回个价" } });
    await 到期项目(新.id, -1);
    await 到期项目(旧.id, -5);
    await 到期项目(旧.id, -2); // 一位两条到期：只算一次
    const 以后的 = await 到期项目(没到.id, 3);
    忘掉企业版范围();
    const 页 = await 打开(甲, { scope: "due" });
    expect(页.rows.map((r) => r.id)).toEqual([自己的.id]); // 客户可见范围不放开
    expect(页.仅项目行!.map((r) => r.id)).toEqual([旧.id, 新.id]);
    for (const 不带 of ["回个价", "1370000"]) expect(JSON.stringify(页.仅项目行)).not.toContain(不带);
    expect(await 问个数(甲)).toBe(3);
    expect(await 名单(甲)).toEqual([自己的.id, 旧.id, 新.id].sort());
    // 别的页签：仅项目照旧全摆（不按到期收）；「我参与的」照旧不摆
    expect((await 打开(甲, { scope: "mine" })).仅项目行!.map((r) => r.id).sort()).toEqual([旧.id, 新.id, 没到.id].sort());
    expect((await 打开(甲, { scope: "joined" })).仅项目行).toBeUndefined();
    // 筛了别的（不在白名单里）：仅项目这块照旧不参与
    expect((await 打开(甲, { scope: "due", grade: "A" })).仅项目行).toBeUndefined();
    mocks.user = { ...甲 };
    const 队 = await 以谁的身份(甲.id, async () => ((await (await 下一位路由(new NextRequest("http://x/api/customers/due-next?href=%2Fcustomers%3Fscope%3Ddue"))).json()) as { ids: string[] }).ids);
    expect(队).toEqual([自己的.id]);
    // 改了下一步时间，个数跟着变；别人拿不到我的数
    expect(await 问个数(乙)).toBe(0);
    await prisma.project.update({ where: { id: 以后的.id }, data: { nextStepAt: new Date(基) } });
    expect(await 问个数(甲)).toBe(4);
  });

  it("接着填下一位：次序照列表当前排序、跨页；跳过刚填的和不再到期的；走到头算跳过没记的", async () => {
    const 们 = [await 建客户(甲, "丙"), await 建客户(甲, "甲"), await 建客户(甲, "乙")];
    for (const c of 们) await 排(c.id, 甲, -1);
    忘掉企业版范围();
    mocks.user = { ...甲 };
    const 取 = (href?: string) => 以谁的身份(甲.id, async () =>
      ((await (await 下一位路由(new NextRequest(`http://x/api/customers/due-next${href ? `?href=${encodeURIComponent(href)}` : ""}`))).json()) as { ids: string[] }).ids);
    const 队 = await 取("/customers?scope=due&sort=no-desc&page=9");
    expect(队).toEqual([...们].reverse().map((c) => c.id));
    expect(await 取("/customers?scope=due&sort=no-asc")).toEqual(们.map((c) => c.id));
    expect(await 取("/customers?scope=mine")).toEqual([]);
    await prisma.followPlan.updateMany({ where: { customerId: 队[1] }, data: { done: true } });
    const 还要 = new Set(await 取());
    expect(挑下一位(队, 队[0], 还要, [队[0]])).toEqual({ 下: 队[2], 漏: 0 });
    expect(挑下一位(队, 队[2], 还要, [队[2]])).toEqual({ 下: null, 漏: 1 });
    expect(挑下一位(队, 队[2], 还要, [队[0], 队[2]])).toEqual({ 下: null, 漏: 0 });
  });
});

describe("接力（due-next）：记不了沟通的跳过、拿不到别人的", () => {
  拨钟();
  const 排 = (customerId: string, owner: 人) =>
    prisma.followPlan.create({ data: { subject: "回访", plannedAt: new Date(基 - 24 * 3600_000), customerId, ownerId: owner.id } });
  const 请求 = (href?: string) => 下一位路由(new NextRequest(`http://x/api/customers/due-next${href ? `?href=${encodeURIComponent(href)}` : ""}`));
  /** 两条路都要：带列表地址（排队）和不带（现在还到期的） */
  const 取两路 = async (谁: 人) => {
    mocks.user = { ...谁 };
    忘掉企业版范围();
    return 以谁的身份(谁.id, async () => {
      const 出: string[][] = [];
      for (const href of ["/customers?scope=due", undefined]) 出.push(((await (await 请求(href)).json()) as { ids: string[] }).ids.sort());
      return 出;
    });
  };

  it("只能看、不能记沟通的跳过（公海没可记项目、虚线下属没进组）；进了组能记的照接；名单里都还在", async () => {
    const 下属 = await 造人("xs", "sales");
    await prisma.entMember.update({ where: { userId: 下属.id }, data: { dottedManagerId: 甲.id } }); // 虚线上级：只能看
    const [自己的, 公海, 只看, 进组] = [await 建客户(甲), await 建客户(甲), await 建客户(下属), await 建客户(下属)];
    await prisma.customerPool.create({ data: { customerId: 公海.id, reason: "手动" } });
    await 挂项目(进组.id, 下属, { 人: 甲, 状态: "JOINED" });
    for (const c of [自己的, 公海, 只看, 进组]) await 排(c.id, 甲);
    const 应 = [自己的.id, 进组.id].sort();
    expect(await 取两路(甲)).toEqual([应, 应]);
    expect((await 打开(甲, { scope: "due" })).total).toBe(4);
  });

  it("别人名下：只给本人的事，别人的计划和客户一位都不给", async () => {
    const 别人的 = await 建客户(乙);
    await 排(别人的.id, 乙);
    expect(await 取两路(甲)).toEqual([[], []]);
  });

  it("别线公海：公海按业务线开着时，别线公海客户两路都不给", async () => {
    const 公海 = await 建客户(乙);
    await prisma.customerPool.create({ data: { customerId: 公海.id, reason: "手动" } });
    await 排(公海.id, 甲);
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: "内贸" } });
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { line: "外贸" } });
    await prisma.customer.update({ where: { id: 公海.id }, data: { bizLine: "外贸" } });
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache();
    expect(await 取两路(甲)).toEqual([[], []]);
  });

  it("没登录：401，不回任何 id、不回个数", async () => {
    await 排((await 建客户(甲)).id, 甲);
    mocks.user = null as never;
    const 数 = await 下一位路由(new NextRequest("http://x/api/customers/due-next?count=1"));
    expect([数.status, await 数.json()]).toEqual([401, { error: "未登录" }]);
    for (const href of ["/customers?scope=due", undefined]) {
      const r = await 请求(href);
      expect(r.status).toBe(401);
      expect(await r.json()).not.toHaveProperty("ids");
    }
  });

  it("岗位账号（管理员，只能看）：自己名下到期的、别人的都不进接力", async () => {
    const 管 = await 造人("gl", "admin");
    await 排((await 建客户(管)).id, 管);
    await 排((await 建客户(甲)).id, 甲);
    expect(await 取两路(管)).toEqual([[], []]);
  });
});
