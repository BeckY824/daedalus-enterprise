/**
 * 金额第一刀·写入（1212A-67C）× Excel 导入：
 *   开着「财务管理」时，导入不改订单阶段项目的预计成交金额（这一格跳过、其余格照写，原因进「没写进去的」明细）；关着照旧改；
 *   导入撤回不许改掉已确认的结算（项目挂件拦删、撤回改阶段拦退出订单）。
 * 测试数据都是编的，不依赖今天的日期。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 开: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.开 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 导入订单金额已锁话, 导入撤回填过结算话, 导入撤回订单金额已锁话 } from "@/lib/project-core/settle-words";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 我 = { id: "tester-id", name: "测试员" };
const 表 = (名: string, 实体: 读出的表["实体"], 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "杭州云帆科技有限公司", "13800000001", "张伟"]]);
const 商机表 = (阶段: string, 金额: string, 名称 = "服务器采购") =>
  表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], [["O1", "C1", 名称, 阶段, "", 金额, "", ""]]);

async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
  await 重新试跑(批次Id, { 默认负责人Id: 张伟.id }, 我.id);
  await 定这批业务线(批次Id, "外贸");
  const r = await 只写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
}
const 项目 = () => prisma.project.findFirstOrThrow({ where: { name: { in: ["服务器采购", "服务器采购改名"] } } });
const 明细 = async (批次Id: string) => JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id }, select: { note: true } })).note ?? "[]") as { 原因: string }[];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  mocks.开 = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  const 张伟 = await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: 张伟.id, bizRole: "sales" } });
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("导入：订单阶段预计成交金额只读", () => {
  it("开着：已有订单项目再导，金额跳过（不改）、名称等别的格照改，原因进没写进去的明细；关着照旧改金额", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 120000 });
    const 二 = await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    expect(await 项目()).toMatchObject({ name: "服务器采购改名", amount: 120000 });
    expect((await 明细(二)).map((x) => x.原因)).toContain(导入订单金额已锁话);
    await 写能力开关("finance-mgmt", false);
    const 三 = await 导([商机表("备货安装", "16万", "服务器采购改名")]);
    expect((await 项目()).amount).toBe(160000);
    expect((await 明细(三)).map((x) => x.原因)).not.toContain(导入订单金额已锁话);
  });

  it("跳过的金额不记成「上次已写」：开着时跳过后，关开关再导同样的内容，金额照写进去", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await 导([商机表("备货安装", "15万")]);
    expect((await 项目()).amount).toBe(120000);
    await 写能力开关("finance-mgmt", false);
    await 导([商机表("备货安装", "15万")]); // 和上一次内容完全一样
    expect((await 项目()).amount).toBe(150000);
  });

  it("开之前就挂着的金额冲突点「采用原系统」：金额不写、写明原因，「上次已写」留旧值；再导同样内容不再冒冲突；关开关后再导记 1 笔", async () => {
    // 先关着造冲突（开关关着时金额冲突照记），再打开开关
    await 写能力开关("finance-mgmt", false);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await prisma.project.updateMany({ data: { amount: 130000 } }); // 我们这边改过
    await 导([商机表("备货安装", "15万")]); // 原系统也改了：记一笔冲突
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 写能力开关("finance-mgmt", true);
    const r = await 定冲突([冲.id], "采用原系统", 我);
    expect(r.定了).toBe(1);
    expect((await 项目()).amount).toBe(130000);
    expect((await 明细(r.批次Id!)).map((x) => x.原因)).toContain(导入订单金额已锁话);
    const 对照 = await prisma.entExternalRef.findFirstOrThrow({ where: { entity: "opportunity", externalId: "O1" } });
    expect(JSON.parse(对照.written).amount).toBe(120000);
    // 开着时同样的内容再导：金额是锁着的，不再生成冲突（不循环）
    const 二 = await 导([商机表("备货安装", "15万")]);
    expect(await prisma.entConflict.count({ where: { status: "待定" } })).toBe(0);
    expect((await 项目()).amount).toBe(130000);
    expect((await 明细(二)).map((x) => x.原因)).toContain(导入订单金额已锁话);
    // 关开关后同样的内容再导：不是「没变」，照样问
    await 写能力开关("finance-mgmt", false);
    await 导([商机表("备货安装", "15万")]);
    expect(await prisma.entConflict.count({ where: { status: "待定" } })).toBe(1);
  });

  it("开着、我们和原系统都改过金额：导两次，待定冲突 0 笔、金额不变、每次都有说明；关开关后再导记 1 笔", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await prisma.project.updateMany({ data: { amount: 130000 } }); // 我们这边改过
    const 一 = await 导([商机表("备货安装", "15万")]); // 原系统也改了：金额锁着，不记冲突
    expect(await prisma.entConflict.count({ where: { status: "待定" } })).toBe(0);
    expect((await 项目()).amount).toBe(130000);
    expect((await 明细(一)).map((x) => x.原因)).toContain(导入订单金额已锁话);
    const 二 = await 导([商机表("备货安装", "15万")]); // 同内容再导
    expect(await prisma.entConflict.count({ where: { status: "待定" } })).toBe(0);
    expect((await 项目()).amount).toBe(130000);
    expect((await 明细(二)).map((x) => x.原因)).toContain(导入订单金额已锁话);
    const 对照 = await prisma.entExternalRef.findFirstOrThrow({ where: { entity: "opportunity", externalId: "O1" } });
    expect(JSON.parse(对照.written).amount).toBe(120000); // 上次已写留旧值
    await 写能力开关("finance-mgmt", false);
    await 导([商机表("备货安装", "15万")]);
    expect(await prisma.entConflict.count({ where: { status: "待定" } })).toBe(1);
  });

  it("开着、金额和名称都两边改过：只问名称（冲突里没有金额），再导同内容仍只有这一笔", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await prisma.project.updateMany({ data: { amount: 130000, name: "我们改的名" } });
    await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    const 冲们 = await prisma.entConflict.findMany({ where: { status: "待定" } });
    expect(冲们).toHaveLength(1);
    const 键 = Object.keys(JSON.parse(冲们[0].fields)).filter((k) => k !== "_说明");
    expect(键).toEqual(["name"]);
    expect((await prisma.project.findFirstOrThrow()).amount).toBe(130000);
  });

  it("开着：还没进订单的项目（商机阶段）金额照改；一行里同时把项目导进订单，金额跟着进（赢单前照旧）", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("需求确认", "12万")]);
    expect((await 项目()).phase).not.toBe("订单");
    await 导([商机表("需求确认", "13万")]);
    expect((await 项目()).amount).toBe(130000);
    await 导([商机表("备货安装", "14万")]);
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 140000 });
  });
});

describe("导入：同一行「金额被跳过 + 别的格冲突」（67C 第三轮审后修 1）", () => {
  // 开着、订单阶段：原系统把名称和金额都改了，我们这边也改过名称 → 名称冲突一笔、金额跳过
  const 造 = async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await prisma.project.updateMany({ data: { name: "我们改的名" } });
    await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    const 对照 = await prisma.entExternalRef.findFirstOrThrow({ where: { entity: "opportunity", externalId: "O1" } });
    expect(对照.fingerprint.startsWith("amount-skipped:")).toBe(true); // 标记带着原指纹
    return 冲;
  };
  const 当前项目 = () => prisma.project.findFirstOrThrow();

  it("采用原系统：这笔冲突不判过时，名称改成原系统的；关开关后同内容再导，金额写得进", async () => {
    const 冲 = await 造();
    const r = await 定冲突([冲.id], "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 1, 过时: 0 });
    expect((await 当前项目()).name).toBe("服务器采购改名");
    expect((await 当前项目()).amount).toBe(120000);
    await 写能力开关("finance-mgmt", false);
    await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    expect((await 当前项目()).amount).toBe(150000);
  });

  it("保留我们：同样能定（不判过时），名称留我们的；关开关后同内容再导，金额写得进", async () => {
    const 冲 = await 造();
    const r = await 定冲突([冲.id], "保留我们", 我);
    expect(r).toMatchObject({ 定了: 1, 过时: 0 });
    expect((await 当前项目()).name).toBe("我们改的名");
    await 写能力开关("finance-mgmt", false);
    await 导([商机表("备货安装", "15万", "服务器采购改名")]);
    expect((await 当前项目()).amount).toBe(150000);
  });

  it("原系统之后又变了（指纹换了）仍判过时：带标记也不会把真过时放过去", async () => {
    const 冲 = await 造();
    // 对照行指纹换成别的原指纹（= 记下冲突之后原系统又变了）
    await prisma.entExternalRef.updateMany({ where: { entity: "opportunity", externalId: "O1" }, data: { fingerprint: "amount-skipped:另一个指纹" } });
    const r = await 定冲突([冲.id], "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 0, 过时: 1 });
  });
});

describe("导入撤回：不许改掉已确认的结算", () => {
  it("结算已确认的项目：这一批建的项目撤回时被挂件拦住（不删）；原因写明", async () => {
    await 写能力开关("finance-mgmt", true);
    const 批 = await 导([客户表(), 商机表("备货安装", "12万")]);
    const p = await 项目();
    await prisma.project.update({ where: { id: p.id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) } });
    expect(await prisma.$transaction((tx) => 项目挂件(tx, p.id, 批))).toBe(导入撤回填过结算话);
    await 撤回一批(批, 我);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ settleStatus: "已确认", settleAmount: 100000 });
  });

  it("导入把商机项目改进订单、财务确认了结算，再撤回这批导入：不退出订单，结算保持已确认", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "12万")]);
    const p = await 项目();
    expect(p.phase).toBe("订单");
    await prisma.project.update({ where: { id: p.id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) } });
    await 撤回一批(二, 我);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ phase: "订单", settleStatus: "已确认", settleAmount: 100000 });
  });

  it("填过结算（含待确认）或已开票金额的：撤回被拦并写明；什么都没填的撤回照常（建的项目删掉）", async () => {
    await 写能力开关("finance-mgmt", true);
    for (const 填 of [{ settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" }, { invoicedAmount: 5000 }]) {
      const 批 = await 导([客户表(), 商机表("备货安装", "12万")]);
      const p = await 项目();
      await prisma.project.update({ where: { id: p.id }, data: 填 });
      expect(await prisma.$transaction((tx) => 项目挂件(tx, p.id, 批))).toBe(导入撤回填过结算话);
      const 结 = await 撤回一批(批, 我);
      expect(结.留下.map((x) => x.原因)).toContain(导入撤回填过结算话);
      expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
      await resetDb();
      invalidateSettingsCache();
      清能力缓存();
      await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
      const 张伟 = await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: 张伟.id, bizRole: "sales" } });
      await 写能力开关("finance-mgmt", true);
    }
    const 批 = await 导([客户表(), 商机表("备货安装", "12万")]);
    const p = await 项目();
    await 撤回一批(批, 我);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(0);
  });

  it("撤回 / 恢复：项目现在在订单阶段（预计成交金额只读），涉及金额的这一行整条不动并写明", async () => {
    await 写能力开关("finance-mgmt", true);
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "13万")]); // 进订单、金额同一行改（赢单前照旧）
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 130000 });
    const 结 = await 撤回一批(二, 我);
    expect(结.留下.map((x) => x.原因)).toContain(导入撤回订单金额已锁话);
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 130000 });
    // 关着时把项目导回需求确认并改金额、再撤回（项目回到订单），开着时恢复：恢复这一行也不动
    await 写能力开关("finance-mgmt", false);
    const 三 = await 导([商机表("需求确认", "14万")]);
    expect(await 项目()).toMatchObject({ phase: "商机", amount: 140000 });
    await prisma.project.updateMany({ data: { signDate: new Date(0) } }); // 第二次进订单要有签约日期才放行（T-0219）
    await 撤回一批(三, 我);
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 130000 });
    await 写能力开关("finance-mgmt", true);
    const 恢 = await 恢复一批(三, 我);
    expect(恢.留下.map((x) => x.原因)).toContain(导入撤回订单金额已锁话);
    expect((await 项目()).amount).toBe(130000);
  });

  it("恢复导入：项目填过结算（含待确认）后，不让恢复把阶段带回；整条留下并写明原因", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "12万")]); // 进订单
    await 撤回一批(二, 我); // 回到商机阶段，撤回时还没填结算
    expect((await 项目()).phase).not.toBe("订单");
    const p = await 项目();
    await prisma.project.update({ where: { id: p.id }, data: { settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } });
    const 恢 = await 恢复一批(二, 我);
    expect(恢.留下.map((x) => x.原因)).toContain(导入撤回填过结算话);
    expect((await 项目()).phase).not.toBe("订单");
  });
  it("恢复导入：项目没填过结算的，阶段照常恢复（不被结算那句拦）", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "12万")]); // 进订单
    await 撤回一批(二, 我);
    expect((await 项目()).phase).not.toBe("订单");
    await prisma.project.updateMany({ data: { signDate: new Date(0) } }); // 第二次进订单要有签约日期才放行（T-0219）
    const 恢 = await 恢复一批(二, 我);
    expect(恢.留下.map((x) => x.原因)).not.toContain(导入撤回填过结算话);
    expect((await 项目()).phase).toBe("订单");
  });
});
