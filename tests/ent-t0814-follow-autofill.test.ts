/**
 * T-0814：项目负责人本人记完沟通，空着的画像项直接填上、最多推一格；覆盖项另出卡默认不勾。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const mocks = vi.hoisted(() => ({
  回: null as unknown, 模型次数: 0, 抛: null as Error | null, 推进调用: 0, 视图中: false,
  当前人: { id: "", name: "", role: "SALES" },
}));
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/enterprise/view-as", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  视图中跳过: async () => mocks.视图中,
  视图拒绝响应: async () => (mocks.视图中 ? new Response("{}", { status: 403 }) : null),
}));
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async () => { mocks.模型次数++; if (mocks.抛) throw mocks.抛; return mocks.回; },
}));
vi.mock("@/lib/project/required", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 节点推进生效: () => true }));
vi.mock("@/lib/project/db", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  按必填推进详: async () => { mocks.推进调用++; return { 到: ["编的下一节点"] }; },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.当前人, requireUser: async () => mocks.当前人 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { POST } = await import("@/app/api/profile-suggest/route");
const { 做项目卡 } = await import("@/lib/agent/apply-project");
const { getBusiness } = await import("@/lib/business");

const 现在 = 1_700_000_000_000;
type 人 = { id: string; name: string; role: string };
let 甲: 人, 项目 = "", 客户 = "", 沟通 = "";

const 建人 = async (name: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
};
const 记沟通 = async (ownerId: string, o: { 分钟前?: number; afterSale?: boolean } = {}) => {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "预算批下来了，价格也能接受", customerId: 客户, ownerId, afterSale: o.afterSale ?? false, createdAt: new Date(现在 - (o.分钟前 ?? 1) * 60_000) } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
  return f.id;
};
const 调 = async (followUpId = 沟通) => {
  const res = await POST(new Request("http://x/api/profile-suggest", { method: "POST", body: JSON.stringify({ projectId: 项目, followUpId }) }));
  return (await res.json()) as { 卡?: { followUpId: string; 条们: { 键: string; 勾: boolean; 覆盖: boolean }[] } | null; 已填?: { 画像项: { 键: string }[]; 可撤: boolean; 推进?: string } };
};
const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目 }, select: { budgetLevel: true, priceSense: true, demandStatus: true } });
const 记号 = (action = "ai_profile_auto") => prisma.auditLog.count({ where: { entity: "FollowUp", action } });
const 空的 = { budgetLevel: null, priceSense: null, demandStatus: null };
const 预算 = { 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" };
const 价格 = { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  Object.assign(mocks, { 回: { 建议: [预算, 价格] }, 模型次数: 0, 抛: null, 推进调用: 0, 视图中: false });
  甲 = await 建人("销售甲", "sales");
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲.id } })).id;
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育" } })).id;
  沟通 = await 记沟通(甲.id);
  mocks.当前人 = 甲;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("直接填空项", () => {
  // T-0662 口径变了：企业版常规自动只写字段、不代推（齐了只问一句），所以照常可撤
  it("负责人本人刚记的沟通：空项写上、不代推、留自动记号", async () => {
    const r = await 调();
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
    expect(r.卡).toBeNull();
    expect(r.已填?.画像项.map((x) => x.键)).toEqual(["budgetLevel", "priceSense"]);
    expect(r.已填?.可撤).toBe(true);
    expect([mocks.推进调用, await 记号()]).toEqual([0, 1]);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(日志.summary.startsWith("AI 按沟通自动填入")).toBe(true);
  });
  it("写入前确认开着也照填；自动推进关着只填不推", async () => {
    开关.set("home-paste-confirm-first", true);
    开关.set("home-paste-autoadvance", false);
    const r = await 调();
    expect((await 读()).budgetLevel).toBe("预算充足");
    expect([mocks.推进调用, r.已填?.可撤]).toEqual([0, true]);
  });
  it("已有值不动：另出卡、默认不勾", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算匹配" } });
    mocks.回 = { 建议: [{ ...预算, 覆盖: true }, 价格] };
    const r = await 调();
    expect(await 读()).toMatchObject({ budgetLevel: "预算匹配", priceSense: "价格认可" });
    expect(r.卡?.条们.map((c) => [c.键, c.勾])).toEqual([["budgetLevel", false]]);
  });
  it("字典外的值、没有原话、没说是覆盖的已有值：都不写", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算匹配" } });
    mocks.回 = { 建议: [预算, { 键: "priceSense", 值: "字典外", 来源: "x" }, { 键: "demandStatus", 值: "需求明确" }] };
    const r = await 调();
    expect(await 读()).toEqual({ ...空的, budgetLevel: "预算匹配" });
    expect([r.卡, r.已填, await 记号()]).toEqual([null, undefined, 0]);
  });
});

describe("原话要在沟通里找得到才直接写", () => {
  const 只价格 = async (来源: string) => { mocks.回 = { 建议: [{ ...价格, 来源 }] }; return 调(); };
  it.each([["原话对得上", "价格也能接受"], ["只差标点和空白", "预算批下来了。价格 也能接受！"]])("%s：直接写", async (_, 来源) => {
  // T-0662 口径变了：直接写之后不代推
    const r = await 只价格(来源);
    expect((await 读()).priceSense).toBe("价格认可");
    expect([r.卡, r.已填?.画像项.length, mocks.推进调用]).toEqual([null, 1, 0]);
  });
  it("对不上：不写不推，留在建议卡让人确认", async () => {
    const r = await 只价格("客户觉得很便宜");
    expect(await 读()).toEqual(空的);
    expect([r.已填, mocks.推进调用, await 记号()]).toEqual([undefined, 0, 0]);
    expect(r.卡?.条们.map((c) => [c.键, c.勾])).toEqual([["priceSense", true]]);
  });
});

describe("一条沟通只写一次、最多推一格", () => {
  // T-0662 口径变了：并发也只写一次，企业版不代推
  it("同一沟通并发两次：只写一次、不代推", async () => {
    const 两 = await Promise.all([调(), 调()]);
    expect([mocks.推进调用, await 记号()]).toEqual([0, 1]);
    expect(两.filter((r) => r.已填)).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(1);
  });
  it("写完重发（模型这次说了别的项）：不调模型、不写", async () => {
    await 调();
    mocks.回 = { 建议: [{ 键: "demandStatus", 值: "需求明确", 来源: "x" }] };
    await 调();
    // T-0662：不代推，所以推进次数是 0
    expect([mocks.模型次数, (await 读()).demandStatus, mocks.推进调用]).toEqual([1, null, 0]);
  });
  it("记号写失败：整笔回滚，沟通照旧、给回建议卡", async () => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t0814_boom BEFORE INSERT ON AuditLog WHEN NEW.action = 'ai_profile_auto' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try {
      const r = await 调();
      expect(await 读()).toEqual(空的);
      expect(r.已填).toBeUndefined();
      expect(r.卡?.条们).toHaveLength(2);
      expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER t0814_boom");
    }
  });
  const 确认 = async (条们: object[]) => 做项目卡({ id: "t", kind: "project_profile", customerId: 客户, customerName: "编的客户", reason: "按你刚记的这条沟通补画像", targetId: 项目, targetName: "编的项目", projectId: 项目, followUpId: 沟通, 条们 } as never, 甲, await getBusiness());
  const 条 = (o: object) => ({ 键: "budgetLevel", 名: "预算能力", 多选: false, 值: ["预算充足"], 现值: [], 覆盖: false, 勾: true, 来源: "x", 选项: [], ...o });
  it("两次并发确认：只写一次只推一格", async () => {
    const 两 = await Promise.all([确认([条({})]), 确认([条({})])]);
    expect(两.filter((r) => r.ok)).toHaveLength(1);
    expect([mocks.推进调用, await 记号("ai_profile_confirm")]).toEqual([1, 1]);
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(1);
  });
  it("两个并发确认勾的不是同一项：都写，只推一格", async () => {
    const 两 = await Promise.all([确认([条({})]), 确认([条({ 键: "priceSense", 名: "价格感知", 值: ["价格认可"] })])]);
    expect(两.map((r) => r.ok)).toEqual([true, true]);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
    expect(mocks.推进调用).toBe(1);
  });
  it("自动推过之后确认覆盖项：能写、不再推", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算匹配" } });
    mocks.回 = { 建议: [{ ...预算, 覆盖: true }, 价格] };
    await 调();
    const r = await 确认([条({ 现值: ["预算匹配"], 覆盖: true })]);
    expect(r.ok).toBe(true);
    expect((await 读()).budgetLevel).toBe("预算充足");
    expect(mocks.推进调用).toBe(1);
  });
});

describe("不该写的直接调接口，库不变", () => {
  const 不变 = async (followUpId = 沟通) => {
    const r = await 调(followUpId);
    expect(r.已填).toBeUndefined();
    expect(await 读()).toEqual(空的);
    expect([mocks.推进调用, await 记号()]).toEqual([0, 0]);
    return r;
  };
  it.each([["组员", "sales", "SALES"], ["销售管理", "sales_manager", "SALES"], ["总管理", "general_manager", "SALES"], ["系统管理员", "sys_admin", "ADMIN"]])("%s 在别人项目上记", async (名, biz, role) => {
    const 别人 = await 建人(名, biz, role);
    const f = await 记沟通(别人.id);
    mocks.当前人 = 别人;
    await 不变(f);
    // 拿负责人的沟通号来调也一样
    await 不变(沟通);
  });
  it("负责人拿别人记的沟通号", async () => {
    const 别人 = await 建人("组员乙", "sales");
    await 不变(await 记沟通(别人.id));
  });
  it("超过 10 分钟的旧沟通：只出建议卡", async () => {
    expect((await 不变(await 记沟通(甲.id, { 分钟前: 11 }))).卡?.条们).toHaveLength(2);
  });
  it("售后回访", async () => { await 不变(await 记沟通(甲.id, { afterSale: true })); });
  it("项目在公海", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(现在) } });
    await 不变();
  });
  it("切换视图中", async () => { mocks.视图中 = true; await 不变(); });
  it("开关关着：保留建议卡", async () => {
    开关.set("home-paste-autofill", false);
    expect((await 不变()).卡?.条们.map((c) => c.勾)).toEqual([true, true]);
  });
  it("模型超时 / 报错：不弹错", async () => {
    mocks.抛 = Object.assign(new Error("超时"), { name: "TimeoutError" });
    expect((await 不变()).卡).toBeNull();
  });
});
