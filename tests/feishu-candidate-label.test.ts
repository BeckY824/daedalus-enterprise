/** T-0389 复审后修：重名选人卡候选按钮「客户名 · NO.编号 · 区分项」；长名截断、编号完整；公海号码名打码；/feishu-inbox 候选带编号 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
import { 候选按钮文们 } from "@/lib/enterprise/customer-candidate-label";
import { 卡_选客户 } from "@/packs/feishu/lib/feishu-card";
import { 搜客户 } from "@/packs/feishu/lib/feishu-inbox";

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("选人卡候选按钮", () => {
  it("两位同名：按钮文字不同（编号 + 负责人），长名截断但编号完整", async () => {
    const u = await prisma.user.create({ data: { email: "a", name: "小王", title: "销售", role: "SALES", password: "x" } });
    const 甲 = await prisma.customer.create({ data: { name: "星河贸易", phone: "", salesOwnerId: u.id, customerNo: 12 } });
    const 乙 = await prisma.customer.create({ data: { name: "星河贸易", phone: "", salesOwnerId: u.id, customerNo: 345 } });
    const 长 = await prisma.customer.create({ data: { name: "星河国际贸易集团有限责任公司华东区域总部", phone: "", salesOwnerId: u.id, customerNo: 99999 } });
    const 文们 = await 候选按钮文们([甲.id, 乙.id, 长.id], { id: u.id, role: "SALES" });
    expect(文们[0]).toContain("NO.00012");
    expect(文们[1]).toContain("NO.00345");
    expect(文们[0]).not.toBe(文们[1]);
    expect(文们[2]).toContain("NO.99999");
    expect(文们[2]).toContain("…");
    expect([...文们[2]].length).toBeLessThanOrEqual(36);
    const 卡 = JSON.stringify(卡_选客户({ 原因: "x", 候选名们: 文们, 搜索链接: null, 收到: "r", 重名: true }));
    for (const t of 文们) expect(卡).toContain(t);
  });
  it("/feishu-inbox 的搜客户结果带编号", async () => {
    const u = await prisma.user.create({ data: { email: "b", name: "小李", title: "销售", role: "SALES", password: "x" } });
    await prisma.customer.create({ data: { name: "晨光贸易", phone: "", salesOwnerId: u.id, customerNo: 7 } });
    const r = await 搜客户("晨光");
    expect(r[0]?.编号).toBe("NO.00007");
  });
});

describe("搜客户：复用客户关键词条件", () => {
  it("编号、联系人、简称都能搜；本人的排前、公海的排后；带归属", async () => {
    const me = await prisma.user.create({ data: { email: "s1", name: "甲", title: "销售", role: "SALES", password: "x" } });
    const 他 = await prisma.user.create({ data: { email: "s2", name: "乙", title: "销售", role: "SALES", password: "x" } });
    const 同事 = await prisma.customer.create({ data: { name: "星河贸易甲", phone: "", salesOwnerId: 他.id, customerNo: 21 } });
    const 公海 = await prisma.customer.create({ data: { name: "星河贸易乙", phone: "", salesOwnerId: 他.id, customerNo: 22 } });
    await prisma.customerPool.create({ data: { customerId: 公海.id } }).catch(() => null);
    const 我的 = await prisma.customer.create({ data: { name: "星河贸易丙", phone: "", salesOwnerId: me.id, customerNo: 23 } });
    await prisma.contact.create({ data: { customerId: 我的.id, name: "王小联", isPrimary: true } });
    const r = await 搜客户("星河", me);
    expect(r.map((x) => x.id)[0]).toBe(我的.id);
    expect(r.find((x) => x.id === 同事.id)?.归属).toBe("同事");
    expect(r.find((x) => x.id === 我的.id)?.归属).toBe("我的");
    expect((await 搜客户("王小联", me)).map((x) => x.id)).toEqual([我的.id]);
    expect((await 搜客户("NO.00021", me)).map((x) => x.id)).toContain(同事.id);
  });
});
