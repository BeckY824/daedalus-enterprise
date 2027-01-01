/** T-0662 甲：放权两档（每步都问 / 常规自动）。数据全是编的。 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { resetDb } from "./reset";

const mocks = vi.hoisted(() => ({ 回: null as unknown, 模型次数: 0, 视图中: false, 当前人: { id: "", name: "", role: "SALES" } }));
vi.mock("@/lib/enterprise/view-as", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  视图中跳过: async () => mocks.视图中,
  视图拒绝响应: async () => null,
}));
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读能力开关: (k: string) => (k === "home-paste-direct-write" ? true : undefined) }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async () => { mocks.模型次数++; return mocks.回; } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.当前人, requireUser: async () => mocks.当前人 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 改放权档Action } = await import("@/app/(app)/projects/ai-level-actions");
const { 改项目画像Action } = await import("@/app/(app)/projects/actions");
const { 沟通后补画像 } = await import("@/lib/project/follow-autofill");
const { 粘贴直写后续 } = await import("@/lib/agent/paste-autofill");
const { getBusiness } = await import("@/lib/business");
const { applyProposal } = await import("@/app/(app)/dashboard/apply");
const { 直写要先问 } = await import("@/lib/project/follow-needs-project");

const 现在 = 1_700_020_000_000;
const 问 = "要填的都齐了，要不要往下推？";
type 人 = { id: string; name: string; role: string };
let 甲: 人, 乙: 人, 项目 = "", 客户 = "", 沟通 = "";

const 建人 = async (name: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return { id: u.id, name, role: "SALES" };
};
const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目 }, select: { budgetLevel: true, priceSense: true, node: true, aiLevel: true } });
const 自动填 = async () => 沟通后补画像(甲, await getBusiness(), 项目, 沟通, 现在);
const 预算 = { 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" };
const 价格 = { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["预算能力", "价格感知"] } } });
  invalidateSettingsCache();
  Object.assign(mocks, { 回: { 建议: [预算, 价格] }, 模型次数: 0, 视图中: false });
  甲 = await 建人("销售甲");
  乙 = await 建人("销售乙");
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "13800000001", salesOwnerId: 甲.id } })).id;
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育" } })).id;
  沟通 = (await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "预算批下来了，价格也能接受", customerId: 客户, ownerId: 甲.id } })).id;
  await prisma.followUpProject.create({ data: { followUpId: 沟通, projectId: 项目, node: "潜客培育" } });
  mocks.当前人 = 甲;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("放权两档", () => {
  it("老项目没选过：按常规自动，字段写了、不推进，填齐出那一句", async () => {
    const r = await 自动填();
    expect(r.已填?.问).toBe(问);
    expect(r.已填?.推进).toBeUndefined();
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可", node: "潜客培育" });
  });
  it("没填齐不出那一句", async () => {
    mocks.回 = { 建议: [预算] };
    const r = await 自动填();
    expect(r.已填?.画像项).toHaveLength(1);
    expect(r.已填?.问).toBeUndefined();
  });
  it("每步都问：不自动写，出建议卡", async () => {
    expect(await 改放权档Action(项目, "每步都问")).toMatchObject({ ok: true });
    const r = await 自动填();
    expect(r.已填).toBeUndefined();
    expect(r.卡?.条们).toHaveLength(2);
    expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null, node: "潜客培育" });
  });
  it("粘贴直写：常规自动写字段不推进、话里带那一句；每步都问不发给模型", async () => {
    const r = await 粘贴直写后续(甲, { 跟进id: 沟通, 业务: await getBusiness() });
    expect(r.话).toContain(问);
    expect(r.推进).toBeUndefined();
    expect((await 读()).node).toBe("潜客培育");
    await prisma.project.update({ where: { id: 项目 }, data: { aiLevel: "每步都问", budgetLevel: null, priceSense: null } });
    mocks.模型次数 = 0;
    expect(await 粘贴直写后续(甲, { 跟进id: 沟通, 业务: await getBusiness() })).toEqual({});
    expect(mocks.模型次数).toBe(0);
  });
  it("销售自己手填齐照旧自动推", async () => {
    const r = await 改项目画像Action(项目, { budgetLevel: "预算充足", priceSense: "价格认可" });
    expect(r.ok).toBe(true);
    expect((await 读()).node).not.toBe("潜客培育");
  });
  it("改档：负责人改得了并留操作日志", async () => {
    expect(await 改放权档Action(项目, "每步都问")).toMatchObject({ ok: true });
    expect((await 读()).aiLevel).toBe("每步都问");
    const 日志 = await prisma.auditLog.findFirst({ where: { entity: "Project", entityId: 项目 } });
    expect(日志?.summary).toContain("放权 → 每步都问");
  });
  it("没权限的人、别的字、切换视图：拒，库里不动", async () => {
    mocks.当前人 = 乙;
    expect((await 改放权档Action(项目, "每步都问")).ok).toBe(false);
    mocks.当前人 = 甲;
    expect((await 改放权档Action(项目, "完全放权")).ok).toBe(false);
    mocks.视图中 = true;
    expect((await 改放权档Action(项目, "每步都问")).ok).toBe(false);
    expect((await 读()).aiLevel).toBeNull();
  });
  it("不是企业版：和现在一样", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect((await 改放权档Action(项目, "每步都问")).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目 }, data: { aiLevel: "每步都问" } });
    const r = await 自动填();
    // 沟通后直接写本来就只在企业版有：不是企业版不写
    expect(r.已填).toBeUndefined();
    expect((await 读()).budgetLevel).toBeNull();
  });
});

describe("直写不绕开档位", () => {
  const 卡 = (): Parameters<typeof applyProposal>[0] => ({ id: "卡1", kind: "add_followup", reason: "聊天里说到的", customerId: 客户, customerName: "编的客户", contactId: 联系人, type: "PHONE", title: "", content: "客户说样品收到了，下周再约时间细聊", occurredAt: 当天 });
  const 当天 = new Date(现在 - 3_600_000).toISOString();
  let 联系人 = "";
  beforeEach(async () => { 联系人 = (await prisma.contact.create({ data: { name: "编的联系人", phone: "13800000001", customerId: 客户, isPrimary: true } })).id; });
  const 只差沟通 = () => prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算充足", priceSense: "价格认可" } });
  const 沟通数 = () => prisma.followUp.count();

  it.each(["粘贴直写", "飞书直写"] as const)("常规自动，%s：沟通写了，节点不动", async (来源) => {
    await 只差沟通();
    mocks.回 = { 建议: [] };
    const r = await applyProposal(卡(), { 来源 });
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 沟通数()).toBe(2);
    expect((await 读()).node).toBe("潜客培育");
    if (来源 === "粘贴直写") expect((r as { message: string }).message).toContain(问);
  });
  it("人点过确认的：照旧推", async () => {
    await 只差沟通();
    expect(await applyProposal(卡())).toMatchObject({ ok: true });
    expect((await 读()).node).not.toBe("潜客培育");
  });
  it("每步都问：直写一条不写；先问得出来；人点确认照样写", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { aiLevel: "每步都问" } });
    expect(await 直写要先问(甲, 客户)).toBe(true);
    for (const 来源 of ["粘贴直写", "飞书直写"] as const) {
      const r = await applyProposal(卡(), { 来源 });
      expect(r.ok).toBe(false);
      expect((r as { error: string }).error).toContain("每步都问");
    }
    expect(await 沟通数()).toBe(1);
    expect(await applyProposal(卡())).toMatchObject({ ok: true });
    expect(await 沟通数()).toBe(2);
  });
  it("停在阶段最后一格：不推，问一句指到「完成节点」", async () => {
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 线索推进: ["预算能力", "价格感知"] } } });
    invalidateSettingsCache();
    await prisma.project.update({ where: { id: 项目 }, data: { node: "线索推进", demandStatus: "需求明确" } });
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 甲.id, fromPhase: "线索", fromNode: "线索验证", toPhase: "线索", toNode: "线索推进", at: new Date(现在 - 7_200_000) } });
    const r = await 自动填();
    expect(r.已填?.问, JSON.stringify(r)).toContain("请到项目里点「完成节点」");
    expect((await 读()).node).toBe("线索推进");
  });
  it("不是企业版：不先问", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 直写要先问(甲, 客户)).toBe(false);
  });
});
