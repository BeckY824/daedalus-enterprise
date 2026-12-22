/**
 * T-0171 对拍：「更多筛选」有 / 无四项（邮箱、微信、联系电话、地址）和签约金额区间，按不同身份各跑一遍，结果 = 同一身份不带筛选的名单逐行按列上显示的值算。
 * 身份：总管理、销售、销售管理（名下有停用的下级）、「我参与的」、限业务线的人看公海页签（别线公海客户不出）、藏电话的人。
 * 每个身份比：编号集合、计数、每页 20 条翻完拼起来（次序同不带筛选时、不重不漏）、叠关键词、有 + 无 = 全部。
 * 另有几条点名的边角和 1,500 / 12,000 位例外。名字、号码全是编造的；时间用固定起点。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 客户筛选条件, 客户行字段, 客户排序, 成列表行, 金额排序ids, type 客户条件 } from "@/app/(app)/customers/query";
import { 导出客户 } from "@/app/(app)/customers/export-action";
import { 客户页看板条件 } from "@/app/(app)/customers/board-query";
import { 收客户页面筛选 } from "@/lib/ai-page-filters";
import { 拼地址 } from "@/lib/enterprise/customer-v2";
import { 有值 } from "@/lib/empty-value";

function 种子随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const 起点 = 946_684_800_000;
const 值池 = [null, "", "-", "—", "  ", "　", "a@example.test", "wx_example", "13900000001", "+10000000002", "待定"];
const 国家池 = [null, "", "中国", "China", "中國", "美国", "示例国"];
const 格池 = [null, "", " ", "示例省", "示例市"];
type 身份 = { id: string; role: string };
let 总: 身份, 销: 身份, 管: 身份, 停: 身份, 旁: 身份, 线人: 身份, 藏: 身份;

const 作为 = <T,>(谁: 身份, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, ...谁 }; return 以谁的身份(谁.id, fn); };
const 序 = 客户排序(undefined) as { createdAt?: "desc"; id?: "desc" }[];
const 取编号 = (谁: 身份, sp: 客户条件) => 作为(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁.id), orderBy: 序, select: { id: true } })).map((r) => r.id));
const 取行 = (谁: 身份, sp: 客户条件) => 作为(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁.id), orderBy: 序, select: 客户行字段 })).map((r) => 成列表行(r as never, (p) => p)));
type 行 = Awaited<ReturnType<typeof 取行>>[number];
const 项们: [string, (r: 行) => string | null | undefined][] = [["hasemail", (r) => r.colEmail], ["haswechat", (r) => r.colWechat], ["hasphone", (r) => r.phone], ["hasaddress", (r) => 拼地址(r)]];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  const 人 = async (e: string, role: string, bizRole: string, 补: object = {}, active = true): Promise<身份> => {
    const id = (await raw.user.create({ data: { email: e, name: e, title: "", role, password: "x", active } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole, ...补 } });
    return { id, role };
  };
  总 = await 人("g", "ADMIN", "director");
  管 = await 人("m", "SALES", "sales_mgr");
  销 = await 人("s", "SALES", "sales", { managerId: 管.id });
  停 = await 人("off", "SALES", "sales", { managerId: 管.id }, false);
  旁 = await 人("o", "SALES", "sales");
  线人 = await 人("l", "SALES", "sales", { line: "内贸" });
  藏 = await 人("c", "SALES", "coach");
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { coach: "藏" } });
  await setSetting("enterprise.pool_by_line.on", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

async function 造随机(n: number) {
  for (let i = 0; i < n; i++) {
    const 随 = 种子随机(7000 + i);
    const 选 = <T,>(a: readonly T[]) => a[Math.floor(随() * a.length)];
    const 主人 = 选([总, 销, 停, 旁, 线人]);
    const c = await raw.customer.create({ data: {
      name: `客户${String(i).padStart(3, "0")}`, shortName: i % 4 === 0 ? `别称${i}` : null, phone: "", salesOwnerId: 主人.id, createdAt: new Date(起点 + Math.floor(i / 3) * 1000), // 三位一刻，靠编号定先后
      bizLine: 选(["内贸", "外贸", null]), addrCountry: 选(国家池), addrProvince: 选(格池), addrCity: 选(格池), addrDistrict: 选(格池),
      ...(随() < 0.5 ? { extra: { create: { email: 选(值池), wechat: 选(值池) } } } : {}),
    } });
    if (i % 3 === 0) await raw.customerPool.create({ data: { customerId: c.id } });
    else if (i % 5 === 0) {
      const p = await raw.project.create({ data: { name: `项目${i}`, customerId: c.id, ownerId: 主人.id, creatorId: 主人.id } });
      if (主人 !== 销) await raw.projectMember.create({ data: { projectId: p.id, userId: 销.id, inviteStatus: "JOINED" } });
    }
    const 个数 = Math.floor(随() * 4), 主法 = 选(["无主", "一主", "两主"] as const);
    for (let k = 0; k < 个数; k++) {
      const t = await raw.contact.create({ data: { customerId: c.id, name: `联${k}`, phone: 选(值池), isPrimary: 主法 === "无主" ? false : 主法 === "一主" ? k === 0 : 随() < 0.6, createdAt: new Date(起点 + Math.floor(随() * 4) * 1000), ...(随() < 0.2 ? { deletedAt: new Date(起点) } : {}) } });
      for (let m = 0, 法数 = Math.floor(随() * 4); m < 法数; m++)
        await raw.contactMethod.create({ data: { customerId: c.id, contactId: t.id, kind: 选(["email", "wechat", "phone", "landline", "whatsapp"]), value: 选(值池) ?? "", numberKey: `${i}-${k}-${m}`, createdAt: new Date(起点 + Math.floor(随() * 4) * 1000) } });
    }
    if (随() < 0.2) await raw.contactMethod.create({ data: { customerId: c.id, kind: 选(["email", "wechat", "phone"]), value: "own@example.test", numberKey: `own-${i}` } }); // 客户本身的号，列上不显示
  }
}

describe("按身份对拍", () => {
  it("六种身份 × 四项：集合、计数、翻页次序、叠关键词、有 + 无 = 全部", async () => {
    await 造随机(240);
    const 圈们: [string, 身份, 客户条件, number][] = [["总管理", 总, {}, 100], ["销售", 销, {}, 15], ["销售管理（含停用下级）", 管, {}, 40], ["我参与的", 销, { scope: "joined" }, 5], ["限线的人看公海", 线人, { pool: "1" }, 20], ["藏电话的人", 藏, { pool: "1" }, 20]];
    for (const [名, 谁, 底, 至少] of 圈们) {
      const 全 = await 取行(谁, 底);
      expect(全.length, `${名} 要有样本`).toBeGreaterThanOrEqual(至少);
      if (谁 === 管) expect(全.some((r) => r.salesOwnerId === 停.id), "停用下级的客户要在里面").toBe(true);
      if (谁 === 线人) expect(全.some((r) => (r as { 业务线?: string }).业务线 === "外贸")).toBe(false);
      for (const [键, 取] of 项们) {
        if (谁 === 藏 && 键 === "hasphone") {
          for (const v of [1, 0]) expect(await 取编号(谁, { ...底, xf: `hasphone:${v}` }), "藏电话的人手写当没写").toEqual(全.map((r) => r.id));
          continue;
        }
        const 得: string[][] = [];
        for (const v of [1, 0]) {
          const sp = { ...底, xf: `${键}:${v}` }, 要 = 全.filter((r) => 有值(取(r)) === (v === 1)).map((r) => r.id);
          const 实 = await 取编号(谁, sp);
          expect(实, `${名} ${sp.xf} 集合和次序`).toEqual(要);
          const 页们: string[] = [];
          await 作为(谁, async () => {
            const where = await 客户筛选条件(sp, 谁.id);
            expect(await prisma.customer.count({ where }), `${名} ${sp.xf} 计数`).toBe(要.length);
            for (let p = 0; p * 20 < 要.length + 20; p++) 页们.push(...(await prisma.customer.findMany({ where, orderBy: 序, skip: p * 20, take: 20, select: { id: true } })).map((r) => r.id));
          });
          expect(页们, `${名} ${sp.xf} 翻页`).toEqual(要);
          for (const keyword of ["客户1", "别称"]) {
            const 只词 = new Set(await 取编号(谁, { ...底, keyword }));
            expect(await 取编号(谁, { ...sp, keyword }), `${名} ${sp.xf} 叠「${keyword}」`).toEqual(要.filter((id) => 只词.has(id)));
          }
          得.push(实);
        }
        expect(得[0].length + 得[1].length, `${名} ${键} 有 + 无`).toBe(全.length);
      }
    }
    // 别线公海客户：不限线的人看得到、限线的人看不到
    const 外 = new Set((await raw.customer.findMany({ where: { bizLine: "外贸", pool: { isNot: null } }, select: { id: true } })).map((r) => r.id));
    expect((await 取编号(线人, { pool: "1", xf: "hasemail:0" })).filter((id) => 外.has(id))).toEqual([]);
    expect((await 取编号(总, { pool: "1", xf: "hasemail:0" })).filter((id) => 外.has(id)).length).toBeGreaterThan(0);
  }, 170_000);
});

describe("点名的边角", () => {
  const 建 = async (name: string, d: object = {}) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: 总.id, ...d } })).id;
  const 联 = async (customerId: string, isPrimary: boolean, 号: Record<string, string> = {}, d: object = {}) => {
    const t = await raw.contact.create({ data: { customerId, name: "联", isPrimary, ...d } });
    for (const [kind, value] of Object.entries(号)) await raw.contactMethod.create({ data: { customerId, contactId: t.id, kind, value, numberKey: value } });
  };
  const 名 = async (xf: string, 补: 客户条件 = {}, 谁 = 总) => 作为(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件({ xf, ...补 }, 谁.id), select: { name: true } })).map((r) => r.name).sort());
  it("第二位联系人、已删主联系人、怪值、客户本身的号、只有档案、只有主表电话", async () => {
    await 联(await 建("第二位有"), true); await 联((await raw.customer.findFirstOrThrow({ where: { name: "第二位有" } })).id, false, { email: "b@example.test" });
    const 删 = await 建("主删了"); await 联(删, true, {}, { deletedAt: new Date(起点) }); await 联(删, false, { email: "c@example.test" });
    for (const [n, v] of [["横线", "-"], ["全角空格", "　"], ["占位词", "待定"]]) await 联(await 建(n), true, { email: v });
    await raw.contactMethod.create({ data: { customerId: await 建("客户本身"), kind: "email", value: "d@example.test", numberKey: "d" } });
    await 联(await 建("档案有", { extra: { create: { email: "e@example.test" } } }), true);
    await 建("没联系人档案有", { extra: { create: { email: "f@example.test" } } });
    const 二 = await 建("第二位主表电话"); await 联(二, true); await 联(二, false, {}, { phone: "13900000009" });
    expect(await 名("hasemail:1")).toEqual(["主删了", "档案有", "没联系人档案有"].sort());
    expect(await 名("hasemail:0")).toEqual(["第二位有", "横线", "全角空格", "占位词", "客户本身", "第二位主表电话"].sort());
    expect(await 名("hasphone:1")).toEqual([]);
    expect(await 名("hasphone:0")).toContain("第二位主表电话");
  });
  it("地址只有国家：国内叫法算无，别的国家算有", async () => {
    await 建("甲", { addrCountry: "中国" }); await 建("乙", { addrCountry: "China" }); await 建("丙", { addrCountry: "示例国" });
    expect(await 名("hasaddress:0")).toEqual(["甲", "乙"].sort());
    expect(await 名("hasaddress:1")).toEqual(["丙"]);
  });
  const 签 = async (name: string, 们: [number, string | null, number?][]) => {
    const id = await 建(name);
    for (const [amount, currency, amountExact] of 们) await raw.contract.create({ data: { customerId: id, amount, signedAt: new Date(起点), ...(currency ? { money: { create: { currency, amountExact } } } : {}) } as never });
    return id;
  };
  it("金额区间：只算当前币种、按客户加总、两头都算；导出和看板同一种币种；藏金额的人手写当没写", async () => {
    await 签("人民币一五〇", [[100, null], [50, "CNY"]]); await 签("美元一五〇", [[150, "USD"]]); await 签("人民币一〇〇", [[100, "CNY"]]); await 签("人民币二〇〇", [[200, null]]);
    await 签("人民币二〇一", [[201, null]]); await 签("九九", [[99, null]]); await 签("零点三美元", [[0, "USD", 0.1], [0, "USD", 0.2]]); await 建("没签约");
    const 要 = ["人民币一五〇", "人民币一〇〇", "人民币二〇〇"].sort();
    expect(await 名("amount:100~200", { sortCurrency: "CNY" })).toEqual(要);
    expect(await 名("amount:100~200")).toEqual(要);
    expect(await 名("amount:200~100")).toEqual(要);
    expect(await 名("amount:100~200", { sortCurrency: "USD" })).toEqual(["美元一五〇"]);
    expect(await 名("amount:~0.3", { sortCurrency: "USD" })).toEqual(["零点三美元"]);
    // 和按金额排序同口径：区间升序取到的 = 排序名单里合计够数的那一段
    const 排 = await 作为(总, async () => 金额排序ids(await 客户筛选条件({}, 总.id), "amount-desc", "CNY"));
    const 前 = await 名("amount:100~", { sortCurrency: "CNY" });
    expect((await raw.customer.findMany({ where: { id: { in: 排.slice(0, 前.length) } }, select: { name: true } })).map((r) => r.name).sort()).toEqual(前);
    const 出 = await 作为(总, () => 导出客户({ xf: "amount:100~200", sortCurrency: "USD" }));
    if (!出.ok) throw new Error(出.error);
    expect(出.rows.map((r) => r.name)).toEqual(["美元一五〇"]);
    const 板 = await 作为(总, () => 客户页看板条件({ xf: "amount:100~200", sortCurrency: "USD" }));
    expect((await 作为(总, () => prisma.customer.findMany({ where: 板.客户!, select: { name: true } }))).map((r) => r.name)).toEqual(["美元一五〇"]);
    await setSetting(字段权限key, { 商机金额: { sales: "藏" } }); invalidateSettingsCache(); 忘掉企业版范围();
    await raw.customer.updateMany({ data: { salesOwnerId: 销.id } });
    expect((await 名("", {}, 销)).length).toBe(8);
    expect(await 名("amount:100~200", {}, 销)).toEqual(await 名("", {}, 销));
  });
  it("AI 读页面筛选：xf 收得下（多选中文转码后超过 200 字也收），币种只跟着金额区间走", () => {
    const 长 = "assignway:" + ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持", "示例新方式"].map(encodeURIComponent).join(",");
    expect(长.length).toBeGreaterThan(200);
    expect(收客户页面筛选({ xf: 长, sortCurrency: "CNY" })).toEqual({ xf: 长 });
    expect(收客户页面筛选({ sortCurrency: "CNY" })).toEqual({});
    expect(收客户页面筛选({ xf: "amount:1~2", sortCurrency: "USD" })).toEqual({ xf: "amount:1~2", sortCurrency: "USD" });
    expect(收客户页面筛选({ xf: "a".repeat(2001) })).toBeNull();
  });
});

describe("例外很多时不报错", () => {
  it.each([500, 501, 1500, 12_000])("第二位联系人才有号的客户 %i 位：有 + 无 = 总数，翻得动", async (n) => {
    const 批 = 1000, 正常 = 40;
    for (let i = 0; i < n + 正常; i += 批) {
      const 号 = Array.from({ length: Math.min(批, n + 正常 - i) }, (_, k) => i + k);
      await raw.customer.createMany({ data: 号.map((g) => ({ id: `x${g}`, name: `客户${g}`, phone: "", salesOwnerId: 总.id, createdAt: new Date(起点 + g * 1000) })) });
      await raw.contact.createMany({ data: 号.flatMap((g) => [{ id: `p${g}`, customerId: `x${g}`, name: "主", isPrimary: true }, { id: `q${g}`, customerId: `x${g}`, name: "次", isPrimary: false }]) });
      await raw.contactMethod.createMany({ data: 号.flatMap((g) => ["email", "phone"].map((kind) => ({ customerId: `x${g}`, contactId: g < n ? `q${g}` : `p${g}`, kind, value: `v${g}`, numberKey: `${kind}${g}` }))) });
    }
    for (const 键 of ["hasemail", "hasphone"]) for (const [v, 要] of [[1, 正常], [0, n]] as const) {
      await 作为(总, async () => {
        const where = await 客户筛选条件({ xf: `${键}:${v}` }, 总.id);
        expect(await prisma.customer.count({ where }), `${键}:${v}`).toBe(要);
        expect((await prisma.customer.findMany({ where, orderBy: 序, skip: 20, take: 20, select: 客户行字段 })).length).toBe(20);
      });
    }
  }, 120_000);
});
