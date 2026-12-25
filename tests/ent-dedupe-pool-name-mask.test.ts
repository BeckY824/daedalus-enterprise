/**
 * T-1123：撞号提示里拼的客户名——公海客户的名字整串是号码要打码（公海名打码，和列表、详情同一口径：公海里谁都看不到电话）。
 * 不在公海的一字不变。号码全是编造的。公海按业务线开着跑。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 撞号结论, 联系人查重, 联系人撞号话 } from "@/lib/enterprise/contact-dedupe";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";

const 登录 = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => (登录.id ? { id: 登录.id } : null) }));

const 整号名 = "139 0000 0202";
const 码 = "139****0202";
let 甲: string;
let 乙: string;

const 建 = async (name: string, 公海: boolean, phone: string) => {
  const c = await prisma.customer.create({ data: { name, phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 乙 } });
  if (公海) await prisma.customerPool.create({ data: { customerId: c.id } });
  const k = await prisma.contact.create({ data: { customerId: c.id, name: "联系人一", phone, isPrimary: true } });
  return { c, k };
};
const 行 = (号: string) => [{ kind: "phone", value: 号, numberKey: 号 }];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  登录.id = "";
  await resetDb();
  await setSetting("enterprise.pool_by_line.on", true);
  invalidateSettingsCache();
  甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales" }] });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("公海客户名整串是号码", () => {
  it("撞号结论：撞.name 打码（公海待捞）", async () => {
    const { c } = await 建(整号名, true, "13900000301");
    const 论 = await 撞号结论(prisma, [c.id], 甲, null);
    expect(论.状态).toBe("公海待捞");
    expect(论.撞?.name).toBe(码);
  });

  it("联系人撞号：撞到联系人，客户名和那句话打码", async () => {
    await 建(整号名, true, "13900000302");
    const 撞 = await 联系人查重(prisma, 行("13900000302"), null);
    expect(撞.map((x) => x.customerName)).toEqual([码]);
    const 话 = 联系人撞号话(撞, () => "手机号");
    expect(话).toContain(`（${码}）`);
    expect(话).not.toContain(整号名);
  });

  it("联系人撞号：撞到客户本身的号，客户名和那句话打码", async () => {
    const { c } = await 建(整号名, true, "13900000303");
    await prisma.contactMethod.create({ data: { customerId: c.id, kind: "phone", value: "13900000304", numberKey: "13900000304" } });
    const 撞 = await 联系人查重(prisma, 行("13900000304"), null);
    expect(撞.map((x) => [x.客户本身, x.customerName])).toEqual([[true, 码]]);
    expect(联系人撞号话(撞, () => "手机号")).toContain(`客户「${码}」本身`);
  });
});

describe("看得到电话的（客户不在公海）和正常名字：一字不变", () => {
  it("不在公海的号码名：撞号结论、联系人撞号都是原样", async () => {
    const { c } = await 建(整号名, false, "13900000305");
    const 论 = await 撞号结论(prisma, [c.id], 甲, null);
    expect(论.撞?.name).toBe(整号名);
    expect(论.提示).toContain(整号名);
    expect((await 联系人查重(prisma, 行("13900000305"), null)).map((x) => x.customerName)).toEqual([整号名]);
  });

  it("公海里的正常名字原样", async () => {
    const { c } = await 建("测试客户甲", true, "13900000306");
    expect((await 撞号结论(prisma, [c.id], 甲, null)).撞?.name).toBe("测试客户甲");
    expect((await 联系人查重(prisma, 行("13900000306"), null)).map((x) => x.customerName)).toEqual(["测试客户甲"]);
  });
});

describe("别线公海客户（看的人限在另一条线）：客户名打码，只给名", () => {
  // 读的我 照真实入口传一组人 id，本人按登录认
  const 造 = async (phone: string) => {
    const 丙 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 丙, bizRole: "sales", line: "内贸" } });
    登录.id = 丙;
    const { c } = await 建(整号名, true, phone);
    await prisma.customer.update({ where: { id: c.id }, data: { bizLine: "外贸" } });
    return { c, 丙 };
  };

  it("撞到联系人", async () => {
    const { 丙 } = await 造("13900000307");
    const 撞 = await 联系人查重(prisma, 行("13900000307"), [丙]);
    expect(撞).toMatchObject([{ customerName: 码, customerId: null, contactId: null, 别线公海: "外贸" }]);
    expect(联系人撞号话(撞, () => "手机号")).not.toContain(整号名);
  });

  it("撞到客户本身的号", async () => {
    const { c, 丙 } = await 造("13900000308");
    await prisma.contactMethod.create({ data: { customerId: c.id, kind: "phone", value: "13900000309", numberKey: "13900000309" } });
    const 撞 = await 联系人查重(prisma, 行("13900000309"), [丙]);
    expect(撞).toMatchObject([{ customerName: 码, customerId: null, 别线公海: "外贸" }]);
    expect(联系人撞号话(撞, () => "手机号")).not.toContain(整号名);
  });
});
