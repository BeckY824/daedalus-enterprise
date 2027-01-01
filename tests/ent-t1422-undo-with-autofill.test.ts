/**
 * T-1422：撤掉沟通时，按它自动填进画像的几项一起退回。走 粘贴直写后续 自动填，再走 undoProposal 撤沟通。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { businessDayjs } from "@/lib/business-clock";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { BusinessConfig } from "@/lib/business-config";
import { 改项目画像 } from "@/lib/project/profile";

const mocks = vi.hoisted(() => ({ 回: null as unknown, 当前人: { id: "", role: "SALES" } as { id: string; role: string }, 推到: [] as string[], 模型中: null as null | (() => Promise<void>) }));
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/biz-core/view-as", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 视图中跳过: async () => false }));
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async () => { await mocks.模型中?.(); return mocks.回; } }));
vi.mock("@/lib/biz-core/required", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 节点推进生效: () => true }));
vi.mock("@/lib/project/db", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 按必填推进详: async () => ({ 到: mocks.推到 }) }));
vi.mock("@/actions/project-profile-actions", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  改项目画像Action: async (id: string, patch: never) => 改项目画像(mocks.当前人, id, patch),
}));
vi.mock("@/actions/customer-detail-actions", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  deleteFollowUp: async (id: string) => { await prisma.followUp.update({ where: { id }, data: { deletedAt: businessDayjs().toDate() } }); return { ok: true }; },
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人.id, name: "测试人", role: mocks.当前人.role }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 粘贴直写后续 } = await import("@/lib/agent/paste-autofill");
const { 撤回画像卡, 画像项名 } = await import("@/lib/agent/apply-project");
const { undoProposal } = await import("@/actions/ai-apply");
const { 退这条自动填的 } = await import("@/lib/agent/undo-followup-autofill");

const B = DEFAULT_BUSINESS as BusinessConfig;
let 乙: { id: string; role: string; name: string }; let 丙: { id: string; role: string; name: string };
let 客户id: string; let 项目id: string; let 沟通id: string;
const 人 = async (email: string) => ({ id: (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id, role: "SALES", name: email });
const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { budgetLevel: true, priceSense: true } });
const 填 = () => 粘贴直写后续(乙, { 跟进id: 沟通id, 业务: B });
const 撤沟通 = () => undoProposal({ kind: "add_followup", customerId: 客户id, id: 沟通id });
const 撤了几次 = () => prisma.auditLog.count({ where: { action: "ai_undo", entityId: "project_profile" } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  开关.set("home-paste-direct-write", true);
  mocks.推到 = []; mocks.模型中 = null;
  乙 = await 人("ua-yi"); 丙 = await 人("ua-bing");
  await prisma.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  客户id = (await prisma.customer.create({ data: { name: "QA-客户", phone: "13800002029", salesOwnerId: 乙.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
  const f = await prisma.followUp.create({ data: { customerId: 客户id, ownerId: 乙.id, type: "PHONE", title: "", content: "客户说预算充足，老板和采购一起定，价格也能接受" } });
  沟通id = f.id;
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
  // 撤销只认 AI 卡建的那条
  await prisma.auditLog.create({ data: { userId: 乙.id, userName: "乙", action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: "记沟通", detail: JSON.stringify({ 跟进: f.id }) } });
  mocks.当前人 = 乙;
  mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算充足" }, { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" }] };
});
afterEach(() => vi.unstubAllEnvs());

describe("撤沟通连带退自动填入", () => {
  it("没人改过：几项回到空，回执点名", async () => {
    expect((await 填()).画像项?.length).toBe(2);
    const r = await 撤沟通();
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.另说).toMatch(/^一起退回了自动填的：.+、.+$/);
    expect(r.ok && r.连退).toEqual([{ 号: expect.stringMatching(/^[0-9a-f-]{36}$/), projectId: 项目id, 全退: true, 退了: ["budgetLevel", "priceSense"], 没退: [] }]); // 页面上那张回执照着变（T-1884）
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
  });
  it("一项后来被改过：改过的留着，各说各的；全改过只说没动", async () => {
    await 填();
    await 改项目画像(乙, 项目id, { priceSense: "闻价止步" });
    const r = await 撤沟通();
    expect(r.ok && r.另说).toMatch(/一起退回了自动填的：[^；]+；.+后来改过，没动/);
    expect(r.ok && r.连退).toMatchObject([{ 全退: false, 退了: ["budgetLevel"], 没退: [{ 键: "priceSense" }] }]);
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: "闻价止步" });
  });
  it("全改过：只说没动", async () => {
    await 填();
    await 改项目画像(乙, 项目id, { budgetLevel: null, priceSense: "闻价止步" });
    await prisma.project.update({ where: { id: 项目id }, data: { budgetLevel: "预算不足" } });
    const r = await 撤沟通();
    expect(r.ok && r.另说).toMatch(/^.+、.+后来改过，没动$/);
    expect(r.ok && r.连退).toMatchObject([{ 全退: false, 退了: [], 没退: [{ 键: "budgetLevel" }, { 键: "priceSense" }] }]);
  });
  // 手改走页面那条会留一条「改了哪几项」的操作日志，这里照样写
  const 手改 = async (谁: typeof 乙, patch: Parameters<typeof 改项目画像>[2]) => {
    const r = await 改项目画像(谁, 项目id, patch);
    if (!r.ok) throw new Error(r.error);
    await prisma.auditLog.create({ data: { action: "update", entity: "Project", entityId: 项目id, userId: 谁.id, userName: 谁.name, summary: `编辑项目「x：改了y」：改了${r.变了.map(画像项名).join("、")}` } });
  };
  it("现值虽然一样、但后来有人动过：不是它填的，不退", async () => {
    await 填();
    await 手改(乙, { budgetLevel: "预算不足" });
    await 手改(乙, { budgetLevel: "预算充足" });
    const r = await 撤沟通();
    expect(r.ok && r.另说).toMatch(/^一起退回了自动填的：[^、；]+；[^、；]+后来改过，没动$/);
    expect(await 读()).toEqual({ budgetLevel: "预算充足", priceSense: null });
  });
  it("清空后自己又填成同一个值：留着", async () => {
    await 填();
    await 手改(乙, { budgetLevel: null, priceSense: null });
    await 手改(乙, { budgetLevel: "预算充足" });
    const r = await 撤沟通();
    expect(r.ok && r.另说).toMatch(/^[^、；]+后来改过，没动$/);
    expect(await 读()).toEqual({ budgetLevel: "预算充足", priceSense: null });
  });
  it("已经单独撤过：不重复退、回执不提", async () => {
    const 补 = await 填();
    expect((await 撤回画像卡(乙, 补.撤销!)).ok).toBe(true);
    const r = await 撤沟通();
    expect(r).toEqual({ ok: true });
    expect(await 撤了几次()).toBe(1);
  });
  // T-0662 口径变了：自动填不再代推；升级前带过推进的记录（可撤 false）还在库里，撤沟通时照旧不退
  it("以前推进过节点的旧记录：不退，说一句", async () => {
    await 填();
    const 行 = await prisma.auditLog.findFirstOrThrow({ where: { detail: { contains: '"可撤":true' } } });
    await prisma.auditLog.update({ where: { id: 行.id }, data: { detail: 行.detail!.replace('"可撤":true', '"可撤":false') } });
    const r = await 撤沟通();
    expect(r.ok && r.另说).toBe("项目节点已推进，自动填的没退，要改去项目画像里改");
    expect((await 读()).budgetLevel).toBe("预算充足");
  });
  it("模型还没返回就撤了：照旧不填", async () => {
    mocks.模型中 = async () => { await prisma.followUp.update({ where: { id: 沟通id }, data: { deletedAt: businessDayjs().toDate() } }); };
    await 填();
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
  });
  it("两边同时退：只退一次", async () => {
    await 填();
    await Promise.all([退这条自动填的(乙, 沟通id), 退这条自动填的(乙, 沟通id)]);
    expect(await 撤了几次()).toBe(1);
    expect(await 读()).toEqual({ budgetLevel: null, priceSense: null });
  });
  it("不是当时填的人：不越权，照实说", async () => {
    await 填();
    expect(await 退这条自动填的(丙, 沟通id)).toContain("只有确认写入的那位本人能撤销");
    expect((await 读()).budgetLevel).toBe("预算充足");
  });
  it("没有自动填：没有多的话", async () => {
    expect(await 撤沟通()).toEqual({ ok: true });
  });
});
