/** 财务包没装（CRM_PACKS_OFF）时几个写口拒写（T-1751、T-1798）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 建合同 } from "@/lib/pack-write/contract";

let 项目id = "";
const 没装财务 = () => vi.stubEnv("CRM_PACKS_OFF", "财务");
const 合同 = () => ({ projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_PACKS_OFF", "");
  const u = await prisma.user.create({ data: { email: "s1@x", name: "测试s1", title: "", role: "SALES", password: "x" } });
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13800000001", salesOwnerId: u.id } });
  项目id = (await prisma.project.create({ data: { name: "编造订单", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("没装财务包", () => {
  it("建合同抛错，合同一行没多；装着时照常建", async () => {
    没装财务();
    expect(() => 建合同("财务", prisma, 合同())).toThrow("财务包没装，不能建合同");
    expect(await prisma.entProjectContract.count()).toBe(0);
    vi.stubEnv("CRM_PACKS_OFF", "");
    await 建合同("财务", prisma, 合同());
    expect(await prisma.entProjectContract.count()).toBe(1);
  });
});
