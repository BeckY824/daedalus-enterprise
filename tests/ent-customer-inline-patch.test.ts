/**
 * 客户详情就地改（11-04 用户：所有字段点了直接改，不点「编辑全部」）：电话、详细地址、所在地区的服务端规矩。
 *
 *   电话：企业版客户没有电话（E-260）一律拦、指去联系人；别的版本照旧——没动 / 交回打码的样子都不改；换号查重（自己不算）；原来有号码不许清空；号码不对报错
 *   详细地址：企业版才收，落库、去空白
 *   所在地区：四格一起存、没变不写不留痕、变了留痕；不是负责人改不了；非企业版不收
 *   全称（员工反馈：负责人改不了全称）：负责人能改、留一笔痕；不是负责人被 改客户挡 拦；空串、超长拒；非企业版不收
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "tester-id", name: "测试员", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { maskPhone } from "@/lib/utils";
import { saveCustomer, patchCustomer, patchCustomerRegion } from "@/app/(app)/customers/actions";

let 别人: string;
let 序 = 0;
const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; 忘掉企业版范围(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  当("tester-id", "测试员");
  await prisma.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "SALES", password: "x" } });
  别人 = (await prisma.user.create({ data: { email: "o@t", name: "别人", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: "tester-id", bizRole: "sales" }, { userId: 别人, bizRole: "sales" }] });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

async function 新建(phone: string | null = `1380000${String(1000 + ++序).slice(-4)}`) {
  const r = await saveCustomer({
    name: `测试客户${++序}`, phone, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null,
    // 客户业务线必填（M-必填-13）：没另给按内贸
    企业资料: { bizLine: "内贸" },
  } as Parameters<typeof saveCustomer>[0]);
  if (!r.ok) throw new Error(r.error);
  return (await prisma.customer.findFirstOrThrow({ orderBy: { createdAt: "desc" }, select: { id: true } })).id;
}
const 读 = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
const 留痕数 = (id: string) => prisma.auditLog.count({ where: { entityId: id, action: "update" } });

describe("电话就地改：企业版客户没有电话（E-260），一律拦、指去联系人", () => {
  it("换号、清空、交回打码的样子、不是负责人：都拦，客户电话照旧空串、主要联系人的号不动", async () => {
    const id = await 新建("13800001111");
    const 主 = await prisma.contact.findFirstOrThrow({ where: { customerId: id, isPrimary: true } });
    expect(主.phone).toBe("13800001111");
    for (const v of ["13900002222", "", maskPhone("13800001111"), "abc"]) {
      expect(await patchCustomer(id, "phone", v)).toEqual({ ok: false, error: "客户没有电话，号码请记在联系人上" });
    }
    当(别人, "别人");
    expect(await patchCustomer(id, "phone", "13900007777")).toMatchObject({ ok: false });
    expect((await 读(id)).phone).toBe("");
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 主.id } })).phone).toBe("13800001111");
    expect(await 留痕数(id)).toBe(0);
  });
});

/** 别的版本照旧：客户电话格就地改（新建也走非企业版）。「不是负责人改不了」是企业版的负责人规矩，企业版那组已拦 */
describe("电话就地改：非企业版照旧", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", ""); 忘掉企业版范围(); });
  it("换号落库；没动、交回打码的样子都不改", async () => {
    const id = await 新建("13800001111");
    expect(await patchCustomer(id, "phone", "13800001111")).toMatchObject({ ok: true });
    expect(await patchCustomer(id, "phone", maskPhone("13800001111"))).toMatchObject({ ok: true });
    expect((await 读(id)).phone).toBe("13800001111");
    expect(await patchCustomer(id, "phone", " 13900002222 ")).toMatchObject({ ok: true });
    expect((await 读(id)).phone).toBe("13900002222");
  });

  it("撞了别的客户的号拦下，库不变", async () => {
    await 新建("13800003333");
    const id = await 新建("13800004444");
    const r = await patchCustomer(id, "phone", "13800003333");
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("13800003333");
    expect((await 读(id)).phone).toBe("13800004444");
  });

  it("原来有号码不许清空；号码不对报错", async () => {
    const id = await 新建("13800005555");
    expect(await patchCustomer(id, "phone", "")).toMatchObject({ ok: false });
    expect(await patchCustomer(id, "phone", "abc")).toMatchObject({ ok: false });
    expect((await 读(id)).phone).toBe("13800005555");
  });

});

describe("详细地址就地改", () => {
  it("落库、去空白、清空存 null；非企业版不收", async () => {
    const id = await 新建();
    expect(await patchCustomer(id, "addrDetail", "  某路 1 号  ")).toMatchObject({ ok: true });
    expect((await 读(id)).addrDetail).toBe("某路 1 号");
    expect(await patchCustomer(id, "addrDetail", "")).toMatchObject({ ok: true });
    expect((await 读(id)).addrDetail).toBeNull();
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await patchCustomer(id, "addrDetail", "别的")).toMatchObject({ ok: false });
  });
});

describe("所在地区就地改（patchCustomerRegion）", () => {
  it("四格一起存、变了留一条痕；再交同样的不写不留痕", async () => {
    const id = await 新建();
    const 前 = await 留痕数(id);
    const 址 = { addrCountry: "中国", addrProvince: "浙江省", addrCity: "杭州市", addrDistrict: "西湖区" };
    expect(await patchCustomerRegion(id, 址)).toEqual({ ok: true });
    const c = await 读(id);
    expect([c.addrCountry, c.addrProvince, c.addrCity, c.addrDistrict]).toEqual(["中国", "浙江省", "杭州市", "西湖区"]);
    expect(await 留痕数(id)).toBe(前 + 1);
    const 痕 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: "update" }, orderBy: { at: "desc" } });
    expect(痕.summary).toContain("所在地区");
    expect(await patchCustomerRegion(id, 址)).toEqual({ ok: true });
    expect(await 留痕数(id)).toBe(前 + 1);
  });

  it("换成外国：省 / 区跟着清掉，不存出「中国 + 别国的市」", async () => {
    const id = await 新建();
    await patchCustomerRegion(id, { addrCountry: "中国", addrProvince: "浙江省", addrCity: "杭州市", addrDistrict: "西湖区" });
    expect(await patchCustomerRegion(id, { addrCountry: "摩洛哥", addrProvince: null, addrCity: "卡萨布兰卡", addrDistrict: null })).toEqual({ ok: true });
    const c = await 读(id);
    expect([c.addrCountry, c.addrProvince, c.addrCity, c.addrDistrict]).toEqual(["摩洛哥", null, "卡萨布兰卡", null]);
  });

  it("不是负责人改不了；非企业版不收；库不变", async () => {
    const id = await 新建();
    当(别人, "别人");
    expect(await patchCustomerRegion(id, { addrCountry: "中国", addrProvince: "浙江省", addrCity: "杭州市", addrDistrict: null })).toMatchObject({ ok: false });
    当("tester-id", "测试员");
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await patchCustomerRegion(id, { addrCountry: "中国", addrProvince: "浙江省", addrCity: "杭州市", addrDistrict: null })).toMatchObject({ ok: false });
    expect((await 读(id)).addrCountry).toBeNull();
  });
});

describe("全称就地改（员工反馈：负责人改不了全称）", () => {
  it("负责人能改：去首尾空白落库、留一笔痕（原名 → 新名）；再交同样的不写不留痕", async () => {
    const id = await 新建();
    const 原名 = (await 读(id)).name;
    const 前 = await 留痕数(id);
    expect(await patchCustomer(id, "name", "  某某贸易有限公司  ")).toMatchObject({ ok: true });
    expect((await 读(id)).name).toBe("某某贸易有限公司");
    expect(await 留痕数(id)).toBe(前 + 1);
    const 痕 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: "update" }, orderBy: { at: "desc" } });
    expect(痕.summary).toContain(原名);
    expect(痕.detail ?? "").toContain("某某贸易有限公司");
    expect(await patchCustomer(id, "name", "某某贸易有限公司")).toMatchObject({ ok: true });
    expect(await 留痕数(id)).toBe(前 + 1);
  });

  it("不是负责人：被 改客户挡 拦下，库不变", async () => {
    const id = await 新建();
    const 原名 = (await 读(id)).name;
    当(别人, "别人");
    expect(await patchCustomer(id, "name", "别人改的名")).toMatchObject({ ok: false });
    expect((await 读(id)).name).toBe(原名);
  });

  it("名称必填（E-1033 取代 11-19 选填）：有名字的清空被拒、库不变；原本空名的清空 / 空格 / null 仍存空串；超长拒、库不变", async () => {
    for (const 空 of ["", "   ", null]) {
      const id1 = await 新建();
      const 原 = (await 读(id1)).name;
      expect(await patchCustomer(id1, "name", 空)).toEqual({ ok: false, error: "请填写客户名称" });
      expect((await 读(id1)).name).toBe(原);
      const id0 = await 新建();
      await prisma.customer.update({ where: { id: id0 }, data: { name: "" } });
      expect(await patchCustomer(id0, "name", 空)).toMatchObject({ ok: true });
      expect((await 读(id0)).name).toBe("");
    }
    const id = await 新建();
    const 原名 = (await 读(id)).name;
    const r = await patchCustomer(id, "name", "长".repeat(201));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("200");
    expect((await 读(id)).name).toBe(原名);
  });

  it("非企业版不收（桌面端改名照旧走完整表单）", async () => {
    const id = await 新建();
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await patchCustomer(id, "name", "新名")).toMatchObject({ ok: false });
  });
});
