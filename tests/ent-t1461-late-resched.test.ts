/** T-1461：客户后来才定下的飞书聊天，说了改日子要改到原来那件。时钟固定注入。 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 票 = new Map<string, string>();
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (票.has(k) ? { value: 票.get(k) } : undefined), set: (k: string, v: string) => void 票.set(k, v), delete: (k: string) => void 票.delete(k) }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));

import { createSession } from "@/lib/auth";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 初始态, 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 清别家补拟 } from "@/packs/feishu/lib/feishu-late-plan-state";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import type { Proposal } from "@/lib/agent/proposals";
import { 北京日 } from "./helpers/beijing-date";

const T0 = 1_800_000_000_000;
const 号 = "ou_me";
const 刻 = (n: number, 点 = "10:00") => new Date(`${北京日(new Date(T0 + n * 864e5))}T${点}:00+08:00`).toISOString();
const 模块 = "../src/packs/feishu/lib/feishu-late-resched"; // 走变量引入：旧代码上入口用例照样能跑红
let 我 = "", 客 = "", 项 = "", 次 = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  票.clear(); 清回执记录(); 清认人缓存();
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  我 = (await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13900001461", salesOwnerId: 我, contacts: { create: { name: "王工" } } } })).id;
  项 = (await prisma.project.create({ data: { customerId: 客, ownerId: 我, creatorId: 我, name: "项目甲", phase: "商机", node: "需求确认", nextStepText: "寄样品", nextStepAt: new Date(刻(1, "14:00")) } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 卡 = (subject: string, 补: Record<string, unknown> = {}) =>
  ({ id: subject, kind: "add_plan", customerId: 客, customerName: "编造公司", subject, plannedAt: 刻(3), method: "电话沟通", reason: "约好了", ...补 }) as unknown as Proposal;
type 计划卡 = Proposal & { 原有?: { 客户: string; 标: { 项目: string; 事: string; 时: string } }; 改下一步?: unknown; plannedAt: string };
const 记 = async (们: Proposal[] = [卡("寄样品")]) =>
  (await (await import(/* @vite-ignore */ 模块)).记原有(们, { 客户id: 客, 我id: 我 })) as 计划卡[];
const 带的 = async (们?: Proposal[]) => (await 记(们)).filter((c) => c.原有).map((c) => c.id);

describe("记下原来那条", () => {
  it("同一件、日子不同：记事、时刻、项目；卡上原本的不动", async () => {
    const [c] = await 记();
    expect(c.原有).toEqual({ 客户: 客, 标: { 项目: 项, 事: "寄样品", 时: 刻(1, "14:00") } });
    expect([c.改下一步, c.plannedAt]).toEqual([undefined, 刻(3)]);
  });
  it("不是一件事、日子相同、模型已标改期：不记", async () => {
    expect(await 带的([卡("出报价")])).toEqual([]);
    expect(await 带的([卡("寄样品", { plannedAt: 刻(1) })])).toEqual([]);
    expect(await 带的([卡("寄样品", { 改下一步: { 项目: 项, 事: "寄样品", 时: 刻(1) } })])).toEqual([]);
  });
  it("两张各自对得上：各记各的", async () => {
    expect(await 带的([卡("寄样品"), 卡("寄样品给工厂")])).toEqual(["寄样品", "寄样品给工厂"]);
  });
  it("两个进行中项目、公海、没有项目：不记", async () => {
    const 另 = await prisma.project.create({ data: { customerId: 客, ownerId: 我, creatorId: 我, name: "项目乙", phase: "商机", node: "需求确认" } });
    expect(await 带的()).toEqual([]);
    await prisma.project.delete({ where: { id: 另.id } });
    await prisma.project.update({ where: { id: 项 }, data: { pooledAt: new Date(T0) } });
    expect(await 带的()).toEqual([]);
    await prisma.project.delete({ where: { id: 项 } });
    expect(await 带的()).toEqual([]);
  });
  it("换客户：别位记的去掉；同一位照旧", async () => {
    const 态 = 初始态({ 模式: "写前确认", 客户名: "编造公司", 要点: "", 附: [], 待办卡: await 记() });
    expect((清别家补拟(态, 客).待办卡[0] as 计划卡).原有).toBeTruthy();
    expect((清别家补拟(态, "别位").待办卡[0] as 计划卡).原有).toBeUndefined();
  });
});

describe("两条入口", () => {
  const 文 = "—— " + 北京日(new Date(T0)) + " ——\n10:30 王工：样品能改到周五寄吗\n10:32 销售甲：可以，改到周五寄";
  const 更新们: string[] = [];
  const 依赖 = {
    回执发: async () => {},
    卡: { 现在: () => T0, 发卡: async () => "om_x", 更新卡: async (_h: string, c: unknown) => { 更新们.push(JSON.stringify(c)); } },
    识图: async () => null,
    认人: { 查: async () => ({ ok: true as const, openId: 号 }) },
    接口: { 取消息: async () => [], 取资源: async () => new Uint8Array() },
  };
  async function 选人卡(候选: string[]) {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `pk${++次}`, senderExternalId: 号, rawContent: "{}", status: "draft", receivedAt: new Date(T0 - 60_000), draftJson: JSON.stringify({ 文, 卡: null, 候选, 原因: "没认出" }) } });
    await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "聊了样品", 附: [], 待办卡: [卡("寄样品", { customerId: "" })] }), 消息号: "om_card" });
    更新们.length = 0;
    return 行.id;
  }
  const 读 = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
  async function 点(act: string, 值: Record<string, unknown> = {}) {
    const r = await 处理卡片回调({
      header: { event_id: `ev_${++次}`, event_type: "card.action.trigger" },
      event: { operator: { open_id: 号 }, action: { value: { act, ...值 }, tag: "button" }, context: { open_message_id: "om_card" } },
    }, { 现在: () => T0, 更新卡: async (_态, c) => { 更新们.push(JSON.stringify(c)); } });
    await r.后台;
  }
  const 下一步 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项 } })).nextStepAt?.toISOString();

  it("回客户名：记下原来那条，没点之前不写", async () => {
    const id = await 选人卡([]);
    const 回 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++次}`, senderExternalId: 号, status: "pending", receivedAt: new Date(T0), rawContent: JSON.stringify({ event: { sender: { sender_id: { open_id: 号 } }, message: { message_id: `om_${次}`, message_type: "text", content: JSON.stringify({ text: "编造公司" }) } } }) } });
    await 处理入站消息(回.id, 依赖);
    expect(((await 读(id)).待办卡[0] as 计划卡).原有?.标.项目).toBe(项);
    expect(await 下一步()).toBe(刻(1, "14:00"));
  });

  async function 点选写入(id: string) {
    await 点("pick", { i: 0, v: (await 读(id)).选版 ?? null });
    const 钮 = /"value":(\{"act":"write"[^}]*\})/.exec(更新们.at(-1)!)?.[1];
    if ((await 读(id)).模式 === "写前确认" && 钮) await 点("write", JSON.parse(钮));
  }
  it("点选客户后什么都不点：原来那条不动", async () => {
    const id = await 选人卡([客]);
    await 点选写入(id);
    expect(((await 读(id)).待办卡[0] as 计划卡).原有?.标.项目).toBe(项);
    expect(await 下一步()).toBe(刻(1, "14:00"));
    expect(await prisma.followPlan.count({ where: { customerId: 客 } })).toBe(0);
  });

  const 态卡 = () => 更新们.at(-1)!;
  async function 写好() {
    const id = await 选人卡([客]);
    await 点选写入(id);
    return id;
  }
  const 项目下一步 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项 } })).nextStepText;
  const 计划数 = () => prisma.followPlan.count({ where: { customerId: 客 } });

  it("点「改成这个日子」：只剩原来那条、日子换了", async () => {
    await 写好();
    expect(态卡()).toContain("原来有一条：寄样品");
    expect(态卡()).toContain("另记一条");
    expect(态卡()).not.toContain("记下这条待办");
    await 点("move", { i: 0 });
    expect([await 下一步(), await 项目下一步(), await 计划数()]).toEqual([刻(3), "寄样品", 0]);
    expect(态卡()).not.toContain("改成这个日子");
  });
  it("点「另记一条」：原来那条不动，多一条", async () => {
    await 写好();
    await 点("todo", { i: 0 });
    expect([await 下一步(), await 计划数()]).toEqual([刻(1, "14:00"), 1]);
  });
  it("原来那条被改掉：点改不写，说明并留「另记一条」", async () => {
    const id = await 写好();
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: "打电话", nextStepAt: new Date(刻(5)) } });
    await 点("move", { i: 0 });
    expect([await 下一步(), await 计划数()]).toEqual([刻(5), 0]);
    expect(态卡()).toContain("原来那条已经变了");
    expect(态卡()).toContain("另记一条");
    expect(态卡()).not.toContain("改成这个日子");
    expect((await 读(id)).已记待办).toBeFalsy();
    await 点("todo", { i: 0 });
    expect((await 读(id)).已记待办).toBe(true);
  });
  it("连点两次只写一次", async () => {
    await 写好();
    await 点("todo", { i: 0 });
    await 点("todo", { i: 0 });
    await 点("move", { i: 0 });
    expect([await 下一步(), await 计划数()]).toEqual([刻(1, "14:00"), 1]);
  });

  async function 网页挑(id: string) {
    await createSession(我);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: 我 } });
    const r = await 页上挑客户写入({ id: 我, name: u.name, email: u.email, role: u.role, title: "", avatar: null } as never, id, 客, { 卡: 依赖.卡 as never, 现在: () => T0 });
    票.clear();
    expect(r.ok).toBe(true);
  }
  for (const 角色 of ["director", "sales"]) {
    it(`网页消息页挑客户（${角色}）：有那一行和两颗钮，点改生效`, async () => {
      await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: 角色 } });
      忘掉企业版范围();
      await 网页挑(await 选人卡([客]));
      expect(态卡()).toContain("原来有一条：寄样品");
      expect(态卡()).toContain("改成这个日子");
      expect(态卡()).toContain("另记一条");
      expect(await 下一步()).toBe(刻(1, "14:00"));
      await 点("move", { i: 0 });
      expect([await 下一步(), await 计划数()]).toEqual([刻(3), 0]);
    });
  }
  const 另一位 = async () => (await prisma.customer.create({ data: { name: "编造二号公司", phone: "13900001462", salesOwnerId: 我, contacts: { create: { name: "李工" } } } })).id;
  it("换选另一位客户：旧的那行去掉", async () => {
    const 别客 = await 另一位();
    await prisma.project.create({ data: { customerId: 别客, ownerId: 我, creatorId: 我, name: "项目丙", phase: "商机", node: "需求确认", nextStepText: "出报价", nextStepAt: new Date(刻(2)) } });
    const id = await 选人卡([客, 别客]);
    // 写前确认态（认定了客户、还没写）直接摆出来
    const 待办卡 = await 记([卡("寄样品")]);
    expect(待办卡[0].原有).toBeTruthy();
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { customerId: 客 } });
    await 存态(id, { ...(await 读(id)), 模式: "写前确认", 客户名: "编造公司", 待办卡 });
    await 点("notthis");
    const 候 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).候选 as string[];
    await 点("pick", { i: 候.indexOf(别客), v: (await 读(id)).选版 ?? null });
    expect((await 读(id)).待办卡[0].customerId).toBe(别客);
    expect(((await 读(id)).待办卡[0] as 计划卡).原有).toBeUndefined();
    expect((await 读(id)).模式).not.toBe("写前确认");
    expect(态卡()).not.toContain("原来有一条");
  });
  async function 别人() {
    const id = (await prisma.user.create({ data: { email: "b@t.local", name: "销售乙", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    return id;
  }
  for (const 场面 of ["转走", "进公海"]) {
    it(`挂着时项目${场面}：点改不写，说明原因`, async () => {
      await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } });
      忘掉企业版范围();
      await 写好();
      await prisma.project.update({ where: { id: 项 }, data: 场面 === "转走" ? { ownerId: await 别人() } : { pooledAt: new Date(T0) } });
      忘掉企业版范围();
      const 前 = 更新们.length;
      await 点("move", { i: 0 });
      expect([await 下一步(), await 计划数()]).toEqual([刻(1, "14:00"), 0]);
      expect(更新们.length).toBeGreaterThan(前);
      expect(态卡()).toContain(场面 === "转走" ? "只有项目负责人能改项目的下一步" : "在公海或已有结局");
      expect(态卡()).not.toContain("改成这个日子");
      expect(态卡()).toContain("另记一条");
    });
  }
  it("挂着时原来那条删掉：点改不写，收掉改日子的钮", async () => {
    await 写好();
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: null, nextStepAt: null } });
    await 点("move", { i: 0 });
    expect([await 下一步(), await 计划数()]).toEqual([undefined, 0]);
    expect(态卡()).toContain("原来那条已经变了");
    expect(态卡()).not.toContain("改成这个日子");
    expect(态卡()).toContain("另记一条");
  });
  it("项目转走后点「另记一条」：记不上，原因写在卡上", async () => {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    const id = await 写好();
    await prisma.project.update({ where: { id: 项 }, data: { ownerId: await 别人() } });
    忘掉企业版范围();
    await 点("todo", { i: 0 });
    expect([await 下一步(), await 计划数(), (await 读(id)).已记待办 ?? false]).toEqual([刻(1, "14:00"), 0, false]);
    expect(态卡()).toContain("没有成功：待办没写成：");
  });
  it("首次就认出客户的卡：点写入后有那一行和两颗钮", async () => {
    const id = await 选人卡([客]);
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { customerId: 客 } });
    await 存态(id, { ...(await 读(id)), 模式: "写前确认", 客户名: "编造公司", 待办卡: [卡("寄样品")] });
    await 点("write");
    expect((await 读(id)).模式).not.toBe("写前确认");
    expect(态卡()).toContain("原来有一条：寄样品");
    expect(态卡()).toContain("改成这个日子");
    expect(态卡()).toContain("另记一条");
    expect(await 下一步()).toBe(刻(1, "14:00"));
  });
  it("别人的项目：不写那一行", async () => {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } });
    await prisma.project.update({ where: { id: 项 }, data: { ownerId: await 别人() } });
    忘掉企业版范围();
    await 写好();
    expect(态卡()).not.toContain("原来有一条");
    expect(态卡()).not.toContain("改成这个日子");
  });
  it("一张卡两条待办都对上：各有一行和钮；先改一条，另一条提示已经变了", async () => {
    const id = await 选人卡([客]);
    await 存态(id, { ...(await 读(id)), 待办卡: [卡("寄样品", { customerId: "" }), 卡("寄样品给工厂", { customerId: "", plannedAt: 刻(4) })] });
    await 点选写入(id);
    expect(态卡().match(/原来有一条/g)).toHaveLength(2);
    expect(态卡().match(/改成这个日子/g)).toHaveLength(2);
    await 点("move", { i: 0 });
    expect(await 下一步()).toBe(刻(3));
    await 点("move", { i: 1 });
    expect([await 下一步(), await 计划数()]).toEqual([刻(3), 0]);
    expect(态卡()).toContain("原来那条已经变了");
  });
  async function 写好事(subject: string) {
    const id = await 选人卡([客]);
    await 存态(id, { ...(await 读(id)), 待办卡: [卡(subject, { customerId: "" })] });
    await 点选写入(id);
    return id;
  }
  it("点改只换日子：事情的文字留原文，不用卡上的字", async () => {
    await 写好事("去电问样品收到没有");
    await 点("move", { i: 0 });
    expect([await 下一步(), await 项目下一步(), await 计划数()]).toEqual([刻(3), "寄样品", 0]);
  });
  it("原来那条带金额：点改后库里文字不变", async () => {
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: "寄样品 报价3万元" } });
    await 写好事("寄样品");
    await 点("move", { i: 0 });
    expect([await 下一步(), await 项目下一步()]).toEqual([刻(3), "寄样品 报价3万元"]);
  });

  /** 跟进和 AI 卡留痕的时间取的是真实时间，对齐到固定时钟（撤销认 10 分钟内、认留痕） */
  async function 点撤销(id: string) {
    const { followUpId } = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    await prisma.followUp.update({ where: { id: followUpId! }, data: { createdAt: new Date(T0 - 30_000) } });
    await prisma.auditLog.updateMany({ where: { action: "ai_apply", entityId: "add_followup" }, data: { at: new Date(T0 - 30_000) } });
    await 点("undo");
  }
  const 撤后 = async (id: string) => (await 读(id)).撤后话 ?? "";
  async function 旧沟通(at: string) {
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "上次聊样品", status: "已完成", customerId: 客, ownerId: 我, createdAt: new Date(T0 - 864e5) } });
    await prisma.entFollowUpMeta.create({ data: { followUpId: f.id, projectId: 项, code: "GT-1461", nextAt: new Date(at) } });
    return async () => (await prisma.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: f.id } })).nextAt?.toISOString();
  }
  const 句 = "前面记下的待办还留着";
  it("T-1530 改日子没写成再撤销：什么都没记，不该说", async () => {
    const id = await 写好();
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: "打电话", nextStepAt: new Date(刻(5)) } });
    await 点("move", { i: 0 });
    await 点撤销(id);
    expect([(await 读(id)).终, await 计划数()]).toEqual(["撤销", 0]);
    expect(态卡()).not.toContain(句);
  });
  it("T-1530 改日子成了再撤销：日子已退回，不该说", async () => {
    const id = await 写好();
    await 点("move", { i: 0 });
    await 点撤销(id);
    expect([(await 读(id)).终, await 下一步(), await 计划数()]).toEqual(["撤销", 刻(1, "14:00"), 0]);
    expect(态卡()).not.toContain(句);
  });
  it("T-1530 另记一条再撤销：计划还在，要说", async () => {
    const id = await 写好();
    await 点("todo", { i: 0 });
    await 点撤销(id);
    expect([(await 读(id)).终, await 计划数()]).toEqual(["撤销", 1]);
    expect(态卡()).toContain(句);
  });
  it("T-1530 记进项目下一步再撤销：下一步还在，要说", async () => {
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: null, nextStepAt: null } });
    const id = await 写好();
    await 点("todo");
    expect([await 下一步(), await 项目下一步()]).toEqual([刻(3), "寄样品"]);
    await 点撤销(id);
    expect([(await 读(id)).终, await 下一步(), await 项目下一步()]).toEqual(["撤销", 刻(3), "寄样品"]);
    expect(态卡()).toContain(句);
  });
  const 网页撤 = async (id: string) => {
    const { followUpId } = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    await prisma.followUp.update({ where: { id: followUpId! }, data: { createdAt: new Date(T0 - 30_000) } });
    await prisma.auditLog.updateMany({ where: { action: "ai_apply", entityId: "add_followup" }, data: { at: new Date(T0 - 30_000) } });
    await createSession(我);
    const { 页上撤销 } = await import("@/packs/feishu/lib/feishu-page-flow");
    const u = await prisma.user.findUniqueOrThrow({ where: { id: 我 } });
    return 页上撤销(u as never, id, { 现在: () => T0, 卡: { 更新卡: async (_h: unknown, c: unknown) => void 更新们.push(JSON.stringify(c)) } as never });
  };
  for (const [动, 说] of [["todo", "前面记下的待办还留着"], ["move", ""]] as const) {
    it(`T-1530 网页上撤销（${动}）：另记过的说待办还留着，只改过日子的不说`, async () => {
      const id = await 写好();
      await 点(动, { i: 0 });
      const r = await 网页撤(id);
      expect(r).toMatchObject({ ok: true, message: 说 ? expect.stringContaining(`已撤销这条跟进。${说}`) : "已撤销这条跟进" });
    });
  }
  for (const [名, 天] of [["原日子没到", 1], ["原日子已过期", -2]] as const) {
    it(`撤销沟通（${名}）：下一步和跟进里的下次时间退回改前`, async () => {
      const 原 = 刻(天, "14:00");
      await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: new Date(原) } });
      const 下次 = await 旧沟通(原);
      const id = await 写好();
      await 点("move", { i: 0 });
      expect([await 下一步(), await 下次()]).toEqual([刻(3), 刻(3)]);
      await 点撤销(id);
      expect((await 读(id)).终).toBe("撤销");
      expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: 项, action: "update", summary: { contains: "撤销飞书沟通时退回" } } })).toBe(1);
      expect([await 下一步(), await 下次(), await 项目下一步()]).toEqual([原, 原, "寄样品"]);
      expect(await 撤后(id)).not.toContain("下一步日子没退回");
    });
  }
  it("撤销沟通时下一步被人改过：不动，提醒看一眼", async () => {
    const id = await 写好();
    await 点("move", { i: 0 });
    await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: new Date(刻(6)) } });
    await 点撤销(id);
    expect((await 读(id)).终).toBe("撤销");
    expect(await 下一步()).toBe(刻(6));
    expect(await 撤后(id)).toContain("下一步日子没退回，请看一眼");
    expect(态卡()).toContain("下一步日子没退回，请看一眼");
  });
});
