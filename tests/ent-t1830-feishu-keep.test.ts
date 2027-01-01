/**
 * T-1830 乙：飞书确认卡点确认写成后留底（拟的稿 / 写进去的）。数据全是编的，固定时钟。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (orig) => ({ ...(await orig<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false, chatJSON: async () => ({ 建议: [] }) }));
vi.mock("@/lib/biz-core/required", async (orig) => ({ ...(await orig<object>()), 节点推进生效: () => false }));

import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 关留底连接 } from "@/lib/enterprise/ai-card-trace";
import type { Proposal } from "@/lib/agent/proposals";

const 现在 = 1_700_020_000_000;
const 号 = "ou_me";
const 话 = "客户说下周再看样品";
let 我 = "", 客户 = "", 另客户 = "", 项目 = "", 序 = 0, 写不成 = false, 撤不成 = false, 过了 = 0;
const 更新们: unknown[] = [];
const 依赖: 回调依赖 = {
  现在: () => 现在 + 过了,
  更新卡: async (_号, 卡) => { 更新们.push(卡); },
  写卡: async (_u, c) => {
    if (写不成) return { ok: false as const, error: "撞了" };
    if (c.kind !== "add_followup") return { ok: true as const, message: "已记" };
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: 话, status: "已完成", customerId: (c as { customerId: string }).customerId, ownerId: 我, createdAt: new Date(现在) } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: 客户, id: f.id } };
  },
  撤销: async (_u, f) => {
    if (撤不成) return { ok: false as const, error: "已被改过" };
    await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: new Date(现在) } });
    return { ok: true as const };
  },
};

async function 草稿行(模式: "写前确认" | "选人", 有卡 = true) {
  const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: 话, occurredAt: "", reason: "r" };
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++序}`, senderExternalId: 号, rawContent: "{}", status: "draft", customerId: 模式 === "写前确认" ? 客户 : null, draftJson: JSON.stringify({ 文: 话, 卡: 有卡 ? 卡 : null, 候选: [客户, 另客户], 原因: "" }) } });
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...初始态({ 模式, 客户名: "编的客户", 要点: 话, 附: [], 待办卡: [] }), 消息号 });
  return { id: 行.id, 消息号 };
}
async function 点(消息号: string, act: string, i?: number) {
  const r = await 处理卡片回调({
    header: { event_id: `ev${++序}`, event_type: "card.action.trigger" },
    event: { operator: { open_id: 号 }, action: { value: { act, ...(i !== undefined ? { i } : {}) }, tag: "button" }, context: { open_message_id: 消息号 } },
  }, 依赖);
  await r.后台;
  return r.响应.toast;
}
const 行们 = () => prisma.entAiCardTrace.findMany();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  开关.set("ai-card-trace", true);
  更新们.length = 0;
  写不成 = false;
  撤不成 = false;
  过了 = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "编的销售", title: "销售", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  const 建 = async (name: string) => {
    const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } })).id;
    await prisma.contact.create({ data: { customerId: id, name: "编的联系人", isPrimary: true } });
    return id;
  };
  客户 = await 建("编的客户");
  另客户 = await 建("编的另一家");
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 另客户, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await 关留底连接(); await prisma.$disconnect(); });

describe("飞书确认卡留底", () => {
  it("开关关着：一行不写，回话一样", async () => {
    const 开着 = await 点((await 草稿行("选人")).消息号, "pick", 0);
    await prisma.entAiCardTrace.deleteMany();
    开关.clear();
    const 关着 = await 点((await 草稿行("选人")).消息号, "pick", 0);
    expect(关着).toEqual(开着);
    expect(await 行们()).toEqual([]);
  });

  it("一字没改就确认：记没改；同一张卡点两次只记一次", async () => {
    const 行 = await 草稿行("选人");
    await 点(行.消息号, "pick", 0);
    await 点(行.消息号, "pick", 0);
    const t = await 行们();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ userId: 我, result: "确认", confirmMode: "人点", changed: "" });
    expect(t[0].cardNo.startsWith(`飞书:${行.id}:`)).toBe(true);
  });

  it("改了客户：记原来和改成的", async () => {
    await 点((await 草稿行("选人")).消息号, "pick", 1);
    const [t] = await 行们();
    expect(JSON.parse(t.changed)).toMatchObject({ customerId: { 原: 客户, 新: 另客户 } });
    expect(JSON.parse(t.card)).toMatchObject({ customerId: 客户, content: 话 });
  });

  it("留底写失败：确认照成、回话照旧", async () => {
    const 好 = await 点((await 草稿行("选人")).消息号, "pick", 0);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1830_no BEFORE INSERT ON "EntAiCardTrace" BEGIN SELECT RAISE(ABORT, 'no'); END`);
    await prisma.entAiCardTrace.deleteMany();
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const 行 = await 草稿行("选人");
      expect(await 点(行.消息号, "pick", 0)).toEqual(好);
      expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).followUpId).toBeTruthy();
      expect(await 行们()).toEqual([]);
    } finally {
      错.mockRestore();
      await prisma.$executeRawUnsafe(`DROP TRIGGER t1830_no`);
    }
  });

  it("写卡没成：不记", async () => {
    写不成 = true;
    await 点((await 草稿行("选人")).消息号, "pick", 0);
    expect(await 行们()).toEqual([]);
  });

  it("没有草稿卡：不记", async () => {
    await 点((await 草稿行("选人", false)).消息号, "pick", 0);
    expect(await 行们()).toEqual([]);
  });

  it("待办卡点记下：记一条没改", async () => {
    const 行 = await 草稿行("写前确认");
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: 话, status: "已完成", customerId: 客户, ownerId: 我 } });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "written", followUpId: f.id } });
    const 待办 = { id: "p1", kind: "add_plan", customerId: 客户, customerName: "x", subject: "寄样品", plannedAt: new Date(现在 + 86_400_000 * 3).toISOString(), reason: "r" } as unknown as Proposal;
    await 存态(行.id, { ...初始态({ 模式: "已写入", 客户名: "编的客户", 要点: 话, 附: [], 待办卡: [待办] }), 消息号: 行.消息号 });
    await 点(行.消息号, "todo");
    const t = await 行们();
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ kind: "add_plan", result: "确认", changed: "" });
  });

  const 记了 = async () => {
    const 行 = await 草稿行("选人");
    await 点(行.消息号, "pick", 0);
    return 行;
  };
  const 跟进撤了没 = async (id: string) => {
    const { followUpId } = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    return (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).status === "discarded";
  };

  it("确认后撤销成功：只有那条沟通改记撤销，同一张卡上的待办仍是确认；点两次只记一次", async () => {
    const 行 = await 记了();
    await prisma.entAiCardTrace.create({ data: { userId: 我, cardNo: `飞书:${行.id}:todo`, kind: "add_plan", card: "{}", result: "确认" } });
    await 点(行.消息号, "undo");
    expect(await 跟进撤了没(行.id)).toBe(true);
    const 看 = async () => (await prisma.entAiCardTrace.findMany({ orderBy: { kind: "asc" } })).map((t) => [t.kind, t.result, t.decidedAt?.getTime()]);
    const 一次 = await 看();
    expect(一次).toEqual([["add_followup", "撤销", 现在], ["add_plan", "确认", undefined]]);
    vi.setSystemTime(现在 + 1000);
    await 点(行.消息号, "undo");
    expect(await 看()).toEqual(一次);
  });

  it("撤销没成功（已被改过、过了时限）：留底不动", async () => {
    const 行 = await 记了();
    撤不成 = true;
    await 点(行.消息号, "undo");
    撤不成 = false;
    过了 = 11 * 60_000;
    await 点(行.消息号, "undo");
    expect(await 跟进撤了没(行.id)).toBe(false);
    expect((await 行们()).map((t) => t.result)).toEqual(["确认"]);
  });

  it("撤销时开关关着：留底一行不改", async () => {
    const 行 = await 记了();
    开关.clear();
    await 点(行.消息号, "undo");
    expect(await 跟进撤了没(行.id)).toBe(true);
    expect((await 行们()).map((t) => t.result)).toEqual(["确认"]);
  });

  it("留底写失败：撤销照常成功", async () => {
    const 行 = await 记了();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1830_noupd BEFORE UPDATE ON "EntAiCardTrace" BEGIN SELECT RAISE(ABORT, 'no'); END`);
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await 点(行.消息号, "undo");
      expect(await 跟进撤了没(行.id)).toBe(true);
      expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).status).toBe("discarded");
      expect((await 行们()).map((t) => t.result)).toEqual(["确认"]);
    } finally {
      错.mockRestore();
      await prisma.$executeRawUnsafe(`DROP TRIGGER t1830_noupd`);
    }
  });
});
