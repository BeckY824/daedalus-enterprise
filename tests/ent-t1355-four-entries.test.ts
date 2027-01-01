/**
 * T-1355：另外四个记沟通入口记完也请补画像。服务端用入口自己回的号走一遍补画像接口；前端发信号按源码扫描核。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";

const mocks = vi.hoisted(() => ({ 模型次数: 0, 推进调用: 0, 模型中: null as null | (() => Promise<void>), 当前人: { id: "", name: "", role: "SALES" } }));
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/biz-core/view-as", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 视图中跳过: async () => false, 视图拒绝响应: async () => null }));
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async () => { mocks.模型次数++; await mocks.模型中?.(); return { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" }] }; },
}));
vi.mock("@/lib/biz-core/required", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 节点推进生效: () => true }));
vi.mock("@/lib/project/db", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 按必填推进详: async () => { mocks.推进调用++; return { 到: ["编的下一节点"] }; } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.当前人, requireUser: async () => mocks.当前人 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { POST } = await import("@/app/api/profile-suggest/route");
const { saveFollowUp } = await import("@/app/(app)/customers/[id]/actions");
const { applyProposal, undoProposal } = await import("@/app/(app)/dashboard/apply");
const { 记项目沟通Action } = await import("@/actions/project-followup-actions");
const { 撤回画像卡 } = await import("@/lib/agent/apply-project");

const 现在 = 1_700_000_000_000;
const 内容 = "预算批下来了，下周约现场看方案";
type 人 = { id: string; name: string; role: string };
let 甲: 人, 项目 = "", 客户 = "";

const 建人 = async (name: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return { id: u.id, name, role: "SALES" };
};
const 时刻 = () => dayjs().format("YYYY-MM-DD HH:mm");
const 下次 = () => dayjs().add(7, "day").format("YYYY-MM-DD");
type 号 = { 项目: string; 跟进: string };
const 记客户页 = async (projectId?: string): Promise<号> => {
  const r = await saveFollowUp({ customerId: 客户, type: "PHONE", content: 内容, status: "已完成", occurredAt: 时刻(), ...(projectId ? { projectId } : {}) });
  if (!r.ok) throw new Error(r.error);
  return { 项目: r.挂到 ?? "", 跟进: r.id };
};
const 记卡 = async (input: object): Promise<号> => {
  const r = await applyProposal(input as never);
  if (!r.ok) throw new Error(r.error);
  return r.画像待补 ?? { 项目: "", 跟进: "" };
};
const 卡底 = { id: "k", customerName: "客户甲", reason: "测试", type: "PHONE", content: 内容 };
const 入口们: [string, () => Promise<号>][] = [
  ["速记框 / 完成计划小框（客户页 saveFollowUp）", () => 记客户页(项目)],
  ["首页记沟通卡", () => 记卡({ ...卡底, kind: "add_followup", customerId: 客户, projectId: 项目, title: "", occurredAt: 时刻() })],
  ["项目沟通卡", () => 记卡({ ...卡底, kind: "project_followup", customerId: 客户, targetId: 项目, targetName: "编的项目", 下一步: "约现场", 下一步时间: 下次() })],
  ["回收预警记一条", async () => {
    const r = await 记项目沟通Action(项目, { type: "PHONE", content: 内容, occurredAt: new Date().toISOString(), 阶段: "线索", 下一步: "约现场", 下一步时间: 下次() } as never);
    if (!r.ok) throw new Error((r as { error: string }).error);
    return { 项目, 跟进: (r as { followUpId?: string }).followUpId ?? "" };
  }],
];
/** 同 请画像建议：缺号就不发 */
const 调 = async (n: 号, 仅自动填?: true) => {
  const res = await POST(new Request("http://x/api/profile-suggest", { method: "POST", body: JSON.stringify({ projectId: n.项目, followUpId: n.跟进, 仅自动填 }) }));
  return (await res.json()) as { 卡?: unknown; 已填?: { 画像项: { 键: string }[]; 可撤: boolean; 号?: string } };
};
const 预算 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).budgetLevel;
/** 记沟通本身也会走按必填推进，只数补画像这一下的 */
const 记完 = async (记: () => Promise<号>) => { const n = await 记(); mocks.推进调用 = 0; return n; };
const 带号 = (n: 号) => { expect(n.项目).toBe(项目); expect(n.跟进).toBeTruthy(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  开关.clear();
  Object.assign(mocks, { 模型次数: 0, 推进调用: 0, 模型中: null });
  甲 = await 建人("销售甲");
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 甲.id, contacts: { create: { name: "联系人甲", isPrimary: true } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育" } })).id;
  mocks.当前人 = 甲;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe.each(入口们)("%s", (_, 记) => {
  it("填进空格，回执看得到，能撤", async () => {
    开关.set("home-paste-autoadvance", false);
    const n = await 记完(记);
    带号(n);
    const r = await 调(n);
    expect(await 预算()).toBe("预算充足");
    expect(r.已填?.画像项.map((x) => x.键)).toEqual(["budgetLevel"]);
    expect(r.已填?.可撤).toBe(true);
    expect((await 撤回画像卡(甲, { projectId: 项目, 号: r.已填!.号 })).ok).toBe(true);
    expect(await 预算()).toBeNull();
  });
  // T-0662 口径变了：企业版常规自动只填不代推，推进次数是 0
  it("同一条沟通重试：只填一次、不代推", async () => {
    const n = await 记完(记);
    带号(n);
    await Promise.all([调(n), 调(n)]);
    await 调(n);
    expect(mocks.推进调用).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "ai_apply", summary: { startsWith: "AI 按沟通自动填入" } } })).toBe(1);
  });
  it("开关关着：不填不推", async () => {
    开关.set("home-paste-autofill", false);
    const n = await 记完(记);
    带号(n);
    expect((await 调(n)).已填).toBeUndefined();
    expect([await 预算(), mocks.推进调用]).toEqual([null, 0]);
  });
  it("开关关着：新接的入口不请模型、不出卡；原有入口照旧出建议卡", async () => {
    开关.set("home-paste-autofill", false);
    const n = await 记完(记);
    expect(await 调(n, true)).toEqual({ 卡: null });
    expect(mocks.模型次数).toBe(0);
    expect((await 调(n)).卡).toBeTruthy();
    expect(mocks.模型次数).toBe(1);
  });
  it("记的人不是项目负责人：不动", async () => {
    const n = await 记完(记);
    带号(n);
    mocks.当前人 = await 建人("组员乙");
    expect(await 调(n)).toEqual({ 卡: null });
    expect([await 预算(), mocks.推进调用, mocks.模型次数]).toEqual([null, 0, 0]);
  });
});

const 记可撤卡 = async () => {
  const r = await applyProposal({ ...卡底, kind: "add_followup", customerId: 客户, projectId: 项目, title: "", occurredAt: 时刻() } as never);
  if (!r.ok || !r.撤销 || !r.画像待补) throw new Error("没记上");
  const 撤 = async () => { expect((await undoProposal(r.撤销!)).ok).toBe(true); };
  mocks.推进调用 = 0;
  return { 号: r.画像待补, 撤 };
};

it("模型还没回来就撤销了这条沟通：不填、不推、没有自动填入记录，也不出卡", async () => {
  const { 号, 撤 } = await 记可撤卡();
  mocks.模型中 = 撤;
  expect(await 调(号)).toEqual({ 卡: null });
  expect([await 预算(), mocks.推进调用]).toEqual([null, 0]);
  expect(await prisma.auditLog.count({ where: { action: "ai_apply", summary: { startsWith: "AI 按沟通自动填入" } } })).toBe(0);
});

it("建议卡出来后沟通被撤销：人点确认也不写，回话说清", async () => {
  开关.set("home-paste-autofill", false);
  const { 号, 撤 } = await 记可撤卡();
  const { 卡 } = await 调(号);
  await 撤();
  mocks.推进调用 = 0;
  const r = await applyProposal(卡 as never);
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining("这条沟通已撤销，没有写入") });
  expect([await 预算(), mocks.推进调用]).toEqual([null, 0]);
});

it("沟通没挂项目：不带号、不动", async () => {
  await prisma.project.update({ where: { id: 项目 }, data: { result: "丢单" } });
  const r = await saveFollowUp({ customerId: 客户, type: "PHONE", content: 内容, status: "已完成", occurredAt: 时刻() });
  if (r.ok) expect(r.挂到).toBeUndefined();
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 内容, customerId: 客户, ownerId: 甲.id } });
  expect((await 调({ 项目, 跟进: f.id })).已填).toBeUndefined();
  expect([await 预算(), mocks.推进调用]).toEqual([null, 0]);
});

it("四个入口存好后都发信号", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", "src", f), "utf8");
  expect(读("app/(app)/customers/[id]/useQuickSave.tsx")).toContain('请画像建议(res.挂到 ?? "", res.id, true)');
  expect(读("app/(app)/customers/[id]/CompletePlanModal.tsx")).toContain('请画像建议(r.挂到 ?? "", r.id, true)');
  expect(读("packs/board/ui/overview/BoardTodos.tsx")).toContain("请画像建议(p.id, r.followUpId, true)");
  expect(读("components/ProposalCard.tsx")).toContain("if (r.画像待补) 请画像建议(r.画像待补.项目, r.画像待补.跟进, true)");
});
