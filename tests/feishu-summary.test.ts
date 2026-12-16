/**
 * 飞书转聊天的总结（231A）：收到就总结，正文 = 总结 + 收起的原文；三条路同一个组法。
 * 模型与真实写入（applyProposal，权限在 apply-proposal.test.ts 钉）用注入替身，这里钉流程分支。不写死日期。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", () => ({
  新功能开着: (k: string) => 开关.get(k) === true,
}));
vi.mock("@/lib/capability-store", async (原) => ({
  ...(await 原<object>()),
  读能力开关: (k: string) => 开关.get(k),
}));
vi.mock("@/lib/enterprise/feishu-events", async (原) => ({
  ...(await 原<object>()),
  飞书入站能力开着: () => true,
  飞书直写开着: () => 开关.get("feishu-inbound") === true,
}));
const 请求态 = { 有请求: false };
vi.mock("next/headers", () => ({
  cookies: async () => {
    if (!请求态.有请求) throw new Error("请求已结束");
    return { get: () => undefined };
  },
}));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
const 后续 = vi.fn(async (_u: unknown, _i: unknown): Promise<{ 话?: string }> => ({}));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({
  ...(await 原<object>()),
  粘贴直写后续: (u: unknown, i: unknown) => 后续(u, i),
}));

import { 回执待挑话 } from "@/lib/enterprise/feishu-receipt-text";
import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/lib/enterprise/feishu-direct";
import { 挑客户写入, 待确认列表 } from "@/lib/enterprise/feishu-inbox";
import {
  事件取文字,
  不支持文件话,
  没认出图话,
  过大话,
  编码不支持话,
  type 飞书接口,
  type 飞书子消息,
} from "@/lib/enterprise/feishu-extract";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

import { 原文分隔, 没总结话, 出总结, 组正文, 拆正文, 判定用文 } from "@/lib/enterprise/feishu-summary";

const 卡 = (customerId: string): Proposal =>
  ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "AI写的", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 事件 = (t: string) => JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text: t }) } } });
let 我 = "";
let seq = 0;
const 落 = (t: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `s${++seq}`, senderExternalId: "ou_me", rawContent: 事件(t), status: "pending" } });
const 写们: Proposal[] = [];
const 写卡 = async (_u: unknown, c: Proposal): Promise<ApplyResult> => { 写们.push(c); return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } }; };
const 有 = { 配了: async () => true, 模型: async () => ({ 总结: "谈了什么：问六座报价\n下一步：我方明天回复" }) };

beforeEach(async () => {
  await resetDb(); 开关.clear(); 写们.length = 0;
  开关.set("feishu-inbound", true); 开关.set(直写功能键, true);
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("总结（231A）", () => {
  it("没认出客户：卡上先有总结；人挑客户后写入的正文 = 总结 + 收起的原文", async () => {
    const c = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } });
    const 行 = await 落("六座的多少钱？");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结: 有 });
    const 草 = 读草稿((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson);
    expect(草?.总结).toContain("谈了什么");
    const r = await 挑客户写入({ id: 我 }, 行.id, c.id, (k) => 写卡(null, k));
    expect(r.ok).toBe(true);
    const 正文 = (写们[0] as { content: string }).content;
    expect(正文.startsWith("谈了什么：问六座报价")).toBe(true);
    expect(正文).toContain(`${原文分隔}\n六座的多少钱？`);
  });
  it("没认出客户时总结那一步不带写库卡：模型只被问一次、提示里写明不找客户", async () => {
    const 提示: string[] = [];
    const 行 = await 落("你好");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结: { 配了: async () => true, 模型: async (p) => { 提示.push(p); return { 总结: "谈了什么：只打了招呼" }; } } });
    expect(提示).toHaveLength(1);
    expect(提示[0]).toContain("不要找客户");
  });
  it("自动写：认出唯一，正文也是 总结 + 原文", async () => {
    const c = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } });
    const 行 = await 落("星河贸易有限公司的王总说报价看了");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [卡(c.id)] }), 写卡, 总结: 有 });
    expect(写们).toHaveLength(1);
    expect((写们[0] as { content: string }).content).toContain(`${原文分隔}\n星河贸易有限公司的王总说报价看了`);
    expect((写们[0] as { content: string }).content.startsWith("谈了什么")).toBe(true);
  });
  it("AI 失败：正文开头写没总结出来，原文照旧", async () => {
    const c = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } });
    const 行 = await 落("星河贸易有限公司的王总说报价看了");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [卡(c.id)] }), 写卡, 总结: { 配了: async () => true, 模型: async () => { throw new Error("超时"); } } });
    const 正文 = (写们[0] as { content: string }).content;
    expect(正文.startsWith(没总结话)).toBe(true);
    expect(正文).toContain("星河贸易有限公司的王总说报价看了");
  });
  it("没配 AI：正文不动（旧行为）", async () => {
    const c = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } });
    const 行 = await 落("星河贸易有限公司的王总说报价看了");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [卡(c.id)] }), 写卡, 总结: { 配了: async () => false } });
    expect((写们[0] as { content: string }).content).toBe("AI写的");
  });
  it("拆正文 / 判定用文：有效沟通按原文判，总结变短不影响", () => {
    const 正文 = 组正文({ 种: "有", 文: "谈了什么：嗯" }, "这是一段足够长的聊天原文内容");
    expect(拆正文(正文)).toEqual({ 总结: "谈了什么：嗯", 原文: "这是一段足够长的聊天原文内容" });
    expect(判定用文(正文)).toBe("这是一段足够长的聊天原文内容");
    expect(判定用文("没有分隔线的旧正文")).toBe("没有分隔线的旧正文");
  });
  it("出总结：空聊天 / 非 JSON 形状 = 失败，不抛", async () => {
    expect(await 出总结("你好", { 配了: async () => true, 模型: async () => ({ x: 1 }) })).toEqual({ 种: "失败" });
    expect(await 出总结("  ", 有)).toEqual({ 种: "未配" });
  });
});

describe("挂附件跨进程占位（230 第 6 条补）", () => {
  it("两个独立连接同时占：只有一个占到，释放后才能再占；满 2 分钟的旧占位可接走", async () => {
    const { 占挂位, 挂位闲置毫秒 } = await import("@/lib/enterprise/feishu-write-mark");
    const { PrismaClient } = await import("@/generated/prisma");
    const 另一个 = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL }) as unknown as typeof prisma;
    try {
      const 行 = await 落("占位测试");
      const 钟 = 1_000_000;
      const [甲, 乙] = await Promise.all([占挂位(行.id, 钟, prisma), 占挂位(行.id, 钟, 另一个)]);
      expect([甲, 乙].filter(Boolean)).toHaveLength(1);
      expect(await 占挂位(行.id, 钟 + 1000, 另一个)).toBeNull();
      await (甲 ?? 乙)!();
      const 再 = await 占挂位(行.id, 钟 + 2000, 另一个);
      expect(再).not.toBeNull();
      expect(await 占挂位(行.id, 钟 + 挂位闲置毫秒 + 5000, prisma)).not.toBeNull(); // 旧占位过期被接走
    } finally {
      await (另一个 as unknown as { $disconnect: () => Promise<void> }).$disconnect();
    }
  });
  it("挂附件们：占不到时一份都不挂，原因写明", async () => {
    const { 挂附件们 } = await import("@/lib/enterprise/feishu-attach");
    let 存数 = 0;
    const r = await 挂附件们("fu", [1], "in1", { 认权: async () => null, 已有: async () => 0, 存: async () => { 存数++; return { id: "a" }; }, 占挂位: async () => null }, "/nonexistent-stage");
    expect(存数).toBe(0);
    expect(r.存了).toEqual([]);
    expect(r.没存[0].原因).toContain("另一处正在挂");
  });
});

describe("飞书消息页每条分得清（230 第 7 条）", () => {
  it("没认出客户的：昵称、总结第一行、文件名、上次选的", async () => {
    const 行 = await 落("六座的多少钱？");
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结: 有 });
    const 们 = await 待确认列表({ id: 我 });
    const 这条 = 们.find((x) => x.id === 行.id)!;
    expect(这条.总结首行).toBe("谈了什么：问六座报价");
    expect(这条.能挑).toBe(true);
    expect(typeof 这条.昵称).toBe("string");
    expect(这条.上次选的).toBe("");
  });
});
