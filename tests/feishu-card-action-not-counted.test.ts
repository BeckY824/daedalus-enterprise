/**
 * 飞书卡片点击回调（T-0389 第三段甲）：真测试库 + 注入替身（飞书发 / 更新、写卡、撤销、AI）。固定注入时钟，不碰真实今天。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键 } from "@/lib/enterprise/tri-state-quota";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", () => ({ 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/enterprise/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));

import { 处理卡片回调, type 回调依赖 } from "@/lib/enterprise/feishu-card-action";
import { 存态, 读卡片态, 初始态 } from "@/lib/enterprise/feishu-card-flow";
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


describe("审后修 3：更新后重算「不算有效」那句", () => {
  const 读态 = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
  const 改成 = (新内容: string) => 依赖({
    能删附件: async () => null, 能改内容: async () => null,
    出卡: async () => ({ 卡们: [提案(新内容)] }),
    改内容: async (_u, id, c) => { await prisma.followUp.update({ where: { id }, data: { content: c } }); return null; },
  });
  it("改完内容现在算有效：旧那句去掉；仍不算：换成现状那句", async () => {
    await setSetting(二期起键, new Date(0).toISOString());
    invalidateSettingsCache();
    const 好 = await 已写入行({ 附: true });
    await 存态(好.行.id, { ...(await 读态(好.行.id)), 未计入话: "旧的一句" });
    await 跑(点(好.消息号, "update", { 表单: { text: false, "img-0": true } }), 改成("聊了报价和交期，客户下周回复"));
    expect((await 读态(好.行.id)).未计入话).toBeUndefined();
    const 差 = await 已写入行({ 附: true });
    await 跑(点(差.消息号, "update", { 表单: { text: false, "img-0": true } }), 改成("哈哈哈哈哈哈"));
    expect((await 读态(差.行.id)).未计入话).toContain("同一个字反复凑字数");
  });
});
