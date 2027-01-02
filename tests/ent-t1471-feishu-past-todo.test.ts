/** T-1471：飞书打字发的待办日子已过：卡上和回卡说明这条没记 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import dayjs from "dayjs";
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
/** 假 AI 这次要拟的待办（plannedAt 原样给，去不去日子走真代码） */
let 拟: { subject: string; plannedAt: string }[] = [];
let 客 = "";
/** 假 AI 认出的客户；清空 = 一位都没认出（走选人卡） */
let 认不出 = false;
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/agent/run", async (原) => ({
  ...(await 原<object>()),
  AI写不了: async () => null,
  runAgent: async () => {
    const { 去过期日子 } = await import("@/lib/agent/past-day");
    const 基 = 认不出 ? { customerId: "", customerName: "某客户" } : { customerId: 客, customerName: "星河示例电子" };
    return {
      proposals: [
        { id: "c0", kind: "add_followup", ...基, content: "聊了样品", subject: "回访", method: "电话沟通", reason: "刚通过电话" },
        ...拟.map((x, i) => 去过期日子({ id: `p${i}`, kind: "add_plan", ...基, method: "电话沟通", reason: "约好了", ...x }).卡),
      ],
    };
  },
}));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 过期句 } from "@/packs/feishu/lib/feishu-todo-past";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";

const T0 = 1_800_000_000_000; // 固定时钟（北京当天下午）
const 天 = (n: number) => new Date(T0 + n * 864e5).toISOString();
const 号 = "ou_me";
const 没记 = "待办的日子已经过了，这条待办没有记；要记请到客户页新建";
const 卡上话 = "日子已经过了，这条不会记";
const 原开关 = process.env.CRM_ENTERPRISE, 原地址 = process.env.ENT_PUBLIC_URL;
let 入卡 = "", 回卡 = "", 回执 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  process.env.CRM_ENTERPRISE = "1";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test";
  await resetDb();
  清回执记录();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set("home-paste-direct-write", true);
  开关.set("home-paste-confirm-first", true);
  入卡 = 回卡 = 回执 = "";
  拟 = [];
  认不出 = false;
  const 我 = (await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  客 = (await prisma.customer.create({ data: { name: "星河示例电子", phone: "13900001471", salesOwnerId: 我, contacts: { create: { name: "王工" } } } })).id;
  await prisma.project.create({ data: { customerId: 客, ownerId: 我, creatorId: 我, name: "项目甲", phase: "商机", node: "需求确认" } });
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关;
  if (原地址 === undefined) delete process.env.ENT_PUBLIC_URL; else process.env.ENT_PUBLIC_URL = 原地址;
  await prisma.$disconnect();
});

async function 发(发得出卡 = true, 话 = "刚和星河示例电子电话聊了样品，记一条待办", 另: object = {}) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "om_1", senderExternalId: 号, status: "pending", rawContent: JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text: 话 }) } } }) } });
  await 处理入站消息(行.id, {
    回执发: async (...a: unknown[]) => { 回执 += JSON.stringify(a); },
    卡: { 现在: () => T0, 发卡: async (_o, 卡) => { if (!发得出卡) throw new Error("不通"); 入卡 = JSON.stringify(卡); return "om_card"; } },
    ...另,
  });
  await new Promise((完) => setImmediate(完)); // 回执不等结果就返回，让它发完
}

/** 从给的那张卡上取这颗钮带的整个值，原样点一下 */
async function 点钮(卡文: string, act: string, 事件号: string, 依赖: object = {}) {
  let 值: unknown;
  JSON.parse(卡文, (_k, v) => { if (v && typeof v === "object" && (v as { act?: string }).act === act) 值 ??= v; return v; });
  expect(值).toBeTruthy();
  const r = await 处理卡片回调({
    header: { event_id: 事件号, event_type: "card.action.trigger" },
    event: { operator: { open_id: 号 }, action: { value: 值, tag: "button" }, context: { open_message_id: "om_card" } },
  }, { 现在: () => T0, 更新卡: async (_态, 卡) => { 回卡 = JSON.stringify(卡); }, ...依赖 });
  await r.后台;
}
const 点写入 = (事件号: string) => 点钮(入卡, "write", 事件号);

const 计划们 = async () => (await prisma.followPlan.findMany({ select: { subject: true }, orderBy: { subject: "asc" } })).map((p) => p.subject);
const 几次 = (文: string, 句: string) => 文.split(句).length - 1;
/** 写完的卡：待办行说一次没有记，卡底不再重复 */
const 只说一次 = (文: string) => { expect(几次(文, "日子已经过了")).toBe(1); expect(文).toContain("日子已经过了，没有记"); expect(文).not.toContain(没记); };

describe("飞书打字发的待办，日子已过", () => {
  it("一条已过：写前卡说明不会记；写完沟通照写，说一次没记、带去客户页", async () => {
    拟 = [{ subject: "回访确认样品结果", plannedAt: 天(-2) }];
    await 发();
    expect(入卡).toContain("回访确认样品结果");
    expect(入卡).toContain(卡上话);
    await 点写入("ev_1");
    expect(await prisma.followUp.count()).toBe(1);
    expect(await 计划们()).toEqual([]);
    只说一次(回卡);
    expect(回卡).toContain("去客户页");
    expect(回卡).toContain(`https://crm.example.test/customers/${客}`);
    expect(回卡).not.toContain("记下这条待办");
  });

  it("一过一没过：没过的照旧能记，过的说明", async () => {
    拟 = [{ subject: "确认样品", plannedAt: 天(-2) }, { subject: "发报价", plannedAt: 天(3) }];
    await 发();
    expect(几次(入卡, 卡上话)).toBe(1);
    await 点写入("ev_1");
    expect(回卡).toContain('"act":"todo"');
    只说一次(回卡);
    await 点钮(回卡, "todo", "ev_2");
    expect(await 计划们()).toEqual(["发报价"]);
  });

  it("今天早些时候的钟点：不算过去，照旧能记", async () => {
    拟 = [{ subject: "回电话", plannedAt: new Date(T0 - 3600_000).toISOString() }];
    await 发();
    expect(入卡).not.toContain(卡上话);
    await 点写入("ev_1");
    expect(回卡).toContain('"act":"todo"');
    expect(回卡).not.toContain("日子已经过了");
  });

  it("只讲以前的事、没拟待办：不出这句", async () => {
    await 发();
    await 点写入("ev_1");
    expect(await prisma.followUp.count()).toBe(1);
    expect(入卡 + 回卡).not.toContain("日子已经过了");
  });

  it("没写日期的待办：照旧，不当过去", async () => {
    拟 = [{ subject: "约演示", plannedAt: "" }];
    await 发();
    expect(入卡).toContain("没写日期");
    await 点写入("ev_1");
    expect(入卡 + 回卡).not.toContain("日子已经过了");
  });

  it("点两次写入：不重复写、不重复说", async () => {
    拟 = [{ subject: "回访确认样品结果", plannedAt: 天(-2) }];
    await 发();
    await 点写入("ev_1");
    await 点写入("ev_2");
    expect(await prisma.followUp.count()).toBe(1);
    expect(await prisma.followPlan.count()).toBe(0);
    只说一次(回卡);
  });

  it("发卡失败：文字回执也说这条待办不会记，不算进待办张数", async () => {
    拟 = [{ subject: "回访确认样品结果", plannedAt: 天(-2) }];
    await 发(false);
    expect(回执).toContain(`待办的${卡上话}`);
    expect(回执).not.toContain("待办卡");
  });

  it("直接写入、发卡失败：文字回执说沟通写了、待办没有记", async () => {
    开关.set("home-paste-confirm-first", false);
    拟 = [{ subject: "回访确认样品结果", plannedAt: 天(-2) }];
    await 发(false);
    expect([await prisma.followUp.count(), await prisma.followPlan.count()]).toEqual([1, 0]);
    expect(几次(回执, 没记)).toBe(1);
  });
});

describe("过期待办的其他场面", () => {
  const 过期的 = (subject: string) => ({ subject, plannedAt: 天(-2) });

  it("两条都过期：两行各说一次没记，不出记待办的钮", async () => {
    拟 = [过期的("确认样品"), 过期的("发报价")];
    await 发();
    expect(几次(入卡, 卡上话)).toBe(2);
    await 点写入("ev_1");
    expect(几次(回卡, "日子已经过了，没有记")).toBe(2);
    expect(几次(回卡, "日子已经过了")).toBe(2);
    expect(回卡).not.toContain('"act":"todo"');
    expect(await prisma.followPlan.count()).toBe(0);
  });

  it("直接写入出的卡：待办行说一次没记、带去客户页", async () => {
    开关.set("home-paste-confirm-first", false);
    拟 = [过期的("回访确认样品结果")];
    await 发();
    expect([await prisma.followUp.count(), await prisma.followPlan.count()]).toEqual([1, 0]);
    只说一次(入卡);
    expect(入卡).toContain("去客户页");
  });

  it("没认出客户、选人卡发不出去：文字回执也说这条不会记", async () => {
    认不出 = true;
    拟 = [过期的("回访确认样品结果")];
    await 发(false, "刚打完电话聊了样品，记一条待办");
    expect(await prisma.followUp.count()).toBe(0);
    expect(几次(回执, `待办的${卡上话}`)).toBe(1);
  });

  it("5 条能记加 1 条过期：卡上另说还有 1 条不会记 / 没有记", async () => {
    拟 = [...[1, 2, 3, 4, 5].map((n) => ({ subject: `事项${n}`, plannedAt: 天(n) })), 过期的("过期那件")];
    await 发();
    expect(入卡).not.toContain("过期那件");
    expect(几次(入卡, "另有 1 条日子已过、不会记")).toBe(1);
    await 点写入("ev_1");
    expect(几次(回卡, "另有 1 条日子已过、没有记")).toBe(1);
  });

  it("一条能记加一条过期：记待办时不当作同批多张", async () => {
    拟 = [过期的("确认样品"), { subject: "发报价", plannedAt: 天(3) }];
    await 发();
    await 点写入("ev_1");
    const 选项们: { 同批多张?: boolean }[] = [];
    await 点钮(回卡, "todo", "ev_2", { 写卡: async (...a: unknown[]) => { 选项们.push(a[3] as { 同批多张?: boolean }); return { ok: true }; } });
    expect(选项们.map((x) => !!x.同批多张)).toEqual([false]);
  });

  it("直接写入被拒：回执说没写入，也说这条待办不会记", async () => {
    开关.set("home-paste-confirm-first", false);
    拟 = [过期的("回访确认样品结果")];
    await 发(true, undefined, { 写卡: async () => ({ ok: false, error: "这位客户已转给别人" }) });
    expect(回执).toContain("但没写入：");
    expect(几次(回执, 卡上话)).toBe(1);
    expect([await prisma.followUp.count(), await prisma.followPlan.count()]).toEqual([0, 0]);
  });

  it("没配对外地址：出不了钮，说请到客户页新建", async () => {
    delete process.env.ENT_PUBLIC_URL;
    拟 = [过期的("回访确认样品结果")];
    await 发();
    await 点写入("ev_1");
    只说一次(回卡);
    expect(回卡).toContain("要记请到客户页新建");
    expect(回卡).not.toContain("去客户页");
  });

  it("撤回后再点旧卡上的写入：被拒、不重复写", async () => {
    拟 = [过期的("回访确认样品结果")];
    await 发();
    await 点写入("ev_1");
    // 跟进和日志的时间是数据库按真实时间填的，拨到固定时钟上撤回窗口才算得对
    await prisma.followUp.updateMany({ data: { createdAt: new Date(T0) } });
    await prisma.auditLog.updateMany({ data: { at: new Date(T0) } });
    await 点钮(回卡, "undo", "ev_2");
    expect(await prisma.followUp.count({ where: { deletedAt: null } })).toBe(0);
    const 撤后 = await prisma.followUp.count();
    回卡 = "";
    await 点写入("ev_3");
    expect([await prisma.followUp.count(), await prisma.followPlan.count()]).toEqual([撤后, 0]);
    expect(回卡).not.toContain("已写入跟进");
  });
});

describe("文字转发后选客户补拟（T-1899）", () => {
  it("过了日子的约定记着原日子、说不会记；没说哪天的照旧留空", async () => {
    const { 默认出卡 } = await import("@/packs/feishu/lib/feishu-direct");
    拟 = [{ subject: "回访确认样品结果", plannedAt: 天(-2) }, { subject: "约演示", plannedAt: "" }];
    const 我 = await prisma.user.findFirstOrThrow({ where: { email: "me@t.local" } });
    const { 卡们 } = await 默认出卡({ 文: "客户：前天下午回访", 我: { id: 我.id, name: 我.name, email: 我.email, role: "SALES", title: "" } as never, 客户: { id: 客, 名: "星河示例电子" }, 围: true, 转发: true });
    const 待办 = 卡们.filter((c) => c.kind === "add_plan") as { plannedAt?: string; 过期日?: string }[];
    expect(待办.map((c) => [c.plannedAt, c.过期日])).toEqual([["", 天(-2)], ["", undefined]]);
    expect(过期句(卡们, false)).toContain("这条不会记");
  });
});

describe("去过期日子留不留原日子", () => {
  const 卡 = { kind: "add_plan", plannedAt: 天(-2) };
  it("飞书打字发的：清日期、记下原日子；别的入口不记", async () => {
    const p = await import("@/lib/agent/past-day");
    const 记 = (p as { 记过期?: <T>(f: () => T) => T }).记过期;
    expect(记).toBeTypeOf("function");
    expect(记!(() => p.去过期日子(卡, dayjs(T0)).卡)).toEqual({ kind: "add_plan", plannedAt: "", 过期日: 卡.plannedAt });
    expect(p.去过期日子(卡, dayjs(T0)).卡).toEqual({ kind: "add_plan", plannedAt: "" });
  });
});
