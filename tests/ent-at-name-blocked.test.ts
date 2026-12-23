/**
 * 「@xxx」账号名不能当联系方式（用户 12-23，Even）：各入口同一句拦下；导入不写进去、同格手机号不丢；
 * 撤掉的那一类：老库里补过的字典项不再给选，已有的行照原样显示、不报错、退不了公海
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 要手机号话, 像账号名 } from "@/lib/enterprise/at-name";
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
  it.each(["@demo_lin", "＠demo.lin", "@张三", "WA：@demo_lin", "demo.lin"])("%s", (v) => {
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
  it("「微信：@…」照旧进微信", () => expect(摊("微信：@demo_lin01").值.wechat).toBe("@demo_lin01"));
});
describe("企业批量导入", () => {
  const 洗 = (列: string, 字段: string, v: string) => 清洗([{ 实体: "customer", 外部ID: "T1", 行号: 2, 出处: "演示.xlsx", 字段: { 负责人: "演示销售", 名称: "演示甲", [列]: v } }], {
    列: { customer: { 外部: "id", 名称: "name", 负责人: "owner", [列]: 字段 } }, 负责人: { 演示销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1",
  } as never);
  it.each(同格)("同格手机号不丢 %s", (v) => {
    const r = 洗("电话", "phone", v);
    expect(r.待写[0].值.phone).toBe("13900000101");
    expect(r.待写[0].值.wechat ?? null).toBeNull();
    expect(JSON.stringify(r.问题)).toContain(要手机号话);
  });
  it.each([...单.map((v) => ["电话", "phone", v]), ["WA", "whatsapp", "@demo_lin01"], ["座机", "landline", "@demo_lin01"]])("只有账号名 %s %s %s", (列, 字段, v) => {
    const r = 洗(列, 字段, v);
    expect(r.待写[0].值.phone || null).toBeNull();
    expect(r.待写[0].值.wechat ?? null).toBeNull();
    expect(r.待写[0].值.whatsapp ?? null).toBeNull();
    expect(JSON.stringify(r.待写[0].值)).not.toContain("demo_lin01");
    expect(JSON.stringify(r.问题)).toContain(要手机号话);
  });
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
});
