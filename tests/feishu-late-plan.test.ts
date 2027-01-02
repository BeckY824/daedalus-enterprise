/**
 * T-1255 点选客户后补拟待办、没拟出要说一句。真测试库 + 假模型；收到时刻和时钟都固定注入，数据全是编造的。
 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
/** 假模型给的计划日期；默认是年份写错的那个 */
let 模型日 = "1999-01-05";
let 模型卡 = {};
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("@/lib/agent/run", async (原) => ({
  ...(await 原<object>()),
  // 默认出卡 走到模型这一步：回一张年份写错的计划卡，过一遍真的 去过期日子（今天固定）
  runAgent: async () => {
    const { 去过期日子 } = await import("@/lib/agent/past-day");
    const dayjs = (await import("dayjs")).default;
    return { proposals: [去过期日子({ kind: "add_plan", plannedAt: 模型日, ...模型卡 }, dayjs(new Date(10954 * 86_400_000 + 7_200_000))).卡] };
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 真写入链（applyProposal → saveFollowUp）要认得当前人：身份取自测试里建的那位销售
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => ({ id: 我, name: "becky", email: "me", role: "SALES", title: "" }),
}));

import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态, 画卡, AI总限毫秒 } from "@/packs/feishu/lib/feishu-card-flow";
import { 约了时间, 没拟出话 } from "@/packs/feishu/lib/feishu-late-plan-state";
import { 处理入站消息, 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 按回复认客户 } from "@/packs/feishu/lib/feishu-reply-name";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 入站串行队列 } from "@/packs/feishu/lib/feishu-events";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const T0 = 1_800_000_000_000;
/** 固定的收到时刻：1999-12-15（周三） */
const 收到 = new Date(10940 * 86_400_000 + 7_200_000);
const 原文 = "星河贸易有限公司：下周三前要报价";
const 号我 = "ou_me";
let 我 = "";
let 客户 = "";
let seq = 0;
const 更新们: unknown[] = [];
const 写过: Proposal[] = [];
const 问过: { 文: string; 客户?: { id: string } }[] = [];
/** 点卡那天（T0）之后一周：过了的日子点了不写（T-1394） */
const 计划日 = 北京日(T0 + 7 * 86_400_000);
const 计划卡 = () => ({ id: "p1", kind: "add_plan", customerId: 客户, customerName: "x", subject: "给报价", plannedAt: 计划日, method: "微信", reason: "r" }) as unknown as Proposal;
const 跟进卡 = () => ({ id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 拟出 = async (问: { 文: string; 客户?: { id: string } }) => (问过.push(问), { 卡们: [跟进卡(), 计划卡()] });
const 拟不出 = async (问: { 文: string }) => (问过.push(问), { 卡们: [跟进卡()] });
const 依赖 = (额外: Partial<回调依赖> = {}): 回调依赖 => ({
  现在: () => T0,
  更新卡: async (_号, 卡) => { 更新们.push(卡); },
  写卡: async (_u, c) => {
    写过.push(c);
    if (c.kind === "add_plan") return { ok: true as const, message: "已记" } as never;
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "聊了报价", status: "已完成", customerId: (c as { customerId: string }).customerId, ownerId: 我 } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: f.customerId, id: f.id } };
  },
  出卡: 拟出,
  ...额外,
});
const 点 = (消息号: string, act: string, 值: Record<string, unknown> = {}) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 号我 }, action: { value: { act, ...值 }, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 跑 = async (事件: Record<string, unknown>, 依 = 依赖()) => { const r = await 处理卡片回调(事件, 依); await r.后台; return r.响应.toast; };
const 读 = async (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 态of = async (id: string) => 读卡片态((await 读(id)).draftJson)!;
const 末卡 = () => JSON.stringify(更新们.at(-1));
const 钮值 = (卡: unknown, 名: string): Record<string, unknown> | undefined => {
  if (!卡 || typeof 卡 !== "object") return undefined;
  const o = 卡 as { name?: string; behaviors?: { value?: Record<string, unknown> }[] };
  if (o.name === 名) return o.behaviors?.[0]?.value;
  for (const y of Object.values(卡)) { const r = 钮值(y, 名); if (r) return r; }
};

async function 选人行() {
  const 草 = { 文: 原文, 卡: 跟进卡(), 候选: [客户], 原因: "没能认出" };
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify(草), receivedAt: 收到 } });
  const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "选", 附: [], 收: { 文: 原文, 时: 收到 } });
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...态, 消息号 });
  return { 行, 消息号 };
}

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.clear();
  更新们.length = 0;
  写过.length = 0;
  问过.length = 0;
  开关.set("feishu-inbound", true);
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("约了时间", () => {
  it("只认晚于收到那天的；上周、过去、没分隔行的聊天包不认", () => {
    const 日 = "1999-12-15";
    expect(约了时间(原文, 日, false)).toBe(true);
    expect(约了时间("明天给样品", 日, false)).toBe(true);
    for (const 文 of ["上周三答应的样品", "上个周三说过", "昨天聊了", "今天聊了", "周三那次很顺", "只是问价"]) expect(约了时间(文, 日, false), 文).toBe(false);
    expect(约了时间(原文, 日, true)).toBe(false);
    expect(约了时间(`—— 1999-12-14 ——\n${原文}`, 日, true)).toBe(true);
    expect(约了时间("—— 1999-12-01 ——\n下周三前要报价", 日, true)).toBe(false);
  });
});

describe("文字认出客户", () => {
  const 直写 = async (出卡: typeof 拟出 | typeof 拟不出) => {
    开关.set(直写功能键, true);
    const 事件文 = JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: 原文 }) } } });
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `d${++seq}`, senderExternalId: 号我, rawContent: 事件文, status: "pending", receivedAt: 收到 } });
    const 发们: unknown[] = [];
    await prisma.project.create({ data: { name: "项目甲", customerId: 客户, ownerId: 我, creatorId: 我 } });
    await prisma.project.create({ data: { name: "项目乙", customerId: 客户, ownerId: 我, creatorId: 我 } });
    await 处理入站消息(行.id, {
      接口: { 取消息: async () => null, 下载: async () => null } as never,
      识图: async () => null,
      出卡,
      写卡: async () => ({ ok: false as const, error: "不该写" }),
      回执发: async () => {},
      卡: { 暂存根: "/tmp/never-used", 现在: () => T0, 发卡: async (_o, c) => (发们.push(c), "om_x"), 更新卡: async () => {} },
    });
    return JSON.stringify(发们[0]);
  };
  it("拟出了：卡上有待办，不提示", async () => {
    const 卡 = await 直写(拟出);
    expect(卡).toContain(`待办：${计划日.slice(5)}`);
    expect(卡).not.toContain(没拟出话);
  });
  it("没拟出：卡上说一句", async () => {
    expect(await 直写(拟不出)).toContain(没拟出话);
  });
});

describe("没认出再点选", () => {
  it("跟进先写、卡先回，再补待办；连点只拟一次；点记下只记一条", async () => {
    const { 行, 消息号 } = await 选人行();
    let 拟时跟进数 = -1, 拟时卡数 = -1;
    const 依 = 依赖({ 出卡: async (问) => { 拟时跟进数 = await defaultClient.followUp.count(); 拟时卡数 = 更新们.length; return 拟出(问); } });
    await Promise.all([跑(点(消息号, "pick", { i: 0 }), 依), 跑(点(消息号, "pick", { i: 0 }), 依)]);
    await 跑(点(消息号, "pick", { i: 0 }), 依);
    expect([拟时跟进数, 拟时卡数, 问过.length]).toEqual([1, 1, 1]);
    expect(问过[0].客户?.id).toBe(客户);
    expect(问过[0].文).toBe(`—— 1999-12-15 ——\n${原文}`);
    expect(更新们[0] && JSON.stringify(更新们[0])).not.toContain(没拟出话);
    expect(末卡()).toContain(`待办：${计划日.slice(5)}`);
    expect(末卡()).toContain("记下这条待办");
    await 跑(点(消息号, "todo"), 依);
    await 跑(点(消息号, "todo"), 依);
    expect(写过.map((c) => c.kind)).toEqual(["add_followup", "add_plan"]);
    expect(写过[1]).toMatchObject({ customerId: 客户 });
    expect((await 态of(行.id)).待办卡).toHaveLength(1);
  });
  it("拟失败：跟进还在，卡上提示", async () => {
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: async () => { throw new Error("x"); } }));
    expect((await 读(行.id)).status).toBe("confirmed");
    expect(await defaultClient.followUp.count()).toBe(1);
    expect(末卡()).toContain(没拟出话);
    expect((await 态of(行.id)).待办卡).toHaveLength(0);
  });
});

describe("多个项目再点选项目", () => {
  const 建两个 = async () => {
    for (const name of ["项目甲", "项目乙"]) await prisma.project.create({ data: { name, customerId: 客户, ownerId: 我, creatorId: 我 } });
  };
  it("选客户后的确认卡补上待办，点项目写入后仍在", async () => {
    await 建两个();
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", { i: 0 }));
    expect((await 态of(行.id)).模式).toBe("写前确认");
    expect(末卡()).toContain(`待办：${计划日.slice(5)}`);
    await 跑(点(消息号, "write", 钮值(画卡(await 态of(行.id)), "write0")));
    expect((await 态of(行.id)).模式).toBe("已写入");
    expect(末卡()).toContain("记下这条待办");
    expect(问过).toHaveLength(1);
  });
  it("补拟还没回来就点了项目：待办不丢", async () => {
    await 建两个();
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({
      出卡: async (问) => { await 跑(点(消息号, "write", 钮值(画卡(await 态of(行.id)), "write0"))); return 拟出(问); },
    }));
    const 态 = await 态of(行.id);
    expect([态.模式, 态.待办卡.length]).toEqual(["已写入", 1]);
    expect(末卡()).toContain("记下这条待办");
  });
});

describe("换客户：按甲补拟的待办不跟到乙名下", () => {
  const 甲乙行 = async () => {
    const 乙 = (await prisma.customer.create({ data: { contacts: { create: { name: "李经理", isPrimary: true } }, name: "月河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
    for (const c of [客户, 乙]) for (const name of ["项目甲", "项目乙"]) await prisma.project.create({ data: { name, customerId: c, ownerId: 我, creatorId: 我 } });
    const { 行, 消息号 } = await 选人行();
    const j = JSON.parse((await 读(行.id)).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...j, 候选: [客户, 乙] }) } });
    return { 乙, 行, 消息号 };
  };
  const 按客户拟 = async (问: { 文: string; 客户?: { id: string } }) => (问过.push(问), { 卡们: [{ ...(计划卡() as object), customerId: 问.客户!.id, subject: 问.客户!.id === 客户 ? "甲的内容" : "乙的内容" } as unknown as Proposal] });
  const 待办们 = async (id: string) => (await 态of(id)).待办卡.map((c) => (c as unknown as { subject: string }).subject);
  const 选乙 = async (id: string, 消息号: string, 乙: string, 依: 回调依赖) => {
    const j = JSON.parse((await 读(id)).draftJson!);
    return 跑(点(消息号, "pick", { i: j.候选.indexOf(乙), v: j.卡片态.选版 }), 依);
  };
  const 写待办 = async (id: string, 消息号: string, 依: 回调依赖) => {
    await 跑(点(消息号, "write", 钮值(画卡(await 态of(id)), "write0")), 依);
    await 跑(点(消息号, "todo"), 依);
    return 写过.filter((c) => c.kind === "add_plan").map((c) => [(c as unknown as { customerId: string }).customerId, (c as unknown as { subject: string }).subject]);
  };
  const 回名不等 = async (乙: string, 出卡: typeof 按客户拟, 名 = "月河贸易有限公司") => {
    const 时 = new Date(收到.getTime() + 60_000);
    const 短 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `r${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_r", message_type: "text", content: JSON.stringify({ text: 名 }) } } }), status: "processing", receivedAt: 时 } });
    return 以谁的身份(我, () => 按回复认客户({ 行: 短, 我: { id: 我, name: "becky", role: "SALES" } as never, 现在: 时.getTime(), 依赖: { 搜: async () => [{ id: 乙, name: 名 }] as never, 回执发: async () => {}, 卡: { 更新卡: async (_号, 卡) => { 更新们.push(卡); } }, 出卡 } }));
  };
  const 回名 = async (...参: Parameters<typeof 回名不等>) => { const r = await 回名不等(...参); await 等通知推完(); return r; };
  /** 假模型卡住，放行 之后才回 */
  const 卡住的模型 = () => {
    let 放行 = () => {};
    const 闸 = new Promise<void>((r) => { 放行 = r; });
    return { 放行, 出卡: async (问: { 文: string; 客户?: { id: string } }) => { await 闸; return 按客户拟(问); } };
  };

  it("选甲补拟完、点不是这位、选乙：重新拟，写到乙名下的是乙的内容", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    const 依 = 依赖({ 出卡: 按客户拟 });
    await 跑(点(消息号, "pick", { i: 0 }), 依);
    await 跑(点(消息号, "notthis"), 依);
    await 选乙(行.id, 消息号, 乙, 依);
    expect([问过.length, await 写待办(行.id, 消息号, 依)]).toEqual([2, [[乙, "乙的内容"]]]);
  });
  it("甲还在拟时点不是这位，拟完后回名改成乙：换成乙重新拟", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    const 内 = 依赖({ 出卡: 按客户拟 });
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: async (问) => { await 跑(点(消息号, "notthis"), 内); return 按客户拟(问); } }));
    expect(await 回名(乙, 按客户拟)).toBe(true);
    expect([(await 读(行.id)).customerId, await 待办们(行.id)]).toEqual([乙, ["乙的内容"]]);
  });
  it("甲补拟完后直接回名改成乙：甲的不带过去", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 按客户拟 }));
    // 由回复认出的确认卡才能再回名改人
    const 态 = await 态of(行.id);
    await 存态(行.id, { ...态, 记忆话: "按你回复的内容认出" });
    await 回名(乙, 按客户拟);
    expect(await 待办们(行.id)).toEqual(["乙的内容"]);
  });
  it("甲补拟完后在消息页挑乙写入：甲的不带过去，按乙重新拟", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 按客户拟 }));
    const 依 = 依赖();
    const 模型 = 卡住的模型();
    const r = await 以谁的身份(我, () => 页上挑客户写入({ id: 我, name: "becky", role: "SALES" } as never, 行.id, 乙, { 写卡: (c) => 依.写卡!({ id: 我 } as never, c, { 种: "人点" }), 出卡: 模型.出卡, 现在: () => T0, 卡: { 更新卡: async () => {} } }));
    expect(r).toMatchObject({ ok: true });
    模型.放行();
    await 等通知推完();
    expect(await 待办们(行.id)).toEqual(["乙的内容"]);
  });
  it("回名后模型还没回来：下一条消息已经处理完", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 按客户拟 }));
    await 存态(行.id, { ...(await 态of(行.id)), 记忆话: "按你回复的内容认出" });
    const 模型 = 卡住的模型();
    const 回 = 入站串行队列(() => 回名不等(乙, 模型.出卡));
    let 钟: ReturnType<typeof setTimeout> | undefined;
    const 下一条 = await Promise.race([入站串行队列(async () => "处理完"), new Promise<string>((r) => { 钟 = setTimeout(() => r("还在排队"), 3000); })]);
    clearTimeout(钟);
    模型.放行();
    await 回;
    await 等通知推完();
    expect(下一条).toBe("处理完");
    expect(await 待办们(行.id)).toEqual(["乙的内容"]);
  });
  it("回名回到同一位、这位已拟完没拟出：卡直接提示，不再拟", async () => {
    const { 行, 消息号 } = await 甲乙行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 拟不出 }));
    await 存态(行.id, { ...(await 态of(行.id)), 记忆话: "按你回复的内容认出" });
    更新们.length = 0;
    expect(await 回名(客户, 按客户拟, "星河贸易有限公司")).toBe(true);
    expect([问过.length, 更新们.length]).toEqual([1, 1]);
    expect(末卡()).toContain(没拟出话);
  });
  it("甲→乙→甲：最后只有甲的一条待办", async () => {
    const { 乙, 行, 消息号 } = await 甲乙行();
    const 依 = 依赖({ 出卡: 按客户拟 });
    await 跑(点(消息号, "pick", { i: 0 }), 依);
    await 跑(点(消息号, "notthis"), 依);
    await 选乙(行.id, 消息号, 乙, 依);
    await 跑(点(消息号, "notthis"), 依);
    await 选乙(行.id, 消息号, 客户, 依);
    expect([问过.length, await 待办们(行.id)]).toEqual([3, ["甲的内容"]]);
    expect(await 写待办(行.id, 消息号, 依)).toEqual([[客户, "甲的内容"]]);
  });
  it("总限从真正开始拟算起，不从点击算", async () => {
    const { 行, 消息号 } = await 甲乙行();
    let 时 = T0, 起: number | undefined;
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({
      现在: () => 时,
      更新卡: async () => { 时 = T0 + 5_000; },
      出卡: async (问) => { 起 = JSON.parse((await 读(行.id)).draftJson!).补拟.起; return 按客户拟(问); },
    }));
    expect(起).toBe(T0 + 5_000);
  });
  it("补拟中进程重启：超过总限再点就当拟完，卡上提示", async () => {
    const { 行, 消息号 } = await 甲乙行();
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 拟不出 }));
    const j = JSON.parse((await 读(行.id)).draftJson!);
    const { 完: _, ...没完 } = j.补拟;
    void _;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...j, 补拟: 没完 }) } });
    await 跑(点(消息号, "write", 钮值(画卡(await 态of(行.id)), "write0")), 依赖({ 现在: () => T0 + AI总限毫秒 + 1 }));
    expect((await 态of(行.id)).模式).toBe("已写入");
    expect(末卡()).toContain(没拟出话);
  });
});

describe("提示只认说得准的日子", () => {
  const 卡面 = (文: string) => JSON.stringify(画卡(初始态({ 模式: "写前确认", 客户名: "星河", 要点: "聊", 附: [], 收: { 文, 时: 收到 } })));
  it("裸周几说的是过去：不提示", () => {
    for (const 文 of ["周一已经把样品寄出去了", "周二来过厂里了", "客户说周一收到报价单了"]) expect(卡面(文), 文).not.toContain(没拟出话);
  });
  it("明天、下周三：提示", () => {
    for (const 文 of ["明天给样品", 原文]) expect(卡面(文), 文).toContain(没拟出话);
  });
});

describe("补拟的跨年日期", () => {
  afterEach(() => { 模型日 = "1999-01-05"; 模型卡 = {}; });
  it("文字转发选了客户：过了日子的约定卡上说没记，不出没日期的待办", async () => {
    const { 行, 消息号 } = await 选人行();
    模型日 = "1999-12-20";
    模型卡 = { id: "p9", customerId: 客户, customerName: "x", subject: "给报价", method: "微信", reason: "r" };
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 出卡: 默认出卡 }));
    await vi.waitFor(async () => expect((await 读(行.id)).draftJson).toContain("过期日"));
    await vi.waitFor(() => expect(末卡()).toContain("日子已经过了，没有记"));
    expect(末卡()).not.toContain("没写日期");
  });
  it("文字转发改正年份，和第一遍一致；压缩包过去的日子不改年、记着原日子", async () => {
    const 问 = { 文: "—— 1999-12-29 ——\n1 月 5 日给样品", 我: { id: 我, name: "becky", role: "SALES" } as never, 客户: { id: 客户, 名: "星河" }, 围: true };
    const 日 = async (额外: { 转发?: boolean }) => ((await 默认出卡({ ...问, ...额外 })).卡们[0] as unknown as { plannedAt: string } | undefined)?.plannedAt;
    expect([await 日({ 转发: true }), await 日({})]).toEqual(["2000-01-05", ""]); // 压缩包过期的留卡说「不会记」（T-1899）
  });
});
