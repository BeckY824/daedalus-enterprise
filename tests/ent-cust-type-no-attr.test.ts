/**
 * E-963（取代 11-17 P-抬头-01 的并入）：客户类型和客户属性两个字段并存，客户类型默认不再带属性 10 项
 *   - 新库：客户类型只建原 5 项（经销商默认停用），属性 10 项只在客户属性里
 *   - 已有库：这 10 项（11-17 并入、之后在正式库由脚本停用）停用后，读字典不被重新启用、不被补回、不被删
 *   - 并入函数不再运行：读客户类型不动客户属性字典，也不写并入记号
 *   - 客户身上存的值不碰
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 企业字典, 可选项, 字典定义 } from "@/lib/enterprise/dict";

const 启用四项 = ["个人买家", "中间贸易商", "国家代理商", "专业运营商"];
const 属性十项 = ["自用非商用", "个人投资者", "个体工商户", "商贸代理公司", "文旅商业公司", "文旅主管单位", "科教文体单位", "国企国资平台", "园区管委会", "招标代理商"];

/** 现网的样子：客户类型 15 项（原 5 项 + 属性 10 项，号 6–15），各记号都记过，补新记号 16；属性 10 项是否启用由参数定 */
async function 现网客户类型库(属性启用: boolean) {
  const 名 = ["个人买家", "中间贸易商", "国家代理商", "经销商", "专业运营商"];
  const 序 = [0, 1, 2, 4, 3];
  for (const [i, name] of 名.entries()) {
    await prisma.entDictItem.create({ data: { id: `dict-custType-${i}`, kind: "custType", name, sort: 序[i], active: i !== 3 } });
  }
  for (const [k, name] of 属性十项.entries()) {
    await prisma.entDictItem.create({ data: { id: `dict-custType-${6 + k}`, kind: "custType", name, sort: 5 + k, active: 属性启用 } });
  }
  for (const key of ["entDict.defaultRenamed.custType", "entDict.defaultRenamed.custType.2", "entDict.defaultOrder.custType", "entDict.defaultOff.custType", "entDict.mergedFrom.custAttr.custType"]) {
    await prisma.setting.create({ data: { key, value: "true" } });
  }
  await prisma.setting.create({ data: { key: "entDict.defaultAdded.custType", value: "16" } });
}

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => prisma.$disconnect());

describe("客户类型不含客户属性（E-963）", () => {
  it("默认定义：客户类型默认只有原 5 项、号 0–4；属性默认还是 10 项，且和客户类型默认没有重名", () => {
    expect(字典定义.custType.默认).toEqual(["个人买家", "中间贸易商", "国家代理商", "经销商", "专业运营商"]);
    expect(字典定义.custType.默认号).toEqual([0, 1, 2, 3, 4]);
    expect(字典定义.custAttr.默认).toEqual(属性十项);
    expect(字典定义.custType.默认.filter((n) => 属性十项.includes(n))).toEqual([]);
  });

  it("新库：客户类型只建 5 项（经销商停用），下拉里没有属性项", async () => {
    const 全 = await 企业字典("custType");
    expect(全.map((x) => [x.name, x.active])).toEqual([["个人买家", true], ["中间贸易商", true], ["国家代理商", true], ["专业运营商", true], ["经销商", false]]);
    expect(await 可选项("custType")).toEqual(启用四项);
  });

  it("新库、客户属性先读过：客户类型照样只有 5 项，客户属性 10 项原样；读客户类型不写并入记号", async () => {
    await 企业字典("custAttr");
    expect(await 可选项("custType")).toEqual(启用四项);
    expect(await prisma.entDictItem.count({ where: { kind: "custType" } })).toBe(5);
    expect(await prisma.entDictItem.count({ where: { kind: "custAttr" } })).toBe(10);
    expect(await prisma.setting.findUnique({ where: { key: "entDict.mergedFrom.custAttr.custType" } })).toBeNull();
  });

  it("已有库：属性 10 项停用后，反复读字典不被重新启用、不被补回、不被删，行数不变", async () => {
    await 现网客户类型库(false);
    for (let n = 0; n < 3; n++) await 企业字典("custType");
    const 全 = await 企业字典("custType");
    expect(全).toHaveLength(15);
    for (const 名 of 属性十项) expect(全.find((x) => x.name === 名)?.active).toBe(false);
    expect(await 可选项("custType")).toEqual(启用四项);
    expect((await prisma.setting.findUnique({ where: { key: "entDict.defaultAdded.custType" } }))?.value).toBe("16");
  });

  it("已有库：属性项被删掉的（行不在了），读字典不补回", async () => {
    await 现网客户类型库(false);
    await prisma.entDictItem.deleteMany({ where: { kind: "custType", name: { in: 属性十项 } } });
    await 企业字典("custType");
    expect(await prisma.entDictItem.count({ where: { kind: "custType" } })).toBe(5);
  });

  it("并入函数不再运行：老库客户属性有项、没有并入记号，读客户类型也不往客户类型里建", async () => {
    for (const [i, name] of ["个人买家", "中间贸易商", "国家代理商", "经销商", "专业运营商"].entries()) {
      await prisma.entDictItem.create({ data: { id: `dict-custType-${i}`, kind: "custType", name, sort: [0, 1, 2, 4, 3][i], active: i !== 3 } });
    }
    for (const key of ["entDict.defaultRenamed.custType", "entDict.defaultRenamed.custType.2", "entDict.defaultOrder.custType", "entDict.defaultOff.custType"]) {
      await prisma.setting.create({ data: { key, value: "true" } });
    }
    await prisma.setting.create({ data: { key: "entDict.defaultAdded.custType", value: "6" } });
    for (const [k, name] of [...属性十项, "旧属性值"].entries()) {
      await prisma.entDictItem.create({ data: { id: `dict-custAttr-${k}`, kind: "custAttr", name, sort: k, active: true } });
    }
    expect(await 可选项("custType")).toEqual(启用四项);
    expect(await prisma.entDictItem.count({ where: { kind: "custType" } })).toBe(5);
    expect(await prisma.setting.findUnique({ where: { key: "entDict.mergedFrom.custAttr.custType" } })).toBeNull();
  });

  it("客户身上存的值不碰：类型填了属性项的客户读字典后照旧", async () => {
    await 现网客户类型库(false);
    const u = await prisma.user.create({ data: { email: "s@t", name: "销售", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "甲", phone: "13800000001", salesOwnerId: u.id, customerType: "个体工商户", customerAttr: "个体工商户" } });
    await 企业字典("custType");
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: c.id }, select: { customerType: true, customerAttr: true } })).toEqual({ customerType: "个体工商户", customerAttr: "个体工商户" });
  });
});
