/**
 * 1217e 第 1 件：没读出文字的单发原件写入后，不算有效时页上弹窗和卡上说清原因；写入本身不被「无意义沟通拦」挡住。
 * 真库、固定注入时钟 / 临时暂存根；挂依赖用替身（但把附件行真写进库，判有效读的是库）。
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
import { 首条起键, 判沟通无意义 } from "@/lib/enterprise/tri-state-quota";
import { 未计入话of, 没读出未计入话 } from "@/packs/feishu/lib/feishu-short-raw";
import { 没读出占位句 } from "@/lib/enterprise/feishu-raw-note";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 初始态, 存态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 开暂存 } from "@/packs/feishu/lib/feishu-attach";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

const 号我 = "ou_me";
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-raw1217e-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
let 我: SessionUser;
let seq = 0;
let 最近跟进 = "";
const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2]);
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]);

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
const 写卡 = async (c: Proposal) => {
  const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我.id, type: "OTHER", title: "微信", content: String((c as { content?: string }).content ?? "") } });
  最近跟进 = f.id;
  return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: (c as { customerId: string }).customerId, id: f.id } };
};

/** 一条没读出文字、只有一个单发原件的待挑行 */
async function 造行(名: string, 字节: Uint8Array, 类: "文件" | "视频" = "文件") {
  const c = await prisma.customer.create({ data: { name: `QA-客户${++seq}`, phone: "", salesOwnerId: 我.id } });
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: { channel: "feishu", externalMessageId: `r1217e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: "x" }) },
  });
  const 写 = 开暂存(行.id, 根);
  写.加({ 类, 名, 字节, 单发: true });
  写.收();
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "", 附: [{ 序号: 0, 类, 名, 识出: null }], 文字条数: 0 }), 消息号: "om_card_1" });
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

describe("没读出文字、只有单发原件：写入后的提示", () => {
  it("pdf：写成（正文是占位句）；页上弹窗带原因话，卡上同一句；附件是普通附件、真挂上了", async () => {
    const { id, 客户 } = await 造行("合同.pdf", pdf);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } })).content).toBe(没读出占位句);
    expect(r).toMatchObject({ 未计入: "空", 原因话: 没读出未计入话 });
    expect((await 未计入话of(最近跟进)).未计入话).toBe(没读出未计入话);
    const 附 = await prisma.attachment.findMany({ where: { followUpId: 最近跟进, name: "合同.pdf" } });
    expect(附).toHaveLength(1);
    expect(附[0]).toMatchObject({ tag: null, mime: "application/octet-stream" });
  });
  it("录音（语音.opus，OggS 开头）：算有效，不弹", async () => {
    const { id, 客户 } = await 造行("语音.opus", ogg);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((r as { 未计入?: string }).未计入).toBeUndefined();
    expect((r as { 原因话?: string }).原因话).toBeUndefined();
    expect(await 未计入话of(最近跟进)).toEqual({});
  });
  it("没有「单发」标记的旧暂存：照旧标「聊天记录」，算有效，不弹（结果不变）", async () => {
    const { id, 客户 } = await 造行("合同.pdf", pdf);
    const 写 = 开暂存(id, 根); // 重开一份不带标记的
    写.加({ 类: "文件", 名: "合同.pdf", 字节: pdf });
    写.收();
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡, 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((r as { 未计入?: string }).未计入).toBeUndefined();
    expect((await prisma.attachment.findFirstOrThrow({ where: { followUpId: 最近跟进, name: "合同.pdf" } })).tag).toBe("聊天记录");
  });
});

describe("无意义沟通拦开着：占位句照存，只是不算有效", () => {
  const 判 = (内容: string, 附件?: object) => 判沟通无意义(内容, "WECHAT", { 附件 });
  it("整句占位句：不拦（照存），原因是「空」", () => {
    expect(判(没读出占位句, { 其它: true })).toMatchObject({ 无意义: false, 种: "空" });
    expect(判(`  ${没读出占位句}\n`, { 图片: true })).toMatchObject({ 无意义: false, 种: "空" });
  });
  it("补了一两个字太短：按普通短内容拦；空内容照旧拦", () => {
    expect(判(`${没读出占位句}\n好`)).toMatchObject({ 无意义: true, 种: "太短" });
    expect(判("")).toMatchObject({ 无意义: true, 种: "空" });
  });
});
