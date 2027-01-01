/**
 * 客户列表 11-11 补的筛选：
 * - 「手机号」（地址栏 phone=）：只比号码，和搜索框像号码的那一半同一套——去空格、横杠、括号、明写的 +86 / 0086，包含就算；
 *   比 WhatsApp、没删的联系人的电话、联系人号码子表里的手机号 / WhatsApp；删进回收站的联系人的号不算；
 *   企业版客户没有电话（E-260）：号码造在主要联系人上，Customer.phone 存空串；库里残留的 Customer.phone 不比；
 *   电话「藏」着的人（字段权限 Y27）不按号码比（当没筛），可见范围不因筛选放宽；
 * - 「创建时间」（createdFrom / createdTo）：北京日 00:00 到 23:59:59.999，两头都算，和手机号叠加；
 * - 搜索框（关键词）：联系人电话按号键比、子表里的手机号也搜得到；
 * - 行上带 createdAt，号码照旧过 号码脱敏器（成客户行 的 号）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 客户筛选条件, 客户行字段, 成客户行, 关键词分页, type 客户条件 } from "@/lib/enterprise/customer-list-query";
import { 号码片段, 拆搜索词, 客户关键词条件 } from "@/lib/biz-core/search-keyword";
import { maskPhone } from "@/lib/utils";

let 老板: string, 销售: string, 销售乙: string, 藏号的: string;

const 名们 = async (谁: string, sp: 客户条件) =>
  以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁), select: { name: true }, orderBy: { name: "asc" } })).map((r) => r.name));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 建人 = async (email: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    return id;
  };
  老板 = await 建人("boss", "ADMIN", "director");
  销售 = await 建人("s1", "SALES", "sales");
  销售乙 = await 建人("s2", "SALES", "sales");
  藏号的 = await 建人("cs", "SALES", "coach");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { coach: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();

  // 号码记在主要联系人上（E-260：客户没有电话）
  const 客 = (name: string, phone: string, owner: string, createdAt: string) =>
    prisma.customer.create({ data: { name, phone: "", salesOwnerId: owner, createdAt: new Date(createdAt), contacts: { create: { name: "主联系人", phone, isPrimary: true } } } });
  // 北京 03-01 00:00 = UTC 02-28 16:00
  await 客("A主号", "13912345678", 销售, "2026-02-28T16:00:00.000Z");
  const b = await 客("B联系人", "15000000101", 销售, "2026-02-28T15:59:59.999Z");
  // 老库里联系人电话带着格式存的
  await prisma.contact.create({ data: { name: "家长", phone: "137-2222-3333", customerId: b.id } });
  const c = await 客("C子表", "15000000102", 销售, "2026-06-30T15:59:59.999Z");
  const 联 = await prisma.contact.create({ data: { name: "采购", phone: null, customerId: c.id } });
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 联.id, kind: "phone", value: "13644445555", numberKey: "13644445555" } });
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 联.id, kind: "whatsapp", value: "+86 135 6666 7777", numberKey: "8613566667777" } });
  // 座机不算手机号
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 联.id, kind: "landline", value: "02188889999", numberKey: "02188889999" } });
  // 微信号只在子表（12-01 F-058 顺带发现）：联系人 wechat 列空
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 联.id, kind: "wechat", value: "WxSub_Cai9", numberKey: "wxsub_cai9" } });
  const d = await 客("D删了的联系人", "15000000103", 销售, "2026-06-30T16:00:00.000Z");
  const 删 = await prisma.contact.create({ data: { name: "离职的", phone: "13377778888", customerId: d.id, deletedAt: new Date() } });
  await prisma.contactMethod.create({ data: { customerId: d.id, contactId: 删.id, kind: "phone", value: "13377778888", numberKey: "13377778888" } });
  await prisma.contactMethod.create({ data: { customerId: d.id, contactId: 删.id, kind: "wechat", value: "wx_gone_d", numberKey: "wx_gone_d" } });
  await prisma.customer.create({ data: { name: "E外贸", phone: "", salesOwnerId: 销售, extra: { create: { whatsapp: "+86 131-1111-2222" } }, createdAt: new Date("2026-04-01T00:00:00Z") } });
  // 别人的客户：同一个号段，销售甲按号码筛不出来
  await 客("F同事的", "13912349999", 销售乙, "2026-04-01T00:00:00Z");
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

describe("手机号筛选", () => {
  it("主要联系人电话：完整号、后 4 位、带空格横杠、+86 / 0086 写法都中", async () => {
    for (const k of ["13912345678", "5678", "139 1234 5678", "139-1234-5678", "+86 139 1234 5678", "0086-13912345678", "(+86)1391234", "+86 1391"]) {
      expect(await 名们(老板, { phone: k }), k).toContain("A主号");
    }
  });

  it("有：联系人电话（带格式存的）、子表手机号 / WhatsApp、外贸 WhatsApp 都中；座机不算", async () => {
    expect(await 名们(老板, { phone: "13722223333" })).toEqual(["B联系人"]);
    expect(await 名们(老板, { phone: "4445555" })).toEqual(["C子表"]);
    expect(await 名们(老板, { phone: "135 6666" })).toEqual(["C子表"]);
    expect(await 名们(老板, { phone: "1311111" })).toEqual(["E外贸"]);
    expect(await 名们(老板, { phone: "88889999" })).toEqual([]);
  });

  it("没有：删进回收站的联系人的号不算；库里残留的客户电话不算；不像号码的、不到 3 位的谁都不中", async () => {
    expect(await 名们(老板, { phone: "13377778888" })).toEqual([]);
    await prisma.customer.create({ data: { name: "G老客户电话", phone: "13955550000", salesOwnerId: 销售 } });
    expect(await 名们(老板, { phone: "13955550000" })).toEqual([]);
    expect(await 名们(老板, { keyword: "13955550000" })).toEqual([]);
    expect(await 名们(老板, { phone: "abc" })).toEqual([]);
    expect(await 名们(老板, { phone: "12" })).toEqual([]);
  });

  it("不放宽可见范围：销售甲按号段筛不出同事的客户；老板两位都中", async () => {
    expect(await 名们(销售, { phone: "1391234" })).toEqual(["A主号"]);
    expect(await 名们(老板, { phone: "1391234" })).toEqual(["A主号", "F同事的"]);
  });

  it("电话藏着的人（Y27）不按号码比：phone 当没筛，搜索框按号码也搜不到", async () => {
    await prisma.customer.updateMany({ data: { salesOwnerId: 藏号的 } });
    const 全部 = await 名们(藏号的, {});
    // 对照：角色设对了（coach 看全部）才有意义；原来写成不存在的 sales_ops，什么都看不到，下面的 [] 全是空过
    expect(全部.length).toBeGreaterThan(0);
    expect(await 名们(藏号的, { phone: "13912345678" })).toEqual(全部);
    expect(await 名们(藏号的, { keyword: "13912345678" })).toEqual([]);
  });

  it("和创建时间叠加；关键词快路径遇到这两样退回老路", async () => {
    expect(await 名们(老板, { phone: "1391234", createdFrom: "2026-03-01", createdTo: "2026-03-31" })).toEqual(["A主号"]);
    expect(await 名们(老板, { phone: "1391234", createdFrom: "2026-04-01", createdTo: "2026-04-30" })).toEqual(["F同事的"]);
    expect(await 关键词分页({ keyword: "A", phone: "139" }, 1, 20)).toBeNull();
    expect(await 关键词分页({ keyword: "A", createdFrom: "2026-03-01" }, 1, 20)).toBeNull();
  });
});

describe("搜索框按号码", () => {
  it("联系人电话按号键比、子表里的手机号也搜得到；删了的联系人不算", async () => {
    expect(await 名们(老板, { keyword: "137 2222 3333" })).toEqual(["B联系人"]);
    expect(await 名们(老板, { keyword: "13644445555" })).toEqual(["C子表"]);
    expect(await 名们(老板, { keyword: "13377778888" })).toEqual([]);
  });

  it("座机（12-01）：联系人号码子表里只有座机的客户，按完整号、带区号横杠、不带区号的后段都搜得到；手机号照旧；「手机号」筛选仍不认座机", async () => {
    for (const k of ["02188889999", "021-88889999", "021 8888 9999", "88889999"]) expect(await 名们(老板, { keyword: k }), k).toEqual(["C子表"]);
    expect(await 名们(老板, { keyword: "13644445555" })).toEqual(["C子表"]);
    expect(await 名们(老板, { keyword: "13722223333" })).toEqual(["B联系人"]);
    expect(await 名们(老板, { keyword: "02177778888" })).toEqual([]);
    expect(await 名们(老板, { phone: "88889999" })).toEqual([]);
    // 选客户弹窗、全局搜索那条路（onlyPicker）
    const 弹窗 = async (谁: string, k: string) => 以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户关键词条件(k, true, 谁), select: { name: true } })).map((r) => r.name));
    expect(await 弹窗(老板, "021-88889999")).toEqual(["C子表"]);
    expect(await 弹窗(老板, "13644445555")).toEqual(["C子表"]);
    // 联系人删进回收站的座机不算
    await prisma.contact.updateMany({ where: { customerId: (await prisma.customer.findFirstOrThrow({ where: { name: "C子表" } })).id, name: "采购" }, data: { deletedAt: new Date() } });
    expect(await 名们(老板, { keyword: "88889999" })).toEqual([]);
  });

  it("微信号只在联系人号码子表里的客户，搜索框按微信号搜得到（整串、片段、大小写不拘）；删进回收站的联系人的不算；「手机号」筛选不认微信", async () => {
    for (const k of ["WxSub_Cai9", "wxsub_cai9", "Sub_Cai"]) expect(await 名们(老板, { keyword: k }), k).toEqual(["C子表"]);
    expect(await 名们(老板, { keyword: "wx_gone_d" })).toEqual([]);
    expect(await 名们(老板, { phone: "Cai9" })).toEqual([]);
  });

  it("座机：电话「藏」着的人（销售教练）搜座机号也搜不到（关键词列表、弹窗两条路）", async () => {
    await prisma.customer.updateMany({ data: { salesOwnerId: 藏号的 } });
    // 对照：同一个角色按名字搜得到、老板按座机搜得到，下面的 [] 才是「藏着搜不到」而不是「什么都看不到」
    expect(await 名们(藏号的, { keyword: "C子表" })).toEqual(["C子表"]);
    expect(await 名们(老板, { keyword: "88889999" })).toEqual(["C子表"]);
    expect(await 名们(藏号的, { keyword: "88889999" })).toEqual([]);
    expect(await 名们(藏号的, { keyword: "021-88889999" })).toEqual([]);
    const 弹窗 = await 以谁的身份(藏号的, async () => (await prisma.customer.findMany({ where: await 客户关键词条件("88889999", true, 藏号的), select: { name: true } })).map((r) => r.name));
    expect(弹窗).toEqual([]);
  });

  it("微信（子表里的）：销售搜得到；电话「藏」着的教练搜不到（微信栏对 TA 打码，能搜就能试出号，T-1421）；先证明这个角色真搜得到客户（对照）", async () => {
    for (const k of ["WxSub_Cai9", "wxsub_cai9"]) expect(await 名们(销售, { keyword: k }), k).toEqual(["C子表"]);
    expect(await 名们(销售, { keyword: "wx_gone_d" })).toEqual([]);
    await prisma.customer.updateMany({ data: { salesOwnerId: 藏号的 } });
    // 对照：这个角色按名字搜得到，说明角色、范围、数据都设对了，下面的空 / 非空才有意义
    expect(await 名们(藏号的, { keyword: "C子表" })).toEqual(["C子表"]);
    for (const k of ["WxSub_Cai9", "wxsub_cai9", "wx_gone_d"]) expect(await 名们(藏号的, { keyword: k }), k).toEqual([]);
    // 同一个角色按座机、手机号仍搜不到（藏着）
    expect(await 名们(藏号的, { keyword: "88889999" })).toEqual([]);
  });

  it("号码片段：明写的 +86 / 0086 去掉，只裸写 86 的短片段不猜", () => {
    expect(号码片段("+86 138")).toBe("138");
    expect(号码片段("0086-1380000")).toBe("1380000");
    expect(号码片段("(+86) 138 0000")).toBe("1380000");
    expect(号码片段("86138")).toBe("86138");
    expect(号码片段("8613800001111")).toBe("13800001111");
  });

  it("号码片段含「.」门槛高（12-03 审）：日期、版本号、小数不当号码、照旧按空格拆；带点的国外座机仍算", () => {
    for (const v of ["12.03", "2024.12.03", "1.5.0", "3.5 4.0", "03.12.2024"]) expect(号码片段(v), v).toBeNull();
    expect(拆搜索词("3.5 4.0")).toEqual(["3.5", "4.0"]);
    expect(号码片段("+33 123.45.67.89")).toBe("33123456789");
    expect(号码片段("33123.45.67.89")).toBe("33123456789");
    expect(号码片段("+33 1.2")).toBe("3312");
    expect(号码片段("138.0000")).toBe("1380000");
    // 不含点的门槛不变：3 位起
    expect(号码片段("123")).toBe("123");
  });
});

describe("创建时间筛选（北京日）", () => {
  it("开始日 00:00 进、前一刻不进；结束日 23:59:59.999 进、次日 00:00 不进", async () => {
    expect(await 名们(老板, { createdFrom: "2026-03-01", createdTo: "2026-06-30" })).toEqual(["A主号", "C子表", "E外贸", "F同事的"]);
    expect(await 名们(老板, { createdTo: "2026-02-28" })).toEqual(["B联系人"]);
    expect(await 名们(老板, { createdFrom: "2026-07-01" })).toEqual(["D删了的联系人"]);
    expect(await 名们(销售, { createdFrom: "2026-03-01", createdTo: "2026-06-30" })).toEqual(["A主号", "C子表", "E外贸"]);
  });
});

describe("行", () => {
  it("带创建时间；号码照旧过 号码脱敏器，列表那一格照旧打码", async () => {
    const r = await prisma.customer.findFirstOrThrow({ where: { name: "A主号" }, select: 客户行字段 });
    const 行 = 成客户行(r, (p) => (p ? "已打码" : p) as typeof p);
    expect(行.createdAt).toBe("2026-02-28T16:00:00.000Z");
    expect(行.phone).toBe("已打码");
    expect(maskPhone("13912345678")).toBe("139****5678");
  });
});
