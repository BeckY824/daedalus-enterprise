/**
 * 飞书第二包（T-0488 / T-0448）：1a–1d 点名的本人客户、2 挂附件整步抛错。名字全编造。
 * 旧：T-0487 合并补口（119）：
 *  - 5：自动直写只给「发送人本人负责、不在公海」的客户；公海里的、同事负责的（AI 认出也一样）改出「认出了某客户」的确认，由人点了再写；
 *  - 1/8：读不出消息的微信包，包里附件先暂存、带回草稿（暂存失败 / 太大 / 重复投递都不多存不丢；忽略后按现有规则清）；
 *  - 2：单条消息的包没有时间，用这条消息的收到时间。
 * 走 处理入站消息 真入口，飞书接口、模型、写卡都是注入替身；名字、号码全部编造。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 初始态, 画卡, 挂附件或记失败 } from "@/packs/feishu/lib/feishu-card-flow";
import { 键of } from "@/packs/feishu/lib/feishu-card";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-gate-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = (收到?: Date) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `gate${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending", ...(收到 ? { receivedAt: 收到 } : {}) } });
const 跟进卡 = (customerId: string): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "AI 要点：对方问了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 写们: Proposal[] = [];
const 写卡 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => (写们.push(c), { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });
const 聊 = (对方: string, 正文: string) => zipSync({ "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", 正文, "", "·becky", "2000年3月5日 09:06", "好的，下周给你报价"].join("\n")) });
const 草 = async (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  写们.length = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});


const 同 = (a: string[], b: string[]) => expect([...a].sort()).toEqual([...b].sort());
const 建 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
/** 一段聊天（对方昵称不在系统），AI 认 认谁（null = 没认出），返回草稿候选 */
const 跑 = async (正文: string, 认?: string | null, 对方 = "路人乙") => {
  const 行 = await 落();
  await 处理入站消息(行.id, { 接口: 接(聊(对方, 正文)), 识图: async () => null, 出卡: async () => ({ 卡们: 认 ? [跟进卡(认)] : [] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
  return 读草稿((await 草(行.id)).draftJson)?.候选 ?? [];
};

describe("1 宁可让人选：点名的本人客户", () => {
  it("1a 一句话点到两位本人客户、AI 认了一位 → 两位都列，不写", async () => {
    const 甲 = await 建("示例甲科技公司"), 乙 = await 建("示例乙贸易公司");
    同(await 跑("示例甲科技公司和示例乙贸易公司都想要报价", 甲.id), [甲.id, 乙.id]);
    expect(写们.length).toBe(0);
  });
  it("1a 反例：只点到一位 → 候选只有这一位", async () => {
    const 甲 = await 建("示例甲科技公司"); await 建("示例乙贸易公司");
    同(await 跑("示例甲科技公司想要报价", 甲.id), [甲.id]);
  });
  it("1b AI 一位都没认出，原文点到两位 → 两位都列成候选，不写", async () => {
    const 甲 = await 建("示例甲科技公司"), 乙 = await 建("示例乙贸易公司");
    同(await 跑("示例甲科技公司和示例乙贸易公司都想要报价", null), [甲.id, 乙.id]);
    expect(写们.length).toBe(0);
  });
  it("1b 点到一位 → 列这一位；一位都没点到 → 空（仍给搜客户）", async () => {
    const 甲 = await 建("示例甲科技公司"); await 建("示例乙贸易公司");
    同(await 跑("示例甲科技公司想要报价", null), [甲.id]);
    同(await 跑("想问下报价", null), []);
  });
  it("1b 点到的是同事名下的客户 → 不进候选（看不到的不露）", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    await prisma.customer.create({ data: { name: "示例丁机械公司", phone: "", salesOwnerId: 同事.id } });
    同(await 跑("示例丁机械公司想要报价", null), []);
  });
  it("1c 名字互相包含：长名、短名各自单独点到 → 两位都列", async () => {
    const 长 = await 建("示例华星电子"), 短 = await 建("示例华星");
    同(await 跑("示例华星电子那边说示例华星也要一份", 长.id), [长.id, 短.id]);
  });
  it("1c 反例：短名只出现在长名里 → 只有长名这一位", async () => {
    const 长 = await 建("示例华星电子"); await 建("示例华星");
    同(await 跑("示例华星电子想要报价", 长.id), [长.id]);
  });
  for (const 确认 of [false, true]) {
    it(`1c 两位名字只重叠一部分（写入前确认${确认 ? "开" : "关"}）→ 两位都列，不写`, async () => {
      开关.set("home-paste-confirm-first", 确认);
      const 甲 = await 建("沪东华星"), 乙 = await 建("华星电子有限公司");
      同(await 跑("沪东华星电子有限公司想要报价", 乙.id), [甲.id, 乙.id]);
      const 丙 = await 建("海蓝机械"), 丁 = await 建("机械配件");
      同(await 跑("海蓝机械配件想要报价", 丙.id), [丙.id, 丁.id]);
      expect(写们.length).toBe(0);
    });
  }
  it("1b 昵称对上两位、正文顺口提到第三家、AI 没认出 → 昵称那两位在前，第三家接在后面", async () => {
    const 带人 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, contacts: { create: { name: "周明远" } } } });
    const 甲 = await 带人("甲一工厂"), 乙 = await 带人("乙二工厂"), 丙 = await 建("路过贸易公司");
    const 候 = await 跑("上次路过贸易公司也这么说，我这边要报价", null, "周明远");
    同(候.slice(0, 2), [甲.id, 乙.id]);
    expect(候[2]).toBe(丙.id);
    expect(写们.length).toBe(0);
  });
  it("1d 二字名客户单独出现不算提到两位", async () => {
    const 甲 = await 建("示例甲科技公司"); const 明 = await 建("周明");
    同(await 跑("示例甲科技公司的周明想要报价", 甲.id), [甲.id]);
    // T-0488：二字名客户单独出现 = 只列候选（不直写），所以这里候选是周明
    同(await 跑("周明想要报价", null), [明.id]);
  });
});

describe("2 挂附件整步抛错，绿卡写明没挂上几个", () => {
  const 态 = () => 初始态({ 模式: "已写入", 客户名: "示例甲科技公司", 要点: "要点", 附: [{ 序号: 1, 类: "文件", 名: "a.pdf", 识出: null }, { 序号: 2, 类: "图片", 名: "b.png", 识出: null }] });
  const 炸 = { 挂依赖: async () => { throw new Error("故意抛错"); }, 暂存根: 根 };
  it("抛错 → 没挂数 = 要挂的个数，卡上有「2 个附件可能没挂全」", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: 我 } });
    const 新 = await 挂附件或记失败("x1", u as never, 态(), "fu_1", null, 炸);
    expect(新.没挂数).toBe(2);
    expect(JSON.stringify(画卡(新))).toContain("2 个附件可能没挂全");
  });
  it("只挂勾着的：勾 1 个 → 写 1 个；没抛错时卡上没有这句", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: 我 } });
    const 新 = await 挂附件或记失败("x2", u as never, 态(), "fu_1", new Set([键of("文件", 1)]), 炸);
    expect(新.没挂数).toBe(1);
    expect(JSON.stringify(画卡({ ...态(), 附: [] }))).not.toContain("没挂全");
  });
});
