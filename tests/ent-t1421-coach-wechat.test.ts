/**
 * T-1421：联系人「微信」栏对纯教练打码（和电话一样）。页面、导出、X³ 读出各入口一条，数据全是编的。
 */
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({}), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules-table";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 名字在别处 } from "@/lib/agent/find-name";
import { 微信脱敏器, 联系方式脱敏 } from "@/lib/enterprise/phone-mask";
import { 公海打码文字 } from "@/lib/pool-phone-mask";
import { 规整 } from "@/app/(app)/customers/[id]/contact-input";
import { saveContact, saveUnassignedContact } from "@/app/(app)/customers/[id]/actions";
import { 读客户历史 } from "@/app/(app)/customers/[id]/history-actions";
import { 看全部 } from "@/lib/team-scope";
import { 忘掉兼教练号码缓存 } from "@/lib/enterprise/coach-union-phone";
import { 读卡底子, 拼卡 } from "@/lib/enterprise/customer-readonly-card";
import { 按序取客户行, 成列表行 } from "@/app/(app)/customers/query";
import { 导出客户 } from "@/app/(app)/customers/export-action";
import 客户页 from "@/app/(app)/customers/[id]/page";
import 联系人页 from "@/app/(app)/contacts/page";
import 列表页 from "@/app/(app)/customers/page";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 文 = (x: unknown) => {
  const 见过 = new WeakSet<object>();
  return JSON.stringify(x, (_k, v) => {
    if (v && typeof v === "object") { if (见过.has(v)) return undefined; 见过.add(v); }
    return typeof v === "bigint" ? String(v) : v;
  }) ?? "";
};

const 主号 = "sample_wx01", 第二号 = "sample_wx02", 手机号型 = "13900001234", 散号 = "zample_wx03", 档案号 = "bample_wx05";
const 全号 = [主号, 第二号, 手机号型, 档案号];
const 漏 = (x: unknown, 号们 = 全号) => 号们.filter((n) => 文(x).includes(n));

let 上级: 人, 甲: 人, 教练: 人, 兼: 人;
let 甲客: string, 兼客: string;
const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 功能: [] } }) as never);

const 造客户 = async (主: 人, name: string) => {
  const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 主.id, extra: { create: { wechat: 档案号 } } } })).id;
  const c = await prisma.contact.create({ data: { customerId: id, name: "样本联系人", wechat: 主号, isPrimary: true } });
  await prisma.contactMethod.create({ data: { customerId: id, contactId: c.id, kind: "wechat", value: 第二号, numberKey: `${id}-${第二号}` } });
  await prisma.contact.create({ data: { customerId: id, name: "样本联系人二", wechat: 手机号型 } });
  await prisma.contact.create({ data: { customerId: id, name: "样本联系人空" } });
  return id;
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true); // 兼教练的放行名单只在这条规则开着时收窄
  上级 = await 造人("sup", "director");
  甲 = await 造人("sales_a", "sales", 上级.id);
  教练 = await 造人("coach", "coach");
  兼 = await 造人("both", "sales,coach", 上级.id);
  甲客 = await 造客户(甲, "样本客户甲");
  兼客 = await 造客户(兼, "样本客户兼");
}, 120_000);
afterAll(() => { 还原授权(); vi.unstubAllEnvs(); });

const 页 = (p: unknown, u: 人, 参: object) => 以(u, async () => (p as (a: object) => Promise<unknown>)(参));
const 客户详情 = (u: 人, id: string) => 页(客户页, u, { params: Promise.resolve({ id }), searchParams: Promise.resolve({}) });
const 问 = (u: 人, 名: string, 参: Record<string, unknown>) => 以(u, () => TOOL_MAP.get(名)!.run(参, { userId: u.id, b: DEFAULT_BUSINESS, records: [], proposals: [] } as never));

describe("出口本身", () => {
  const 出 = async (u: 人, cid: string | null, v: string | null) => 以(u, async () => (await 微信脱敏器(u.id))(cid)(v));
  it("纯教练只留前 2 位（含手机号型）；空着还是空", async () => {
    expect(await 出(教练, 甲客, 主号)).toBe(公海打码文字(主号));
    expect(await 出(教练, 甲客, 手机号型)).not.toContain("1234");
    expect(await 出(教练, 甲客, null)).toBeNull();
    expect(await 出(教练, 甲客, "")).toBe("");
  });
  it("销售、上级一格不变", async () => {
    for (const u of [甲, 上级]) expect(await 出(u, 甲客, 主号)).toBe(主号);
  });
  it("兼教练：自己的客户看全，别的客户和没挂客户的打码", async () => {
    expect(await 出(兼, 兼客, 主号)).toBe(主号);
    expect(await 出(兼, 甲客, 主号)).toBe(公海打码文字(主号));
    expect(await 出(兼, null, 主号)).toBe(公海打码文字(主号));
  });
  it("换负责人按现在的客户判", async () => {
    await 看全部(() => prisma.customer.update({ where: { id: 甲客 }, data: { salesOwnerId: 兼.id } }));
    忘掉兼教练号码缓存();
    try { expect(await 出(兼, 甲客, 主号)).toBe(主号); }
    finally { await 看全部(() => prisma.customer.update({ where: { id: 甲客 }, data: { salesOwnerId: 甲.id } })); 忘掉兼教练号码缓存(); }
  });
  it("开源版不变", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    try { expect(await 出(教练, 甲客, 主号)).toBe(主号); }
    finally { vi.stubEnv("CRM_ENTERPRISE", "1"); }
  });
  it("号码子表只有微信行走微信出口，已打过的不打两遍", async () => {
    const 微 = (await 以(教练, () => 微信脱敏器(教练.id)))(甲客);
    const 行 = [{ kind: "wechat", value: 第二号 }, { kind: "wechat", value: 公海打码文字(主号) }];
    expect(行.map((x) => 联系方式脱敏((p) => p, false, 微)(x.kind, x.value))).toEqual([公海打码文字(第二号), 公海打码文字(主号)]);
  });
});

describe("页面、导出、X³", () => {
  const 打过 = () => 公海打码文字(主号);
  it("客户详情：教练两个微信都打码，销售看全", async () => {
    const 教 = await 客户详情(教练, 甲客);
    expect(漏(教)).toEqual([]);
    expect(文(教)).toContain(打过());
    expect(文(教)).toContain(公海打码文字(第二号));
    expect(漏(await 客户详情(甲, 甲客))).toEqual(expect.arrayContaining([主号, 第二号, 手机号型]));
  });
  it("只读卡", async () => {
    const 卡 = await 以(教练, async () => 拼卡(教练, 甲客, (await 读卡底子(甲客, 甲.id))!, new Set((await prisma.contact.findMany({ where: { customerId: 甲客 } })).map((c) => c.id))));
    expect(漏(卡)).toEqual([]);
  });
  it("联系人页", async () => {
    const 教 = await 页(联系人页, 教练, { searchParams: Promise.resolve({}) });
    expect(漏(教)).toEqual([]);
    expect(文(教)).toContain(打过());
  });
  it("客户列表", async () => {
    expect(漏(await 页(列表页, 教练, { searchParams: Promise.resolve({}) }))).toEqual([]);
    const 行 = await 以(教练, async () => {
      const 微 = await 微信脱敏器(教练.id);
      return (await 按序取客户行([甲客])).map((r) => 成列表行(r, (p) => p, 微(r.id)));
    });
    expect(漏(行)).toEqual([]);
    expect(文(行)).toContain(打过());
  });
  it("导出：教练拿不到（只有总管理能用），总管理看全", async () => {
    expect(await 以(教练, () => 导出客户({}))).toMatchObject({ ok: false });
    expect(漏(await 以(上级, () => 导出客户({})), [档案号])).toEqual([档案号]);
  });
  it("X³ 查客户", async () => {
    const 果 = await 问(教练, "get_customer", { id: 甲客 });
    expect(漏(果)).toEqual([]);
    expect(文(果)).toContain(打过());
  });
  it("X³ 查联系人（通用查询）", async () => {
    const 果 = await 问(教练, "query_records", { table: "联系人" });
    expect(漏(果)).toEqual([]);
    expect(文(果)).toContain(打过());
  });
  it("X³ 找人", async () => {
    const 果 = await 以(教练, () => 名字在别处("样本联系人", (p) => p, { 我: 教练.id }));
    expect(漏(果)).toEqual([]);
    expect(文(果)).toContain(打过());
  });
});

describe("保存：打码字不进库", () => {
  const 空 = { name: "样本散人", position: "", phone: "", email: "", remark: "" };
  it("规整：交回打码样子认回原号；改成新号照存", () => {
    expect(规整({ ...空, wechat: 公海打码文字(散号) }, 散号).wechat).toBe(散号);
    expect(规整({ ...空, wechat: "sample_wx04" }, 散号).wechat).toBe("sample_wx04");
  });
  it("没挂客户的联系人：兼教练打开编辑、原样保存，库里还是原号", async () => {
    const u = await prisma.unassignedContact.create({ data: { id: "t1421-loose", name: "样本散人", wechat: 散号, ownerId: 兼.id } });
    const 果 = await 以(兼, () => saveUnassignedContact({ ...空, id: u.id, wechat: 公海打码文字(散号) }));
    expect(果).toMatchObject({ ok: true });
    expect((await 看全部(() => prisma.unassignedContact.findUnique({ where: { id: u.id } })))?.wechat).toBe(散号);
  });
});

describe("历史变更：微信和电话一起打码", () => {
  const 号 = "13900001234", 旧微 = "old_wxqq11", 新微 = "extra_wx07", 企微 = "corp_wx08";
  const 全部 = [号, 旧微, 新微, 企微];
  beforeAll(async () => {
    for (const id of [甲客, 兼客]) {
      await prisma.auditLog.create({ data: { userId: 甲.id, userName: "甲", action: "update", entity: "Customer", entityId: id, summary: "修改客户「样本」：微信", detail: JSON.stringify([
        { 字段: "微信", 原值: 旧微, 新值: 新微 },
        { 字段: "联系人「样本联系人甲」联系号码", 原值: `手机 ${号}；微信 ${旧微}`, 新值: `手机 ${号}；企业微信 ${企微}；WhatsApp ${号}` },
        { 字段: "姓名", 原值: "样本旧名", 新值: "样本新名" },
      ]) } });
    }
  });
  const 读 = async (u: 人, id: string) => {
    const r = await 以(u, () => 读客户历史(id, "全部"));
    expect(r).toMatchObject({ ok: true });
    return 文(r);
  };
  const 打码了 = (s: string) => {
    expect(全部.filter((n) => s.includes(n))).toEqual([]);
    expect(s).toContain(`微信：${公海打码文字(旧微)} → ${公海打码文字(新微)}`);
    expect(s).toContain(`微信 ${公海打码文字(旧微)}`);
    expect(s).toContain(`企业微信 ${公海打码文字(企微)}`);
    for (const 名 of ["样本联系人甲", "样本旧名 → 样本新名"]) expect(s).toContain(名);
  };
  const 看全 = (s: string) => { for (const n of 全部) expect(s).toContain(n); };
  it("纯教练：打码，名字照出", async () => { 打码了(await 读(教练, 甲客)); });
  it("兼教练看别人的客户：打码", async () => { 打码了(await 读(兼, 甲客)); });
  it("兼教练看自己负责的客户：看全", async () => {
    // 兼教练的电话放行按「看得到的号」认（客户页现在的口径），把这个号挂到自己客户上
    const c = await 看全部(() => prisma.contact.create({ data: { customerId: 兼客, name: "样本联系人丙", phone: 号 } }));
    忘掉兼教练号码缓存();
    try { 看全(await 读(兼, 兼客)); }
    finally { await 看全部(() => prisma.contact.delete({ where: { id: c.id } })); 忘掉兼教练号码缓存(); }
  });
  it("销售、上级看全", async () => {
    看全(await 读(甲, 甲客));
    看全(await 读(上级, 甲客));
  });
});

describe("号码子表：打码微信原样存回", () => {
  const 验 = async (原: string, 子表: boolean) => {
    const { id } = await 看全部(() => prisma.contact.create({ data: { customerId: 兼客, name: `样本${原}`, wechat: 原, ...(子表 ? { contactMethods: { create: { kind: "wechat", value: 原, numberKey: 原, customer: { connect: { id: 兼客 } } } } } : {}) } }));
    const 果 = await 以(兼, () => saveContact({ id, customerId: 兼客, name: `样本${原}`, isPrimary: false, position: "", phone: "", email: "", remark: "", wechat: 公海打码文字(原), 企业: { 号码们: [{ kind: "wechat", value: 公海打码文字(原) }] } as never }));
    expect(果).toMatchObject({ ok: true });
    const c = await 看全部(() => prisma.contact.findUnique({ where: { id }, include: { contactMethods: true } }));
    expect(c?.wechat).toBe(原);
    expect(c?.contactMethods.filter((m) => m.kind === "wechat").map((m) => m.value)).toEqual([原]);
  };
  it("子表里有行", () => 验("rows_wx09", true));
  it("老联系人只有老三格、没有子表行", () => 验("bare_wx10", false));
});

describe("自己加的号码类型，叫法带「微信」（企业微信）：和微信一样打码", () => {
  const 企 = "corpz_wx88";
  let cid = "";
  beforeAll(async () => {
    cid = await 造客户(甲, "样本客户自定");
    const c = await 看全部(() => prisma.contact.findFirst({ where: { customerId: cid, isPrimary: true } }));
    await 看全部(() => prisma.contactMethod.create({ data: { customerId: cid, contactId: c!.id, kind: "custom:企业微信", value: 企, numberKey: 企 } }));
  });
  it("客户详情：教练、兼教练打码，销售看全", async () => {
    expect(漏(await 客户详情(教练, cid), [企])).toEqual([]);
    expect(漏(await 客户详情(兼, cid), [企])).toEqual([]);
    expect(漏(await 客户详情(甲, cid), [企])).toEqual([企]);
  });
  it("只读卡：教练打码", async () => {
    const 卡 = await 以(教练, async () => 拼卡(教练, cid, (await 读卡底子(cid, 甲.id))!, new Set((await prisma.contact.findMany({ where: { customerId: cid } })).map((c) => c.id))));
    expect(漏(卡, [企])).toEqual([]);
  });
  it("别的自定叫法不动", () => {
    expect(联系方式脱敏((p) => p, false, (<T,>() => "打了" as T))("custom:钉钉", "ding_1")).toBe("ding_1");
    expect(联系方式脱敏((p) => p, false, (<T,>() => "打了" as T))("custom:企业微信", 企)).toBe("打了");
  });
});
