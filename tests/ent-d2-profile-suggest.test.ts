/**
 * D2 沟通保存后「补画像」建议卡（M-Agent-01，11-29）：AI 只给建议，人勾了确认才写，写入只走 改项目画像
 *
 * 钉的是：
 *   - 整理建议：只补空（现值为空默认勾）；覆盖只在模型明说覆盖且有来源句时留、默认不勾；没来源句不留；字典外的值不留；和现值一样的不留
 *   - 画像落笔（确认时按库里此刻重算）：补空的项已被别人填上不写；覆盖的项已被改过不写；字典外值不写；没勾不写
 *   - 取画像建议（真库，模型打桩）：非负责人不出；模型抛错静默回 null、不抛；同一条沟通忽略后不再出
 *   - 确认落库（做项目卡 → 改项目画像）：只写勾上的；非负责人确认被拒、库里不动
 */
import { 读全局样式 } from "./css-read";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { businessValueOf } from "@/lib/business-clock";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import type { BusinessConfig } from "@/lib/business-config";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 读产品需求 } from "@/lib/project/profile-rules";
import { 改项目画像 } from "@/lib/project/profile";
import { 推进下一步, 拿回项目话, 拿回话, 改过下一步, 项目管不了话, 待裁定半句 } from "@/lib/project-core/profile-undo-hint";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 整理建议, 画像落笔, 取画像建议, 忽略动作 } from "@/lib/project/profile-suggest";
import { 项目卡缺, buildProjectProposal, 不可撤销 } from "@/lib/agent/project-proposals";
import { 写能力开关 } from "@/lib/capability-store";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 进公海后负责人 } from "@/lib/biz-core/pool-owner";
import { invalidateSettingsCache } from "@/lib/settings";

const mocks = vi.hoisted(() => ({ 回: null as unknown, 抛: false, 当前人: { id: "", role: "SALES" } as { id: string; role: string }, 推到: [] as string[], 选项们: [] as unknown[] }));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async (...a: unknown[]) => { mocks.选项们.push(a[1]); if (mocks.抛) throw new Error("模型挂了"); return mocks.回; },
}));
vi.mock("@/actions/project-profile-actions", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  改项目画像Action: async (id: string, patch: never) => {
    const r = await 改项目画像(mocks.当前人, id, patch);
    return r.ok && mocks.推到.length ? { ...r, 自动推到: mocks.推到 } : r;
  },
}));
vi.mock("@/lib/enterprise/blocker-finish", () => ({ 完成卡点并收尾: async () => ({ ok: false }) }));
vi.mock("@/packs/finance/ui/projects/payment-actions", () => ({ 记回款: async () => ({ ok: false }), 删回款: async () => ({ ok: false }), 手填回款汇率: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/[id]/actions", () => ({ saveContact: async () => ({ ok: false }) }));
vi.mock("@/app/(app)/customers/actions", () => ({ deleteCustomers: async () => ({ ok: false }) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人.id, name: "测试人", role: mocks.当前人.role }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 做项目卡, 撤回画像卡 } = await import("@/lib/agent/apply-project");
const { 忽略画像建议Action, 取恢复回执Action } = await import("@/actions/project-profile-actions");
const { 取恢复回执, 取撤销态, 取项目补画像记录们, 取转走回执, 取撤销现况 } = await import("@/lib/project/profile-receipts");
const { 状态句 } = await import("@/app/(app)/settings/audit-ai-detail");
const { 取补画像撤销态Action } = await import("@/actions/project-profile-actions");

const 空现值 = { budgetLevel: [], priceSense: [], decisionChain: [], demandStatus: [], productNeeds: [], purchaseCycle: [], productFit: [], valueFit: [], decisionReach: [], competitor: [], deployFit: [], siteStatus: [] };
const 选项 = { ...空现值, budgetLevel: ["预算不足", "预算充足"], priceSense: ["闻价止步", "价格认可"], productNeeds: ["常规标品", "硬件标品"] } as never;

describe("整理建议（纯函数）", () => {
  it("只补空：现值为空的出、默认勾上；多选值留字典内的", () => {
    const r = 整理建议({ 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "客户说预算批下来了" }, { 键: "productNeeds", 值: ["常规标品", "瞎编"], 来源: "要标品" }] }, 空现值 as never, 选项);
    expect(r.map((c) => [c.键, c.值, c.覆盖, c.勾])).toEqual([["budgetLevel", ["预算充足"], false, true], ["productNeeds", ["常规标品"], false, true]]);
  });
  it("覆盖：现有值、模型明说覆盖且有来源句才出，默认不勾；没明说覆盖 / 没来源句的不出", () => {
    const 现 = { ...空现值, budgetLevel: ["预算不足"], priceSense: ["闻价止步"] } as never;
    const r = 整理建议({ 建议: [
      { 键: "budgetLevel", 值: "预算充足", 覆盖: true, 来源: "老板说钱不是问题" },
      { 键: "priceSense", 值: "价格认可", 来源: "嗯" },
    ] }, 现, 选项);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ 键: "budgetLevel", 覆盖: true, 勾: false, 现值: ["预算不足"] });
    expect(整理建议({ 建议: [{ 键: "budgetLevel", 值: "预算充足", 覆盖: true, 来源: "" }] }, 现, 选项)).toEqual([]);
  });
  it("多选已有值：模型补一项 = 旧列表 + 新增，默认勾上、标成追加；没有新增就不出", () => {
    const 现 = { ...空现值, productNeeds: ["常规标品"] } as never;
    const r = 整理建议({ 建议: [{ 键: "productNeeds", 值: ["硬件标品"], 来源: "还想要硬件" }] }, 现, 选项);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ 键: "productNeeds", 值: ["常规标品", "硬件标品"], 现值: ["常规标品"], 覆盖: true, 追加: true, 勾: true });
    expect(整理建议({ 建议: [{ 键: "productNeeds", 值: ["常规标品"], 来源: "x" }] }, 现, 选项)).toEqual([]);
  });
  it("字典外的值、画像外的键、和现值一样的值都不留", () => {
    expect(整理建议({ 建议: [{ 键: "budgetLevel", 值: "预算爆表", 来源: "x" }, { 键: "location", 值: "上海", 来源: "x" }, { 键: "priceSense", 值: "价格认可", 来源: "x" }] }, { ...空现值, priceSense: ["价格认可"] } as never, 选项)).toEqual([]);
    expect(整理建议("乱七八糟", 空现值 as never, 选项)).toEqual([]);
  });
});

describe("画像落笔（确认时按库里此刻重算）", () => {
  const 条 = (o: object) => ({ 键: "budgetLevel", 名: "预算能力", 多选: false, 值: ["预算充足"], 现值: [], 覆盖: false, 勾: true, 来源: "x", 选项: [], ...o }) as never;
  it("只补空：库里仍为空才写；已被别人填上就不写", () => {
    expect(画像落笔([条({})], 空现值 as never, 选项).patch).toEqual({ budgetLevel: "预算充足" });
    const r = 画像落笔([条({})], { ...空现值, budgetLevel: ["预算不足"] } as never, 选项);
    expect(r.patch).toEqual({});
    expect(r.没写[0]).toContain("已被填上");
  });
  it("没勾不写；覆盖项库里值已变不写、没变才写", () => {
    expect(画像落笔([条({ 勾: false })], 空现值 as never, 选项).patch).toEqual({});
    const 覆 = 条({ 覆盖: true, 现值: ["预算不足"] });
    expect(画像落笔([覆], { ...空现值, budgetLevel: ["预算不足"] } as never, 选项).patch).toEqual({ budgetLevel: "预算充足" });
    expect(画像落笔([覆], { ...空现值, budgetLevel: ["预算偏紧"] } as never, 选项).patch).toEqual({});
  });
  it("字典外值不写（可能刚被停用）", () => {
    const r = 画像落笔([条({ 值: ["预算爆表"] })], 空现值 as never, 选项);
    expect(r.patch).toEqual({});
    expect(r.没写[0]).toContain("不在字典");
  });
});

describe("卡本身", () => {
  it("没勾任何项不能确认；卡不显示「不可撤销」", () => {
    const b = buildProjectProposal({ id: "a", customerId: "c", customerName: "客", reason: "r" }, "project_profile", { targetId: "p", targetName: "项目", followUpId: "f", 条们: [{ 键: "budgetLevel", 值: ["预算充足"], 勾: false, 来源: "x" }] }, DEFAULT_BUSINESS as BusinessConfig);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(项目卡缺(b.proposal)).toContain("至少勾一项");
    expect(不可撤销("project_profile")).toBe(false);
  });
});

describe("取建议、确认落库（真库）", () => {
  let 乙: { id: string; role: string }; let 丙: { id: string; role: string };
  let 项目id: string; let 沟通id: string;
  const 人 = async (email: string) => ({ id: (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id, role: "SALES" });
  const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { budgetLevel: true, priceSense: true, productNeeds: true } });
  const 卡 = (条们: object[]) => ({ id: "t", kind: "project_profile", customerId: "c", customerName: "客", reason: "人说的", targetId: 项目id, targetName: "QA项目", followUpId: 沟通id, 条们 });
  const 条 = (o: object) => ({ 键: "budgetLevel", 名: "预算能力", 多选: false, 值: ["预算充足"], 现值: [], 覆盖: false, 勾: true, 来源: "x", 选项: [], ...o });

  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    乙 = await 人("d2-yi"); 丙 = await 人("d2-bing");
    await prisma.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
    const 客户 = await prisma.customer.create({ data: { name: "QA-客户", phone: "13800002029", salesOwnerId: 乙.id } });
    项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户.id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 乙.id, type: "PHONE", title: "", content: "客户说预算批下来了，价格也能接受" } });
    沟通id = f.id;
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
    mocks.当前人 = 乙; mocks.抛 = false;
    mocks.回 = { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" }, { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" }, { 键: "demandStatus", 值: "字典外的值", 来源: "x" }] };
  });
  afterEach(() => vi.unstubAllEnvs());

  it("负责人能拿到建议卡：只含字典内的两项，补空默认勾", async () => {
    const r = await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id);
    expect(r.卡?.kind).toBe("project_profile");
    expect(r.卡?.条们.map((c) => [c.键, c.勾])).toEqual([["budgetLevel", true], ["priceSense", true]]);
  });

  it("模型回来记一条 AI 用量（本人名下、不记沟通原文）；没调模型、调失败的不记", async () => {
    const 用量 = () => prisma.auditLog.findMany({ where: { action: "ai_use", entity: "Ai", entityId: "profile" } });
    await 取画像建议({ ...丙, name: "丙" }, 项目id, 沟通id);
    mocks.抛 = true;
    await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id);
    expect(await 用量()).toHaveLength(0);
    mocks.抛 = false;
    await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id);
    const 行 = await 用量();
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ userId: 乙.id, userName: "乙" });
    expect(行[0].summary).not.toContain("预算批下来");
  });

  it("非负责人不出卡", async () => {
    expect((await 取画像建议({ ...丙, name: "丙" }, 项目id, 沟通id)).卡).toBeNull();
  });

  it("取建议失败（模型抛错）：静默回 null、不抛；沟通照样在", async () => {
    mocks.抛 = true;
    await expect(取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id)).resolves.toEqual({ 卡: null });
    expect(await prisma.followUp.count({ where: { id: 沟通id } })).toBe(1);
  });

  it("忽略后同一条沟通不再出", async () => {
    expect((await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id)).卡).not.toBeNull();
    expect(await 忽略画像建议Action(项目id, 沟通id)).toEqual({ ok: true });
    expect(await prisma.auditLog.count({ where: { entity: "FollowUp", entityId: 沟通id, action: 忽略动作 } })).toBe(1);
    expect((await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id)).卡).toBeNull();
  });

  it("确认：只写勾上的；没勾的不动", async () => {
    const r = await 做项目卡(卡([条({}), 条({ 键: "priceSense", 名: "价格感知", 值: ["价格认可"], 勾: false })]) as never, { id: 乙.id, name: "乙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r.ok).toBe(true);
    expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: null });
  });

  it("确认：字典外值不写，整张卡被拒、库里不动", async () => {
    const r = await 做项目卡(卡([条({ 值: ["预算爆表"] })]) as never, { id: 乙.id, name: "乙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r.ok).toBe(false);
    expect((await 读()).budgetLevel).toBeNull();
  });

  it("确认：非负责人被拒，库里不动", async () => {
    mocks.当前人 = 丙;
    const r = await 做项目卡(卡([条({})]) as never, { id: 丙.id, name: "丙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("项目负责人") });
    expect((await 读()).budgetLevel).toBeNull();
  });

  it("确认：补空的项已被别人填上就不覆盖", async () => {
    await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
    const r = await 做项目卡(卡([条({})]) as never, { id: 乙.id, name: "乙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r.ok).toBe(false);
    expect((await 读()).budgetLevel).toBe("预算不足");
  });

  it("多选需求类型：补空写成数组", async () => {
    const r = await 做项目卡(卡([条({ 键: "productNeeds", 名: "需求类型", 多选: true, 值: ["常规标品", "硬件标品"] })]) as never, { id: 乙.id, name: "乙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r.ok).toBe(true);
    expect(读产品需求((await 读()).productNeeds)).toEqual(["常规标品", "硬件标品"]);
  });

  it("多选已有值：确认后旧列表保留、新增补上", async () => {
    await 改项目画像(乙, 项目id, { productNeeds: ["常规标品"] });
    const 条们 = 整理建议({ 建议: [{ 键: "productNeeds", 值: ["硬件标品"], 来源: "还想要硬件" }] }, { ...空现值, productNeeds: ["常规标品"] } as never, 选项);
    const r = await 做项目卡(卡(条们) as never, { id: 乙.id, name: "乙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r.ok).toBe(true);
    expect(读产品需求((await 读()).productNeeds).sort()).toEqual(["常规标品", "硬件标品"]);
  });

  it("系统管理员在别人项目上不出卡（只给负责人本人）", async () => {
    const 管 = await prisma.user.create({ data: { email: "d2-admin", name: "管", title: "", role: "ADMIN", password: "x" } });
    expect((await 取画像建议({ id: 管.id, name: "管", role: "ADMIN" }, 项目id, 沟通id)).卡).toBeNull();
  });

  it("取建议只发一次、等 15 秒：不重发、不修 JSON", async () => {
    mocks.选项们.length = 0;
    await 取画像建议({ ...乙, name: "乙" }, 项目id, 沟通id);
    expect(mocks.选项们[0]).toMatchObject({ timeoutMs: 15_000, 不重发: true });
  });

  it("忽略：非负责人记不上、负责人记得上", async () => {
    mocks.当前人 = 丙;
    expect(await 忽略画像建议Action(项目id, 沟通id)).toEqual({ ok: false });
    expect(await prisma.auditLog.count({ where: { entity: "FollowUp", entityId: 沟通id, action: 忽略动作 } })).toBe(0);
    mocks.当前人 = 乙;
    expect(await 忽略画像建议Action(项目id, 沟通id)).toEqual({ ok: true });
  });

  it("非负责人确认：不读画像现值，只回「只有项目负责人能改」", async () => {
    mocks.当前人 = 丙;
    const r = await 做项目卡(卡([条({})]) as never, { id: 丙.id, name: "丙", role: "SALES" }, DEFAULT_BUSINESS as BusinessConfig);
    expect(r).toMatchObject({ ok: false, error: "只有项目负责人能改" });
  });

  describe("撤回", () => {
    const 我 = () => ({ id: 乙.id, name: "乙", role: "SALES" });
    const 确认 = (条们: object[]) => 做项目卡(卡(条们) as never, 我(), DEFAULT_BUSINESS as BusinessConfig);
    beforeEach(() => { mocks.推到 = []; });

    it("自动推进、合同只录在合同表（项目那格空）：回执说发起变更，不指向退回上一步", async () => {
      for (const k of ["finance-mgmt", "finance-board", "multi-contract"]) await 写能力开关(k as never, true);
      invalidateSettingsCache();
      await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "首款到账", contractAmount: null } });
      await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY", status: "生效", createdById: 乙.id } });
      mocks.推到 = ["商机·首款到账"];
      const r = await 确认([条({})]);
      expect(r).toMatchObject({ ok: true });
      const 推进 = (r as { 推进?: string }).推进;
      expect(推进).toContain("发起变更");
      expect(推进).not.toContain("退回上一步");
    });

    it("补空：确认时旧值记进留痕、回执带撤销；撤回后改回空、记 ai_undo 前的留痕可查", async () => {
      await 改项目画像(乙, 项目id, { priceSense: "闻价止步" });
      const r = await 确认([条({}), 条({ 键: "priceSense", 名: "价格感知", 值: ["价格认可"], 现值: ["闻价止步"], 覆盖: true })]);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.撤销).toMatchObject({ kind: "project_profile", projectId: 项目id });
      const 留 = await prisma.auditLog.findFirst({ where: { action: "ai_apply", entityId: "project_profile" } });
      const 写入 = JSON.parse(留!.detail!).画像.写入 as { 键: string; 旧: string[]; 新: string[] }[];
      expect(写入).toEqual(expect.arrayContaining([{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }, { 键: "priceSense", 旧: ["闻价止步"], 新: ["价格认可"] }]));
      expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
      const u = await 撤回画像卡(我(), r.撤销 as never);
      expect(u.ok).toBe(true);
      expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: "闻价止步" });
    });

    it("现值已被别人改过：整张拒撤，库里不动", async () => {
      const r = await 确认([条({})]);
      if (!r.ok) throw new Error("确认没成");
      await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
      const u = await 撤回画像卡(我(), r.撤销 as never);
      expect(u).toMatchObject({ ok: false, error: expect.stringContaining("又改过") });
      expect((await 读()).budgetLevel).toBe("预算不足");
    });

    it("触发了自动推进：不给撤销，回执写明", async () => {
      mocks.推到 = ["需求确认"];
      const r = await 确认([条({})]);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.撤销).toBeUndefined();
      expect(r.推进).toContain("整次不能撤");
      expect(r.推进).toContain("画像项可在项目画像里逐项直接改");
      expect(r.推进).toContain("请在项目页节点卡的“更多”里点“退回上一步”");
      expect(r.推进).not.toContain("看板");
    });

    it("X 卡的号配 Y 项目撤不了：以留痕里的项目为准，Y 不动", async () => {
      const r = await 确认([条({})]);
      if (!r.ok) throw new Error("确认没成");
      const 客 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } });
      const y = await prisma.project.create({ data: { name: "Y项目", customerId: 客.customerId, ownerId: 乙.id, creatorId: 乙.id, budgetLevel: "预算充足" } });
      const u = await 撤回画像卡(我(), { ...(r.撤销 as object), projectId: y.id } as never);
      expect(u).toMatchObject({ ok: false, error: expect.stringContaining("对不上") });
      expect((await prisma.project.findUniqueOrThrow({ where: { id: y.id } })).budgetLevel).toBe("预算充足");
      expect((await 读()).budgetLevel).toBe("预算充足");
    });

    it("重复撤：第二次报已经撤过了", async () => {
      const r = await 确认([条({})]);
      if (!r.ok) throw new Error("确认没成");
      expect((await 撤回画像卡(我(), r.撤销 as never)).ok).toBe(true);
      expect(await 撤回画像卡(我(), r.撤销 as never)).toMatchObject({ ok: false, error: "已经撤过了" });
    });

    describe("D2 刷新后恢复回执", () => {
      const 两项 = () => 确认([条({}), 条({ 键: "priceSense", 名: "价格感知", 值: ["价格认可"] })]);
      const 凭据 = async () => { const r = await 两项(); if (!r.ok || !r.撤销) throw new Error("确认没成"); return r; };

      it("本人：恢复，每一项带旧文 / 新文，撤销凭据号和确认时一致，项态为空", async () => {
        const r = await 凭据();
        const 们 = await 取恢复回执(乙, 项目id);
        expect(们).toHaveLength(1);
        expect(们[0].号).toBe((r.撤销 as { 号: string }).号);
        expect(们[0].画像项).toEqual(r.画像项);
        expect(们[0].项态).toEqual({});
        expect(们[0].卡).toMatchObject({ kind: "project_profile", projectId: 项目id });
      });

      it("只给本人：别人（同项目）拿不到，Action 也一样；别的项目拿不到", async () => {
        await 凭据();
        expect(await 取恢复回执(丙, 项目id)).toEqual([]);
        mocks.当前人 = 丙;
        expect(await 取恢复回执Action(项目id)).toEqual([]);
        mocks.当前人 = 乙;
        expect((await 取恢复回执Action(项目id)).length).toBe(1);
        expect(await 取恢复回执(乙, "不存在的项目")).toEqual([]);
      });

      it("不限时间：几天前的也恢复；只恢复最近 3 条（新的在前）", async () => {
        await 凭据();
        const 原 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } });
        for (let i = 1; i <= 3; i++) {
          const d = JSON.parse(原.detail!); d.画像.号 = globalThis.crypto.randomUUID();
          await prisma.auditLog.create({ data: { userId: 原.userId, userName: 原.userName, action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify(d), at: new Date(Date.now() - i * 48 * 3600_000) } });
        }
        const 们 = await 取恢复回执(乙, 项目id);
        expect(们).toHaveLength(3);
        expect(们[0].审计号).toBe(原.id);
        expect(await 取恢复回执(乙, 项目id, 10)).toHaveLength(4);
      });

      it("每一项都又被改过（没有能退的）不恢复", async () => {
        await 确认([条({})]);
        await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
        expect(await 取恢复回执(乙, 项目id)).toEqual([]);
      });

      it("操作记录入口：只有确认写入的本人拿到撤销态，别人拿不到；撤销走同一个撤回函数并留 ai_undo", async () => {
        const r = await 凭据();
        const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        expect(await 取撤销态(丙, 审)).toBeNull();
        mocks.当前人 = 丙;
        expect(await 取补画像撤销态Action(审)).toBeNull();
        mocks.当前人 = 乙;
        const 态 = await 取补画像撤销态Action(审);
        expect(态).toMatchObject({ 号: (r.撤销 as { 号: string }).号, 项目: 项目id, 可撤: true, 项态: {} });
        expect(await 撤回画像卡({ id: 丙.id, name: "丙", role: "SALES" }, r.撤销 as never, ["budgetLevel"])).toMatchObject({ ok: false });
        expect((await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"])).ok).toBe(true);
        expect((await 取补画像撤销态Action(审))!.项态).toEqual({ budgetLevel: "已退" });
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(1);
      });

      it("项目画像入口：全部 ai_apply 新到旧、任何人都读得到（谁、哪几项），撤完仍能看到各项已退；最多 50 条", async () => {
        const r = await 凭据();
        const 原 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } });
        for (let i = 1; i <= 2; i++) {
          const d = JSON.parse(原.detail!); d.画像.号 = globalThis.crypto.randomUUID();
          await prisma.auditLog.create({ data: { userId: 原.userId, userName: 原.userName, action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify(d), at: new Date(Date.now() - i * 48 * 3600_000) } });
        }
        const 们 = await 取项目补画像记录们(项目id);
        expect(们).toHaveLength(3);
        expect(们[0]).toMatchObject({ 审计号: 原.id, 谁: 乙.id, 可撤: true });
        expect(们[0].画像项.map((x) => x.键)).toEqual(["budgetLevel", "priceSense"]);
        expect(们.map((x) => x.at)).toEqual([...们.map((x) => x.at)].sort().reverse());
        await 撤回画像卡(我(), r.撤销 as never);
        expect((await 取项目补画像记录们(项目id))[0].项态).toEqual({ budgetLevel: "已退", priceSense: "已退" });
        const d = JSON.parse(原.detail!);
        await prisma.auditLog.createMany({ data: Array.from({ length: 55 }, (_, i) => { const x = JSON.parse(原.detail!); x.画像.号 = globalThis.crypto.randomUUID(); return { userId: 原.userId, userName: 原.userName, action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify(x), at: new Date(Date.now() - (i + 10) * 3600_000) }; }) });
        expect(d.画像.项目).toBe(项目id);
        expect(await 取项目补画像记录们(项目id)).toHaveLength(50);
      });

      it("E-541 项目画像卡：A 确认的补画像，同项目组员 B 能看到「A 确认」且不是本人；看不到项目的第三人取到空", async () => {
        const r = await 凭据();
        await 撤回画像卡(我(), { ...(r.撤销 as object) } as never, ["priceSense"]);
        const 丁 = await 人("d2-ding");
        await prisma.entMember.create({ data: { userId: 丁.id, bizRole: "sales" } });
        await prisma.projectMember.create({ data: { projectId: 项目id, userId: 丙.id, inviteStatus: "JOINED" } });
        // B（组员，能看）：看到乙确认的这一条、各项去向（别人的 ai_undo 也读到）、本人 false 在前端不出撤销
        const 乙看 = await 取项目补画像记录们(项目id, 乙 as never);
        const B = await 取项目补画像记录们(项目id, 丙 as never);
        expect(B).toHaveLength(1);
        expect(B[0]).toMatchObject({ 谁: 乙.id, 谁名: "乙", 项态: { priceSense: "已退" } });
        expect(B[0].谁 === 丙.id).toBe(false);
        expect(乙看[0].谁).toBe(乙.id);
        // 第三人（不是负责人、不是组员）：空
        expect(await 取项目补画像记录们(项目id, 丁 as never)).toEqual([]);
        // 别的项目的记录不会被带出来（查询限定这个项目）
        expect(await 取项目补画像记录们("别的项目", 丙 as never)).toEqual([]);
      });

      it("E-541 源码：两条查询（ai_apply / ai_undo）都经 读 = 看全部（能看才放开）；看不到项目的人只留本人的行", () => {
        const 源 = fs.readFileSync(path.resolve(__dirname, "../src/lib/project/profile-receipts.ts"), "utf8");
        expect(源).toMatch(/const 读 = <T,>\(f: \(\) => Promise<T>\) => \(能看 \? 看全部\(f\) : f\(\)\)/);
        expect(源).toMatch(/const 行们 = await 读\(\(\) => prisma\.auditLog\.findMany/);
        expect(源).toMatch(/const 退们 = await 读\(\(\) => prisma\.auditLog\.findMany/);
        expect(源).toMatch(/const 只自己 = !能看 && !!看 \? \{ userId: 看\.id \} : \{\}/);
      });

      it("没经撤回、现值被改回旧值：标回原值（不可退），不标已退", async () => {
        await 凭据();
        await 改项目画像(乙, 项目id, { budgetLevel: null });
        const 们 = await 取恢复回执(乙, 项目id);
        expect(们[0].项态).toEqual({ budgetLevel: "回原值" });
      });

      it("取撤销态：项目转走 / 进公海后只读", async () => {
        await 凭据();
        const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        expect((await 取撤销态(我(), 审))!.只读).toBe(false);
        await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } });
        expect((await 取撤销态(我(), 审))!.只读).toBe(true);
      });

      it("记录里的下一步指引：本人看项目转走给出找谁；非本人非系统管理员拿不到", async () => {
        await 凭据();
        const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        expect(await 取撤销态({ id: 丙.id, role: "SALES" }, 审)).toBeNull();
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
        const 态 = (await 取撤销态(我(), 审))!;
        expect(态).toMatchObject({ 本人: true, 只读: true });
        expect(态.指引.项目).toEqual({ 状态: "项目已转给 d2-bing，这里不能再退回", 下一步: "请找现在的负责人 d2-bing，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回" });
      });

      describe("「有争议走异议」半句只在这位有可提 / 待裁定异议行时出（审查 1203 必改）", () => {
        const 半 = "；有争议走异议：到「转让与合并异议」页点「提异议」";
        const 行 = async (o: { 谁?: string; kind?: string; 状态?: string; 过期?: boolean; 合并?: boolean; 留下?: boolean }) => {
          const 项 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } });
          return prisma.entTransferObjection.create({
            data: {
              ...(o.留下 ? { mergeId: "m-2", kind: "项目合并", projectId: 项目id, targetKey: "被并的别的项目" } : o.合并 ? { mergeId: "m-1", kind: "项目合并", projectId: "别的项目", targetKey: 项目id } : { ownerLogId: "log-1", kind: "项目", projectId: 项目id, targetKey: 项目id }),
              customerId: 项.customerId, targetName: "QA项目", objectorUserId: o.谁 ?? 乙.id, operatorUserId: 丙.id, toOwnerId: 丙.id,
              status: o.状态 ?? "可提", expiresAt: new Date(Date.now() + (o.过期 ? -86_400_000 : 20 * 86_400_000)),
            },
          });
        };
        const 句 = async () => {
          await 凭据();
          const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          return (await 取撤销态(我(), 审))!.指引.项目!;
        };
        it("项目转让单独转 / 本人转的（没有异议行）：保持只讲转让，不带链接", async () => {
          const 指 = await 句();
          expect(指.下一步).toBe(`请找现在的负责人 d2-bing，请他在项目画像里直接改；${拿回项目话}`);
          expect(指.异议id).toBeUndefined();
        });
        it("超 30 天没提的行不算：保持只讲转让", async () => {
          await 行({ 过期: true });
          const 过 = await 句();
          expect(过.下一步).not.toContain("异议");
          expect(过.异议id).toBeUndefined();
        });
        it("别人的异议行、已撤销 / 已维持的行都不算", async () => {
          await 行({ 谁: 丙.id });
          await 行({ 状态: "已撤销" });
          expect((await 句()).下一步).not.toContain("异议");
        });
        it("随客户转走的项目有「可提」行：带半句，页名链到该行", async () => {
          const r = await 行({});
          const 指 = await 句();
          expect(指.下一步).toBe(`请找现在的负责人 d2-bing，请他在项目画像里直接改；${拿回项目话}${半}`);
          expect(指.异议id).toBe(r.id);
        });
        it("已提待裁定：半句换成等裁定，不带行号（?o= 打不开这行）", async () => {
          await 行({ 状态: "待裁定" });
          const 指 = await 句();
          expect(指.下一步).toContain(待裁定半句);
          expect(指.下一步).not.toContain("点「提异议」");
          expect(指.待裁定).toBe(true);
          expect(指.异议id).toBeUndefined();
          const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } })).customerId;
          const 走 = (await 取转走回执(我(), 客))[0];
          expect(走.下一步).toContain(待裁定半句);
          expect(走.异议id).toBeUndefined();
          expect(走.待裁定).toBe(true);
          const 恢 = (await 取恢复回执(乙, 项目id))[0];
          expect(恢.项目指引?.下一步).toContain(待裁定半句);
          expect(恢.项目指引?.异议id).toBeUndefined();
          expect(恢.项目指引?.待裁定).toBe(true);
          const 况 = (await 取撤销现况(我(), 项目id))!;
          expect(况.异议id).toBeNull();
          expect(况.待裁定).toBe(true);
        });
        it("项目合并行（被并项目，targetKey）可提仍带半句和行号", async () => {
          const r = await 行({ 合并: true });
          const 指 = await 句();
          expect(指.下一步).toContain(半);
          expect(指.异议id).toBe(r.id);
          expect(指.待裁定).toBeUndefined();
        });
        it("项目异议入口of：合并类只认被并项目，留下项目那头不算（拿回留下项目时不链到被并入那行）", async () => {
          await 行({ 留下: true });
          const 指 = await 句();
          expect(指.下一步).not.toContain("异议");
          expect(指.异议id).toBeUndefined();
          expect(指.待裁定).toBeUndefined();
        });
        it("取补画像记录们一次调用只查一次项目异议入口of（prisma 是代理，钉源码：循环走缓存；两条记录都带项目指引）", async () => {
          const 源 = fs.readFileSync(path.resolve(__dirname, "..", "src/lib/project/profile-receipts.ts"), "utf8");
          const 从 = 源.indexOf("for (const 行 of 行们)");
          const 循环 = 源.slice(从, 源.indexOf("return 出;", 从));
          expect(循环).not.toMatch(/项目异议入口of\(/);
          expect(循环).toMatch(/await 取异议\(\)/);
          expect(源).toMatch(/if \(异议缓存\) return 异议缓存\.值/);
          expect(源).toMatch(/项目异议入口of\(看\.id, projectId\)/);
          await 凭据();
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          await prisma.auditLog.create({ data: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: 乙.id, userName: "yi", summary: "第二条", detail: JSON.stringify({ 画像: { 号: crypto.randomUUID(), 项目: 项目id, 可撤: true, 写入: [{ 键: "priceSense", 旧: [], 新: ["价格认可"] }] } }) } });
          const 们 = await 取项目补画像记录们(项目id, 我());
          expect(们.filter((r) => r.指引.项目).length).toBeGreaterThanOrEqual(2);
        });
        it("待裁定时撤销失败文案换半句，不叫再点提异议", async () => {
          const r = await 凭据();
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          await 行({ 状态: "待裁定" });
          const u = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
          expect(u.ok).toBe(false);
          if (u.ok) return;
          expect(u.error).toContain(待裁定半句);
          expect(u.error).not.toContain("点「提异议」");
        });
        it("服务端撤销失败文案同口径：有行带半句，没行不带", async () => {
          await 凭据();
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          expect((await 取撤销现况(我(), 项目id))!.异议id).toBeNull();
          const r = await 行({});
          expect((await 取撤销现况(我(), 项目id))!.异议id).toBe(r.id);
        });
        it("系统管理员看别人写入（第三人称）同样判断：写入人有行才带半句，不给链接", async () => {
          await 凭据();
          const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
          const 管 = await prisma.user.create({ data: { email: "d2-admin-obj", name: "管", title: "", role: "ADMIN", password: "x" } });
          await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          const 管我 = { id: 管.id, name: "管", role: "ADMIN" };
          expect((await 取撤销态(管我, 审))!.指引.项目!.下一步).not.toContain("异议");
          await 行({});
          const 后 = (await 取撤销态(管我, 审))!.指引.项目!;
          expect(后.下一步).toBe(`要改请找现在的负责人 d2-bing 在项目画像里直接改；${拿回项目话}${半}`);
          expect(后.异议id).toBeUndefined();
        });
      });

      it("转走后写入人在客户详情拿到只读回执：项目名 + 现负责人 + 下一步；没转走 / 别人 / 别的客户都没有", async () => {
        await 凭据();
        const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } })).customerId;
        expect(await 取转走回执(我(), 客)).toEqual([]);
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
        const 们 = await 取转走回执(我(), 客);
        expect(们).toEqual([{ 项目名: "QA项目", 状态: "项目已转给 d2-bing，这里不能再退回", 下一步: 项目管不了话({ 负责人名: "d2-bing", 在公海: false, 能领: false, 自己放的: false }).下一步 }]);
        expect(JSON.stringify(们)).not.toContain("budgetLevel");
        expect(await 取转走回执({ id: 丙.id, role: "SALES" }, 客)).toEqual([]);
        expect(await 取转走回执(我(), "不存在的客户")).toEqual([]);
      });

      it("转走回执只出「转给别人」：进公海不出；我此刻还能看到的项目（传已看到）不出", async () => {
        await 凭据();
        const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } })).customerId;
        await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } });
        expect(await 取转走回执(我(), 客)).toEqual([]);
        await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null, ownerId: 丙.id } });
        expect(await 取转走回执(我(), 客, new Set([项目id]))).toEqual([]);
        expect(await 取转走回执(我(), 客)).toHaveLength(1);
      });

      it("同一客户写过 4 个项目、被转走的排第 4（更新时间最旧）也能出回执", async () => {
        const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } })).customerId;
        const 写 = (项目: string) => prisma.auditLog.create({ data: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: 乙.id, userName: "yi", summary: "x", detail: JSON.stringify({ 画像: { 号: crypto.randomUUID(), 项目, 可撤: true, 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }] } }) } });
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id, budgetLevel: "预算充足", updatedAt: new Date("2020-01-01") } });
        await 写(项目id);
        for (const n of ["甲", "乙", "丙"]) { const id = (await prisma.project.create({ data: { name: `QA-${n}`, customerId: 客, ownerId: 乙.id, creatorId: 乙.id } })).id; await 写(id); }
        const 们 = await 取转走回执(我(), 客);
        expect(们.map((x) => x.项目名)).toEqual(["QA项目"]);
      });

      it("系统管理员看别人写入：只读按写入人算（项目仍在写入人名下 = 不只读；转走 = 只读）", async () => {
        await 凭据();
        const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        const 管 = await prisma.user.create({ data: { email: "d2-admin-ro", name: "管", title: "", role: "ADMIN", password: "x" } });
        await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
        const 管我 = { id: 管.id, name: "管", role: "ADMIN" };
        const a = (await 取撤销态(管我, 审))!;
        expect(a).toMatchObject({ 本人: false, 只读: false });
        expect(状态句({ ...a })).not.toContain("不能撤");
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
        const b = (await 取撤销态(管我, 审))!;
        expect(b.只读).toBe(true);
        expect(状态句({ ...b })).toContain("不能撤");
        // 上方也有原因 + 下一步（第三人称，不出按钮由前端按 本人 = false 管）
        expect(a.指引.项目).toBeUndefined();
        expect(b.指引.项目).toEqual({ 状态: "项目已转给 d2-bing，写入人不能再退回", 下一步: "要改请找现在的负责人 d2-bing 在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回" });
        await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } });
        const c = (await 取撤销态(管我, 审))!;
        expect(c.指引.项目?.状态).toBe("项目已进公海，写入人不能再退回");
        expect(c.指引.项目?.下一步).toContain("领取（分配）后");
      });

      it("系统管理员看别人写入：写入人已停用 / 已删，第三人称句写「写入人已停用」、不写角色变了", async () => {
        await 凭据();
        const 审 = (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        const 管 = await prisma.user.create({ data: { email: "d2-admin-off", name: "管", title: "", role: "ADMIN", password: "x" } });
        await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
        const 管我 = { id: 管.id, name: "管", role: "ADMIN" };
        await prisma.user.update({ where: { id: 我().id }, data: { active: false } });
        const a = (await 取撤销态(管我, 审))!;
        expect(a.只读).toBe(true);
        expect(a.指引.项目).toEqual({ 状态: "写入人已停用，不能再退回", 下一步: "请系统管理员先把项目转给在职的人，再在项目画像里直接改" });
        expect(JSON.stringify(a.指引)).not.toContain("角色变了");
        await prisma.user.update({ where: { id: 我().id }, data: { active: true } });
      });

      it("整卡撤完不恢复；写了自动推进（不可撤）的不恢复", async () => {
        const r = await 凭据();
        expect((await 撤回画像卡(我(), r.撤销 as never)).ok).toBe(true);
        expect(await 取恢复回执(乙, 项目id)).toEqual([]);
        mocks.推到 = ["需求确认"];
        await 确认([条({})]);
        expect(await 取恢复回执(乙, 项目id)).toEqual([]);
      });

      it("逐项退后：退过的项标已退、另一项仍可退；退完最后一项不再恢复", async () => {
        const r = await 凭据();
        await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
        const 们 = await 取恢复回执(乙, 项目id);
        expect(们).toHaveLength(1);
        expect(们[0].项态).toEqual({ budgetLevel: "已退" });
        await 撤回画像卡(我(), r.撤销 as never, ["priceSense"]);
        expect(await 取恢复回执(乙, 项目id)).toEqual([]);
      });

      it("写入后又被人改过的项标改过（不能退），没改的仍可退", async () => {
        await 凭据();
        await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
        const 们 = await 取恢复回执(乙, 项目id);
        expect(们[0].项态).toEqual({ budgetLevel: "改过" });
      });
    });

    describe("E-535 撤销只限本人 / 留痕 / 逐项退", () => {
      const 两项 = () => 确认([条({}), 条({ 键: "priceSense", 名: "价格感知", 值: ["价格认可"] })]);
      const 凭据 = async () => { const r = await 两项(); if (!r.ok || !r.撤销) throw new Error("确认没成"); return r; };

      it("确认回执列出每一项（键、名、旧文、新文），逐项退回用", async () => {
        const r = await 凭据();
        expect(r.画像项).toEqual([
          { 键: "budgetLevel", 名: "预算能力", 旧文: "—", 新文: "预算充足" },
          { 键: "priceSense", 名: "价格感知", 旧文: "—", 新文: "价格认可" },
        ]);
      });

      it("本人整卡撤：各项回到旧值，回执说全退", async () => {
        const r = await 凭据();
        const u = await 撤回画像卡(我(), r.撤销 as never);
        expect(u).toMatchObject({ ok: true, 全退: true, 没退: [] });
        expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
      });

      it("本人逐项退 1 项：只退这项，其余不变；再退另一项后才算全退", async () => {
        const r = await 凭据();
        const u1 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
        expect(u1).toMatchObject({ ok: true, 全退: false, 退了: [{ 键: "budgetLevel", 名: "预算能力" }] });
        expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: "价格认可" });
        expect(await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"])).toMatchObject({ ok: false, error: "这一项已经退回去过了" });
        const u2 = await 撤回画像卡(我(), r.撤销 as never, ["priceSense"]);
        expect(u2).toMatchObject({ ok: true, 全退: true });
        expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
      });

      it("别人撤被拒：整卡和逐项都一样，库里不动、没有撤销留痕", async () => {
        const r = await 凭据();
        const 他 = { id: 丙.id, name: "丙", role: "SALES" };
        expect(await 撤回画像卡(他, r.撤销 as never)).toEqual({ ok: false, error: "只有确认写入的那位本人能撤销" });
        expect(await 撤回画像卡(他, r.撤销 as never, ["budgetLevel"])).toEqual({ ok: false, error: "只有确认写入的那位本人能撤销" });
        expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(0);
      });

      it("留痕：谁撤的、什么时候、哪个项目的哪几项从什么退回什么；整卡和逐项各一条", async () => {
        const r = await 凭据();
        const 前 = Date.now();
        await 撤回画像卡(我(), r.撤销 as never, ["priceSense"]);
        const 一 = await prisma.auditLog.findMany({ where: { action: "ai_undo", entityId: "project_profile" } });
        expect(一).toHaveLength(1);
        expect(一[0]).toMatchObject({ userId: 乙.id, userName: "乙" });
        expect(一[0].at.getTime()).toBeGreaterThanOrEqual(前 - 1000);
        const d = JSON.parse(一[0].detail!);
        expect(d).toMatchObject({ 项目: 项目id, 项目名: "QA项目", 撤销人: 乙.id, 撤销人名: "乙", 方式: "逐项", 项们: [{ 键: "priceSense", 名: "价格感知", 从: ["价格认可"], 退回: [] }] });
        expect(businessValueOf(d.撤销于)).toBe(一[0].at.getTime());
        await 撤回画像卡(我(), r.撤销 as never);
        const 二 = await prisma.auditLog.findMany({ where: { action: "ai_undo" }, orderBy: { at: "asc" } });
        expect(二).toHaveLength(2);
        expect(JSON.parse(二[1].detail!)).toMatchObject({ 方式: "整卡", 项们: [{ 键: "budgetLevel", 从: ["预算充足"], 退回: [] }] });
      });

      it("没撤成不留撤销痕迹（改回去失败时留痕跟着回滚 / 不写）", async () => {
        const r = await 凭据();
        await 改项目画像(乙, 项目id, { budgetLevel: "预算不足", priceSense: "闻价止步" });
        expect(await 撤回画像卡(我(), r.撤销 as never)).toMatchObject({ ok: false });
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(0);
      });

      it("写入后又改过的项不退：整卡跳过它并说明、其余照退；逐项点它被拒", async () => {
        const r = await 凭据();
        await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
        expect(await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"])).toEqual({
          ok: false, 原因: "改过", error: "预算能力：这一项写入后又改过，不能退",
          说明: { budgetLevel: "现在是「预算不足」。要改请在项目画像里直接改这一项" },
        });
        expect(await 读()).toMatchObject({ budgetLevel: "预算不足", priceSense: "价格认可" });
        const u = await 撤回画像卡(我(), r.撤销 as never);
        expect(u).toMatchObject({ ok: true, 全退: false, 退了: [{ 键: "priceSense" }], 没退: [{ 键: "budgetLevel", 名: "预算能力" }] });
        expect(await 读()).toMatchObject({ budgetLevel: "预算不足", priceSense: null });
        const 留 = JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_undo" } })).detail!);
        expect(留.没退).toEqual([{ 键: "budgetLevel", 名: "预算能力", 原因: "写入后又改过" }]);
      });

      it("并发：同时逐项退两项，两条 ai_undo 各对应自己那一项，不串", async () => {
        const r = await 凭据();
        const [a, b] = await Promise.all([
          撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]),
          撤回画像卡(我(), r.撤销 as never, ["priceSense"]),
        ]);
        expect(a.ok && b.ok).toBe(true);
        expect(await 读()).toMatchObject({ budgetLevel: null, priceSense: null });
        const 留们 = (await prisma.auditLog.findMany({ where: { action: "ai_undo", entityId: "project_profile" } })).map((x) => JSON.parse(x.detail!) as { 项们: { 键: string }[] });
        expect(留们).toHaveLength(2);
        expect(留们.map((x) => x.项们.map((y) => y.键)).sort()).toEqual([["budgetLevel"], ["priceSense"]]);
        // 至少有一边判到全退（后写完的那边）
        expect([a, b].some((x) => x.ok && x.全退)).toBe(true);
      });

      it("同一项并发退两次：只留一条 ai_undo，另一边不说撤成了", async () => {
        const r = await 凭据();
        const 二 = await Promise.all([撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]), 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"])]);
        expect(二.filter((x) => x.ok)).toHaveLength(1);
        expect(二.find((x) => !x.ok)).toMatchObject({ ok: false, 原因: "已退" });
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(1);
      });

      it("同链嵌套第二次写画像不再带留痕：只记一次（用过标记）", async () => {
        await 凭据();
        let 次数 = 0;
        const { 带事务内留痕 } = await import("@/lib/project/profile");
        await 带事务内留痕(async () => { 次数++; }, async () => {
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          await 改项目画像(乙, 项目id, { budgetLevel: "预算充足" });
        });
        expect(次数).toBe(1);
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(0);
      });

      it("事务内再核：外面核完到写之间被改了，回滚并说又改过（原因=改过）", async () => {
        const r = await 凭据();
        // 在撤回事务开始前抢先改掉：模拟外面核对通过之后有人改了
        const { 带事务内留痕 } = await import("@/lib/project/profile");
        const 结 = await 带事务内留痕(async () => { throw new Error("不该写留痕"); }, () => 改项目画像(乙, 项目id, { budgetLevel: null }), { budgetLevel: ["预算不足"] });
        expect(结).toMatchObject({ ok: false, error: "这一项写入后又改过，不能退", 原因: "改过" });
        expect(await 读()).toMatchObject({ budgetLevel: "预算充足" });
        expect(r.ok).toBe(true);
      });

      it("写了自动推进的那次：服务端也不给撤（留痕可撤=false）", async () => {
        mocks.推到 = ["下一节点"];
        const r = await 确认([条({})]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const 留 = JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).detail!);
        expect(留.画像.可撤).toBe(false);
        // 凭据即使被伪造出来（回执没给）也拒
        const 假 = { kind: "project_profile", customerId: "", projectId: 项目id, 号: 留.画像.号 };
        expect(await 撤回画像卡(我(), 假 as never)).toMatchObject({ ok: false });
        expect((await 读()).budgetLevel).toBe("预算充足");
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(0);
      });

      it("撤不掉①：项目转给别人 / 进了公海，接口说清找谁、从哪改", async () => {
        const r = await 凭据();
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
        const 转 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
        expect(转).toEqual({ ok: false, error: "项目已转给 d2-bing，这里不能再退回。请找现在的负责人 d2-bing，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回" });
        await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } });
        const 公 = await 撤回画像卡(我(), r.撤销 as never);
        expect(公).toMatchObject({ ok: false, error: expect.stringContaining("项目已进公海，这里不能再退回。项目在公海，") });
        expect((公 as { error: string }).error).toContain("项目画像里直接改");
        expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(0);
      });

      it("撤不掉②：带了自动推进，接口说清为什么、画像项和节点各从哪改", async () => {
        mocks.推到 = ["下一节点"];
        const r = await 确认([条({})]);
        if (!r.ok) throw new Error("确认没成");
        const 留 = JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).detail!);
        const 假 = { kind: "project_profile", customerId: "", projectId: 项目id, 号: 留.画像.号 };
        expect(await 撤回画像卡(我(), 假 as never)).toEqual({ ok: false, error: "这次写入已自动推进了节点，整次不能撤。画像项可在项目画像里逐项直接改；这次推进的节点你是项目负责人，请在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退）" });
        // 项目已转给别人：下一步改成找现在的负责人
        await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
        expect(await 撤回画像卡(我(), 假 as never)).toMatchObject({ ok: false, error: expect.stringContaining("画像项请找 d2-bing 在项目画像里逐项直接改；这次推进的节点请找项目负责人 d2-bing（或系统管理员）在项目页节点卡") });
      });

      it("撤不掉③：这一项写入后被别人改过，写明谁、几点、改成了什么；查不到人只写现值", async () => {
        const r = await 凭据();
        await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
        await prisma.auditLog.create({ data: { userId: 丙.id, userName: "d2-bing", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 60_000) } });
        const 有人 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
        expect(有人).toMatchObject({ ok: false, 原因: "改过" });
        expect((有人 as { error: string }).error).toBe("预算能力：这一项写入后又改过，不能退");
        expect((有人 as { 说明: Record<string, string> }).说明.budgetLevel).toMatch(/^d2-bing \d\d-\d\d \d\d:\d\d 改过，现在是「预算不足」。要改请找改它的 d2-bing 改回来，你也可以在项目画像里直接改这一项$/);
        // 整卡撤：另一项照退、预算能力带下一步
        const 整 = await 撤回画像卡(我(), r.撤销 as never);
        expect(整).toMatchObject({ ok: true, 没退: [{ 键: "budgetLevel", 说明: expect.stringContaining("d2-bing") }] });
      });

      describe("D2 opus 审必改：入口 / 公海三分支 / 越权 / 人值拆开", () => {
        const 审号 = async () => (await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).id;
        const 放公海 = async (自己放: boolean) => {
          await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date() } });
          if (自己放) await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 乙.id, toPhase: "线索", toNode: "潜客培育", kind: "pool-release", fromOwnerId: 乙.id } });
        };
        const 改角色 = (bizRole: string) => prisma.entMember.update({ where: { userId: 乙.id }, data: { bizRole } });
        const 带推进 = async () => { mocks.推到 = ["下一节点"]; const r = await 确认([条({})]); if (!r.ok) throw new Error("确认没成"); };
        const 退节点 = "这次推进的节点你是项目负责人，请在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退）";

        it("1 节点退回入口：不再指向节点卡「更多」，写节点卡「更多」里的退回上一步；取撤销态里的推进话同一句", async () => {
          await 带推进();
          const 态 = (await 取撤销态(我(), await 审号()))!;
          expect(态.指引.推进).toBe(`画像项可在项目画像里逐项直接改；${退节点}`);
          expect(态.指引.推进).not.toMatch(/看板|拖|改回进程/);
        });

        it("2 ② 带推进 + 公海：能领 / 自己放的 / 角色不能领，各写各的", async () => {
          await 带推进();
          const 审 = await 审号();
          const 后 = "这次推进的节点，领取后由项目负责人或系统管理员在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退）";
          const 后能领 = 后.replace("领取后由项目负责人或系统管理员", "领取后你就能");
          await 放公海(false);
          expect((await 取撤销态(我(), 审))!.指引.推进).toBe(`项目在公海，领取（或分配）后可在项目画像里逐项直接改画像项；${后能领}`);
          await 放公海(true);
          expect((await 取撤销态(我(), 审))!.指引.推进).toBe(`项目在公海，你还在冷却期，暂时不能领回，请找销售管理、条线总管理或系统管理员领取（分配）后，在项目画像里逐项直接改画像项；${后}`);
          await prisma.projectNodeLog.deleteMany({ where: { kind: "pool-release" } });
          await 改角色("marketing_mgr");
          expect((await 取撤销态(我(), 审))!.指引.推进).toBe(`项目在公海，你的角色不能领取，请找销售管理、条线总管理或系统管理员领取（分配）后，在项目画像里逐项直接改画像项；${后}`);
          // 接口失败文案同一口径
          const 假 = { kind: "project_profile", customerId: "", projectId: 项目id, 号: JSON.parse((await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply", entityId: "project_profile" } })).detail!).画像.号 };
          expect(await 撤回画像卡(我(), 假 as never)).toMatchObject({ ok: false, error: expect.stringContaining("你的角色不能领取") });
        });

        it("2 ③ 改过 + 公海：能领 / 自己放的（规则放行看得到时）/ 角色不能领；回避开着时原负责人看不到不发值", async () => {
          await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          const 审 = await 审号();
          const 句 = async () => (await 取撤销态(我(), 审))!.指引.改过.budgetLevel;
          await 放公海(false);
          expect(await 句()).toBe("现在是「预算不足」。项目在公海，领取（或分配）后可在项目画像里直接改这一项");
          await 放公海(true);
          await prisma.project.update({ where: { id: 项目id }, data: { poolPrevOwnerId: 乙.id } }); // 回避只认列（E-417 包 2），直塞留痕要补列
          // 默认原负责人回避：看不到这个公海项目，不发现值
          const 回避 = (await 取撤销态(我(), 审))!;
          expect(回避.指引.改过.budgetLevel).toBe("写入后又被改过；项目已在公海，请找销售管理、条线总管理或系统管理员领取（分配）后在项目画像里改");
          expect(回避.指引.可看).toBe(false);
          const { 公海规则 } = await import("@/lib/project-core/pool-rules");
          const 原 = 公海规则.原负责人看得到公海项目;
          (公海规则 as { 原负责人看得到公海项目: boolean }).原负责人看得到公海项目 = true;
          try {
            expect(await 句()).toBe("现在是「预算不足」。项目在公海，你还在冷却期，暂时不能领回，请找销售管理、条线总管理或系统管理员领取（分配）后，在项目画像里直接改这一项");
            await prisma.projectNodeLog.deleteMany({ where: { kind: "pool-release" } });
            await 改角色("marketing_mgr");
            expect(await 句()).toBe("现在是「预算不足」。项目在公海，你的角色不能领取，请找销售管理、条线总管理或系统管理员领取（分配）后，在项目画像里直接改这一项");
          } finally { (公海规则 as { 原负责人看得到公海项目: boolean }).原负责人看得到公海项目 = 原; }
        });

        it("自己放回公海、满冷却天数了：和别人一样写「领取后可…」，不说还在冷却期（T-1722）", async () => {
          await 带推进();
          const 审 = await 审号();
          await 放公海(true);
          await prisma.project.update({ where: { id: 项目id }, data: { poolPrevOwnerId: 乙.id, pooledAt: new Date(1) } }); // 很久以前放的
          expect((await 取撤销态(我(), 审))!.指引.推进).toContain("项目在公海，领取（或分配）后可在项目画像里逐项直接改画像项");
          expect(await 取撤销现况(我(), 项目id)).toMatchObject({ 自己放的: false, 能领: true });
          const { setSetting } = await import("@/lib/settings");
          await setSetting("enterprise.pool_return_cooldown", { 冷却天数: null });
          try { expect(await 取撤销现况(我(), 项目id)).toMatchObject({ 自己放的: true, 能领: false }); } // 永久：一直不给领
          finally { await setSetting("enterprise.pool_return_cooldown", { 冷却天数: 90 }); }
        });

        it("自己放过、别人领走又放回，自己那次冷却没满：不说能领（T-1724）", async () => {
          await 带推进();
          const 审 = await 审号();
          await 放公海(true);
          await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 丙.id, toPhase: "线索", toNode: "潜客培育", kind: "pool-release", fromOwnerId: 丙.id } });
          await prisma.project.update({ where: { id: 项目id }, data: { ...换负责人(进公海后负责人(乙.id)), poolPrevOwnerId: 丙.id } });
          await 写能力开关("customer-pool", true);
          const { 项目冷却问题 } = await import("@/lib/biz-core/return-cooldown-db");
          expect(await 项目冷却问题([项目id], 乙.id, 乙.id)).toBeTruthy(); // 真去领会被挡
          expect(await 取撤销现况(我(), 项目id)).toMatchObject({ 能领: false });
          expect((await 取撤销态(我(), 审))!.指引.推进).toContain("暂时不能领回");
          // 所在客户还在他冷却里、项目自己没有他的留痕：一样领不了
          await prisma.projectNodeLog.deleteMany({ where: { kind: "pool-release", fromOwnerId: 乙.id } });
          expect(await 取撤销现况(我(), 项目id)).toMatchObject({ 能领: true });
          const { customerId } = await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } });
          await prisma.customerOwnerLog.create({ data: { customerId, userId: 乙.id, kind: "pool-release", fromOwnerId: 乙.id } });
          await prisma.customer.update({ where: { id: customerId }, data: { salesOwnerId: 丙.id } });
          expect(await 项目冷却问题([项目id], 乙.id, 乙.id)).toBeTruthy();
          expect(await 取撤销现况(我(), 项目id)).toMatchObject({ 能领: false });
        });

        it("4 越权：写入人看不到项目时不发谁和现值，只留「请找现在的负责人 某某」（负责人名可见、改它的人和现值不可见）；项目页能看的人照旧", async () => {
          // E-846：项目创建人永远能只读看自己建的项目；这里测「看不到」，先把创建人换成别人
          await prisma.project.update({ where: { id: 项目id }, data: { creatorId: (await 人("d2-ding")).id } });
          await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          await prisma.auditLog.create({ data: { userId: 丙.id, userName: "d2-bing", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 60_000) } });
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          const 态 = (await 取撤销态(我(), await 审号()))!;
          expect(态.指引.改过.budgetLevel).toBe("写入后又被改过，请找现在的负责人 d2-bing 在项目画像里改");
          expect(态.指引.可看).toBe(false);
          expect(JSON.stringify(态.指引)).not.toContain("预算不足");
        });

        it("5 人和值拆开写：有人「<人> <时间> 改过，现在是「值」」，没有人只写「现在是「值」」", async () => {
          const r = await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          const 无人 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
          expect((无人 as { 说明: Record<string, string> }).说明.budgetLevel).toBe("现在是「预算不足」。要改请在项目画像里直接改这一项");
          await prisma.auditLog.create({ data: { userId: 丙.id, userName: "d2-bing", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 60_000) } });
          const 有人 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
          expect((有人 as { 说明: Record<string, string> }).说明.budgetLevel).toMatch(/^d2-bing \d\d-\d\d \d\d:\d\d 改过，现在是「预算不足」。要改请找改它的 d2-bing 改回来，你也可以在项目画像里直接改这一项$/);
          expect((有人 as { 说明: Record<string, string> }).说明.budgetLevel).not.toContain("改成了");
        });

        it("7 ③ 改过「找谁 + 从哪改」：别人改的写「请找改它的 谁 改回来」；本人自己改的写「你」；失权的写入人也先找改它的人", async () => {
          await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          await prisma.auditLog.create({ data: { userId: 乙.id, userName: "d2-yi", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 60_000) } });
          const 自 = (await 取撤销态(我(), await 审号()))!;
          expect(自.指引.改过.budgetLevel).toMatch(/^你 \d\d-\d\d \d\d:\d\d 改过，现在是「预算不足」。要改请在项目画像里直接改这一项$/);
          await prisma.auditLog.create({ data: { userId: 丙.id, userName: "d2-bing", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 120_000) } });
          await 改角色("marketing_mgr");
          const 失权 = (await 取撤销态(我(), await 审号()))!;
          expect(失权.指引.改过.budgetLevel).toMatch(/^d2-bing \d\d-\d\d \d\d:\d\d 改过，现在是「预算不足」。请找改它的 d2-bing 改回来（在项目画像里改这一项）；他改不了的，找 系统管理员 在项目画像里直接改$/);
        });

        it("8 ② 推进「找谁退回」：现负责人名字看得到项目与否都写；系统管理员看别人的写第三人称", async () => {
          await 带推进();
          const 审 = await 审号();
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          // 乙（写入人）项目转走后：名字写出来
          const 转后 = (await 取撤销态(我(), 审))!;
          expect(转后.指引.推进).toBe("画像项请找 d2-bing 在项目画像里逐项直接改；这次推进的节点请找项目负责人 d2-bing（或系统管理员）在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退）");
          // 看不到项目：负责人名照写（P-界面-74 ①），和转走那句一致
          const 句 = 推进下一步({ 能管: false, 能看: false, 负责人名: "d2-bing", 能领: false, 自己放的: false });
          expect(句).toContain("请找项目负责人 d2-bing（或系统管理员）在项目页节点卡");
          expect(推进下一步({ 能管: false, 能看: false, 负责人名: null, 能领: false, 自己放的: false })).toContain("这次推进的节点请找项目负责人（或系统管理员）在项目页节点卡");
          expect(推进下一步({ 能管: false, 能看: true, 负责人名: "d2-bing", 能领: false, 自己放的: false })).toContain("这次推进的节点请找项目负责人 d2-bing（或系统管理员）在项目页节点卡");
          // 系统管理员看别人的：写「你有权限直接…，也可找项目负责人 X」
          expect(推进下一步({ 能管: true, 负责人名: "d2-bing", 能领: false, 自己放的: false })).toBe("画像项可在项目画像里逐项直接改；这次推进的节点你有权限直接在项目页节点卡的“更多”里点“退回上一步”（只能在同一大阶段内往前退，跨阶段不能退），也可找项目负责人 d2-bing 退");
        });

        it("10 R8 口径：拿回项目话写客户详情「更多操作」里的「项目转让」+ P-转-01 四种人；改过人就是现负责人合一句；公海去掉「也可请改它的」", () => {
          expect(拿回项目话).toBe("要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回");
          expect(拿回话(undefined)).toBe(拿回项目话);
          expect(拿回话({ id: "x" })).toBe(`${拿回项目话}；有争议走异议：到「转让与合并异议」页点「提异议」`);
          expect(拿回话({ 待裁定: true })).toBe(`${拿回项目话}；${待裁定半句}`);
          expect(拿回话({})).toBe(`${拿回项目话}；有争议走异议：到「转让与合并异议」页点「提异议」`);
          expect(拿回项目话).not.toContain("页头");
          expect(拿回项目话).not.toContain("有权限的上级");
          const 底 = { 能领: true, 自己放的: false, 现值: "预算不足", 能管: false, 能看: true, 谁: "d2-bing", 时: "11-29 10:00" };
          expect(改过下一步({ ...底, 负责人名: "d2-bing" })).toBe("d2-bing 11-29 10:00 改过，现在是「预算不足」。请找现在的负责人 d2-bing 在项目画像里改这一项");
          const 别 = 改过下一步({ ...底, 负责人名: "d2-zhang" });
          expect(别).toContain("请找改它的 d2-bing 改回来（在项目画像里改这一项）；他改不了的，找 d2-zhang 在项目画像里直接改");
          const 海 = 改过下一步({ ...底, 负责人名: null, 在公海: true });
          expect(海).toContain("项目在公海");
          expect(海).not.toContain("也可请改它的");
          expect(改过下一步({ ...底, 能看: false, 谁: undefined, 现值: "", 负责人名: "d2-bing" })).toBe("写入后又被改过，请找现在的负责人 d2-bing 在项目画像里改");
          expect(项目管不了话({ 能领: false, 自己放的: false, 负责人名: "d2-bing" }).下一步).toContain("「更多操作」里的「项目转让」");
        });

        it("9 ① 刷新后恢复的回执也带「项目已转给 谁 + 下一步」", async () => {
          // E-846：项目创建人永远能只读看自己建的项目；这里测「看不到」，先把创建人换成别人
          await prisma.project.update({ where: { id: 项目id }, data: { creatorId: (await 人("d2-ding")).id } });
          await 凭据();
          await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙.id } });
          const 们 = await 取恢复回执(乙, 项目id);
          expect(们).toHaveLength(1);
          expect(们[0].项目指引).toEqual({ 状态: "项目已转给 d2-bing，这里不能再退回", 下一步: "请找现在的负责人 d2-bing，请他在项目画像里直接改；要拿回项目走转让：由现在的负责人、他的直属上级、条线总管理或系统管理员，在客户详情右上角「更多操作」里的「项目转让」转回", 可看: false });
        });

        it("6 项目画像卡路径（取项目补画像记录们，销售本人视角）：改过项带「<人> <时间> 改过」", async () => {
          await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          await prisma.auditLog.create({ data: { userId: 丙.id, userName: "d2-bing", action: "update", entity: "Project", entityId: 项目id, summary: "编辑项目「QA项目」：改了预算能力", at: new Date(Date.now() + 60_000) } });
          const 卡 = (await 以谁的身份(乙.id, () => 取项目补画像记录们(项目id, 我())))[0];
          expect(卡.项态.budgetLevel).toBe("改过");
          expect(卡.指引.改过.budgetLevel).toMatch(/^d2-bing \d\d-\d\d \d\d:\d\d 改过，现在是「预算不足」。要改请找改它的 d2-bing 改回来，你也可以在项目画像里直接改这一项$/);
          // 根因（3706 实操）：限定层对非管理员只给自己的操作日志行，别人改的留痕要包 看全部 才读得到（这里的测试库没开组织规则、限定层不生效，钉源码）
          const 源 = fs.readFileSync(path.resolve(__dirname, "../src/lib/project/profile-receipts.ts"), "utf8");
          expect(源).toMatch(/取改动们 = async \(\) => 改动们 \?\?= await 看全部\(\(\) => prisma\.auditLog\.findMany\(/);
          expect(源).toMatch(/能看 \? await 谁改的/);
        });

        it("a 仍是负责人、只是角色变了没有编辑权：不说「已转给自己」，说找系统管理员", async () => {
          const r = await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足" });
          await 改角色("marketing_mgr");
          expect(await 撤回画像卡(我(), r.撤销 as never, ["priceSense"])).toEqual({ ok: false, error: "你现在不能改这个项目（角色变了），这里不能再退回。请找系统管理员在项目画像里直接改" });
          const 态 = (await 取撤销态(我(), await 审号()))!;
          expect(态.指引.项目).toEqual({ 状态: "你现在不能改这个项目（角色变了），这里不能再退回", 下一步: "请找系统管理员在项目画像里直接改" });
          expect(态.指引.改过.budgetLevel).toBe("现在是「预算不足」。要改请找系统管理员在项目画像里直接改这一项");
          expect(JSON.stringify(态.指引)).not.toContain("已转给");
        });

        it("c 逐项 / 整卡遇到「改过」：错误句只留事实，下一步只在说明里（界面各项下面显示一次）", async () => {
          const r = await 凭据();
          await 改项目画像(乙, 项目id, { budgetLevel: "预算不足", priceSense: "闻价止步" });
          const 逐 = await 撤回画像卡(我(), r.撤销 as never, ["budgetLevel"]);
          expect(逐).toMatchObject({ ok: false, 原因: "改过", error: "预算能力：这一项写入后又改过，不能退" });
          const 整 = await 撤回画像卡(我(), r.撤销 as never);
          expect(整).toMatchObject({ ok: false, 原因: "改过", error: "写入后这几项都又改过，不能退：预算能力、价格感知" });
          expect(Object.keys((整 as { 说明: object }).说明).sort()).toEqual(["budgetLevel", "priceSense"]);
        });

        it("d 编辑留痕只在真有「改过」项时才查（prisma 是代理拦不到调用，这里钉源码：懒取、不在入口无条件查）", async () => {
          const 源 = fs.readFileSync(path.resolve(__dirname, "..", "src/lib/project/profile-receipts.ts"), "utf8");
          expect(源).toMatch(/const 取改动们 = async \(\) => 改动们 \?\?= await 看全部\(\(\) => prisma\.auditLog\.findMany/);
          expect(源).not.toMatch(/const 改动们 = await prisma\.auditLog\.findMany/);
          // 没有改过项：照样出记录和项态，指引里没有改过
          await 凭据();
          const 态 = (await 取撤销态(我(), await 审号()))!;
          expect(态.项态).toEqual({});
          expect(态.指引.改过).toEqual({});
        });

        it("3 操作日志入口：系统管理员拿得到记录和下一步，本人 = false（界面不出按钮）；本人 = true", async () => {
          await 带推进();
          const 审 = await 审号();
          const 管 = await 人("d2-admin");
          await prisma.entMember.create({ data: { userId: 管.id, bizRole: "director" } });
          const 给管 = (await 取撤销态(管, 审))!;
          expect(给管).toMatchObject({ 本人: false, 可撤: false });
          expect(给管.指引.推进).toContain("点“退回上一步”");
          expect((await 取撤销态(我(), 审))!.本人).toBe(true);
        });
      });

      it("要退的项不在这次写入里 / 空列表：拒", async () => {
        const r = await 凭据();
        expect(await 撤回画像卡(我(), r.撤销 as never, ["demandStatus"])).toMatchObject({ ok: false });
        expect(await 撤回画像卡(我(), r.撤销 as never, [])).toMatchObject({ ok: false });
        expect(await 读()).toMatchObject({ budgetLevel: "预算充足", priceSense: "价格认可" });
      });
    });

    it("凭据不可信：别人的号 / 瞎填的号撤不了", async () => {
      const r = await 确认([条({})]);
      if (!r.ok) throw new Error("确认没成");
      expect(await 撤回画像卡({ id: 丙.id, name: "丙", role: "SALES" }, r.撤销 as never)).toMatchObject({ ok: false });
      expect(await 撤回画像卡(我(), { projectId: 项目id, 号: "00000000-0000-0000-0000-000000000000" })).toMatchObject({ ok: false });
      expect((await 读()).budgetLevel).toBe("预算充足");
    });
  });

  // 放在本组最后：vi.resetModules 之后再动态引的模块是新的一份，排在前面会串到别的用例
  // 首页动作和调用方各打一份代码时：把页面动作换成另载的那份（动作里先跑 写前），跑完换回原来的登记
  const 换动作 = async <T,>(另一份: boolean, fn: () => Promise<T>, 写前?: () => Promise<unknown>) => {
    const 口 = await import("@/lib/biz-core/page-acts");
    const g = globalThis as unknown as { __agentPageActs?: Parameters<typeof 口.登记页面动作>[0] };
    const 原登记 = g.__agentPageActs ?? null;
    if (另一份) vi.resetModules();
    const 动 = 另一份 ? await import("@/lib/project/profile") : { 改项目画像 };
    expect(动.改项目画像 !== 改项目画像).toBe(另一份);
    口.登记页面动作({ 改项目画像Action: async (id: string, patch: never) => { await 写前?.(); return 动.改项目画像(mocks.当前人, id, patch); } } as never);
    try { return await fn(); } finally { 口.登记页面动作(原登记); }
  };
  const 两份 = [["同一份代码", false], ["动作来自另一份代码", true]] as const;
  const 确认一项 = () => 做项目卡(卡([条({})]) as never, { ...乙, name: "乙" }, { ...DEFAULT_BUSINESS, projectMode: true } as never);

  it.each(两份)("确认（%s）：写成了要说写成、带撤销", async (_名, 另一份) => {
    const r = await 换动作(另一份, 确认一项);
    expect((await 读()).budgetLevel).toBe("预算充足");
    expect(r).toMatchObject({ ok: true, 撤销: { kind: "project_profile", projectId: 项目id } });
  });

  it.each(两份)("撤回画像（%s）：改回空、撤回有留痕", async (_名, 另一份) => {
    await 换动作(另一份, async () => {
      const r = await 确认一项();
      if (!r.ok) throw new Error(`确认没成：${r.error}`);
      expect((await 撤回画像卡({ ...乙, name: "乙" }, r.撤销 as never)).ok).toBe(true);
    });
    expect((await 读()).budgetLevel).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "ai_undo" } })).toBe(1);
  });

  it.each(两份)("只补空（%s）：写之前别人刚填的值不被盖", async (_名, 另一份) => {
    const r = await 换动作(另一份, 确认一项, () => prisma.project.update({ where: { id: 项目id }, data: { budgetLevel: "预算不足" } }));
    expect(r.ok).toBe(false);
    expect((await 读()).budgetLevel).toBe("预算不足");
  });
});

describe("入口接线（源码扫描）", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
  it("项目详情、客户页选了项目的沟通保存成功后发信号；售后回访不发；布局里只挂一份 Host", () => {
    expect(读("src/app/(app)/projects/[id]/ProjectDetail.tsx")).toMatch(/if \(!售后\) \{? ?请画像建议\(p\.id, r\.followUpId\)/);
    expect(读("src/app/(app)/customers/[id]/FollowUpForm.tsx")).toMatch(/请画像建议\(v\.projectId, r\.followUpId\)/);
    expect(读("src/app/(app)/layout.tsx").match(/<ProfileSuggestLazy \/>/g)).toHaveLength(1);
  });
  it("取建议走 route handler + fetch，不走 Server Action（Server Action 在浏览器里排队，会挡住别的保存）", () => {
    const host = 读("src/components/ProfileSuggestHost.tsx");
    expect(host).toMatch(/fetch\("\/api\/profile-suggest"/);
    expect(host).not.toMatch(/取画像建议Action/);
    expect(读("src/app/(app)/projects/actions.ts")).not.toMatch(/取画像建议/);
    expect(读("src/app/api/profile-suggest/route.ts")).toMatch(/export async function POST/);
    expect(读("src/lib/project/profile-suggest.ts")).toMatch(/不重发: true/);
  });
  it("卡层级和位置：用现成变量，在设置整页浮层之下、AI 浮标之上，dvh + 安全区，有关闭按钮和自动收起", () => {
    const css = 读全局样式();
    const 块 = css.slice(css.indexOf(".profile-suggest-float {"), css.indexOf(".profile-suggest-head {"));
    expect(块).toMatch(/z-index: calc\(var\(--z-sheet\) - 10\)/);
    expect(块).toMatch(/var\(--shadow-pop\)/);
    expect(块).toMatch(/100dvh/);
    expect(块).toMatch(/safe-area-inset-bottom/);
    expect(块).not.toMatch(/z-index: 1000|rgba\(|100vh/);
    const host = 读("src/components/ProfileSuggestHost.tsx");
    expect(host).toMatch(/aria-label="收起补画像建议"/);
    expect(host).toMatch(/setTimeout\(\(\) => 收掉/);
    expect(host).toMatch(/usePathname/);
  });
  it("手机窄屏：补画像来源句换到选项下面整行、一行省略号（不挤成竖条）；类名在组件、规则在所有宽度（不在媒体块）、不新增 !important", () => {
    const tsx = 读("src/components/ProjectProposalFields.tsx");
    expect(tsx).toMatch(/prop-f-v prop-f-src fulltext/);
    const css = 读全局样式();
    expect(tsx).toMatch(/prop-f\$\{block \? " prop-f-block" : ""\}\$\{wrapSrc \? " prop-f-wrapsrc" : ""\}/);
    expect(tsx).toMatch(/block wrapSrc>/);
    expect(tsx).toMatch(/!e\.metaKey && !e\.ctrlKey/);
    // 规则在所有宽度生效：不在任何 @media 行里、不用 :has；jsdom 量不了布局，实际宽度留给 3703 按 >767 / 375 实测
    const 规则行 = css.split("\n").filter((l) => /\.prop-f-block\.prop-f-wrapsrc|\.prop-f-block > \.prop-f-src \{ flex: 1 1 100%/.test(l));
    expect(规则行.length).toBe(2);
    for (const l of 规则行) expect(l.startsWith("@media")).toBe(false);
    expect(规则行.join("\n")).toMatch(/\.prop-f-block\.prop-f-wrapsrc \{ flex-wrap: wrap; \}/);
    expect(规则行.join("\n")).toMatch(/\.prop-f-block > \.prop-f-src \{ flex: 1 1 100%; \}/);
    expect(css).not.toContain(".prop-f-block:has(");
  });
  it("来源句所有宽度都一行省略（复用 .fulltext）、触屏点一下展开看全文、再点或点外面收起；不用行内 style / !important", () => {
    const tsx = 读("src/components/ProjectProposalFields.tsx");
    expect(tsx).toMatch(/function Src来源句\(/);
    expect(tsx).toMatch(/prop-f-v prop-f-src fulltext\$\{开 \? " is-open" : ""\}/);
    expect(tsx).toMatch(/aria-expanded=\{开\}/);
    expect(tsx).toMatch(/onClick=\{\(\) => set开\(!开\)\}/);
    expect(tsx).toMatch(/addEventListener\("pointerdown"/);
    expect(tsx).toMatch(/<Src来源句 text=\{`沟通里：\$\{c\.来源\}`\} title=\{c\.来源\} \/>/);
    const css = 读全局样式();
    const 行 = css.split("\n").find((l) => l.startsWith(".prop-f-block > .prop-f-src.is-open")) ?? "";
    expect(行).toMatch(/white-space: normal/);
    expect(行).not.toContain("!important");
    expect(css).toMatch(/\.fulltext,\s*\.clamp,\s*\.clamp-1 \{[^}]*white-space: nowrap/);
  });
  it("首页 AI 只认卡种类：不新增出卡工具", () => {
    expect(读("src/lib/agent/project-tools.ts")).not.toContain("project_profile");
    expect(读("src/lib/agent/project-proposals.ts")).toContain('"project_profile"');
  });
});
