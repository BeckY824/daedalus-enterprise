/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
/** T-0389 复审后修：重出要点围栏标记 / 「其余」附件固定 / 页面收尾去忙锁。真测试库 + 注入替身，固定时钟。 */
import "./helpers/ent-off"; // 照没开企业版写的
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
import { 存态, 读卡片态, 初始态, 抢忙详, 项们of } from "@/packs/feishu/lib/feishu-card-flow";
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


const 态of = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUnique({ where: { id } }))!.draftJson)!;
const 删得 = { 能删附件: async () => null, 能改内容: async () => null } as any;
const 卡字 = () => JSON.stringify(更新们.at(-1)?.卡 ?? null);
describe("复审后修", () => {
  it("重出要点也带围栏标记", async () => {
    const { 消息号 } = await 已写入行({ 附: true }); let 问: any;
    await 跑(点(消息号, "update", { 表单: { "img-0": true, text: false } }), 依赖({ ...删得, 改内容: async () => null, 出卡: async (q: any) => { 问 = q; return { 卡们: [提案("新")] }; } }));
    expect(问.围).toBe(true);
  });
  it("35 个附件，去掉第 1 个后卡没刷新，用旧表单再点：只删第 1 个", async () => {
    const { 行, 消息号 } = await 已写入行({}); const 态 = await 态of(行.id);
    const 附 = Array.from({ length: 35 }, (_, i) => ({ 序号: i, 类: "文件" as const, 名: `f${i}.pdf`, 识出: null, 附件id: `a${i}` }));
    const 新 = { ...态, 附, 其余们: 附.slice(30).map((a) => `file-${a.序号}`) }; 新.勾 = 项们of(新).map((x) => x.键); await 存态(行.id, 新);
    const 键 = 项们of(新).map((x) => x.键); const 删: string[] = [];
    const 表单 = Object.fromEntries(键.map((k) => [k, k !== 键[1]]));
    const 依 = 依赖({ ...删得, 撤附件: async (id: string) => { 删.push(id); return null; }, 更新卡: async () => { throw new Error("网断"); } });
    await 跑(点(消息号, "update", { 表单 }), 依);
    await 跑(点(消息号, "update", { 表单 }), 依);  expect(删).toEqual(["a0"]);
  });
  it("页面收尾时读到卡片忙锁：写回后不该还带忙", async () => {
    const { 行, 消息号 } = await 草稿行("选人", [客户]); const { 页上挑客户写入 } = await import("@/packs/feishu/lib/feishu-page-flow");
    const u = (await prisma.user.findUnique({ where: { id: 我 } }))!;
    await 页上挑客户写入(u as any, 行.id, 客户, { 写卡: async (c: any) => { const r = await 真写(null, c); await 抢忙详(行.id, T0, "evX"); return r; }, 卡: { 更新卡: 依赖().更新卡 } as any });
    const t = await 态of(行.id); expect(t.忙).toBeUndefined();
  });
  it("35 个附件：取消「其余」仍只删原来那 5 个（删前面的之后「其余」不往前顶）", async () => {
    const { 行, 消息号 } = await 已写入行({}); const 态 = await 态of(行.id);
    const 附 = Array.from({ length: 35 }, (_, i) => ({ 序号: i, 类: "文件" as const, 名: `f${i}.pdf`, 识出: null, 附件id: `a${i}` }));
    const 新 = { ...态, 附, 其余们: 附.slice(30).map((a) => `file-${a.序号}`) }; 新.勾 = 项们of(新).map((x) => x.键); await 存态(行.id, 新);
    const 键 = 项们of(新).map((x) => x.键); const 删: string[] = [];
    await 跑(点(消息号, "update", { 表单: Object.fromEntries(键.map((k) => [k, k !== "rest"])) }), 依赖({ ...删得, 撤附件: async (id: string) => { 删.push(id); return null; } }));
    expect(删.sort()).toEqual(["a30", "a31", "a32", "a33", "a34"]);
  });
});
