/**
 * 「节点走动」插口（T-1707）：步的先后和抽出来之前一样、没装包一步不跑、一步抛错往外抛且后面不跑。
 * 财务函数全换成假的（不碰库）；整笔退回用真库走一遍。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 记 = vi.hoisted(() => ({ 调: [] as string[], 炸: "", 提成前: { 算定于: new Date(0), 线下结清于: null }, 收到: null as unknown, 参: {} as Record<string, unknown[]>, 步名: [] as string[] }));
const 假 = vi.hoisted(() => (名: string) => vi.fn(async (...参: unknown[]) => { 记.参[名] = 参; 记.调.push(名); if (记.炸 === 名) throw new Error(`炸在${名}`); }));
vi.mock("@/lib/biz-core/step-timing", () => ({ 计步: (名: string, _id: string, 做: () => unknown) => { 记.步名.push(名.replace("改项目节点·", "")); return 做(); } }));
vi.mock("@/packs/finance/lib/commission-db", () => ({ 节点变了的提成: 假("提成") }));
vi.mock("@/packs/finance/lib/commission-import-skip", () => ({ 导入进订单记号: "导入进订单" }));
vi.mock("@/packs/finance/lib/board/cancel-revert", () => ({ 改回清取消: 假("清平台取消") }));
vi.mock("@/packs/finance/lib/board/cancel-resume", () => ({ 改回接着发货: 假("接着发货") }));
vi.mock("@/packs/finance/lib/order-fx-db", () => ({ 登记赢单汇率: 假("登记赢单汇率") }));
vi.mock("@/packs/finance/lib/board/shipment-enter", () => ({ 进生产备货建发货单: 假("发货建单") }));
vi.mock("@/packs/finance/lib/board/price-ask", () => ({ 进方案敲定问财务: 假("问参考底价") }));
vi.mock("@/packs/finance/lib/board/todo-notice", () => ({ 节点财务待办: 假("财务待办") }));
vi.mock("@/packs/finance/lib/board/change-lost", () => ({ 丢单撤变更: 假("撤合同变更"), 丢单撤开票申请: 假("撤开票申请") }));
vi.mock("@/packs/finance/lib/board/cancel-tell", () => ({
  取消叫停发货: 假("叫停发货"),
  取消前提成: vi.fn(async () => { 记.调.push("读提成"); return 记.提成前; }),
  取消提醒提成: vi.fn(async (_t: unknown, _p: unknown, _r: unknown, 前: unknown) => { 记.调.push("提成取消提醒"); 记.收到 = 前; }),
}));

import { 跑节点步 } from "@/packs/node-steps";
import type { 节点走动料, 节点位置 } from "@/lib/pack-slots";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改项目节点 } from "@/lib/biz-core/node-write";

const 位置们: 节点位置[] = ["写节点后", "改回", "记变更后"];
const 料 = (从结局: string | null, 到结局: string | null, 入: 节点走动料["入"] = {}): 节点走动料 => ({
  tx: {} as 节点走动料["tx"], 项目id: "p", 从: { phase: "商机", node: "a", result: 从结局 }, 到: { phase: "订单", node: "b", result: 到结局 },
  操作人: { id: "u" }, 留痕: { userId: "u" }, 入, 原已取消: false, 带: new Map(),
});
const 走 = async (l: 节点走动料, 装?: () => boolean) => {
  const 名们: string[] = [];
  for (const 位 of 位置们) await 跑节点步(位, l, (名, 做) => { 名们.push(名); return 做(); }, 装);
  return 名们;
};

beforeEach(() => { 记.调 = []; 记.炸 = ""; 记.收到 = null; 记.参 = {}; 记.步名 = []; });

describe("节点走动插口", () => {
  it("丢单改成别的结局、改回进行中：步的次序和改前一样", async () => {
    const 丢 = ["读提成", "提成", "登记赢单汇率", "财务待办", "撤合同变更", "撤开票申请", "叫停发货", "提成取消提醒", "发货建单", "问参考底价"];
    expect(await 走(料(null, "丢单"))).toEqual(丢);
    expect(记.调).toEqual(丢);
    expect(记.收到).toBe(记.提成前);
    记.调 = [];
    const 回 = ["提成", "登记赢单汇率", "清平台取消", "接着发货", "财务待办", "提成取消提醒", "发货建单", "问参考底价"];
    expect(await 走(料("丢单", null))).toEqual(回);
    expect(记.调).toEqual(回);
    expect(记.收到).toEqual({ 算定于: null, 线下结清于: null });
  });

  it("往前推 + 不登记汇率、不建发货单：这两步不跑", async () => {
    expect(await 走(料(null, null, { 不登记汇率: true, 不建发货单: true }))).toEqual(["提成", "财务待办", "问参考底价"]);
  });

  it("没装：一步不跑", async () => {
    expect(await 走(料("丢单", null), () => false)).toEqual([]);
    expect(记.调).toEqual([]);
  });

  it("一步抛错往外抛，后面的步不跑", async () => {
    记.炸 = "撤合同变更";
    await expect(走(料(null, "丢单"))).rejects.toThrow("炸在撤合同变更");
    expect(记.调.at(-1)).toBe("撤合同变更");
  });
});

describe("改项目节点里某一步抛错", () => {
  it("整笔退回：节点没变、没留痕", async () => {
    await resetDb();
    const 人 = await raw.user.create({ data: { email: "jia", name: "甲", title: "", role: "SALES", password: "x" } });
    const 客 = await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 人.id } });
    const 项 = await raw.project.create({ data: { name: "项目甲", customerId: 客.id, ownerId: 人.id, creatorId: 人.id, phase: "商机", node: "签订合同" } });
    记.炸 = "问参考底价"; // 最后一步财务步
    await expect(raw.$transaction((tx) => 改项目节点(tx, {
      projectId: 项.id, 从: { phase: "商机", node: "签订合同", result: null }, 到: { phase: "订单", node: "生产备货", result: null },
      操作人: 人, 另写: {}, 留痕: { userId: 人.id },
    }))).rejects.toThrow("炸在问参考底价");
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项.id } })).node).toBe("签订合同");
    expect(await raw.projectNodeLog.count({ where: { projectId: 项.id } })).toBe(0);
  });
});

describe("改项目节点走一整趟", () => {
  it("底座步和财务步合起来的次序不变；五个开关和「原已取消」传到了财务函数", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    const 人 = await raw.user.create({ data: { email: "jia", name: "甲", title: "", role: "SALES", password: "x" } });
    const 客 = await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 人.id } });
    const 项 = await raw.project.create({ data: { name: "项目甲", customerId: 客.id, ownerId: 人.id, creatorId: 人.id, phase: "商机", node: "潜客培育" } });
    type 点 = { phase: string; node: string; result: string | null };
    const 走一趟 = async (从: 点, 到: 点, 开关: object = {}) => {
      记.步名 = []; 记.参 = {};
      await raw.$transaction((tx) => 改项目节点(tx, {
        projectId: 项.id, 从, 到, 操作人: 人, 另写: {}, 留痕: { userId: 人.id }, 状态重算: { 开: true, 客户ids: [客.id] }, ...开关,
      }));
      return 记.步名;
    };
    const 培育: 点 = { phase: "商机", node: "潜客培育", result: null }, 流失: 点 = { ...培育, result: "线索流失" };
    const 签: 点 = { phase: "商机", node: "签订合同", result: null }, 产: 点 = { phase: "订单", node: "生产备货", result: null };

    expect(await 走一趟(培育, 流失, { 点出来的: true })).toEqual(["签约负责人", "写项目", "读提成", "提成", "登记赢单汇率", "撤培育计划", "写节点变更", "丢单关活", "财务待办", "撤合同变更", "撤开票申请", "叫停发货", "提成取消提醒", "发货建单", "问参考底价", "重算客户状态"]);
    expect(记.参["财务待办"][6]).toBe(true);
    expect(记.参["叫停发货"][2]).toBe(false);
    expect(await 走一趟(流失, 培育)).toEqual(["签约负责人", "写项目", "提成", "登记赢单汇率", "作废补位", "还原线索验证", "接着发货", "写节点变更", "丢单带回活", "财务待办", "提成取消提醒", "发货建单", "问参考底价", "重算客户状态"]);
    expect(记.参["财务待办"][6]).toBe(false);
    expect(await 走一趟(签, 产, { 导入不固定: true, 补底价不发本人: true })).toEqual(["签约负责人", "写项目", "提成", "登记赢单汇率", "写节点变更", "财务待办", "发货建单", "问参考底价", "重算客户状态", "点评后有进展"]);
    expect(记.参["提成"][6]).toMatchObject({ 不固定: true, 不发本人: true });
    expect(记.调).toContain("发货建单");
    expect(记.参["登记赢单汇率"]).toBeDefined();
    记.调 = [];
    await 走一趟(签, 产, { 不建发货单: true, 不登记汇率: true });
    expect(记.参["提成"][6]).toMatchObject({ 不固定: undefined, 不发本人: undefined });
    expect(记.参["发货建单"]).toBeUndefined();
    expect(记.参["登记赢单汇率"]).toBeUndefined();
    await 走一趟({ ...签, result: "丢单" }, { ...签, result: "异常状态" });
    expect(记.参["叫停发货"][2]).toBe(true);
    vi.unstubAllEnvs();
  });
});
