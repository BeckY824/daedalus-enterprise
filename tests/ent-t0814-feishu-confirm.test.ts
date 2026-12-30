/**
 * T-0814：飞书认客户卡点「写入」/ 选客户写成后也补项目画像。数据全是编的，固定时钟。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const mocks = vi.hoisted(() => ({ 模型次数: 0, 抛: false, 不挂项目: false, 等模型时: undefined as (() => Promise<void>) | undefined }));
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (orig) => ({ ...(await orig<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async () => {
    mocks.模型次数++;
    await mocks.等模型时?.();
    if (mocks.抛) throw new Error("模型挂了");
    return { 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "客户说预算充足" }] };
  },
}));
vi.mock("@/lib/project/required", async (orig) => ({ ...(await orig<object>()), 节点推进生效: () => false }));

import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 存态持锁, 读卡片态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import type { Proposal } from "@/lib/agent/proposals";

const 现在 = 1_700_000_000_000;
const 号 = "ou_me";
const 话 = "客户说预算充足，老板和采购一起定，半年内采购";
let 我 = "", 客户 = "", 项目 = "", 序 = 0;
const 更新们: unknown[] = [];
const 依赖: 回调依赖 = {
  现在: () => 现在,
  更新卡: async (_号, 卡) => { 更新们.push(卡); },
  撤销: async (_u, f) => { await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: new Date(现在) } }); return { ok: true as const }; },
  写卡: async (_u, c) => {
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String((c as { content?: string }).content), status: "已完成", customerId: 客户, ownerId: 我 } });
    if (!mocks.不挂项目) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: 客户, id: f.id } };
  },
};

async function 草稿行(模式: "写前确认" | "选人") {
  const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: 话, occurredAt: "", reason: "r" } as unknown as Proposal;
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++序}`, senderExternalId: 号, rawContent: "{}", status: "draft", customerId: 模式 === "写前确认" ? 客户 : null, draftJson: JSON.stringify({ 文: 话, 卡, 候选: [客户], 原因: "x" }) } });
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...初始态({ 模式, 客户名: "编的客户", 要点: 话, 附: [], 待办卡: [] }), 消息号 });
  return { id: 行.id, 消息号 };
}
const 点 = (消息号: string, act: string, i?: number) => ({
  header: { event_id: `ev${++序}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 号 }, action: { value: { act, ...(i !== undefined ? { i } : {}) }, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 跑 = async (事件: Record<string, unknown>) => { const r = await 处理卡片回调(事件, 依赖); await r.后台; if (r.响应.toast.type === "error") throw new Error(r.响应.toast.content); return r.响应.toast; };
// 企业版按身份过滤读取：断言里的读也要带本人身份
const 预算 = () => 以谁的身份(我, async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).budgetLevel);
const 沟通数 = () => 以谁的身份(我, async () => prisma.followUp.count());
const 态 = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  更新们.length = 0;
  Object.assign(mocks, { 模型次数: 0, 抛: false, 不挂项目: false, 等模型时: undefined });
  我 = (await prisma.user.create({ data: { email: "me", name: "编的销售", title: "销售", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 我 } })).id;
  await prisma.contact.create({ data: { customerId: 客户, name: "编的联系人", isPrimary: true } });
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("确认写入后补画像", () => {
  it.each([["write", "写前确认"], ["pick", "选人"]] as const)("%s：写成后填空项，换卡说填了什么", async (act, 模式) => {
    开关.set("home-paste-confirm-first", true);
    const 行 = await 草稿行(模式);
    await 跑(点(行.消息号, act, act === "pick" ? 0 : undefined));
    expect(await 预算()).toBe("预算充足");
    expect((await 态(行.id)).已填话).toContain("已填进项目「编的项目」");
    expect(更新们).toHaveLength(2);
    expect(JSON.stringify(更新们[0])).not.toContain("已填进");
    expect(JSON.stringify(更新们[1])).toContain("已填进");
  });
  it("连点两下：沟通一条、只填一次", async () => {
    const 行 = await 草稿行("写前确认");
    const [a, b] = [点(行.消息号, "write"), 点(行.消息号, "write")];
    await 跑(a);
    await 跑(a);
    await 跑(b);
    expect([await 沟通数(), mocks.模型次数]).toEqual([1, 1]);
  });
  it("开关关着不请模型，只记沟通", async () => {
    开关.set("home-paste-autofill", false);
    const 行 = await 草稿行("写前确认");
    await 跑(点(行.消息号, "write"));
    expect([await 沟通数(), mocks.模型次数, await 预算()]).toEqual([1, 0, null]);
    expect((await 态(行.id)).模式).toBe("已写入");
  });
  it("模型报错：沟通照写成，卡上不报错", async () => {
    mocks.抛 = true;
    const 行 = await 草稿行("写前确认");
    await 跑(点(行.消息号, "write"));
    expect([await 沟通数(), await 预算()]).toEqual([1, null]);
    expect(更新们).toHaveLength(1);
    expect(JSON.stringify(更新们[0])).not.toContain("没有成功");
  });
  it("画像已有值：不覆盖，卡上不多说", async () => {
    await 以谁的身份(我, async () => prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算不足" } }));
    const 行 = await 草稿行("写前确认");
    await 跑(点(行.消息号, "write"));
    expect([await 沟通数(), await 预算()]).toEqual([1, "预算不足"]);
    expect((await 态(行.id)).已填话).toBeUndefined();
    expect(更新们).toHaveLength(1);
  });
  it("沟通没挂项目：只记沟通，不请模型", async () => {
    mocks.不挂项目 = true;
    const 行 = await 草稿行("写前确认");
    await 跑(点(行.消息号, "write"));
    expect([await 沟通数(), mocks.模型次数, await 预算()]).toEqual([1, 0, null]);
    expect(更新们).toHaveLength(1);
  });
  it("补完之前沟通被撤销：卡停在已撤销", async () => {
    const 行 = await 草稿行("写前确认");
    mocks.等模型时 = async () => { await 跑(点(行.消息号, "undo")); };
    await 跑(点(行.消息号, "write"));
    const 末 = await 态(行.id);
    expect([mocks.模型次数, 末.终, 末.已填话, await 预算()]).toEqual([1, "撤销", undefined, null]);
    expect(JSON.stringify(更新们.at(-1))).not.toContain("已填进");
  });
  it("画像还没补完就点「记下这条待办」：补完重画后待办回执还在（T-1460）", async () => {
    const 行 = await 草稿行("写前确认");
    const 待办 = { id: "p1", kind: "add_plan", customerId: 客户, customerName: "x", subject: "寄样品", plannedAt: "", reason: "r" } as unknown as Proposal;
    await 存态(行.id, { ...(await 态(行.id)), 待办卡: [待办] });
    mocks.等模型时 = async () => { mocks.等模型时 = undefined; await 跑(点(行.消息号, "todo")); };
    await 跑(点(行.消息号, "write"));
    const 末卡 = JSON.stringify(更新们.at(-1));
    expect(末卡).toContain("已填进项目「编的项目」");
    expect(末卡.split("已记下 1 条待办").length - 1).toBe(1);
    expect(更新们.map((c) => JSON.stringify(c).split("已记下 1 条待办").length - 1).filter((n) => n > 1)).toEqual([]);
  });
  it("等模型时又点了别的、比补画像晚收尾：「已填进」那句还在", async () => {
    const 行 = await 草稿行("写前确认");
    mocks.等模型时 = async () => { await 存态(行.id, { ...(await 态(行.id)), 忙: 1, 忙主: "另一次点击" }); };
    await 跑(点(行.消息号, "write"));
    const { 已填话: 那句, 忙: _忙, 忙主: _主, ...旧态 } = await 态(行.id);
    expect(那句).toContain("已填进");
    const 新态 = { ...旧态 };
    expect(await 存态持锁(行.id, 新态, "另一次点击")).toBe(true);
    expect([(await 态(行.id)).已填话, (新态 as { 已填话?: string }).已填话]).toEqual([那句, 那句]);
  });
  it("等模型时卡已落终态（沟通还在）：画像照填，卡不再改", async () => {
    const 行 = await 草稿行("写前确认");
    mocks.等模型时 = async () => { await 存态(行.id, { ...(await 态(行.id)), 终: "已变动" }); };
    await 跑(点(行.消息号, "write"));
    expect(await 预算()).toBe("预算充足");
    expect((await 态(行.id)).已填话).toBeUndefined();
    expect(更新们).toHaveLength(1);
  });
});
