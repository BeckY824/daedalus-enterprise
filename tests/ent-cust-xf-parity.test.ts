/**
 * T-0171 对拍：「更多筛选」有 / 无四项（邮箱、微信、联系电话、地址），按不同身份各跑一遍，结果 = 同一身份不带筛选的名单逐行按列上显示的值算。
 * 身份：总管理、销售、销售管理（名下有停用的下级）、「我参与的」、限业务线的人看公海页签（别线公海客户不出）、藏电话的人。
 * 每个身份比：编号集合、计数、每页 20 条翻完拼起来（次序同不带筛选时、不重不漏）、叠关键词、有 + 无 = 全部。
 * 另有几条点名的边角和 1,500 / 12,000 位例外。名字、号码全是编造的；时间用固定起点。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
const 句 = vi.hoisted(() => [] as string[]);
// 记下真发出去的裸句子（执行计划那条用）；别的照原样
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  return { ...m, prisma: new Proxy(m.prisma, { get: (t, p) => (p === "$queryRawUnsafe" ? (sql: string, ...值: unknown[]) => { 句.push(sql); return t.$queryRawUnsafe(sql, ...值); } : Reflect.get(t, p)) }) };
});
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 客户筛选条件, 客户行字段, 客户排序, 成列表行, type 客户条件 } from "@/app/(app)/customers/query";
import { 取编号条件 } from "@/app/(app)/customers/extra-filter-sql";
import { 客户额外条目们 } from "@/app/(app)/customers/extra-filters";
import { 收客户页面筛选 } from "@/lib/ai-page-filters";
import { 拼地址 } from "@/lib/enterprise/customer-v2";
import { 有值 } from "@/lib/empty-value";
import { 官网网址 } from "@/lib/customer-extra";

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
const 取行 = (谁: 身份, sp: 客户条件) => 作为(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁.id), orderBy: 序, select: 客户行字段 })).map((r) => 成列表行({ ...r, pool: null } as never, (p) => p))); // 比打码前的值：公海行的「-」打成「****」会被当成有值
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
  await setSetting(规则.按组织看客户.key, true); // 默认关着：不开，销售管理和销售看到的是全部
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
      if (谁 === 线人) expect(全.some((r) => r.colBizLine === "外贸" && r.salesOwnerId !== 谁.id)).toBe(false);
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
    // 别线公海客户：不限线的人看得到、限线的人看不到（他自己负责过的照显，pool-line-view.ts 非别线公海客户条件）
    const 外 = new Set((await raw.customer.findMany({ where: { bizLine: "外贸", pool: { isNot: null }, salesOwnerId: { not: 线人.id } }, select: { id: true } })).map((r) => r.id));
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
  it("签约金额不给筛：名单里没有，手写区间当没写（总管理、市场管理都一样，试不出数）", async () => {
    expect(客户额外条目们({ 企业版: true, 看得到电话: true }).map((x) => x.键)).not.toContain("amount");
    const 市 = { id: (await raw.user.create({ data: { email: "mk", name: "mk", title: "", role: "SALES", password: "x" } })).id, role: "SALES" };
    await raw.entMember.create({ data: { userId: 市.id, bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    for (const [n, amount] of [["签一五〇", 150], ["签九九", 99]] as const) await raw.contract.create({ data: { customerId: await 建(n, { salesOwnerId: 市.id, creator: { create: { userId: 市.id } } }), amount, signedAt: new Date(起点) } as never });
    for (const 谁 of [总, 市]) {
      expect((await 名("", {}, 谁)).length).toBe(2);
      for (const xf of ["amount:100~200", "amount:~1", "amount:200~"]) expect(await 名(xf, {}, 谁), `${谁.role} ${xf}`).toEqual(["签一五〇", "签九九"].sort());
    }
  });
  it("官网：「-」和格式不对的列上是「—」，算无", async () => {
    const 值: [string, string | null][] = [["网一", "example.test"], ["网二", "https://www.example.test/"], ["横", "-"], ["一句话", "还没 有"], ["没点", "example"], ["脚本", "javascript:a.bc"], ["空", ""], ["零", null]];
    for (const [n, website] of 值) await 建(n, { extra: { create: { website } } });
    await 建("没档案");
    const 有 = 值.filter(([, v]) => 官网网址(v)).map(([n]) => n).sort();
    expect(有).toEqual(["网一", "网二"].sort());
    expect(await 名("haswebsite:1")).toEqual(有);
    expect(await 名("haswebsite:0")).toEqual([...值.map(([n]) => n).filter((n) => !有.includes(n)), "没档案"].sort());
  });
  it("AI 读页面筛选：xf 收得下（多选中文转码后超过 200 字也收）", () => {
    const 长 = "assignway:" + ["指定分配", "自动分配", "公海捞取", "暂不分配", "个人自持", "示例新方式"].map(encodeURIComponent).join(",");
    expect(长.length).toBeGreaterThan(200);
    expect(收客户页面筛选({ xf: 长 })).toEqual({ xf: 长 });
    expect(收客户页面筛选({ xf: 长, sortCurrency: "CNY" })).toBeNull(); // 白名单里没有币种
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

describe("执行计划（派单稿第 14 条）", () => {
  it.each(["没有统计信息", "有统计信息"])("%s：查号码行走联系人索引，不走种类索引", async (情形) => {
    await raw.customer.createMany({ data: Array.from({ length: 600 }, (_, i) => ({ id: `e${i}`, name: `客户${i}`, phone: "", salesOwnerId: 总.id })) });
    await raw.contact.createMany({ data: Array.from({ length: 1200 }, (_, i) => ({ id: `k${i}`, customerId: `e${i % 600}`, name: "联", isPrimary: i < 600 })) });
    await raw.contactMethod.createMany({ data: Array.from({ length: 1200 }, (_, i) => ({ customerId: `e${i % 600}`, contactId: `k${i}`, kind: i % 2 ? "email" : "phone", value: `v${i}`, numberKey: `n${i}` })) });
    const 清统计 = async () => {
      if ((await raw.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM sqlite_master WHERE name = 'sqlite_stat1'`)).length) await raw.$executeRawUnsafe(`DELETE FROM sqlite_stat1`);
      await raw.$executeRawUnsafe(`ANALYZE sqlite_schema`); // 让连接重读统计表
    };
    if (情形 === "有统计信息") await raw.$executeRawUnsafe(`ANALYZE`); else await 清统计();
    句.length = 0;
    try {
      for (const 项 of ["email", "wechat", "phone"] as const) await 作为(总, () => 取编号条件(项, true));
      const 查 = 句.filter((s) => s.includes('"ContactMethod" m WHERE m."contactId"'));
      expect(查.length).toBeGreaterThanOrEqual(5); // 三项的候选 + 有候选的两项再核一遍
      for (const sql of 查) {
        const 计划 = (await raw.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${sql}`, ...(sql.includes("json_each(?)") ? ["[]"] : []))).map((r) => r.detail).join("\n");
        expect(计划, sql).toContain("SEARCH m USING INDEX ContactMethod_contactId_idx");
        expect(计划, sql).not.toContain("ContactMethod_kind_numberKey_idx");
      }
    } finally { await 清统计(); }
  }, 60_000);
});
