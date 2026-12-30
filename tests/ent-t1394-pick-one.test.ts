/** T-1394：AI 只拟一张卡、出选人卡时，原文点到两位客户要写明只会记到点的那一位；只点到一位不写 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";

const 原开关 = process.env.CRM_ENTERPRISE;
let 甲 = "";

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await resetDb();
  清回执记录();
  开关.set("feishu-inbound", true);
  const 我 = (await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  甲 = (await prisma.customer.create({ data: { name: "星河示例电子", phone: "13900001394", salesOwnerId: 我 } })).id;
  await prisma.customer.create({ data: { name: "远山示例机械", phone: "13900001395", salesOwnerId: 我 } });
});
afterAll(async () => {
  if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关;
  await prisma.$disconnect();
});

async function 选人卡(文: string) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "om_1", senderExternalId: "ou_me", status: "pending", rawContent: JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text: 文 }) } } }) } });
  let 末卡 = "";
  await 处理入站消息(行.id, {
    出卡: async () => ({ 卡们: [{ id: "c0", kind: "add_followup", customerId: 甲, customerName: "星河示例电子", content: "聊了", subject: "回访" }] as never }),
    回执发: async () => {},
    卡: { 发卡: async (_o, 卡) => { 末卡 = JSON.stringify(卡); return "om_card"; } },
  });
  return 末卡;
}

describe("选人卡那行小字", () => {
  it("原文点到两位：有", async () => {
    const 卡 = await 选人卡("见了星河示例电子和远山示例机械，聊了报价");
    expect(卡).toContain('"act":"pick"');
    expect(卡).toContain("只会记到你点的那一位，另一位请单独再发一条");
  });

  it("只点到一位：没有", async () => {
    开关.set("home-paste-confirm-first", false);
    // AI 指的客户和原文点到的不是同一位：出选人卡，但原文只点到一位
    const 卡 = await 选人卡("见了远山示例机械，聊了报价");
    expect(卡).toContain('"act":"pick"');
    expect(卡).not.toContain("只会记到你点的那一位");
  });
});
