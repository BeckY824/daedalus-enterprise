/**
 * 客户级 AI 材料里的钱数：看不到金额的人（市场管理看下级建、别人负责的项目），送模型的整段提示词和回给界面的内容都不带钱数；
 * 总管理、负责人、协作人、教练一字不抹。真库、真限定层；模型换成假的（记提示词）。数据全是编的。
 */
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 词: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<typeof import("@/lib/llm")>()),
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => {
    mocks.词.push(prompt);
    return { story: "经过", current: "现在 [1]", talkingPoints: ["谈一谈 [1]"], risks: [], message: "你好" };
  },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import { draftWakeup } from "@/app/(app)/dashboard/ai";
import { draftInvite } from "@/app/(app)/channels/ai";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import type { ReactElement } from "react";
import type { StepEvent } from "@/lib/ai-steps";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

/** 每处材料各放一个认得出的数 */
const 钱 = ["58111", "31222", "70333", "12444", "88555", "9666", "43777", "456,789", "61999"];
const 固定基准 = 20000 * 86400e3;
let 总管: 人, 市管: 人, 中: 人, 下: 人, 负责: 人, 协作: 人, 教练: 人;
let 客户: string, 已交付客户: string, 多项目客户: string;

// 战前速览是按授权和开关开的功能：测试里注入开着
const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } }));
const 还原开关 = 注入开关读取((k) => (k === "prebrief" ? true : undefined));

/** 一位客户配齐各处的钱数；项目另造 */
async function 造带钱客户(name: string) {
  const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责.id, remark: "预算 70333元" } })).id;
  await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "对方还价 61999元", customerId: id, ownerId: 市管.id, occurredAt: new Date(固定基准 - 2 * 86400e3) } });
  await prisma.followUp.create({ data: { type: "PHONE", title: "合同额 43777元", content: "报价 58111元", customerId: id, ownerId: 负责.id, occurredAt: new Date(固定基准 - 86400e3), source: { create: { text: "原话：定金 31222元" } } } });
  await prisma.task.create({ data: { title: "催尾款 12444元", customerId: id, ownerId: 负责.id } });
  await prisma.followPlan.create({ data: { subject: "谈总价 88555元", method: "电话沟通", plannedAt: new Date(固定基准), customerId: id, ownerId: 负责.id } });
  await prisma.contract.create({ data: { customerId: id, amount: 456789, signedAt: new Date(固定基准 - 86400e3) } });
  return id;
}
/** 下级建、销售负责（金额对市场管理遮）的项目；协作人挂在上面 */
async function 造遮项目(customerId: string, 改: { result?: string; updatedAt: Date }) {
  const p = await prisma.project.create({ data: { name: "编造老项目", customerId, ownerId: 负责.id, creatorId: 下.id, phase: "商机", node: "方案报价", ...改 } });
  await prisma.projectMember.create({ data: { projectId: p.id, userId: 协作.id, inviteStatus: "JOINED" } });
  await prisma.project.update({ where: { id: p.id }, data: { updatedAt: 改.updatedAt } }); // 加成员会把项目顶到最新，摆回去
}

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  市管 = await 造人("shiguan", "marketing_mgr");
  中 = await 造人("zhong", "market", 市管.id);
  下 = await 造人("xiaji", "market", 中.id);
  负责 = await 造人("fuze", "sales");
  协作 = await 造人("xiezuo", "sales");
  教练 = await 造人("jiaolian", "coach");
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 负责.id, remark: "预算 70333元" } })).id;
  const 项目 = (await prisma.project.create({ data: { name: "编造项目", customerId: 客户, ownerId: 负责.id, creatorId: 下.id, phase: "商机", node: "方案报价", nextStepText: "确认定金 9666元", nextStepAt: new Date(固定基准) } })).id;
  await prisma.projectMember.create({ data: { projectId: 项目, userId: 协作.id, inviteStatus: "JOINED" } });
  const f = await prisma.followUp.create({
    data: { type: "PHONE", title: "合同额 43777元", content: "报价 58111元", customerId: 客户, ownerId: 负责.id, occurredAt: new Date(固定基准 - 86400e3), source: { create: { text: "原话：定金 31222元" } } },
  });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "方案报价" } });
  // 市场管理隔级：客户跟进只看得到本人记的（P-看-04），给一条自己记的、不挂项目的
  await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "对方还价 61999元", customerId: 客户, ownerId: 市管.id, occurredAt: new Date(固定基准 - 2 * 86400e3) } });
  await prisma.task.create({ data: { title: "催尾款 12444元", customerId: 客户, ownerId: 负责.id } });
  await prisma.followPlan.create({ data: { subject: "谈总价 88555元", method: "电话沟通", plannedAt: new Date(固定基准), customerId: 客户, ownerId: 负责.id } });
  await prisma.contract.create({ data: { customerId: 客户, amount: 456789, signedAt: new Date(固定基准 - 86400e3) } });
  已交付客户 = await 造带钱客户("编造交付客户");
  await 造遮项目(已交付客户, { result: "成功交付", updatedAt: new Date(固定基准) });
  多项目客户 = await 造带钱客户("编造多项目客户");
  await 造遮项目(多项目客户, { updatedAt: new Date(固定基准 - 100 * 86400e3) });
  for (let i = 0; i < 51; i++) await prisma.project.create({ data: { name: `编造新项目${i}`, customerId: 多项目客户, ownerId: 下.id, creatorId: 下.id, phase: "商机", node: "方案报价", updatedAt: new Date(固定基准 + i * 1000) } });
  // 新项目是下级自己负责的：市场管理看得到、不遮
  // 夹具自证：该遮的那个排在最末（50 个以后）
  const 排 = await prisma.project.findMany({ where: { customerId: 多项目客户 }, select: { ownerId: true }, orderBy: { updatedAt: "desc" } });
  expect(排.findIndex((p) => p.ownerId === 负责.id)).toBe(51);
});
afterAll(() => { 还原授权(); 还原开关(); vi.unstubAllEnvs(); });
beforeEach(() => { mocks.词.length = 0; });

/** 智能总结：提示词、回给界面的摘录、流式每一段 */
async function 简报(u: 人, id = 客户) {
  const 段: StepEvent[] = [];
  const r = await 以(u, () => generateBrief({ customerId: id }, (e) => void 段.push(e as StepEvent)));
  expect(r).toMatchObject({ ok: true });
  return { 词: mocks.词.join("\n"), 界面: JSON.stringify([r, 段]) };
}
const 首页读客户 = (u: 人, id = 客户) => 以(u, () => TOOLS.find((x) => x.name === "get_customer")!.run({ id }, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] as never[] }));
async function 速览(u: 人, id: string) {
  mocks.词.length = 0;
  await 以(u, () => 生成战前速览({ customerId: id }, u.id));
  expect(mocks.词.length).toBe(1);
  return mocks.词.join("");
}
async function 客户页签约(u: 人, id: string) {
  const el = (await 以(u, () => CustomerPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never))) as ReactElement<{ customer: { signedAmount: number; signedTotals: unknown }; contracts: unknown[] }>;
  return { 合计: el.props.customer.signedAmount, 分币种: el.props.customer.signedTotals, 各笔: el.props.contracts };
}
const 带钱的 = (s: string) => 钱.filter((x) => s.includes(x) || s.includes(x.replace(",", "")));

describe("看不到金额的人，AI 材料里不带金额", () => {
  it("市场管理隔级：智能总结提示词、摘录、流式都没有钱数", async () => {
    const { 词, 界面 } = await 简报(市管);
    expect(词).toContain("[金额]");
    expect(带钱的(词)).toEqual([]);
    expect(带钱的(界面)).toEqual([]);
  });

  it("市场管理隔级：首页读客户没有钱数", async () => {
    const r = await 首页读客户(市管);
    expect(r.records?.length).toBeGreaterThan(0);
    expect(带钱的(JSON.stringify(r))).toEqual([]);
  });

  it("市场管理隔级：唤醒话术、转介绍邀约的提示词没有钱数", async () => {
    for (const 做 of [() => draftWakeup({ customerId: 客户, reason: "久未联系" }), () => draftInvite({ customerId: 客户 })]) {
      mocks.词.length = 0;
      expect(await 以(市管, 做)).toMatchObject({ ok: true });
      expect(mocks.词.join("")).toContain("[金额]");
      expect(带钱的(mocks.词.join(""))).toEqual([]);
    }
  });

  for (const [名, 谁] of [["总管理", () => 总管], ["负责人", () => 负责], ["协作人", () => 协作], ["教练", () => 教练]] as const) {
    it(`${名}：照原样，一处不抹`, async () => {
      const { 词, 界面 } = await 简报(谁());
      expect(词).not.toContain("[金额]");
      expect(界面).not.toContain("[金额]");
      // 沟通挂在项目上，四种身份都看得到
      for (const x of ["58111", "31222", "70333", "456,789"]) expect(词).toContain(x);
      expect(界面).toContain("31222");
      const r = JSON.stringify(await 首页读客户(谁()));
      expect(r).not.toContain("[金额]");
      expect(r).toContain("70333");
    });
  }

  for (const [名, 哪位] of [["只剩已交付项目", () => 已交付客户], ["该遮的项目排在 50 个以后", () => 多项目客户]] as const) {
    it(`${名}：智能总结、首页读客户、唤醒、邀约都没有钱数`, async () => {
      const { 词, 界面 } = await 简报(市管, 哪位());
      expect(词).toContain("[金额]");
      expect(带钱的(词)).toEqual([]);
      expect(带钱的(界面)).toEqual([]);
      expect(带钱的(JSON.stringify(await 首页读客户(市管, 哪位())))).toEqual([]);
      for (const 做 of [() => draftWakeup({ customerId: 哪位(), reason: "久未联系" }), () => draftInvite({ customerId: 哪位() })]) {
        mocks.词.length = 0;
        expect(await 以(市管, 做)).toMatchObject({ ok: true });
        expect(带钱的(mocks.词.join(""))).toEqual([]);
      }
    });
  }

  it("市场管理隔级：战前速览按客户进入没有钱数（进行中、已交付、50 个以后）", async () => {
    for (const id of [客户, 已交付客户, 多项目客户]) {
      const 词 = await 速览(市管, id);
      expect(词).toContain("[金额]");
      expect(带钱的(词)).toEqual([]);
    }
  });

  it("客户页已签约：看不到金额的人不下发，看得到的照旧", async () => {
    for (const id of [客户, 已交付客户, 多项目客户]) {
      expect(await 客户页签约(市管, id)).toEqual({ 合计: 0, 分币种: [], 各笔: [] });
      for (const u of [总管, 负责]) {
        const r = await 客户页签约(u, id);
        expect(r.合计).toBe(456789);
        expect(r.各笔).toHaveLength(1);
      }
    }
  });

  it("看得到金额的四种人：已交付、多项目客户也一处不抹", async () => {
    for (const id of [已交付客户, 多项目客户]) for (const u of [总管, 负责, 协作, 教练]) {
      mocks.词.length = 0;
      const { 词, 界面 } = await 简报(u, id);
      expect(词).not.toContain("[金额]");
      expect(界面).not.toContain("[金额]");
      expect(词).toContain("70333");
      expect(JSON.stringify(await 首页读客户(u, id))).not.toContain("[金额]");
    }
  });
});
