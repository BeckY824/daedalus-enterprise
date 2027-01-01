/** T-1670：补画像时顺带推的那一步，整张撤回时节点一起退。 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { DEFAULT_BUSINESS, type BusinessConfig } from "@/lib/business-config";
import { 改项目画像 } from "@/lib/project/profile";
import { 改节点 } from "@/lib/project/db";

const mocks = vi.hoisted(() => ({ 当前人: { id: "", role: "SALES" }, 写画像拒: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ ...mocks.当前人, name: "测试人" }) }));
vi.mock("@/actions/project-profile-actions", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  改项目画像Action: async (id: string, patch: never) => (mocks.写画像拒 ? { ok: false, error: mocks.写画像拒 } : (await vi.importActual<typeof import("@/actions/project-profile-actions")>("@/actions/project-profile-actions")).改项目画像Action(id, patch)),
}));

const { 做项目卡, 撤回画像卡 } = await import("@/lib/agent/apply-project");
const { 退这条自动填的 } = await import("@/lib/project-core/undo-followup-autofill");

vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(1_700_020_000_000));
const 约 = new Date(1_700_120_000_000);

let 乙: { id: string; role: string; name: string }; let 丙: typeof 乙;
let 客户id: string; let 项目id: string;
const 人 = async (email: string) => ({ id: (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id, role: "SALES", name: email });
const 现 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 历史数 = () => prisma.projectNodeLog.count({ where: { projectId: 项目id } });
const 建 = async (node: string, 必填: Record<string, string[]>) => {
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填 } });
  项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node, nextStepText: "约方案会", nextStepAt: 约 } })).id;
};
const 确认 = async () => {
  const 条 = (键: string, 值: string) => ({ 键, 名: 键, 多选: false, 值: [值], 现值: [], 覆盖: false, 勾: true, 来源: "x", 选项: [] });
  const r = await 做项目卡({ id: "t", kind: "project_profile", customerId: 客户id, customerName: "客", reason: "人说的", targetId: 项目id, targetName: "QA项目", 条们: [条("budgetLevel", "预算充足"), 条("priceSense", "价格认可")] } as never, 乙, DEFAULT_BUSINESS as BusinessConfig);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const 撤 = (号: string, 项们?: string[], 谁 = 乙) => 撤回画像卡(谁, { projectId: 项目id, 号 }, 项们);
const 号of = (r: Awaited<ReturnType<typeof 确认>>) => (r as unknown as { 撤销: { 号: string } }).撤销.号;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.写画像拒 = "";
  乙 = await 人("t1670-yi"); 丙 = await 人("t1670-bing");
  await prisma.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  客户id = (await prisma.customer.create({ data: { name: "QA-客户", phone: "13800002029", salesOwnerId: 乙.id } })).id;
  mocks.当前人 = 乙;
});
afterEach(() => vi.unstubAllEnvs());

describe("顺带推进的那一步跟着撤回", () => {
  const 起 = () => 建("痛点挖掘", { 痛点挖掘: ["预算能力"], 方案敲定: ["决策链路"] });

  it("同阶段推了一格：节点、下一步、画像回原样，历史多一条，回执写明退到哪；再点说已撤过", async () => {
    await 起();
    const r = await 确认();
    expect(r).toMatchObject({ ok: true, 推进: expect.stringContaining("撤回会退到「痛点挖掘」") });
    expect((await 现()).node).toBe("方案敲定");
    const 前数 = await 历史数();
    expect(await 撤(号of(r))).toMatchObject({ ok: true, 全退: true });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", nextStepText: "约方案会", nextStepAt: 约, budgetLevel: null, priceSense: null });
    expect(await 历史数()).toBe(前数 + 1);
    expect(await 撤(号of(r))).toMatchObject({ ok: false, error: "已经撤过了" });
  });

  it("推了以后又有人动过节点：整次不动，给改节点那句原话", async () => {
    await 起();
    const r = await 确认();
    expect(await 改节点(乙, 项目id, { phase: "商机", node: "痛点挖掘" })).toMatchObject({ ok: true });
    expect(await 撤(号of(r))).toMatchObject({ ok: false, error: expect.stringContaining("项目进程已经被改过") });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", budgetLevel: "预算充足", priceSense: "价格认可" });
  });

  it("推了以后手退回去、又手推到同一格：整次不动，人推的那步不退", async () => {
    await 起();
    const r = await 确认();
    expect(await 改节点(乙, 项目id, { phase: "商机", node: "痛点挖掘" })).toMatchObject({ ok: true });
    expect(await 改节点(乙, 项目id, { phase: "商机", node: "方案敲定" })).toMatchObject({ ok: true });
    const 前数 = await 历史数();
    expect(await 撤(号of(r))).toMatchObject({ ok: false, error: expect.stringContaining("项目进程已经被改过") });
    expect(await 现()).toMatchObject({ node: "方案敲定", budgetLevel: "预算充足", priceSense: "价格认可" });
    expect(await 历史数()).toBe(前数);
  });

  it("推之后在同一节点点了保存备注：照旧能撤", async () => {
    await 起();
    const r = await 确认();
    expect(await 改节点(乙, 项目id, { phase: "商机", node: "方案敲定" }, { 备注: "补一句" })).toMatchObject({ ok: true });
    expect(await 撤(号of(r))).toMatchObject({ ok: true });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", budgetLevel: null });
  });

  it("推之后新写了下一步：节点退回，新下一步留着", async () => {
    await 起();
    const r = await 确认();
    await prisma.project.update({ where: { id: 项目id }, data: { nextStepText: "新的安排" } });
    expect(await 撤(号of(r))).toMatchObject({ ok: true });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", nextStepText: "新的安排" });
  });

  it("只退一项：值退回，节点不动", async () => {
    await 起();
    const r = await 确认();
    expect(await 撤(号of(r), ["budgetLevel"])).toMatchObject({ ok: true });
    expect(await 现()).toMatchObject({ node: "方案敲定", budgetLevel: null, priceSense: "价格认可" });
  });

  it("不是本人、项目转走：照旧拒，节点不动", async () => {
    await 起();
    const r = await 确认();
    expect(await 撤(号of(r), undefined, 丙)).toMatchObject({ ok: false, error: "只有确认写入的那位本人能撤销" });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
    expect(await 撤(号of(r))).toMatchObject({ ok: false });
    expect(await 现()).toMatchObject({ node: "方案敲定", budgetLevel: "预算充足" });
  });

  it("节点退成了、画像没退成：两样都说", async () => {
    await 起();
    const r = await 确认();
    mocks.写画像拒 = "现在写不了";
    expect(await 撤(号of(r))).toMatchObject({ ok: false, error: "节点已退回「痛点挖掘」，画像没退成：现在写不了" });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", budgetLevel: "预算充足" });
    // 再点一次：节点已经退过，只补退画像
    mocks.写画像拒 = "";
    const 前数 = await 历史数();
    expect(await 撤(号of(r))).toMatchObject({ ok: true, 全退: true });
    expect(await 现()).toMatchObject({ node: "痛点挖掘", budgetLevel: null, priceSense: null });
    expect(await 历史数()).toBe(前数);
  });

  it("节点退了、画像没退成，之后又手推上去：再点整次不动，不说成撤了", async () => {
    await 起();
    const r = await 确认();
    mocks.写画像拒 = "现在写不了";
    expect(await 撤(号of(r))).toMatchObject({ ok: false });
    mocks.写画像拒 = "";
    expect(await 改节点(乙, 项目id, { phase: "商机", node: "方案敲定" })).toMatchObject({ ok: true });
    expect(await 撤(号of(r))).toMatchObject({ ok: false, error: expect.stringContaining("项目进程已经被改过") });
    expect(await 现()).toMatchObject({ node: "方案敲定", budgetLevel: "预算充足", priceSense: "价格认可" });
  });

  it("推到签订合同：照旧不给撤", async () => {
    await 建("合同审批", { 合同审批: ["预算能力"] });
    const r = await 确认();
    expect((await 现()).node).toBe("签订合同");
    expect(r).not.toHaveProperty("撤销");
    expect((r as { 推进?: string }).推进).not.toContain("撤回会退到");
  });

  it("没有顺带推进：照旧给撤，节点和历史不动", async () => {
    await 建("痛点挖掘", { 痛点挖掘: ["决策链路"] });
    const r = await 确认();
    const 前数 = await 历史数();
    expect(await 撤(号of(r))).toMatchObject({ ok: true });
    expect((await 现()).node).toBe("痛点挖掘");
    expect(await 历史数()).toBe(前数);
  });

  it("撤沟通连带退：顺带推进过的那次跳过，节点和画像都不动", async () => {
    await 起();
    const r = await 确认();
    const 留 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } });
    // 留痕里补上「按哪条沟通填的」
    await prisma.auditLog.update({ where: { id: 留.id }, data: { detail: JSON.stringify({ ...JSON.parse(留.detail ?? "{}"), 沟通: "f-1670" }) } });
    expect(await 退这条自动填的(乙, "f-1670")).toContain("自动填的没退");
    expect(await 现()).toMatchObject({ node: "方案敲定", budgetLevel: "预算充足" });
  });
});
