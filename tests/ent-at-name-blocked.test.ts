/**
 * 「@xxx」账号名不能当联系方式（用户 12-23，Even）：各入口同一句拦下；导入不写进去、同格手机号不丢；
 * 撤掉的那一类：老库里补过的字典项不再给选，已有的行照原样显示、不报错、退不了公海
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 要手机号话, 像账号名, 建档不收, 拆出账号名 } from "@/lib/enterprise/at-name";
import { 验客户电话, 验号码, 像微信号提示 } from "@/lib/enterprise/contact-format";
import { 验一行号码 } from "@/lib/enterprise/customer-v2";
import { 号码种类表, 页面号码种类表, 种类叫法, 验联系人号码们, 联系人号码们 } from "@/lib/enterprise/customer-v2-db";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 客户退回前查联系方式, 联系方式空话 } from "@/lib/enterprise/return-contact-check";
import { 录入电话 } from "@/lib/phone";
import { 规整外贸格 } from "@/lib/customer-extra";
import { 未归属联系人电话 } from "@/app/(app)/customers/[id]/contact-input";
import { 摊开 } from "@/lib/import/plan";
import { 字段表 } from "@/lib/import/fields";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 清洗 } from "@/lib/enterprise-import/clean";

describe("各入口同一句", () => {
  it.each(["@demo_lin", "＠demo.lin", "@张三", "WA：@demo_lin", "WhatsApp：demo_lin", "demo.lin"])("%s", (v) => {
    expect(录入电话(v, { 必填: false })).toEqual({ ok: false, error: 要手机号话 });
    expect(验客户电话(v)).toEqual({ ok: false, error: 要手机号话 });
    expect(未归属联系人电话(v, null, true)).toMatchObject({ ok: false, error: expect.stringContaining(要手机号话) });
    expect(规整外贸格("whatsapp", v)).toEqual({ ok: false, error: 要手机号话 });
    for (const 种 of [{ 名: "手机", kind: "phone", 验: "手机号" as const }, { 名: "座机", kind: "landline" }, { 名: "传真", kind: "fax" }])
      expect(验一行号码(种, v)).toMatchObject({ ok: false, error: expect.stringContaining(要手机号话) });
  });
  it("纯微信号的原提示照旧；邮箱、网址、只有数字的不算", () => {
    expect(验号码("手机号", "demo_lin")).toMatchObject({ 提示: 像微信号提示 });
    for (const v of ["wa@demo.example", "www.demo.com", "@13900000101", "13900000101", "+447700900101", ""]) expect(像账号名(v)).toBe(false);
  });
});

const 同格 = ["WA：@demo_lin01 / 13900000101", "WhatsApp 用户名：demo_lin01，13900000101", "@demo_lin01 13900000101", "13900000101 / @demo_lin01", "13900000101（WA：@demo_lin01）"];
const 单 = ["@demo_lin01", "WA：@demo_lin01", "WhatsApp 用户名：demo_lin01"];
describe("表格 / 粘贴导入", () => {
  const 摊 = (v: string) => 摊开({ 表头: ["姓名", "电话"], 数据: [["演示甲", v]], 映射: ["name", "phone"], 字段表: 字段表(DEFAULT_BUSINESS) } as never)[0];
  it.each(同格)("同格手机号不丢 %s", (v) => {
    const 行 = 摊(v);
    expect(行.值.phone).toBe("13900000101");
    expect(行.值.wechat).toBeUndefined();
    expect(JSON.stringify(行.问题)).toContain(要手机号话);
    expect(行.进不了).toBeUndefined();
  });
  it.each(单)("只有账号名：不写进去，说清原因 %s", (v) => {
    const 行 = 摊(v);
    expect(行.值).not.toHaveProperty("phone");
    expect(行.值.wechat).toBeUndefined();
    expect(行.进不了).toBe(要手机号话);
  });
  it("@ 后面是手机号、带着说明的：号不丢", () => expect(摊("@13900000101微信同号").值.phone).toBe("13900000101"));
  it("「微信：@…」照旧进微信", () => expect(摊("微信：@demo_lin01").值.wechat).toBe("@demo_lin01"));
});
const 洗 = (列: string, 字段: string, v: string, 另列: Record<string, string> = {}) => 清洗([{ 实体: "customer", 外部ID: "T1", 行号: 2, 出处: "演示.xlsx", 字段: { 负责人: "演示销售", 名称: "演示甲", [列]: v } }], {
  列: { customer: { 外部: "id", 名称: "name", 负责人: "owner", [列]: 字段, ...另列 } }, 负责人: { 演示销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1",
} as never);
/** 号和用户名连写、空格、括号（第 7 趟补审 A4、A5） */
const 连写 = ["13900000101@demo_x", "13900000101 @demo_x", "139 0000 0101@demo_x", "(13900000101)@demo_x", "(13900000101) @demo_x", "@demo_x13900000101", "@demo13900000101", "@demo.13900000101", "@demo01 13900000101", "@demo_x(13900000101)", "WhatsApp: demo_x / 13900000101"];
describe("号和用户名连写：号取出来", () => {
  const 外贸摊 = (电话: string, wa: string) => 摊开({ 表头: ["姓名", "电话", "WhatsApp"], 数据: [["演示甲", 电话, wa]], 映射: ["name", "phone", "whatsapp"], 字段表: [...字段表(DEFAULT_BUSINESS).filter((f) => f.名 !== "whatsapp"), { 名: "whatsapp", label: "WhatsApp", 别名: [] }] } as never)[0];
  it.each(连写)("粘贴 / 表格的 WhatsApp 列、电话格，批量导入的电话格 %s", (v) => {
    for (const 行 of [外贸摊("", v), 外贸摊(v, "")]) {
      expect(行.进不了).toBeUndefined();
      expect(行.值.phone).toBe("13900000101");
      expect(JSON.stringify([行.值.whatsapp, 行.值.wechat])).not.toContain("demo");
    }
    const r = 洗("电话", "phone", v);
    expect(r.待写[0].值.phone).toBe("13900000101");
    expect(JSON.stringify([r.待写[0].值.whatsapp, r.待写[0].值.wechat])).not.toContain("demo");
  });
  it.each(["+447700900101@demo", "@demo+447700900101", "@demo +447700900101", "@demo(+447700900101)"])("带 + 的国际号 %s", (v) => expect(拆出账号名(v)).toEqual({ 名们: ["@demo"], 余: "+447700900101" }));
  it.each(["@demo01", "@demo1234", "@demo1390000010", "@demo0113900000101", "@demo13900000101x"])("名字里带数字、拿不准的不拆出假号 %s", (v) => {
    expect(拆出账号名(v)).toEqual({ 名们: [v], 余: "" });
    expect(外贸摊("", v).进不了).toBe(要手机号话);
  });
  it.each(["13900000101@example.com", "demo13900000101@example.com", "demo@example.com"])("邮箱不受影响 %s", (v) => expect(拆出账号名(v)).toBeNull());
});
describe("企业版粘贴 / 表格导入：号写在没对上的 WhatsApp 列，电话空着就直接当电话（T-1008）", () => {
  const 摊 = (电话: string, wa: string, 头 = "WhatsApp") => 摊开({ 表头: ["姓名", "电话", 头], 数据: [["演示甲", 电话, wa]], 映射: ["name", "phone", null], 字段表: [...字段表(DEFAULT_BUSINESS).filter((f) => f.名 !== "whatsapp"), { 名: "contactName", label: "联系人", 别名: [] }] } as never)[0];
  it.each([
    ["", "@demo / 13900000101", "13900000101"],
    ["", "13900000101", "13900000101"],
    ["@demo", "+447700900101", "+447700900101"],
    ["", "https://wa.me/447700900101", "+447700900101"],
    ["", "447700900101.0", "+447700900101"],
  ])("放进电话、不再进备注 %s %s", (电话, wa, 号) => {
    const 行 = 摊(电话, wa);
    expect(行.进不了).toBeUndefined();
    expect(行.值.phone).toBe(号);
    expect(行.值.remark).toBeUndefined();
    expect(行.并进备注).toBeUndefined();
  });
  it.each([
    ["13900000101, Tom", undefined, "Tom"],
    ["13900000101 / demo_user", undefined, "demo_user"],
    ["13900000101 Tom", "WhatsApp：Tom", undefined],
    ["13900000101（周末回）", "WhatsApp：周末回", undefined],
  ])("号旁边的别的字不悄悄丢：用户名提示没写进去，其余进备注 %s", (wa, 备注, 提示) => {
    const 行 = 摊("", wa);
    expect(行.值.phone).toBe("13900000101");
    expect(行.值.remark).toBe(备注);
    if (提示) expect(行.问题).toMatchObject([{ 说法: `「${提示}」没写进去：${要手机号话}`, 严重: "照收" }]);
    else expect(行.问题).toEqual([]);
  });
  it("一格两个号：第一个当电话，第二个留在备注、也拿去查重", () => {
    const 行 = 摊("", "+447700900101 +447700900102", "WhatsApp 号码");
    expect(行.值).toMatchObject({ phone: "+447700900101", remark: "WhatsApp 号码：+447700900102" });
    expect(行.另号).toContain("+447700900102");
  });
  it("电话有号的、电话写了却看不懂的：WhatsApp 列照旧进备注，不替他换", () => {
    expect(摊("13900000101", "+447700900101").值).toMatchObject({ phone: "13900000101", remark: "WhatsApp：+447700900101" });
    expect(摊("一二三", "+447700900101").进不了).toBe("手机号看不出是个号码");
  });
  it("号认不出的说改对再导，不猜国家码", () => {
    expect(摊("", "4155550123").进不了).toBe("WhatsApp 里的号码认不出，请改对再导");
    expect(摊("", "4155550123").值.phone).toBeUndefined();
  });
  it("没有号的照旧说先要手机号", () => expect(摊("", "@demo").进不了).toBe(要手机号话));
});
describe("企业批量导入", () => {
  it.each(同格)("同格手机号不丢 %s", (v) => {
    const r = 洗("电话", "phone", v);
    expect(r.待写[0].值.phone).toBe("13900000101");
    expect(r.待写[0].值.wechat ?? null).toBeNull();
    expect(JSON.stringify(r.问题)).toContain(要手机号话);
  });
  it.each([...单.map((v) => ["电话", "phone", v]), ["WA", "whatsapp", "@demo_lin01"], ["WA", "whatsapp", "demo_lin01"], ["电话", "phone", "WhatsApp：demo_lin01"], ["电话", "phone", "WhatsApp demo_lin01"], ["座机", "landline", "@demo_lin01"]])("只有账号名 %s %s %s", (列, 字段, v) => {
    const r = 洗(列, 字段, v);
    expect(r.待写[0].值.phone || null).toBeNull();
    expect(r.待写[0].值.wechat ?? null).toBeNull();
    expect(r.待写[0].值.whatsapp ?? null).toBeNull();
    expect(JSON.stringify(r.待写[0].值)).not.toContain("demo_lin01");
    expect(JSON.stringify(r.问题)).toContain(要手机号话);
  });
});

describe("企业批量导入：号不丢", () => {
  it.each(["@13900000101微信同号", "@ 13900000101 演示"])("@ 后面是手机号 %s", (v) => expect(洗("电话", "phone", v).待写[0].值.phone).toBe("13900000101"));
  it("归档「全部电话」里夹着不带 @ 的用户名：不写，手机号留着", () => {
    const r = 洗("电话", "phone", "13900000101 / WhatsApp：demo_lin01", { 归档档位: "archiveTier" });
    expect(r.待写[0].值.phone).toBe("13900000101");
    expect(JSON.stringify(r.待写[0].值.whatsapp ?? "")).not.toContain("demo_lin01");
    expect(JSON.stringify(r.问题)).toContain(要手机号话);
  });
  it("WhatsApp 列是真号的照写", () => expect(洗("WA", "whatsapp", "+447700900101").待写[0].值.whatsapp).toBeTruthy());
});
it("X³ 建档：类型写成「WhatsApp账号」但值是号码的，不说成用户名", () => {
  expect(建档不收(null, "WhatsApp账号", "+447700900101")).toBe(false);
  expect(建档不收(null, "WhatsApp账号", "demo_lin")).toBe(true);
});

describe("撤掉的那一类", () => {
  beforeEach(async () => { await resetDb(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.unstubAllEnvs(); });
  const 旧类 = "retired_kind";
  it("老库里补过的字典项不再给选", async () => {
    await 企业字典("contactKind");
    await prisma.entDictItem.create({ data: { id: "dict-contactKind-8", kind: "contactKind", name: "旧项", sort: 8, active: true } });
    expect((await 企业字典("contactKind")).map((x) => x.name)).not.toContain("旧项");
    expect((await 号码种类表()).map((x) => x.名)).not.toContain("旧项");
    expect((await 页面号码种类表()).map((x) => x.名)).not.toContain("旧项");
  });
  it("已有的行照原样显示、原样存得回去；退公海拦下，说先要手机号、谁能删", async () => {
    const 行 = { kind: 旧类, value: "@demo_lin" };
    const 表 = await 号码种类表();
    expect(种类叫法(表, 旧类)).toBe(旧类);
    expect(联系人号码们({ phone: null, email: null, wechat: null }, [行])).toEqual([行]);
    expect(await 验联系人号码们([行], [旧类], [行])).toMatchObject({ ok: true, 行们: [行] });
    expect(await 验联系人号码们([行])).toMatchObject({ ok: false });
    const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    for (const kind of [旧类, "phone"]) {
      const c = await prisma.customer.create({ data: { name: `演示${kind}`, phone: "", salesOwnerId: u.id } });
      const 人 = await prisma.contact.create({ data: { name: "演示人", customerId: c.id } });
      await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 人.id, kind, value: 行.value, numberKey: "demo_lin", formatStatus: "ok" } });
      expect((await 客户退回前查联系方式(prisma, [c.id], 表)).get(c.id)).toMatch(/没有手机号，先向客户要到手机号再退；确实要不到的，请客户负责人本人或系统管理员删除$/);
    }
    expect(联系方式空话).toContain("系统管理员删除");
  });
  it.each(["同一人另一行", "另一位联系人"])("%s有手机号：只说删掉这一行，不说没有手机号、不引人删客户", async (哪) => {
    const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "演示有号", phone: "", salesOwnerId: u.id } });
    const 人 = await prisma.contact.create({ data: { name: "演示人", customerId: c.id } });
    const 有号人 = 哪 === "另一位联系人" ? await prisma.contact.create({ data: { name: "演示二", customerId: c.id } }) : 人;
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 人.id, kind: "landline", value: "@demo_lin", numberKey: "demo_lin", formatStatus: "ok" } });
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 有号人.id, kind: "phone", value: "13900001234", numberKey: "13900001234", formatStatus: "ok" } });
    const 错 = (await 客户退回前查联系方式(prisma, [c.id], await 号码种类表())).get(c.id);
    expect(错).toMatch(/「@demo_lin」是 WhatsApp 用户名，删掉这一行再退回公海$/);
  });
});
