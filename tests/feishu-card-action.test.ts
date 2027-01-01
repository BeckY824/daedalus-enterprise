/**
 * 飞书卡片点击回调（T-0389 第三段甲）：真测试库 + 注入替身（飞书发 / 更新、写卡、撤销、AI）。固定注入时钟，不碰真实今天。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));

import { 处理卡片回调, 已变动话, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import type { Proposal } from "@/lib/agent/proposals";

const T0 = 1_800_000_000_000; // 固定时钟
const 号我 = "ou_me";
const 号别人 = "ou_other";
let 我 = "";
let 客户 = "";
let seq = 0;
const 更新们: { 号: string; 卡: unknown }[] = [];
const 依赖 = (额外: Partial<回调依赖> = {}): 回调依赖 => ({
  现在: () => T0,
  更新卡: async (号, 卡) => { 更新们.push({ 号, 卡 }); },
  ...额外,
});
const 点 = (消息号: string, act: string, 额外: { i?: number; 表单?: Record<string, unknown>; 谁?: string; 事件?: string } = {}) => ({
  header: { event_id: 额外.事件 ?? `ev${++seq}`, event_type: "card.action.trigger" },
  event: {
    operator: { open_id: 额外.谁 ?? 号我 },
    action: { value: { act, ...(额外.i !== undefined ? { i: 额外.i } : {}) }, ...(额外.表单 ? { form_value: 额外.表单 } : {}), tag: "button" },
    context: { open_message_id: 消息号 },
  },
});
const 跑 = async (事件: Record<string, unknown>, 依 = 依赖()) => {
  const r = await 处理卡片回调(事件, 依);
  await r.后台;
  return r.响应.toast;
};

const 建跟进 = (content: string, 偏移分钟 = 0) =>
  prisma.followUp.create({ data: { type: "WECHAT", title: "", content, status: "已完成", customerId: 客户, ownerId: 我, createdAt: new Date(T0 - 偏移分钟 * 60_000) } });
const 提案 = (c: string): Proposal => ({ id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: c, occurredAt: "", reason: "r" }) as unknown as Proposal;
const 待办 = { id: "t1", kind: "add_plan", customerId: "", customerName: "x" } as unknown as Proposal;

async function 已写入行(opts: { 内容?: string; 偏移?: number; 待办卡?: Proposal[]; 附?: boolean; 无字?: boolean } = {}) {
  const f = await 建跟进(opts.内容 ?? "聊了报价", opts.偏移 ?? 1);
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "confirmed", customerId: 客户, followUpId: f.id } });
  const 态 = 初始态({ 模式: "已写入", 客户名: "星河", 要点: "聊了报价", 附: opts.附 ? [{ 序号: 0, 类: "图片", 名: "a.png", 识出: opts.无字 ? null : "报价单", 附件id: "att1" }] : [], 待办卡: opts.待办卡 ?? [], 写入内容: opts.内容 ?? "聊了报价" });
  if (opts.附) 态.条 = [{ 谁: "甲", 时间: "2000-01-01 10:00", 类: "文字", 文: "你好" }, { 谁: "甲", 时间: "2000-01-01 10:01", 类: "图片", 文: "", 文件: "a.png" }];
  if (opts.附) 态.图字 = [["a.png", "报价单"]];
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...态, 消息号 });
  return { 行, f, 消息号 };
}
async function 草稿行(模式: "写前确认" | "选人", 候选: string[]) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", customerId: 模式 === "写前确认" ? 客户 : null, draftJson: JSON.stringify({ 文: "原文", 卡: 提案("要点内容"), 候选, 原因: "x" }) } });
  const 态 = 初始态({ 模式, 客户名: "星河", 要点: "要点内容", 附: [], 待办卡: [] });
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...态, 消息号 });
  return { 行, 消息号 };
}
const 真写 = async (_u: unknown, c: Proposal) => {
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String((c as { content?: string }).content ?? ""), status: "已完成", customerId: (c as { customerId: string }).customerId, ownerId: 我 } });
  return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: f.customerId, id: f.id } };
};
const 撤成 = async (_u: unknown, f: { id: string }) => { await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: new Date(T0) } }); return { ok: true as const }; };

beforeEach(async () => {
  await resetDb();
  开关.clear();
  更新们.length = 0;
  开关.set("feishu-inbound", true);
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  客户 = (await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("六个动作各一条成功", () => {
  it("undo：撤销，行标已忽略，卡片改成已撤销", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    const t = await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤成 }));
    expect(t.type).toBe("info");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).not.toBeNull();
    expect(读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)?.终).toBe("撤销");
    expect(更新们).toHaveLength(1);
  });
  it("update：单发图（没有聊天原文）读出过字，去掉它 → 只撤附件，不拒（T-1511）", async () => {
    const { 行, 消息号 } = await 已写入行({ 附: true });
    const 原 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    await 存态(行.id, { ...原, 条: null, 图字: [] });
    const 撤了: string[] = [];
    const t = await 跑(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({ 能删附件: async () => null, 撤附件: async (id) => { 撤了.push(id); return null; } }));
    expect(t.content).not.toContain("不能单独去掉");
    expect(撤了).toEqual(["att1"]);
  });
  it("update：单发文件的卡没有聊天原文，去掉文字 → 挡下说清怎么办，附件和正文都不动（T-1910）", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true });
    const 原 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    await 存态(行.id, { ...原, 条: null, 图字: [] });
    const 前 = await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } });
    const t = await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({ 能删附件: async () => null, 能改内容: async () => null }));
    expect(t.content).toBe("这张卡上的文字不能单独去掉。要整条不留，点「撤销这条跟进」；要改文字，请到系统里改");
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toEqual(前);
  });
  it("update：同上但过了能撤销的时间（11 分钟）→ 不再叫人点撤销，附件和正文都不动（T-1910）", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true, 偏移: 11 });
    const 原 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    await 存态(行.id, { ...原, 条: null, 图字: [] });
    const 前 = await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } });
    const 撤了: string[] = [];
    const t = await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({ 能删附件: async () => null, 能改内容: async () => null, 撤附件: async (id) => { 撤了.push(id); return null; } }));
    expect(t.content).toBe("这张卡上的文字不能单独去掉，这条也过了能撤销的时间。要改文字，请到系统里改；要整条不留，请销售管理删除");
    expect(撤了).toEqual([]);
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toEqual(前);
  });
  it("update：去掉一张没文字的图 → 只撤附件，不重出要点", async () => {
    const { 行, 消息号 } = await 已写入行({ 附: true, 无字: true });
    const 撤了: string[] = [];
    const 出 = vi.fn();
    await 跑(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({ 能删附件: async () => null, 撤附件: async (id) => { 撤了.push(id); return null; }, 出卡: 出 }));
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(撤了).toEqual(["att1"]);
    expect(态.附).toHaveLength(0);
  });
  it("update：去掉文字 → 用剩下的重出要点并改跟进正文", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true });
    const 文们: string[] = [];
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null,
      出卡: async (q) => { 文们.push(q.文); return { 卡们: [提案("只剩图片的要点")] }; },
      改内容: async (_u, id, c) => { await prisma.followUp.update({ where: { id }, data: { content: c } }); return null; },
    }));
    expect(文们[0]).toContain("报价单");
    expect(文们[0]).not.toContain("你好");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe("只剩图片的要点");
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(态).toMatchObject({ 要点: "只剩图片的要点", 写入内容: "只剩图片的要点", 去文字: true });
  });
  it("update：全不勾 = 撤销", async () => {
    const { f, 消息号 } = await 已写入行({ 附: true });
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": false } }), 依赖({ 撤销: 撤成, 能删附件: async () => null }));
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).not.toBeNull();
  });
  it("todo：写一次，写完按钮消失（再点不再写）", async () => {
    const { 消息号 } = await 已写入行({ 待办卡: [待办] });
    const 写们: Proposal[] = [];
    const 写 = async (_u: unknown, c: Proposal) => { 写们.push(c); return { ok: true as const, message: "ok" }; };
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }));
    const t = await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }));
    expect(写们).toHaveLength(1);
    expect((写们[0] as { customerId: string }).customerId).toBe(客户);
    expect(t.type).toBe("error");
  });
  it("todo：聊天没说用什么方式，按「其他方式」记，不因缺方式存不进去；说了的照原样", async () => {
    const { missingFields } = await import("@/lib/agent/proposals");
    const 卡 = (id: string, method: string) => ({ id, kind: "add_plan", customerId: "", customerName: "x", subject: "见面", plannedAt: 北京日(T0 + 7 * 86_400_000), method, reason: "r" }) as unknown as Proposal;
    const { 消息号 } = await 已写入行({ 待办卡: [卡("t1", ""), 卡("t2", "微信沟通")] });
    const 收到: Proposal[] = [];
    await 跑(点(消息号, "todo"), 依赖({ 写卡: async (_u: unknown, c: Proposal) => { 收到.push(c); return { ok: true as const, message: "ok" }; } }));
    expect(收到.map((c) => (c as { method?: string }).method)).toEqual(["其他方式", "微信沟通"]);
    expect(收到.flatMap((c) => missingFields(c))).toEqual([]);
  });

  it("write：写卡上那份要点，行标已写入，卡片转已写入", async () => {
    const { 行, 消息号 } = await 草稿行("写前确认", [客户]);
    await 跑(点(消息号, "write", { 表单: {} }), 依赖({ 写卡: 真写 }));
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.status).toBe("confirmed");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: 后.followUpId! } })).content).toBe("要点内容");
    expect(读卡片态(后.draftJson)).toMatchObject({ 模式: "已写入", 写入内容: "要点内容" });
  });
  it("pick：写给人挑的那位（按序号，不信回调里的 id）", async () => {
    const 另 = await prisma.customer.create({ data: { name: "另一家公司", phone: "", salesOwnerId: 我 } });
    const { 行, 消息号 } = await 草稿行("选人", [另.id, 客户]);
    await 跑(点(消息号, "pick", { i: 1 }), 依赖({ 写卡: 真写 }));
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后).toMatchObject({ status: "confirmed", customerId: 客户 });
  });
  it("notthis：换成选客户卡，候选不含刚才那位", async () => {
    const { 行, 消息号 } = await 草稿行("写前确认", [客户]);
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [客户] }));
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(读卡片态(后.draftJson)?.模式).toBe("选人");
    expect(后.status).toBe("draft");
  });
});

describe("拒绝与边界", () => {
  it("别人点：拒，什么都不动", async () => {
    const { f, 消息号 } = await 已写入行();
    const t = await 跑(点(消息号, "undo", { 谁: 号别人 }), 依赖({ 撤销: 撤成 }));
    expect(t.type).toBe("error");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).toBeNull();
  });
  it("停用账号点：拒", async () => {
    const { f, 消息号 } = await 已写入行();
    await prisma.user.update({ where: { id: 我 }, data: { active: false } });
    expect((await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤成 }))).type).toBe("error");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).toBeNull();
  });
  it("feishu-inbound 关着：不处理业务", async () => {
    const { f, 消息号 } = await 已写入行();
    开关.set("feishu-inbound", false);
    const t = await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤成 }));
    expect(t.type).toBe("warning");
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).toBeNull();
  });
  it("伪造消息号 / 未知动作 / 序号越界：拒", async () => {
    const { 消息号 } = await 草稿行("选人", [客户]);
    expect((await 跑(点("om_fake", "undo"))).type).toBe("error");
    expect((await 跑(点(消息号, "drop"))).type).toBe("error");
    expect((await 跑(点(消息号, "pick", { i: 5 }), 依赖({ 写卡: 真写 }))).type).toBe("error");
    expect((await 跑(点(消息号, "pick", { i: -1 }), 依赖({ 写卡: 真写 }))).type).toBe("error");
    expect(await prisma.followUp.count()).toBe(0);
  });
  it("重复事件：同一事件 id 重投不重做", async () => {
    const { 消息号 } = await 已写入行({ 待办卡: [待办] });
    const n = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    await 跑(点(消息号, "todo", { 事件: "dup1" }), 依赖({ 写卡: n }));
    const t = await 跑(点(消息号, "todo", { 事件: "dup1" }), 依赖({ 写卡: n }));
    expect(n).toHaveBeenCalledTimes(1);
    expect(t.type).toBe("info");
  });
  it("两次同时点 write / pick 只写一条跟进", async () => {
    const { 消息号 } = await 草稿行("写前确认", [客户]);
    const rs = await Promise.all([处理卡片回调(点(消息号, "write", { 表单: {} }), 依赖({ 写卡: 真写 })), 处理卡片回调(点(消息号, "write", { 表单: {} }), 依赖({ 写卡: 真写 }))]);
    await Promise.all(rs.map((r) => r.后台));
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(1);
    const p = await 草稿行("选人", [客户]);
    const ps = await Promise.all([处理卡片回调(点(p.消息号, "pick", { i: 0 }), 依赖({ 写卡: 真写 })), 处理卡片回调(点(p.消息号, "pick", { i: 0 }), 依赖({ 写卡: 真写 }))]);
    await Promise.all(ps.map((r) => r.后台));
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(2);
  });
  it("忙锁：未到期挡住，到期（注入时钟）能再点", async () => {
    const { 行, 消息号 } = await 已写入行({ 待办卡: [待办] });
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    await 存态(行.id, { ...态, 忙: T0 - 30_000 });
    const 写 = vi.fn(async () => ({ ok: true as const, message: "ok" }));
    expect((await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }))).type).toBe("warning");
    expect(写).not.toHaveBeenCalled();
    await 存态(行.id, { ...态, 忙: T0 - 10 * 60_000 });
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }));
    expect(写).toHaveBeenCalledTimes(1);
  });
  it("跟进被人改过：已变动，什么都不动，卡片终态", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    await prisma.followUp.update({ where: { id: f.id }, data: { content: "人改的" } });
    const 撤 = vi.fn(撤成);
    const t = await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤 }));
    expect(t.content).toContain(已变动话);
    expect(撤).not.toHaveBeenCalled();
    expect(读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)?.终).toBe("已变动");
  });
  it("跟进已撤销：已变动", async () => {
    const { f, 消息号 } = await 已写入行();
    await prisma.followUp.update({ where: { id: f.id }, data: { deletedAt: new Date(T0) } });
    expect((await 跑(点(消息号, "update", { 表单: { text: false } }), 依赖())).content).toContain(已变动话);
  });
  it("撤销超过可撤时限：这次撤不了，记录没变——卡片留着按钮、加一行原因、不落终态", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 偏移: 11 });
    const 撤 = vi.fn(撤成);
    const t = await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤 }));
    expect(t.type).toBe("warning");
    expect(t.content).toContain("撤不了");
    expect(撤).not.toHaveBeenCalled();
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).toBeNull();
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(态.终).toBeUndefined();
    expect(态.忙).toBeUndefined();
    const 卡 = JSON.stringify(更新们.at(-1)?.卡);
    expect(卡).toContain("撤不了");
    expect(卡).toContain('"act":"undo"');
  });
  it("删附件超时限：先核全部，附件和内容都不动；不落终态，卡片留着按钮和原因", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true });
    const 撤附件 = vi.fn(async () => null);
    const t = await 跑(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({ 能删附件: async () => "超过时限", 撤附件 }));
    expect(t.content).toContain("超过时限");
    expect(撤附件).not.toHaveBeenCalled();
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe("聊了报价");
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(态.终).toBeUndefined();
    expect(态.忙).toBeUndefined();
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("超过时限");
  });
  it("读不到勾选 / 核对出错：不落终态，放忙锁、留按钮、加原因", async () => {
    const { 行, 消息号 } = await 已写入行({ 附: true, 无字: true });
    const 读态 = async () => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    const t1 = await 跑(点(消息号, "update"), 依赖());
    expect(t1.content).toContain("没读到勾选");
    { const t = await 读态(); expect(t.终).toBeUndefined(); expect(t.忙).toBeUndefined(); }
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("没读到勾选");
    const t2 = await 跑(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({ 能删附件: async () => { throw new Error("库断了"); } }));
    expect(t2.type).toBe("warning");
    { const t = await 读态(); expect(t.终).toBeUndefined(); expect(t.忙).toBeUndefined(); }
    // 之后正常点还能成
    const 撤了: string[] = [];
    await 跑(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({ 能删附件: async () => null, 撤附件: async (id) => { 撤了.push(id); return null; } }));
    expect(撤了).toEqual(["att1"]);
  });
  it("页面上正在写（行还是 processing）：不落终态，页面收尾照常挂附件", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing" } });
    const 撤 = vi.fn(撤成);
    const t = await 跑(点(消息号, "undo"), 依赖({ 撤销: 撤 }));
    expect(t.type).toBe("warning");
    expect(撤).not.toHaveBeenCalled();
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).deletedAt).toBeNull();
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(态.终).toBeUndefined();
    expect(态.忙).toBeUndefined();
  });
  it("AI 失败：什么都不改，卡片回到可点并说原因", async () => {
    const { 行, f, 消息号 } = await 已写入行({ 附: true });
    const 撤附件 = vi.fn(async () => null);
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({ 能删附件: async () => null, 能改内容: async () => null, 出卡: async () => { throw new Error("断网"); }, 撤附件 }));
    expect(撤附件).not.toHaveBeenCalled();
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe("聊了报价");
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)!;
    expect(态.忙).toBeUndefined();
    expect(态.终).toBeUndefined();
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("没有成功");
  });
  it("写失败：卡片回到可点", async () => {
    const { 行, 消息号 } = await 草稿行("写前确认", [客户]);
    await 跑(点(消息号, "write", { 表单: {} }), 依赖({ 写卡: async () => ({ ok: false as const, error: "不能写" }) }));
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.status).toBe("draft");
    expect(读卡片态(后.draftJson)?.忙).toBeUndefined();
  });
});
