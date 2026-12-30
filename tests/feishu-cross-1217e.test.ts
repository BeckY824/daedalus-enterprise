/**
 * 1217e 合列：三支（认客户 / 原件 / 网页撤销与纪要）交叉处。真库、编造数据、注入替身、固定时钟、临时暂存根。
 *  1 没读出文字的原件 → 选人卡 → 回一句客户名 → 确认卡 → 写入：原件挂上、不算有效的提示在
 *  2 这种原件和「记住的昵称」：没有说话人，不许记、不许认
 *  3 回客户名的短句标「已看」后，飞书消息页那一行显示正常、不出撤销钮
 *  4 网页撤销后：不再算「上次选的」、不再有撤销钮，同一条重新转发能再写
 *  5 卡被回复改过以后：网页挑客户写入、网页撤销都用最新草稿
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));

import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 没读出未计入话 } from "@/packs/feishu/lib/feishu-short-raw";
import { 没读出占位句 } from "@/lib/enterprise/feishu-raw-note";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 页上挑客户写入, 页上撤销 } from "@/packs/feishu/lib/feishu-page-flow";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态, 存态, 读卡片态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 开暂存 } from "@/packs/feishu/lib/feishu-attach";
import { 上次选的详 } from "@/packs/feishu/lib/feishu-pick-hints";
import { 认记住的客户 } from "@/packs/feishu/lib/feishu-remember";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";
import type { 微信条 } from "@/lib/enterprise/wechat-zip";

const 号我 = "ou_me";
const T0 = 1_800_000_000_000; // 固定时钟
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-cross1217e-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
let 我: SessionUser;
let seq = 0;
let 最近跟进 = "";
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]);
const 回们: string[] = [];

const 卡依赖 = (): 发卡依赖 => ({
  暂存根: 根,
  现在: () => T0,
  发卡: async () => "om_x",
  更新卡: (async () => true) as unknown as NonNullable<发卡依赖["更新卡"]>, // 回复改卡要认「改成了」，类型是 void 所以转一下
  挂依赖: async () => ({
    认权: async () => null,
    已有: async () => 0,
    存: async (x) => {
      const a = await prisma.attachment.create({ data: { followUpId: x.followUpId, name: x.name, mime: x.mime, size: x.字节.byteLength, sha256: "x", tag: x.tag } });
      return { id: a.id };
    },
  }),
});
const 入依赖 = () => ({
  回执发: async (_o: string, m: { 正文: string }) => { 回们.push(m.正文); },
  卡: 卡依赖(),
  识图: async () => null,
  认人: { 查: async () => ({ ok: true as const, openId: 号我 }) },
  接口: { 取消息: async () => [], 取资源: async () => new Uint8Array() },
});
const 写卡 = async (c: Proposal) => {
  const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我.id, type: "OTHER", title: "微信", content: String((c as { content?: string }).content ?? "") } });
  最近跟进 = f.id;
  return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: (c as { customerId: string }).customerId, id: f.id } };
};
const 撤成 = async (_我: SessionUser, x: { customerId: string; id: string }) => {
  await prisma.followUp.update({ where: { id: x.id }, data: { deletedAt: new Date(0) } });
  return { ok: true as const };
};
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我.id } });
const 文事件 = (text: string) => JSON.stringify({ event: { sender: { sender_id: { open_id: 号我, union_id: "on_u" } }, message: { message_id: `om_r${++seq}`, message_type: "text", content: JSON.stringify({ text }) } } });

/** 一条没读出文字、只有一个单发 pdf 的待挑行（选人卡已发出） */
async function 造原件行(额外草稿: Record<string, unknown> = {}, 条: 微信条[] | null = null) {
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: { channel: "feishu", externalMessageId: `cx${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", receivedAt: new Date(T0 - 60_000), draftJson: JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: "没读出文字，原件已留下，请挑客户写入", ...额外草稿 }) },
  });
  const 写 = 开暂存(行.id, 根);
  写.加({ 类: "文件", 名: "合同.pdf", 字节: pdf, 单发: true });
  写.收();
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "", 附: [{ 序号: 0, 类: "文件", 名: "合同.pdf", 识出: null }], 文字条数: 0 }), 消息号: `om_card_${seq}`, 条 });
  return 行.id;
}
const 回复 = async (text: string) => {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: 号我, rawContent: 文事件(text), status: "pending", receivedAt: new Date(T0) } });
  await 处理入站消息(行.id, 入依赖());
  return prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
};
const 读态 = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson);

beforeEach(async () => {
  清回执记录(); 清认人缓存();
  await resetDb();
  开关.clear(); 开关.set("feishu-inbound", true); 开关.set(直写功能键, true);
  回们.length = 0;
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  await setSetting(首条起键, new Date(0).toISOString());
  invalidateSettingsCache();
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("1 没读出文字的原件 → 回客户名 → 确认卡 → 写入", () => {
  it("原件挂上、不算有效的提示在、占位句是正文", async () => {
    const 甲 = await 建客户("示例甲");
    await 建客户("示例乙");
    const id = await 造原件行();
    const 短 = await 回复("示例甲");
    expect(短.status).toBe("discarded");
    const 态 = await 读态(id);
    expect(态).toMatchObject({ 模式: "写前确认", 客户名: "示例甲" });
    expect(态?.附).toHaveLength(1);
    const r = await 页上挑客户写入(我, id, 甲.id, { 写卡, 卡: 卡依赖() });
    expect(r.ok).toBe(true);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } })).content).toBe(没读出占位句);
    expect(r).toMatchObject({ 未计入: "空", 原因话: 没读出未计入话 });
    const 附 = await prisma.attachment.findMany({ where: { followUpId: 最近跟进 } });
    expect(附.map((a) => a.name)).toEqual(["合同.pdf"]);
    expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).status).toBe("confirmed");
  });
});

describe("2 没读出文字的原件不碰「记住的昵称」", () => {
  const 条们: 微信条[] = [{ 谁: "对方昵称甲", 时间: "", 类: "文字", 文: "你好" }, { 谁: "becky", 时间: "", 类: "文字", 文: "好" }];
  it("以前有人点选写成功的聊天记录，现在来的原件（没有说话人）不认、不排候选", async () => {
    const 甲 = await 建客户("示例甲");
    const 旧 = await 造原件行({ 原因: "请挑一位" }, 条们);
    expect((await 页上挑客户写入(我, 旧, 甲.id, { 写卡, 卡: 卡依赖() })).ok).toBe(true);
    // 同一个昵称的聊天确实记得住（对照）
    expect((await 上次选的详({ 发送人号: 号我, 我: { id: 我.id, name: "becky" }, 条: 条们 })).客户们).toEqual([甲.id]);
    // 没有说话人的原件：不认、不排
    expect(await 认记住的客户({ 状态: "没认出", 发送人号: 号我, 我: { id: 我.id, name: "becky" }, 条: null, 卡们: [] })).toEqual({ 上次: [], 认: null });
    expect(await 认记住的客户({ 状态: "没认出", 发送人号: 号我, 我: { id: 我.id, name: "becky" }, 条: [], 卡们: [] })).toEqual({ 上次: [], 认: null });
  });
  it("原件自己点选写成功后，不会变成任何昵称的「上次选的」", async () => {
    const 乙 = await 建客户("示例乙");
    const id = await 造原件行({ 原因: "请挑一位" }, null);
    expect((await 页上挑客户写入(我, id, 乙.id, { 写卡, 卡: 卡依赖() })).ok).toBe(true);
    expect((await 上次选的详({ 发送人号: 号我, 我: { id: 我.id, name: "becky" }, 条: 条们 })).客户们).toEqual([]);
  });
});

describe("3 回客户名的短句标「已看」：飞书消息页那一行", () => {
  it("没找到客户的短句：行显示正常、没有撤销钮、不能挑、没有说明乱码", async () => {
    await 建客户("示例甲");
    await 造原件行();
    const 短 = await 回复("查无此客户名");
    expect(短.status).toBe("seen");
    const 行 = (await 待确认列表(我, T0)).find((x) => x.id === 短.id);
    expect(行).toMatchObject({ 状态: "seen", 摘要: "查无此客户名", 剩毫秒: null, 能挑: false, 能再总结: false, 附件数: 0, 原因: "", 客户: null, 跟进id: null });
  });
  it("认出了的短句落已忽略：不在列表里露出撤销钮", async () => {
    await 建客户("示例甲");
    await 造原件行();
    const 短 = await 回复("示例甲");
    expect(短.status).toBe("discarded");
    expect((await 待确认列表(我, T0)).find((x) => x.id === 短.id)).toBeUndefined(); // 不在列表里：没有撤销钮可点
  });
});

describe("4 网页撤销之后", () => {
  const 条们: 微信条[] = [{ 谁: "对方昵称甲", 时间: "", 类: "文字", 文: "你好" }, { 谁: "becky", 时间: "", 类: "文字", 文: "好" }];
  it("不再算「上次选的」、没有撤销钮 / 10 分钟内的已写入，同一条重新转发能再写", async () => {
    const 甲 = await 建客户("示例甲");
    const id = await 造原件行({ 原因: "请挑一位" }, 条们);
    expect((await 页上挑客户写入(我, id, 甲.id, { 写卡, 卡: 卡依赖() })).ok).toBe(true);
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } });
    const 起 = f.createdAt.getTime();
    const 入 = { 发送人号: 号我, 我: { id: 我.id, name: "becky" }, 条: 条们 };
    expect((await 上次选的详(入)).客户们).toEqual([甲.id]);
    expect((await 待确认列表(我, 起 + 60_000)).find((x) => x.id === id)?.剩毫秒).toBeGreaterThan(0);
    const 撤 = await 页上撤销(我, id, { 现在: () => 起 + 60_000, 卡: 卡依赖(), 撤销: 撤成 });
    expect(撤.ok).toBe(true);
    expect((await 上次选的详(入)).客户们).toEqual([]);
    expect((await 待确认列表(我, 起 + 61_000)).find((x) => x.id === id)).toBeUndefined();
    // 同一条重新转发：新入站行、同样内容，能再写
    const 新 = await 造原件行({ 原因: "请挑一位" }, 条们);
    const 再 = await 页上挑客户写入(我, 新, 甲.id, { 写卡, 卡: 卡依赖() });
    expect(再.ok).toBe(true);
    expect(await prisma.followUp.count({ where: { customerId: 甲.id, deletedAt: null } })).toBe(1);
    expect((await 上次选的详(入)).客户们).toEqual([甲.id]);
  });
});

describe("5 卡被回复改过以后，网页写入 / 撤销用最新的草稿", () => {
  it("回复认出后草稿的总结又变了、附件勾掉了：网页写入按库里最新的；写完网页撤销照常成", async () => {
    const 甲 = await 建客户("示例甲");
    const id = await 造原件行({ 文: "原文一句话", 总结: "旧总结正文", 卡: null });
    await 回复("示例甲");
    const 回后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    const 态 = 读卡片态(回后.draftJson)!;
    expect(态.模式).toBe("写前确认");
    // 回复改过卡之后，草稿又被改（再总结）、附件被勾掉：网页读库里这一份
    const 草 = JSON.parse(回后.draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ ...草, 总结: "新总结正文", 卡片态: { ...态, 勾: ["text"] } }) } });
    const r = await 页上挑客户写入(我, id, 甲.id, { 写卡, 卡: 卡依赖() });
    expect(r.ok).toBe(true);
    expect(await prisma.attachment.count({ where: { followUpId: 最近跟进, name: "合同.pdf" } })).toBe(0);
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } });
    expect(f.content).toContain("新总结正文");
    expect(f.content).not.toContain("旧总结正文");
    const 撤 = await 页上撤销(我, id, { 现在: () => f.createdAt.getTime() + 60_000, 卡: 卡依赖(), 撤销: 撤成 });
    expect(撤.ok).toBe(true);
    expect((await 读态(id))?.终).toBe("撤销");
  });
});
