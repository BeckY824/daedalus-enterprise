/**
 * T-0219 留存划转 × 导入：以前进过订单、签约日期空着的项目，导入（含采用原系统、撤回、恢复）不把它改进订单——
 * 不然又落一条没有签约日期的「商机→订单」留痕，两个月各算一单、金额算两次。阶段不写并写明原因，其他格照写。
 * 划转的时钟注入（固定年份用数字拼），数据都是编的。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project-core/nodes";
import { runQuery } from "@/lib/agent/report-run";
import { 发起划转, 批准划转 } from "@/lib/enterprise/legacy-transfer";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 导入进订单缺签约话 } from "@/lib/enterprise-import/project-target";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 字典 = 字典of(true);
const 年 = 2001;
const 日串 = (月: number, 日: number) => `${年}-${String(月).padStart(2, "0")}-${String(日).padStart(2, "0")}`;
const 时 = (月: number, 日: number) => new Date(`${日串(月, 日)}T10:00:00+08:00`);
const 订单一 = { phase: "订单", node: 字典.节点们.订单[0] };
const 管 = { id: "dir-id", name: "测试管", role: "ADMIN" }, 甲 = { id: "s1-id", name: "测试销售甲", role: "SALES" };

const 表 = (名: string, 实体: 读出的表["实体"], 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 客户表 = () => 表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", "编造客户有限公司", "13800000001", 甲.name]]);
const 商机表 = (阶段: string, 金额: string, 名称 = "编造项目", 状态 = "") =>
  表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], [["O1", "C1", 名称, 阶段, 状态, 金额, "", ""]]);
async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表: 表们, 建议器: null });
  await 重新试跑(批次Id, { 默认负责人Id: 甲.id }, 管.id);
  await 定这批业务线(批次Id, "外贸");
  expect((await 写一批(批次Id, 管)).完了).toBe(true);
  return 批次Id;
}
const 项目 = () => raw.project.findFirstOrThrow();
const 明细 = async (id: string) => (JSON.parse((await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).note ?? "[]") as { 原因: string }[]).map((x) => x.原因);
const 留下 = async (id: string) => (await raw.entImportBatch.findUniqueOrThrow({ where: { id } })).revertNote ?? "";
const 进订单次数 = () => raw.projectNodeLog.count({ where: { kind: "node", fromPhase: "商机", toPhase: "订单" } });
const 对照 = async () => JSON.parse((await raw.entExternalRef.findFirstOrThrow({ where: { entity: "opportunity", externalId: "O1" } })).written);
const 以 = <T,>(u: typeof 管, fn: () => Promise<T>) => 以谁的身份(u.id, fn);
const 单数 = (段: { from: string; to: string } | object) => 以(管, async () => {
  const b = await getBusiness();
  return [((await runQuery({ metric: "contract_count", groupBy: null, ...段 } as never, b))[0]?.value ?? 0), await 进订单次数()];
});
async function 划(到: { phase: string; node: string }, 现在: Date, 签约?: string) {
  const r = await 以(甲, async () => 发起划转(甲, await 权限组织(), (await 项目()).id, 到, "编造理由", 字典, 现在, 签约));
  if (!r.ok) throw new Error(r.error);
  expect(await 以(管, async () => 批准划转(管, await 权限组织(), r.id, 字典, false, 现在))).toMatchObject({ ok: true });
}
/** 导入成商机 → 6 月划到订单 → 6 月划回导入时的位置：签约日期空、有一条 6 月的「商机→订单」留痕 */
async function 划错又划回() {
  await 导([客户表(), 商机表("需求确认", "12万")]);
  const { id, phase, node } = await 项目();
  expect(phase).toBe("商机");
  await raw.project.update({ where: { id }, data: { legacyAt: 时(1, 1) } });
  await 划(订单一, 时(6, 10), 日串(6, 10));
  await 划({ phase, node }, 时(6, 20));
  expect(await 项目()).toMatchObject({ phase, node, signDate: null });
  return { phase, node };
}
const 六月 = { from: 日串(6, 1), to: 日串(6, 30) };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [u, biz, 上] of [[管, "director", null], [甲, "sales", 管.id]] as const) {
    await raw.user.create({ data: { id: u.id, email: `${u.id}@x`, name: u.name, title: "", role: u.role, password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: biz, managerId: 上 } });
  }
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 清能力缓存(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("以前进过订单、签约日期空着：导入不改进订单", () => {
  it("6 月划进又划回，之后原系统改成订单再导：阶段不写、写明原因，名称金额照写，业绩不重算；划转填了签约日期后再导不再提示", async () => {
    const 原 = await 划错又划回();
    const 批 = await 导([商机表("备货安装", "15万", "编造项目改名")]);
    expect(await 项目()).toMatchObject({ ...原, result: null, name: "编造项目改名", amount: 150000 });
    expect(await 明细(批)).toContain(导入进订单缺签约话);
    expect(await 单数(六月)).toEqual([0, 1]);
    expect((await 对照()).stage).toBe(原.node); // 上次已写留旧值
    const 再 = await 导([商机表("备货安装", "15万", "编造项目改名")]); // 同内容再导仍提示，不当成没变
    expect(await 明细(再)).toContain(导入进订单缺签约话);
    const 目标 = { phase: "订单", node: 字典.节点们.订单.find((n) => n.includes("备货")) ?? 订单一.node };
    await 划(目标, 时(7, 5), 日串(6, 10));
    const 后 = await 导([商机表("备货安装", "15万", "编造项目改名")]);
    expect(await 明细(后)).not.toContain(导入进订单缺签约话);
    expect(await 项目()).toMatchObject({ phase: "订单" });
    expect((await 单数(六月))[0]).toBe(1);
    expect((await 单数({ from: 日串(7, 1), to: 日串(7, 31) }))[0]).toBe(0);
  });

  it("原系统连结局一起改成交付：结局也不落在商机上", async () => {
    const 原 = await 划错又划回();
    const 批 = await 导([商机表("交付结清", "15万")]);
    expect(await 项目()).toMatchObject({ ...原, result: null, closedAt: null, amount: 150000 });
    expect(await 明细(批)).toContain(导入进订单缺签约话);
  });

  it("上次已写是尾款结算、划回了商机，原系统只改成交付结清：阶段没变，结局也不落在商机上；再导照样提示", async () => {
    await 导([客户表(), 商机表("尾款结算", "12万")]);
    const { id, phase } = await 项目();
    expect(phase).toBe("订单");
    await raw.project.update({ where: { id }, data: { legacyAt: 时(1, 1) } });
    const 商 = { phase: "商机", node: 字典.节点们.商机[0] };
    await 划(商, 时(6, 20));
    const 批 = await 导([商机表("交付结清", "15万")]);
    expect(await 项目()).toMatchObject({ ...商, result: null, closedAt: null, amount: 150000 });
    expect(await 明细(批)).toContain(导入进订单缺签约话);
    expect((await 对照()).status).toBe("OPEN"); // 上次已写留旧值
    expect(await 明细(await 导([商机表("交付结清", "15万")]))).toContain(导入进订单缺签约话);
    expect(await 项目()).toMatchObject({ ...商, result: null });
  });

  it("以前没进过订单的，原系统只改结局照旧写", async () => {
    await 导([客户表(), 商机表("尾款结算", "12万")]);
    const 批 = await 导([商机表("交付结清", "12万")]);
    expect(await 项目()).toMatchObject({ phase: "订单", result: "交付结清" });
    expect(await 明细(批)).not.toContain(导入进订单缺签约话);
  });

  it("之前挂着的阶段冲突点「采用原系统」：阶段不写、写明原因；两边都改过阶段再导也不循环记冲突", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const p = await 项目();
    const 别的 = 字典.节点们.商机.find((n) => n !== p.node)!;
    await raw.project.update({ where: { id: p.id }, data: { node: 别的 } });
    await 导([商机表("备货安装", "12万")]);
    const 冲 = await raw.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    // 冲突记下之后才进过订单又出来
    await raw.projectNodeLog.create({ data: { projectId: p.id, userId: 甲.id, fromPhase: "商机", fromNode: 别的, toPhase: "订单", toNode: 订单一.node, at: 时(6, 10) } });
    const r = await 定冲突([冲.id], "采用原系统", 管);
    expect(r.定了).toBe(1);
    expect(await 项目()).toMatchObject({ phase: "商机", node: 别的 });
    expect(await 明细(r.批次Id!)).toContain(导入进订单缺签约话);
    expect(await 进订单次数()).toBe(1);
    const 再 = await 导([商机表("备货安装", "12万")]);
    expect(await 明细(再)).toContain(导入进订单缺签约话);
    expect(await raw.entConflict.count({ where: { status: "待定" } })).toBe(0);
  });

  it("撤回「改出订单」的导入会回到订单：没签约日期整行留下、写明", async () => {
    await 导([客户表(), 商机表("备货安装", "12万")]);
    const 二 = await 导([商机表("需求确认", "15万")]);
    expect(await 项目()).toMatchObject({ phase: "商机", amount: 150000 });
    await 撤回一批(二, 管);
    expect(await 项目()).toMatchObject({ phase: "商机", amount: 150000 });
    expect(await 留下(二)).toContain(导入进订单缺签约话);
    expect(await 进订单次数()).toBe(0);
  });

  it("撤回「改出订单」的导入：项目上有签约日期的照常回订单", async () => {
    await 导([客户表(), 商机表("备货安装", "12万")]);
    await raw.project.updateMany({ data: { signDate: 时(6, 10) } });
    const 二 = await 导([商机表("需求确认", "15万")]);
    await 撤回一批(二, 管);
    expect(await 项目()).toMatchObject({ phase: "订单", amount: 120000 });
  });

  it("第一次进订单照常写；撤回后再恢复会第二次进订单，没签约日期就留下、写明", async () => {
    await 导([客户表(), 商机表("需求确认", "12万")]);
    const 二 = await 导([商机表("备货安装", "15万")]);
    expect(await 项目()).toMatchObject({ phase: "订单" });
    expect(await 明细(二)).not.toContain(导入进订单缺签约话);
    await 撤回一批(二, 管);
    expect(await 项目()).toMatchObject({ phase: "商机", amount: 120000 });
    await 恢复一批(二, 管);
    expect(await 项目()).toMatchObject({ phase: "商机", amount: 120000 });
    expect(await 留下(二)).toContain(导入进订单缺签约话);
    expect(await 进订单次数()).toBe(1);
  });

  it("T-0885：导入把判无效的线索改回，撤回导入后结局回到线索流失、验证结果也回到无效线索；恢复再撤回也一样", async () => {
    await 导([客户表(), 商机表("线索流失", "")]);
    const { id } = await 项目();
    const 判时 = 时(6, 1);
    const 无效 = { verdict: "无效线索", finalResult: "无效线索", pending: null, invalidReason: "联系方式无效", verifyNote: "打了三次", verifiedById: 甲.id, verifiedAt: 判时 };
    expect(await 项目()).toMatchObject({ result: "线索流失" });
    await raw.entLeadVerify.create({ data: { projectId: id, ...无效 } });
    await raw.entLeadVerifyLog.create({ data: { projectId: id, step: "销售初判", verdict: "无效", reason: "联系方式无效", note: "打了三次", userId: 甲.id, at: 判时 } });
    const 二 = await 导([商机表("线索推进", "")]);
    const 态 = () => raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } });
    expect(await 项目()).toMatchObject({ result: null });
    expect(await 态()).toMatchObject({ verdict: "暂未判定", finalResult: null });
    await 撤回一批(二, 管);
    expect(await 项目()).toMatchObject({ result: "线索流失" });
    expect(await 态()).toMatchObject(无效);
    await 恢复一批(二, 管);
    expect(await 态()).toMatchObject({ verdict: "暂未判定", finalResult: null });
    await 撤回一批(二, 管);
    expect(await 态()).toMatchObject(无效);
  });
});
