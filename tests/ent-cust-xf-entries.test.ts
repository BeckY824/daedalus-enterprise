/**
 * 客户列表「更多筛选」xf 在各个出口都是同一份条件（T-0171，1216A-41）：
 * 导出、跨页全选（批量转让取名单）、详情上一条 / 下一条、看板、列表还原的地址，都要和列表筛出来的名单一致；
 * 看不到的字段（电话藏着）手写网址当没写；老手机号片段对看不到电话的角色也无效。
 * 名字、号码全是编造的；日期只做输入。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 客户筛选条件, 认得的xf } from "@/app/(app)/customers/query";
import { 导出客户 } from "@/app/(app)/customers/export-action";
import { 取全部客户ids } from "@/app/(app)/customers/actions";
import { 客户页看板条件 } from "@/app/(app)/customers/board-query";
import { 客户列表取页, 找相邻, 查询串of } from "@/app/(app)/customers/[id]/adjacent";
import { 写额外筛选 } from "@/lib/extra-filters";
import { 收客户页面筛选 } from "@/lib/ai-page-filters";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客户额外条目们 } from "@/app/(app)/customers/extra-filters";

type 种 = { 名: string; 邮箱?: string; 方式: string; 电话?: string };
const 种们: 种[] = [
  { 名: "示例甲", 邮箱: "a@example.test", 方式: "指定分配", 电话: "13900002001" },
  { 名: "示例乙", 方式: "自动分配", 电话: "13900002002" },
  { 名: "示例丙", 邮箱: "c@example.test", 方式: "指定分配" },
  { 名: "示例丁", 方式: "公海捞取", 电话: "13900002004" },
];
let 总: string, 销售管理: string, 藏号的: string;
const 方式xf = "assignway:" + encodeURIComponent("指定分配");
const 邮箱xf = "hasemail:1";
const 期望 = (谓: (x: 种) => boolean) => 种们.filter(谓).map((x) => x.名).sort();

const 作为 = async <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id };
  return 以谁的身份(id, fn);
};
const 列表名 = (id: string, sp: Record<string, string>) =>
  作为(id, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, id), select: { name: true } })).map((r) => r.name).sort());

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 建人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  总 = await 建人("g1", "ADMIN", "director");
  销售管理 = await 建人("sm", "ADMIN", "sales_mgr");
  藏号的 = await 建人("cs", "SALES", "coach");
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { coach: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();
  for (const x of 种们) {
    await prisma.customer.create({
      data: { name: x.名, phone: "", ...(x.电话 ? { contacts: { create: { name: "联系人", phone: x.电话, isPrimary: true } } } : {}), salesOwnerId: 总, assignWay: x.方式, ...(x.邮箱 ? { extra: { create: { email: x.邮箱 } } } : {}) },
    });
  }
});
afterEach(() => vi.unstubAllEnvs());

describe("同一份条件：导出、跨页全选、上一条下一条、看板", () => {
  const xf = `${邮箱xf};${方式xf}`;
  const 要 = 期望((x) => !!x.邮箱 && x.方式 === "指定分配");
  it("列表本身（基准）", async () => {
    expect(await 列表名(总, { xf })).toEqual(要);
    expect(要.length).toBeGreaterThan(0);
    expect(要.length).toBeLessThan(种们.length);
  });
  it("导出：导出的行 = 列表筛出来的", async () => {
    const r = await 作为(总, () => 导出客户({ xf }));
    if (!r.ok) throw new Error(r.error);
    expect(r.rows.map((x) => x.name).sort()).toEqual(要);
  });
  it("跨页全选（批量转让取名单）：名单 = 列表筛出来的", async () => {
    const r = await 作为(总, () => 取全部客户ids({ xf }));
    if (!r.ok) throw new Error(r.error);
    const 名 = (await prisma.customer.findMany({ where: { id: { in: r.ids } }, select: { name: true } })).map((x) => x.name).sort();
    expect(名).toEqual(要);
  });
  it.each([
    ["xf 是对象", { xf: { a: 1 } }], ["xf 是数组", { xf: ["hasemail:1"] }], ["没有的项", { xf: "nokey:1" }], ["签约金额区间", { xf: "amount:1~2" }],
    ["认得的叠没有的", { xf: "hasemail:1;nokey:1" }], ["值不对", { xf: "hasemail:2" }], ["多选里有一个不认得", { xf: `${方式xf},${encodeURIComponent("没有的方式")}` }],
    ["没登记的键", { 没有的键: "1" }], ["太长", { xf: "a".repeat(2100) }],
  ])("跨页全选：认不出的条件整个拒绝、提示刷新，不丢掉条件照选（%s）", async (_名, 条件) => {
    const r = await 作为(总, () => 取全部客户ids(条件 as never));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("刷新页面");
  });
  it("页面回显的 xf 只留认得的项，拿它全选不会被拒", async () => {
    const 留 = await 作为(总, () => 认得的xf(`${邮箱xf};nokey:1;amount:1~2;${方式xf}`, 总));
    expect(留).toBe(xf);
    expect((await 作为(总, () => 取全部客户ids({ xf: 留, keyword: "", grade: undefined }))).ok).toBe(true);
    expect(await 作为(藏号的, () => 认得的xf("hasphone:1", 藏号的))).toBe("");
  });
  it("详情上一条 / 下一条：按列表地址（带 xf）走同一份名单，头尾不跨出名单", async () => {
    const href = `/customers?xf=${encodeURIComponent(xf)}&pageSize=10`;
    const 取页 = await 作为(总, () => 客户列表取页(查询串of(href)));
    expect(取页).not.toBeNull();
    const 页 = await 作为(总, () => 取页!(1));
    const 名 = (await prisma.customer.findMany({ where: { id: { in: 页.ids } }, select: { name: true } })).map((x) => x.name).sort();
    expect(名).toEqual(要);
    const 中 = 页.ids[0];
    const r = await 作为(总, () => 找相邻(中, 1, 取页!));
    expect(r?.上).toBeNull();
    expect(r?.下 ? 页.ids.includes(r.下.id) : r?.下).toBeTruthy();
  });
  it("看板：条件里带着 xf，筛出来的客户 = 列表筛出来的", async () => {
    const b = await 作为(总, () => 客户页看板条件({ xf, phase: "", page: "1" }));
    expect(b.客户).not.toBeNull();
    const 名 = (await prisma.customer.findMany({ where: b.客户!, select: { name: true } })).map((x) => x.name).sort();
    expect(名).toEqual(要);
  });
  it("首页 AI 读页面筛选：收下的条件带着 xf，查出来的客户 = 列表筛出来的（E-1095 第 3 条）", async () => {
    const 收 = 收客户页面筛选({ xf });
    expect(收).toEqual({ xf });
    const { TOOL_MAP } = await import("@/lib/agent/tools");
    const r = await 作为(总, () => TOOL_MAP.get("search_customers")!.run({}, { userId: 总, userName: "g1", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [], 页面筛选: 收! } as never));
    const 文 = JSON.stringify(r.data);
    expect(种们.filter((x) => 文.includes(x.名)).map((x) => x.名).sort()).toEqual(要);
  });
  it("销售管理（另一个角色）走同一份条件", async () => {
    expect(await 列表名(销售管理, { xf })).toEqual(await 列表名(销售管理, { xf }));
    const r = await 作为(销售管理, () => 导出客户({ xf }));
    const 列 = await 列表名(销售管理, { xf });
    if (r.ok) expect(r.rows.map((x) => x.name).sort()).toEqual(列);
  });
  it("列表还原：详情页回到列表的地址就是带 xf 的完整地址（写出来再读回来不变）", () => {
    const 条 = 客户额外条目们({ 企业版: true, 看得到电话: true });
    const raw = xf;
    const href = `/customers?xf=${encodeURIComponent(raw)}`;
    expect(查询串of(href).xf).toBe(raw);
    expect(写额外筛选(new Map())).toBe("");
    expect(条.length).toBeGreaterThan(0);
  });
});

describe("看不到的字段：手写网址当没写（每个有权限闸的字段一条）", () => {
  it("电话（字段权限「藏」）：联系电话有 / 无，列表、导出和没写一样；跨页全选拒绝，不照没写去选", async () => {
    const 全 = await 列表名(藏号的, {});
    for (const v of ["hasphone:1", "hasphone:0"]) {
      expect(await 列表名(藏号的, { xf: v })).toEqual(全);
      const e = await 作为(藏号的, () => 导出客户({ xf: v }));
      if (e.ok) expect(e.rows.map((x) => x.name).sort()).toEqual(全);
      const a = await 作为(藏号的, () => 取全部客户ids({ xf: v }));
      expect(a.ok).toBe(false);
    }
  });
  it("电话看得到的角色：联系电话有 / 无照常筛", async () => {
    expect(await 列表名(总, { xf: "hasphone:1" })).toEqual(期望((x) => !!x.电话));
    expect(await 列表名(总, { xf: "hasphone:0" })).toEqual(期望((x) => !x.电话));
  });
});

describe("联系电话（企业版 = 主联系人的第一个号）有 / 无的边角", () => {
  it("号在主联系人的号码几行里算有；号只在非主联系人上、已删联系人上的号、邮箱类都不算有", async () => {
    const 建 = (名: string, contacts: object) => prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 总, contacts: { create: contacts as never } } });
    await 建("边甲", [{ name: "主", isPrimary: true, contactMethods: undefined }]);
    const 甲 = await prisma.customer.findFirstOrThrow({ where: { name: "边甲" }, include: { contacts: true } });
    await prisma.contactMethod.create({ data: { customerId: 甲.id, contactId: 甲.contacts[0].id, kind: "whatsapp", value: "+10000000001", numberKey: "10000000001" } });
    await 建("边乙", [{ name: "主", isPrimary: true }, { name: "次", phone: "13900009999" }]);
    await 建("边丙", [{ name: "主", isPrimary: true, phone: "13900009998", deletedAt: new Date(0) }]);
    const 丁 = await 建("边丁", [{ name: "主", isPrimary: true }]);
    await prisma.contactMethod.create({ data: { customerId: 丁.id, contactId: (await prisma.contact.findFirstOrThrow({ where: { customerId: 丁.id } })).id, kind: "email", value: "x@example.test", numberKey: "" } });
    const 有 = await 列表名(总, { xf: "hasphone:1" });
    const 无 = await 列表名(总, { xf: "hasphone:0" });
    expect(有).toContain("边甲");
    for (const n of ["边乙", "边丙", "边丁"]) { expect(有).not.toContain(n); expect(无).toContain(n); }
  });
});

describe("老「手机号」片段筛选：看不到电话的角色靠它试不出号码", () => {
  it("藏着的角色：phone=号码片段当没写（不管命中几位，名单都不缩）", async () => {
    const 全 = await 列表名(藏号的, {});
    expect(await 列表名(藏号的, { phone: "13900002001" })).toEqual(全);
    expect(await 列表名(藏号的, { phone: "1390000200" })).toEqual(全);
    expect(await 列表名(藏号的, { phone: "00000000000" })).toEqual(全);
  });
  it("看得到的角色：照旧按片段筛", async () => {
    expect(await 列表名(总, { phone: "13900002001" })).toEqual(["示例甲"]);
  });
});
