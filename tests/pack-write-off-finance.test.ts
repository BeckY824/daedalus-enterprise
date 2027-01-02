/** 财务包没装（CRM_PACKS_OFF）时几个写口拒写（T-1751、T-1798）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 建合同 } from "@/lib/pack-write/contract";
import { 改附件们 } from "@/lib/pack-write/attachment";
import { 数批, 按批归导入行 } from "@/lib/pack-write/import-batch";
import { 没有才存设置原文 } from "@/lib/settings";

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

  it("改附件们抛错，附件没改、行数没变；装着时照常改", async () => {
    await prisma.attachment.create({ data: { projectId: 项目id, name: "a.pdf", mime: "application/pdf", size: 1, sha256: "x" } });
    const 挂 = () => 改附件们("财务", prisma, { projectId: 项目id }, { contractId: "编造合同" });
    const 现状 = () => prisma.attachment.findMany({ select: { contractId: true } });
    没装财务();
    expect(挂).toThrow("财务包没装，不能改附件");
    expect(await 现状()).toEqual([{ contractId: null }]);
    vi.stubEnv("CRM_PACKS_OFF", "");
    expect(await 挂()).toEqual({ count: 1 });
    expect(await 现状()).toEqual([{ contractId: "编造合同" }]);
  });

  // 这两个是读口，装没装走同一句守卫；同步抛，不是回一个失败的 promise
  it("数批抛错", () => {
    没装财务();
    expect(() => 数批("财务", prisma, {})).toThrow("财务包没装，不能读写导入批次");
  });

  it("按批归导入行抛错", () => {
    没装财务();
    expect(() => 按批归导入行("财务", prisma, {})).toThrow("财务包没装，不能读写导入批次");
  });

  // 现状说明：设置是底座的表，这个写口不收包名、不判装没装，照常写是对的
  it("没有才存设置原文照常建；已有的原样留着并回那一行", async () => {
    没装财务();
    expect(await 没有才存设置原文(prisma, "编造键", "甲")).toMatchObject({ key: "编造键", value: "甲" });
    expect(await 没有才存设置原文(prisma, "编造键", "乙")).toMatchObject({ key: "编造键", value: "甲" });
    expect(await prisma.setting.count({ where: { key: "编造键" } })).toBe(1);
  });
});
