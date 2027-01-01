import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 客户筛选条件, 客户行字段, 成列表行 } from "@/lib/enterprise/customer-list-query";
import { 拼地址 } from "@/lib/biz-core/customer-v2";
import { 有值 } from "@/lib/empty-value";
let 总: string, 教练: string;
const 行们 = (id: string, sp: object) => { mocks.user = { ...mocks.user, id }; return 以谁的身份(id, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp as never, id), select: 客户行字段 })).map((r) => 成列表行(r as never, (p) => p))); };
const 名 = async (id: string, sp: object) => (await 行们(id, sp)).map((r) => r.name).sort();
const 建 = (name: string, d: object = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 总, ...d } as never });
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  const 人 = async (e: string, role: string, bizRole: string) => { const id = (await prisma.user.create({ data: { email: e, name: e, title: "", role, password: "x" } })).id; await prisma.entMember.create({ data: { userId: id, bizRole } }); return id; };
  总 = await 人("g", "ADMIN", "director"); 教练 = await 人("c", "SALES", "coach");
  await setSetting(规则.字段权限.key, true); await setSetting(字段权限key, { 电话: { coach: "藏" } });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => vi.unstubAllEnvs());
async function 对拍(键: string, 取: (r: Awaited<ReturnType<typeof 行们>>[number]) => string | null | undefined) {
  const 全 = await 行们(总, {});
  expect(await 名(总, { xf: `${键}:1` }), "有").toEqual(全.filter((r) => 有值(取(r))).map((r) => r.name).sort());
  expect(await 名(总, { xf: `${键}:0` }), "无").toEqual(全.filter((r) => !有值(取(r))).map((r) => r.name).sort());
}
const 法 = async (cid: string, kind: string, value: string) => { const c = await prisma.contact.findFirstOrThrow({ where: { customerId: cid } }); await prisma.contactMethod.create({ data: { customerId: cid, contactId: c.id, kind, value, numberKey: value } }); };
describe("审查", () => {
  it("R1 邮箱列 = 筛选", async () => { const a = await 建("甲", { contacts: { create: { name: "主", isPrimary: true } } }); await 法(a.id, "email", "a@example.test"); await 建("乙"); await 对拍("hasemail", (r) => r.colEmail); });
  it("R1 微信列 = 筛选", async () => { const a = await 建("甲", { contacts: { create: { name: "主", isPrimary: true } } }); await 法(a.id, "wechat", "wx_example"); await 建("乙"); await 对拍("haswechat", (r) => r.colWechat); });
  it("R2 藏号角色 haswhatsapp 当没写", async () => {
    await 建("甲", { extra: { create: { whatsapp: "+10000000001" } } }); await 建("乙");
    const 全 = await 名(教练, {}); console.log("教练看得到", 全);
    expect(await 名(教练, { xf: "haswhatsapp:1" })).toEqual(全);
  });
  it("R3 都没标主：最早建的没号、后建的有号", async () => {
    const a = await 建("甲"); await prisma.contact.create({ data: { customerId: a.id, name: "早", isPrimary: false, createdAt: new Date(0) } });
    await prisma.contact.create({ data: { customerId: a.id, name: "晚", isPrimary: false, phone: "13900000001", createdAt: new Date(86400000) } });
    await 对拍("hasphone", (r) => r.phone);
  });
  it("R3b 标了两位主：早的没号晚的有号", async () => {
    const a = await 建("甲"); await prisma.contact.create({ data: { customerId: a.id, name: "早", isPrimary: true, createdAt: new Date(0) } });
    await prisma.contact.create({ data: { customerId: a.id, name: "晚", isPrimary: true, phone: "13900000001", createdAt: new Date(86400000) } });
    await 对拍("hasphone", (r) => r.phone);
  });
  it("R4 地址列 = 筛选", async () => { await 建("甲", { addrCountry: "中国", addrProvince: "示例省", addrCity: "示例市" }); await 建("乙", { addrDetail: "示例路 1 号" }); await 建("丙"); await 对拍("hasaddress", (r) => 拼地址(r)); });
  it("R5 字典改名 / 加项后分配方式能筛", async () => {
    await prisma.entDictItem.create({ data: { id: "d-x", kind: "assign", name: "示例新方式", sort: 99, active: true } as never });
    await 建("甲", { assignWay: "示例新方式" }); await 建("乙", { assignWay: "指定分配" });
    expect(await 名(总, { xf: "assignway:" + encodeURIComponent("示例新方式") })).toEqual(["甲"]);
  });
  it("R6 占位横线算没填", async () => { await 建("甲", { extra: { create: { email: "-" } } }); await 对拍("hasemail", (r) => r.colEmail); });
  it("T4 北京日界线", async () => {
    for (const [n, t] of [["a前", "2000-03-09T15:59:59.999Z"], ["b起", "2000-03-09T16:00:00.000Z"], ["c止", "2000-03-10T15:59:59.999Z"], ["d后", "2000-03-10T16:00:00.000Z"]]) await 建(n, { lastFollowAt: new Date(t), expectedSignAt: new Date(t) });
    expect(await 名(总, { xf: "lastfollow:2000-03-10~2000-03-10" })).toEqual(["b起", "c止"]);
    expect(await 名(总, { xf: "expectedsign:2000-03-10~2000-03-10" })).toEqual(["b起", "c止"]);
  });
  it("T2 坏参数不报错", async () => {
    await 建("甲");
    for (const xf of ["assignway:%E0%A4%A", "lastfollow:9999-99-99~", "lastfollow:0000-00-00~", "lastfollow:1999-12-31~", "hasphone:1".repeat(500), "\u0000:\u0000", "__proto__:1", "constructor:1", ["hasemail:1", "hasemail:0"], { a: 1 }, 5]) expect(Array.isArray(await 名(总, { xf })), String(xf).slice(0, 30)).toBe(true);
  });
  it("T5 团队版不带 xf 条件不变；企业项不认", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect(JSON.stringify((await 客户筛选条件({ xf: "assignway:" + encodeURIComponent("指定分配") }, 总)))).toBe(JSON.stringify(await 客户筛选条件({}, 总)));
  });
});
