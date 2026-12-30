/** T-1418：一次记几条待办只许一张算改期；飞书没写成的换上新标记，再点能记进去。时钟固定注入。 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 归改期 } from "@/lib/agent/plan-order";
import type { Proposal } from "@/lib/agent/proposals";
import { 北京日 } from "./helpers/beijing-date";

const T0 = 1_800_000_000_000;
const 号 = "ou_me";
const 刻 = (n: number) => new Date(`${北京日(new Date(T0 + n * 864e5))}T10:00:00+08:00`);
let 我 = "", 客 = "", 项 = "", 末卡 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  开关.clear();
  开关.set("feishu-inbound", true);
  我 = (await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13900001418", salesOwnerId: 我 } })).id;
  项 = (await prisma.project.create({ data: { customerId: 客, ownerId: 我, creatorId: 我, name: "项目甲", phase: "商机", node: "需求确认", nextStepText: "上门拜访", nextStepAt: 刻(1) } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 标 = (事 = "上门拜访", n = 1) => ({ 项目: 项, 事, 时: 刻(n).toISOString() });
const 卡 = (subject: string, n: number, 补: Record<string, unknown> = {}) =>
  ({ id: subject, kind: "add_plan", customerId: "c", customerName: "编造公司", subject, plannedAt: 刻(n).toISOString(), method: "电话沟通", reason: "约好了", ...补 }) as unknown as Proposal;
const 带的 = (们: Proposal[]) => 们.filter((c) => (c as { 改下一步?: unknown }).改下一步).map((c) => c.id);

describe("归改期", () => {
  const m = { 改下一步: { 项目: "p", 事: "上门拜访", 时: "t" } };
  const 归 = (...们: Proposal[]) => 带的(归改期(们));
  it("各格", () => {
    expect(归(卡("出报价", 1, m), 卡("上门拜访（改到晚一天）", 2, m))).toEqual(["上门拜访（改到晚一天）"]);
    expect(归(卡("出报价", 1, m), 卡("上门", 2))).toEqual(["上门"]);
    expect(归(卡("出报价", 1, m), 卡("发合同", 2, m))).toEqual([]);
    expect(归(卡("上门量尺", 1, { 改下一步: { 项目: "p", 事: "上门", 时: "t" } }), 卡("上门演示", 2, { 改下一步: { 项目: "p", 事: "上门", 时: "t" } }))).toEqual([]);
    expect(归(卡("出报价", 1, m), 卡("发合同", 2, m),卡("上门拜访", 3, m))).toEqual(["上门拜访"]);
    expect(归(卡("去现场看看", 2, m))).toEqual(["去现场看看"]);
    expect(归(卡("出报价", 1, m), 卡("发合同", 2))).toEqual(["出报价"]);
    expect(归(卡("出报价", 1, m), 卡("上门拜访", 2, { customerId: "d", 改下一步: { 项目: "q", 事: "上门拜访", 时: "t" } }))).toEqual(["出报价", "上门拜访"]);
    const 空 = { 改下一步: { 项目: "p", 事: "", 时: "t" } };
    expect(归(卡("出报价", 1, 空), 卡("上门", 2, 空))).toEqual([]);
  });
});

describe("飞书记下这条待办", () => {
  let 行id = "", 消息号 = "", 次 = 0;
  async function 发卡(待办卡: Proposal[]) {
    const 原话 = "客户问上门能不能晚一天 / 我先出报价给您，上门改到后天 / 好的";
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: 原话, status: "已完成", customerId: 客, ownerId: 我 } });
    行id = (await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: f.id, senderExternalId: 号, rawContent: "{}", status: "confirmed", customerId: 客, followUpId: f.id } })).id;
    消息号 = `om_${行id}`;
    await 存态(行id, { ...初始态({ 模式: "已写入", 客户名: "编造公司", 要点: 原话, 附: [], 待办卡, 写入内容: 原话 }), 消息号 });
  }
  async function 点(依赖: Partial<Parameters<typeof 处理卡片回调>[1]> = {}) {
    const r = await 处理卡片回调({
      header: { event_id: `ev_${++次}_${行id}`, event_type: "card.action.trigger" },
      event: { operator: { open_id: 号 }, action: { value: { act: "todo" }, tag: "button" }, context: { open_message_id: 消息号 } },
    }, { ...依赖, 现在: () => T0, 更新卡: async (_态, c) => { 末卡 = JSON.stringify(c); } });
    await r.后台;
  }
  const 下一步 = async () => { const p = await prisma.project.findUniqueOrThrow({ where: { id: 项 } }); return [p.nextStepText, p.nextStepAt?.toISOString()]; };
  const 计划 = async () => (await prisma.followPlan.findMany({ where: { customerId: 客 } })).map((x) => [x.subject, x.plannedAt.toISOString()]).sort();
  const 同事改 = (n: number) => prisma.project.update({ where: { id: 项 }, data: { nextStepText: "寄样品", nextStepAt: 刻(n) } });

  it("两张都带标记：上门改日子，报价另记一条，各有各的日子", async () => {
    await 发卡([卡("出报价", 2, { 改下一步: 标() }), 卡("上门拜访（改到晚一天）", 3, { 改下一步: 标() })]);
    await 点();
    // 近的当下一步、远的进客户计划（T-1364）；上门的日子改到了第 3 天
    expect(await 下一步()).toEqual(["出报价", 刻(2).toISOString()]);
    expect(await 计划()).toEqual([["上门拜访（改到晚一天）", 刻(3).toISOString()]]);
  });

  it("一张退回：同批都不写、卡上说清现状；再点一次两张都在", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 卡("出报价", 4)]);
    await 同事改(2);
    await 点();
    expect(末卡).toContain("现在的下一步是「寄样品」");
    expect(末卡).toContain("同批其余跟进计划这次也没记");
    expect(末卡).not.toContain("写了");
    expect(await 计划()).toEqual([]);
    expect((await 下一步())[0]).toBe("寄样品");
    await 点();
    expect(末卡).toContain("已记下 2 条待办");
    const 全 = [...(await 计划()).map(([x]) => x), (await 下一步())[0]];
    expect([全.filter((x) => x === "出报价").length, 全.filter((x) => x === "上门拜访").length]).toEqual([1, 1]);
  });

  it("回执：报价比上门早说下一步是报价；上门比报价早说下一步是上门", async () => {
    await 发卡([卡("出报价", 2), 卡("上门拜访", 3, { 改下一步: 标() })]);
    await 点();
    expect(末卡).toContain("下一步现在是「出报价」");
    expect(末卡).toContain("改记成了客户跟进计划");
    await prisma.followPlan.deleteMany({ where: { customerId: 客 } });
    await prisma.project.update({ where: { id: 项 }, data: { nextStepText: "上门拜访", nextStepAt: 刻(1) } });
    await 发卡([卡("出报价", 5), 卡("上门拜访", 3, { 改下一步: 标() })]);
    await 点();
    expect(末卡).toContain("下一步现在是「上门拜访」");
    expect(末卡).toContain("其中 1 条不比项目下一步更近");
  });
  it("只一条、同事刚改过日子：第一次说现状，又改再说一次，之后记进去；再点和连点不记两条", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() })]);
    for (const n of [2, 5]) {
      await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: 刻(n) } });
      await 点();
      expect(末卡).toContain("现在的下一步是「上门拜访」");
      expect(await 下一步()).toEqual(["上门拜访", 刻(n).toISOString()]);
    }
    await Promise.all([点(), 点()]);
    await 点();
    expect(await 下一步()).toEqual(["上门拜访", 刻(3).toISOString()]);
    expect(await 计划()).toEqual([]);
  });

  it("只一条、同事换成了别的事：再点记进去，两件都在", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() })]);
    await 同事改(2);
    await 点();
    expect(末卡).toContain("两件都留");
    await 点();
    const 全 = [...(await 计划()).map(([x]) => x), (await 下一步())[0]];
    expect(全.sort()).toEqual(["上门拜访", "寄样品"]);
  });

  it("审1：正常两张，回执不许说没有另建客户计划", async () => {
    await 发卡([卡("出报价", 2, { 改下一步: 标() }), 卡("上门拜访（改到晚一天）", 3, { 改下一步: 标() })]);
    await 点();
    expect(await 计划()).toHaveLength(1);
    expect(末卡).not.toContain("没有另建客户跟进计划");
  });
  it("审2：同事只把上门往后挪，同批报价更近；上门不许留两份", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 卡("出报价", 4)]);
    await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: 刻(5) } });
    for (let i = 0; i < 3; i++) await 点();
    const 全 = [...(await 计划()).map(([x]) => x), (await 下一步())[0]];
    expect(全.filter((x) => x === "上门拜访")).toHaveLength(1);
  });
  it("审3：原来那件已办完，同批还有一张；再点一次就该记进去", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 卡("出报价", 4)]);
    await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: null, nextStepText: null } });
    for (let i = 0; i < 2; i++) await 点();
    const 全 = [...(await 计划()).map(([x]) => x), (await 下一步())[0]];
    expect(全.sort()).toEqual(["上门拜访", "出报价"].sort());
  });
  it("二审1：同事已把上门改到同一刻，报价更近；回执只许说一件下一步", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 卡("出报价", 2)]);
    await prisma.project.update({ where: { id: 项 }, data: { nextStepAt: 刻(3) } });
    await 点();
    expect((await 下一步())[0]).toBe("出报价");
    expect(末卡.split("下一步现在是").length - 1).toBe(1);
    expect(末卡).toContain("下一步现在是「出报价」");
    expect((await 计划()).filter(([x]) => x === "上门拜访")).toHaveLength(1);
  });
  it("两个项目各写一件：各说各的", async () => {
    await 发卡([卡("出报价", 2), 卡("发合同", 3)]);
    const 果 = [{ 项目: "p1", 项目话: "甲那句" }, { 项目: "p2", 项目话: "乙那句" }];
    await 点({ 写卡: async () => ({ ok: true, message: "", ...果.shift()! }) });
    expect(末卡).toContain("下一步现在是「出报价」：甲那句");
    expect(末卡).toContain("下一步现在是「发合同」：乙那句");
  });
  it("二审2：计划卡退回、另两张别种卡一成一败；说清现状和另有几条没写成", async () => {
    const 待 = (id: string) => ({ ...卡(id, 4), kind: "add_todo" }) as unknown as Proposal;
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 待("寄资料"), 待("订会议室")]);
    await 同事改(2);
    await 点({ 写卡: async (_我, c) => (c.id === "寄资料" ? { ok: true, message: "" } : c.id === "订会议室" ? { ok: false, error: "会议室那条没权限" } : { ok: false, error: "现在的下一步是「寄样品」", 改下一步: { 项目: 项, 事: "寄样品", 时: 刻(2).toISOString() } }) });
    expect(末卡).toContain("现在的下一步是「寄样品」");
    expect(末卡).toContain("另有 1 条没写成：会议室那条没权限");
    expect(末卡).not.toContain("别的待办已记下");
  });
  it("计划卡退回、别的都写成：照旧说别的待办已记下", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), { ...卡("寄资料", 4), kind: "add_todo" } as unknown as Proposal]);
    await 同事改(2);
    await 点({ 写卡: async (_我, c) => (c.id === "寄资料" ? { ok: true, message: "" } : { ok: false, error: "现在的下一步是「寄样品」", 改下一步: { 项目: 项, 事: "寄样品", 时: 刻(2).toISOString() } }) });
    expect(末卡).toContain("别的待办已记下");
    expect(末卡).not.toContain("条没写成");
  });
  it("两张退回之后连点两下：只写一份", async () => {
    await 发卡([卡("上门拜访", 3, { 改下一步: 标() }), 卡("出报价", 4)]);
    await 同事改(2);
    await 点();
    await Promise.all([点(), 点()]);
    const 全 = [...(await 计划()).map(([x]) => x), (await 下一步())[0]];
    expect([全.filter((x) => x === "出报价").length, 全.filter((x) => x === "上门拜访").length]).toEqual([1, 1]);
  });
  it("二审3：日子已过的那张不写、说清，其余照写，再点不重记", async () => {
    await 发卡([卡("上门拜访", -1, { 改下一步: 标() }), 卡("出报价", 4)]);
    await 点();
    expect(末卡).toContain("另有 1 条没写成");
    await 点();
    expect(await 计划()).toEqual([["出报价", 刻(4).toISOString()]]);
    expect((await 下一步())[0]).toBe("上门拜访");
  });
});
