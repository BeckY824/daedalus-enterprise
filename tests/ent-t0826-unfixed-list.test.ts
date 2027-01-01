/** 导入改过、结算已确认、提成还没固定的名单（T-0826）：导入不替人固定，只列出来 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 登录 = vi.hoisted(() => ({ 人: null as unknown }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.人 }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 造核对数据, 造人, 造单, 拨, 北京, type 人 } from "./helpers/recon-seed";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import { 导入进订单记号 } from "@/packs/finance/lib/commission-import-skip";
import { 回款汇率键 } from "@/lib/project-core/payment-fx-switch";
import { 录赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 公式补上就固定话, 没固定原因 } from "@/lib/project-core/settle-words";
import { 导入后没固定, 名单先列 } from "@/packs/finance/lib/import-unfixed";
import { 导入没固定名单 } from "@/packs/finance/ui/settings/import-unfixed-actions";
import { 撤销确认结算, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 存项目底价, 改按人提成比例 } from "@/packs/finance/lib/commission-db";

const 原开票财务 = [...开票列表财务];
let 管: 人, 财务: 人, 销售: 人;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(北京(30, 9));
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  ({ 管, 财务, 销售 } = await 造核对数据());
  开票列表财务.add(财务.id);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(async () => { await 拨(); await 写能力开关("settle-pick", undefined); 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); vi.useRealTimers(); });

const 名单 = (u: 人 = 管) => 以谁的身份(u.id, () => 导入后没固定(u));
const 单号们 = async (u: 人 = 管) => (await 名单(u))?.们.map((x) => x.编号).sort() ?? [];
const 批 = (kind: string, plan: unknown = null) => prisma.entImportBatch.create({ data: { source: "excel", kind, userId: 管.id, plan: plan ? JSON.stringify(plan) : null } });
const 行 = (batchId: string, targetId: string, undo: string | null = null, entity = "opportunity", externalId = targetId) =>
  prisma.entImportRow.create({ data: { batchId, entity, externalId, targetId, kind: "update", written: "{}", undo } });
const 确认了 = (id: string, data: Record<string, unknown> = {}) => 造单(id, 销售.id, { settleStatus: "已确认", settleAmount: 100, settleCurrency: "CNY", ...data });

describe("导入后没固定名单（T-0826）", () => {
  it("真走一次导入补金额：不自动固定，进名单，不写金额", async () => {
    const 导 = async (额: string) => {
      const 表: 读出的表[] = [
        { 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "客户1", "13900000097", 销售.name]], 行号: [2], 提醒: [] },
        { 名: "商机.xlsx", 实体: "opportunity", 表头: ["商机ID", "客户ID", "商机名称", "合同金额", "合同币种"], 行: [["P1", "C1", "编造P1", 额, 额 && "CNY"]], 行号: [2], 提醒: [] },
      ];
      const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表, 建议器: null });
      await 定这批业务线(批次Id, "外贸");
      vi.setSystemTime(Date.now() + 60_000);
      expect((await 写一批(批次Id, 管)).完了).toBe(true);
    };
    await 导("");
    const { id } = await prisma.project.findFirstOrThrow({ where: { name: "编造P1" } });
    await prisma.project.update({ where: { id }, data: { phase: "订单", node: "生产备货", pooledAt: null, ownerId: 销售.id, settleStatus: "已确认", settleAmount: 800, settleCurrency: "CNY" } });
    await 导("560");
    expect((await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null).toBeNull();
    const 单 = await 名单();
    expect(单!.们.map((x) => x.编号)).toEqual([id]);
    expect(JSON.stringify(单).replaceAll(id, "")).not.toMatch(/560|800/); // 随机编号里会碰巧有 800
  });

  it.each([["开", true], ["关", false]])("导入把订单从异常状态改回正常：不固定提成，进名单（「每人选结算口径」%s）", async (_名, 每人选) => {
    await 写能力开关("settle-pick", 每人选); invalidateSettingsCache();
    const 导 = async (阶段: string) => {
      const 表: 读出的表[] = [
        { 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "客户1", "13900000097", 销售.name]], 行号: [2], 提醒: [] },
        { 名: "商机.xlsx", 实体: "opportunity", 表头: ["商机ID", "客户ID", "商机名称", "商机阶段"], 行: [["P1", "C1", "编造P1", 阶段]], 行号: [2], 提醒: [] },
      ];
      const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表, 建议器: null });
      await 定这批业务线(批次Id, "外贸");
      vi.setSystemTime(Date.now() + 60_000);
      expect((await 写一批(批次Id, 管)).完了).toBe(true);
    };
    await 导("需求确认");
    const { id } = await prisma.project.findFirstOrThrow({ where: { name: "编造P1" } });
    // 手动进订单的老单；之后原系统标异常、又改回
    await prisma.project.update({ where: { id }, data: { phase: "订单", node: "生产备货", pooledAt: null, ownerId: 销售.id, settleStatus: "已确认", settleAmount: 800, settleCurrency: "CNY" } });
    await 导("生产备货");
    // 有底价才固定得了（不补这一条，旧代码也不固定，看不出红）
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 700, basePriceCurrency: "CNY", updatedById: 财务.id } });
    await 导("异常状态");
    expect(await prisma.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ result: "异常状态" });
    await 导("生产备货");
    expect(await prisma.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ node: "生产备货", result: null });
    expect((await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null).toBeNull();
    expect(await 单号们()).toEqual([id]);
  });

  const 导表 = async (表: 读出的表[]) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 管.id, 表, 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    vi.setSystemTime(Date.now() + 60_000);
    expect((await 写一批(批次Id, 管)).完了).toBe(true);
    return 批次Id;
  };
  const 客表 = (): 读出的表 => ({ 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "客户1", "13900000097", 销售.name]], 行号: [2], 提醒: [] });
  const 商表 = (名: string, 负: string, 额: string): 读出的表 => ({ 名: "商机.xlsx", 实体: "opportunity", 表头: ["商机ID", "客户ID", "商机名称", "负责人", "合同金额", "合同币种"], 行: [["P1", "C1", 名, 负, 额, "CNY"]], 行号: [2], 提醒: [] });

  it("有格没写进去、冲突裁定完：都不固定，仍在名单", async () => {
    const 新人 = await 造人("s3", "SALES", "sales", "外贸");
    await 导表([客表(), 商表("编造P1", 销售.name, "500")]);
    const { id } = await prisma.project.findFirstOrThrow({ where: { name: "编造P1" } });
    await prisma.project.update({ where: { id }, data: { name: "我们改名", phase: "订单", node: "生产备货", pooledAt: null, ownerId: 销售.id, settleStatus: "已确认", settleAmount: 800, settleCurrency: "CNY" } });
    // 负责人那一格也要冲突：我们这边换过人
    const 中间 = await 造人("s4", "SALES", "sales", "外贸");
    await prisma.project.update({ where: { id }, data: { ownerId: 中间.id } });
    await 导表([客表(), 商表("原系统改名", 新人.name, "560")]);
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [新人.id]: "暂停" });
    invalidateSettingsCache(); 忘掉企业版范围();
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    const r = await 定冲突([冲.id], "采用原系统", 管);
    expect(r.定了).toBe(1);
    expect(await prisma.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "原系统改名", ownerId: 中间.id });
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: r.批次Id! } })).note).toContain("负责人没改");
    expect((await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null).toBeNull();
    expect(await 单号们()).toEqual([id]);
  });

  it("那批导入真的整批撤回：从名单消失", async () => {
    await 确认了("a", { name: "编造P1", contractAmount: 500, contractCurrency: "CNY" });
    // 这单当初就对着原系统的 P1、客户对着 C1：这一批导入只是改它
    const ref = (entity: string, externalId: string, targetId: string) => prisma.entExternalRef.create({ data: { source: "excel", entity, externalId, targetId, fingerprint: "旧", written: "{}", raw: "{}" } });
    await ref("customer", "C1", "c-1");
    await ref("opportunity", "P1", "a");
    const 批次Id = await 导表([商表("编造P1", 销售.name, "560")]);
    expect(await 单号们()).toEqual(["a"]);
    expect(await 撤回一批(批次Id, 管)).toMatchObject({ 状态: "reverted", 完了: true });
    expect(await 名单()).toBeNull();
  });

  it("只列：确认了、没固定、没丢单没异常、导入改过的；固定后消失", async () => {
    const b = await 批("full");
    for (const [id, data] of [["a", {}], ["固定", {}], ["丢", { result: "丢单" }], ["异", { result: "异常状态" }], ["未确认", { settleStatus: "待确认" }], ["线下", { commissionOfflineSettledAt: 北京(2) }], ["导入单", {}], ["删", { deletedAt: 北京(2) }]] as const) { await 确认了(id, data); await 行(b.id, id); }
    await 确认了("没导过");
    await prisma.entCommission.create({ data: { projectId: "固定", fixedAt: 北京(3), fixedTotal: 1, fixedMode: "公式" } });
    await prisma.projectNodeLog.create({ data: { projectId: "导入单", kind: "node", toPhase: "订单", toNode: "合同签订", reason: 导入进订单记号, at: 北京(2), userId: 管.id } });
    expect(await 单号们()).toEqual(["a"]);
    await prisma.entCommission.create({ data: { projectId: "a", fixedAt: 北京(3), fixedTotal: 1, fixedMode: "公式" } });
    expect(await 名单()).toBeNull();
  });

  it("整批撤回就消失，别的批还改过的仍在；核对表批按步骤单认单号", async () => {
    await 确认了("a"); await 确认了("b"); await 确认了("c");
    const 甲 = await 批("full"), 乙 = await 批("sync"), 核 = await 批("recon", [{ 单: "c" }]);
    await 行(甲.id, "a"); await 行(甲.id, "b"); await 行(乙.id, "b");
    await 行(核.id, "钱表行号", null, "payment", "0");
    expect(await 单号们()).toEqual(["a", "b", "c"]);
    await prisma.entImportRow.updateMany({ where: { batchId: { in: [甲.id, 核.id] } }, data: { undo: "撤了" } });
    expect(await 单号们()).toEqual(["b"]);
  });

  it("看不到这单的人不列、数也不算；长名单写总数", async () => {
    const b = await 批("full"), 旁人 = await 造人("s2", "SALES", "sales");
    for (let i = 0; i <= 名单先列; i++) { await 确认了(`n${i}`); await 行(b.id, `n${i}`); }
    忘掉企业版范围();
    expect(await 名单(旁人)).toBeNull();
    const 单 = await 名单();
    expect([单!.共, 单!.们.length]).toEqual([名单先列 + 1, 名单先列]);
  });

  it("原因按看的人写；不是管理员、财务的调不到；财务管理关着不列、不查导入记录", async () => {
    const b = await 批("full");
    await 确认了("a"); await 行(b.id, "a");
    await prisma.entCommission.create({ data: { projectId: "a", basePrice: 70, basePriceCurrency: "CNY", updatedById: 财务.id } });
    const 调 = (u: 人) => { 登录.人 = u; return 以谁的身份(u.id, () => 导入没固定名单()); };
    const 原因 = async (u: 人) => { const r = await 调(u); return r.ok ? r.单?.们[0].原因 : r.error; };
    expect(await 原因(管)).toContain("再到项目页撤销确认，由财务重新确认");
    expect(await 原因(财务)).toContain("没问题请系统管理员撤销确认，再由你重新确认");
    expect(await 调(销售)).toMatchObject({ ok: false });
    await 写能力开关("finance-mgmt", false); invalidateSettingsCache();
    const 查 = vi.spyOn(prisma.entImportRow, "findMany");
    expect(await 名单()).toBeNull();
    expect(查).not.toHaveBeenCalled();
    查.mockRestore();
    await 写能力开关("finance-mgmt", true); invalidateSettingsCache();
  });

  const 固定于 = async (id: string) => (await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt ?? null;
  const 导过的 = async (data: Record<string, unknown> = {}) => { const b = await 批("full"); await 确认了("a", data); await 行(b.id, "a"); };
  const 那句 = async (u: 人 = 财务) => (await 名单(u))!.们[0].原因;

  it("提成待判定的不列", async () => {
    await 导过的({ commissionOfflinePendingAt: 北京(2) });
    expect(await 名单()).toBeNull();
  });

  it("没填底价：写明差底价、谁能补，不叫人撤销确认；补上就固定、消失", async () => {
    await 导过的();
    const 句 = await 那句();
    expect(句).toContain("补上底价那一刻会自动固定提成");
    expect(句).toContain("由项目负责人本人填，没填时财务可以在「结算」里补");
    expect(句).not.toContain("撤销");
    expect(await 以谁的身份(财务.id, () => 存项目底价(财务, "a", 70))).toMatchObject({ ok: true });
    expect(await 固定于("a")).not.toBeNull();
    expect(await 名单()).toBeNull();
  });

  it("没配结算金额比例：写明差比例、谁能配；配好就固定、消失", async () => {
    expect(await 以谁的身份(管.id, () => 改按人提成比例(管, { [销售.id]: { 口径: "结算金额" } }))).toMatchObject({ ok: true });
    await 导过的();
    const 句 = await 那句();
    expect(句).toContain("结算金额比例还没配");
    expect(句).toContain("总管理或财务");
    expect(句).not.toContain("撤销");
    expect(await 以谁的身份(管.id, () => 改按人提成比例(管, { [销售.id]: { 结算金额比例: 5 } }))).toMatchObject({ ok: true });
    expect(await 固定于("a")).not.toBeNull();
    expect(await 名单()).toBeNull();
  });

  it("照现在的数就能固定：撤销确认、重新确认后固定、消失", async () => {
    await 导过的({ settleConfirmedAt: 北京(3) });
    await prisma.entCommission.create({ data: { projectId: "a", basePrice: 70, basePriceCurrency: "CNY", updatedById: 财务.id } });
    expect(await 那句()).toContain("请系统管理员撤销确认，再由你重新确认");
    expect(await 以谁的身份(管.id, () => 撤销确认结算(管, "a", "核对", 北京(3).getTime()))).toMatchObject({ ok: true });
    expect(await 以谁的身份(财务.id, () => 确认结算(财务, "a", { 结算金额: 100, 币种: "CNY", 底价: 70, 底价币种: "CNY" }))).toMatchObject({ ok: true });
    expect(await 固定于("a")).not.toBeNull();
    expect(await 名单()).toBeNull();
  });

  const 选公式 = async (行们: unknown[]) => {
    for (const [key, v] of [["entCommissionRatesByUser", { [销售.id]: { 口径: "公式" } }], ["entCommissionFormulaByUser", { [销售.id]: { 版本: 1, 行: 行们, 下限: null, 上限: null } }]] as const) await setSetting(key, v);
    invalidateSettingsCache();
  };

  it("公式算不出：写明缺什么、补齐会自动固定，不叫人撤销确认", async () => {
    await 选公式([{ 比例: 2, 项们: [{ 项: "合同金额", 号: "+" }] }]);
    await 导过的({ contractAmount: null });
    const 句 = await 那句();
    expect(句).toContain("合同金额");
    expect(句).toContain(公式补上就固定话);
    expect(句).not.toContain("撤销");
  });

  it("缺结算币种汇率：叫人到项目页录（名单这里没有录的地方）；真录上就固定、从名单消失", async () => {
    await 写能力开关(回款汇率键, true); invalidateSettingsCache();
    await 导过的({ settleCurrency: "USD" });
    await prisma.entCommission.create({ data: { projectId: "a", basePrice: 70, basePriceCurrency: "USD", updatedById: 财务.id } });
    const 句 = await 那句();
    expect(句).toContain("请到项目页录汇率");
    expect(句).not.toContain("在这里");
    expect(await 以谁的身份(财务.id, () => 录赢单汇率(财务, "a", "USD", 7, undefined, { 原因: "编造原因" }))).toMatchObject({ ok: true });
    expect(await 固定于("a")).not.toBeNull();
    expect(await 名单()).toBeNull();
    await 写能力开关(回款汇率键, undefined);
  });

  it("底价币种对不上：写明重填、本人填的由本人改", async () => {
    await 导过的();
    await prisma.entCommission.create({ data: { projectId: "a", basePrice: 70, basePriceCurrency: "USD", updatedById: 销售.id } });
    const 句 = await 那句();
    expect(句).toContain(没固定原因.币种对不上);
    expect(句).toContain("负责人本人填的由本人改");
    expect(句).not.toContain("撤销");
  });

  it("看不全费用的人：句子里不点他看不到的费用", async () => {
    const 密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: '["director"]', viewRoles: '["director"]' } })).id;
    await 选公式([{ 比例: 10, 项们: [{ 项: "结算金额", 号: "+" }, { 项: `费用:${密费}`, 号: "-" }] }]);
    await 导过的();
    await prisma.entProjectFeeValue.create({ data: { fieldId: 密费, projectId: "a", amount: 10, currency: "USD" } });
    expect(await 那句(管)).toContain("编造密费");
    expect(await 那句(财务)).not.toMatch(/编造密费|USD/);
  });
});
