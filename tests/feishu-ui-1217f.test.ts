/**
 * T-0522 飞书消息页两处显示。真库，写卡 / 挂依赖用替身，时钟固定注入。
 * 1. 视图模式（me.视图由 有值）：列表 / 取单条不给剩毫秒（页面不出撤销钮）；本人照旧有。
 * 2. 单发录音（算有效）挑客户写入：提示条不再带「这条没有文字，不计入有效沟通」；不算有效的（pdf）照旧带原因。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 首条起键, 短沟通话, 超时短沟通话 } from "@/lib/enterprise/tri-state-quota";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 待确认列表, 取单条 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态, 存态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 开暂存 } from "@/packs/feishu/lib/feishu-attach";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

const 号我 = "ou_me";
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ui1217f-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
let 我: SessionUser;
let seq = 0;
let 最近跟进 = "";
const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2]);
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]);
const 十分钟 = 10 * 60_000;
const 空话 = 短沟通话.空.replace(/^已保存。/u, "");

const 依赖 = (): 发卡依赖 => ({
  暂存根: 根,
  更新卡: async () => {},
  挂依赖: async () => ({
    认权: async () => null,
    已有: async () => 0,
    存: async (x) => {
      const a = await prisma.attachment.create({ data: { followUpId: x.followUpId, name: x.name, mime: x.mime, size: x.字节.byteLength, sha256: "x", tag: x.tag } });
      return { id: a.id };
    },
  }),
});
/** 像真写入那样：写入时只看正文（占位句 = 没有文字），提示带进 message */
let 提示尾 = 空话;
const 写卡 = async (c: Proposal) => {
  const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我.id, type: "OTHER", title: "微信", content: String((c as { content?: string }).content ?? "") } });
  最近跟进 = f.id;
  return { ok: true as const, message: `已记；${提示尾}`, 撤销: { kind: "add_followup" as const, customerId: (c as { customerId: string }).customerId, id: f.id } };
};

async function 造行(名: string, 字节: Uint8Array) {
  const c = await prisma.customer.create({ data: { name: `QA-客户${++seq}`, phone: "", salesOwnerId: 我.id } });
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: { channel: "feishu", externalMessageId: `u1217f${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: "x" }) },
  });
  const 写 = 开暂存(行.id, 根);
  写.加({ 类: "文件", 名, 字节, 单发: true });
  写.收();
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "", 附: [{ 序号: 0, 类: "文件", 名, 识出: null }], 文字条数: 0 }), 消息号: "om_card_1" });
  return { id: 行.id, 客户: c };
}

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  await setSetting(首条起键, new Date(0).toISOString());
  invalidateSettingsCache();
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});

describe("1. 视图模式不出撤销钮", () => {
  it("本人有剩毫秒；同一人带 视图由 取单条 / 列表都是 null；到点后本人也是 null", async () => {
    const { id, 客户 } = await 造行("语音.opus", ogg);
    expect((await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() })).ok).toBe(true);
    const 起 = (await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } })).createdAt.getTime();
    expect((await 取单条(我, id, 起 + 60_000))?.剩毫秒).toBe(十分钟 - 60_000);
    const 视图我 = { ...我, 视图由: { id: "admin1", name: "总管" } } as SessionUser;
    expect((await 取单条(视图我, id, 起 + 60_000))?.剩毫秒).toBeNull();
    expect((await 待确认列表(视图我, 起 + 60_000)).find((x) => x.id === id)?.剩毫秒).toBeNull();
    expect((await 待确认列表(我, 起 + 60_000)).find((x) => x.id === id)?.剩毫秒).toBe(十分钟 - 60_000);
  });
});

describe("2. 单发录音写入的提示条按真实判定", () => {
  it("录音（算有效）：message 不带「没有文字」那句，也没有未计入弹窗", async () => {
    const { id, 客户 } = await 造行("语音.opus", ogg);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
    expect(r.ok).toBe(true);
    const 话 = (r as { message: string }).message;
    expect(话).not.toContain("没有文字");
    expect(话).not.toContain("不计入有效沟通");
    expect(话).toBe("已记");
    expect((r as { 未计入?: string }).未计入).toBeUndefined();
  });
  it("线索阶段项目 + 超时自动转开着：写入时带的是超时短沟通话（中间自带「；」），现在算有效就整句去掉", async () => {
    提示尾 = 超时短沟通话("空").replace(/^已保存。/u, "");
    expect(提示尾).toContain("；");
    try {
      const { id, 客户 } = await 造行("语音.opus", ogg);
      const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
      expect(r.ok).toBe(true);
      expect((r as { message: string }).message).toBe("已记");
    } finally { 提示尾 = 空话; }
  });
  it("pdf（不算有效）：message 照旧带原因，并有未计入原因话", async () => {
    const { id, 客户 } = await 造行("合同.pdf", pdf);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((r as { message: string }).message).toContain("没有文字");
    expect(r).toMatchObject({ 未计入: "空" });
  });
});
