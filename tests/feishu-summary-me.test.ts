/** T-0520 甲补：飞书推送没有登录会话，我方由调用处传本人；整条路（直写 / 再总结）送给模型的提示里写明谁是我方。固定输入、模型替身 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import type { SessionUser } from "@/lib/auth";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("没有登录会话"); } }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => null }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 再总结一次 } from "@/packs/feishu/lib/feishu-resummary";
import { 没总结话 } from "@/packs/feishu/lib/feishu-summary";
import { 直写功能键 } from "@/lib/agent/direct-write";

let 我id = "";
let seq = 0;
const 聊 = "雷鸣：你们六座多少钱\n老周：9.8 万含安装";
const 提示们: string[] = [];
const 总结 = { 配了: async () => true, 模型: async (p: string) => { 提示们.push(p); return { 总结: "谈了什么：报价" }; } };
const 落 = (text: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: "ou_me", rawContent: JSON.stringify({ event: { message: { message_id: `om_${seq}`, message_type: "text", content: JSON.stringify({ text }) } } }), status: "pending" } });

beforeEach(async () => {
  await resetDb(); 开关.clear(); 开关.set("feishu-inbound", true); 开关.set(直写功能键, true); 提示们.length = 0;
  我id = (await prisma.user.create({ data: { email: "me", name: "雷鸣", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
});
afterAll(() => prisma.$disconnect());

describe("没有登录会话也认得出我方", () => {
  it("直写整条路：提示里写明「雷鸣」是我方", async () => {
    const 行 = await 落(聊);
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结 });
    expect(提示们.length).toBe(1);
    expect(提示们[0]).toContain("「雷鸣」是我方");
    expect(提示们[0]).not.toContain("没能认出哪位是我方");
  });
  it("再总结：提示里写明「雷鸣」是我方", async () => {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: "ou_me", rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: 聊, 卡: null, 候选: [], 原因: "", 总结: 没总结话 }) } });
    const me = { id: 我id, name: "雷鸣", email: "me", role: "SALES", title: "", avatar: null } as SessionUser;
    const r = await 再总结一次(me, 行.id, { 总结 });
    expect(r.ok).toBe(true);
    expect(提示们[0]).toContain("「雷鸣」是我方");
  });
  it("发送人没认出（取人失败）：写「没能认出哪位是我方」，总结照出不丢", async () => {
    const 行 = await 落(聊.replace("雷鸣", "小王"));
    await prisma.user.update({ where: { id: 我id }, data: { name: "" } });
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 总结 });
    expect(提示们[0]).toMatch(/谁是我方不确定|没能认出哪位是我方/);
    expect(r.结果).toBeTruthy();
  });
});
