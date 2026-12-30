/**
 * T-0487 合并补口（119）：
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
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清过期暂存, 读暂存清单 } from "@/packs/feishu/lib/feishu-attach";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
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
const 年 = 2001;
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

describe("5 自动直写只给本人负责且不在公海的客户", () => {
  /** 对方昵称不在系统 → 系统不定；AI 在正文里认出客户名并出卡（走原有 认客户 的依据核对） */
  const AI认 = async (客户id: string) => {
    const 行 = await 落();
    const r = await 处理入站消息(行.id, { 接口: 接(聊("路人乙", "我是示例丙公司的采购，想问下报价")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(客户id)] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
    return { r, 行 };
  };
  it("微信包里系统没定出客户、AI 认出本人名下的客户 → 只出确认卡，不直写", async () => {
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 我 } });
    const { r } = await AI认(c.id);
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
  });
  it("AI 认出的客户在公海里 → 不直写，出确认（候选就是这一位）", async () => {
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    const { r, 行 } = await AI认(c.id);
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    const 后 = await 草(行.id);
    expect(后.status).toBe("draft");
    expect(读草稿(后.draftJson)?.候选).toEqual([c.id]);
    expect(读草稿(后.draftJson)?.原因).toContain("确认");
  });
  it("AI 认出的客户是同事负责的 → 不直写", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 同事.id } });
    const { r, 行 } = await AI认(c.id);
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(读草稿((await 草(行.id)).draftJson)?.候选).toEqual([c.id]);
  });
});

describe("5c 昵称带号码、号码是同事的客户：不直写，候选就是那位", () => {
  it("微信包", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "岚川示例科技", phone: "13900001111", salesOwnerId: 同事.id } });
    const 行 = await 落();
    const r = await 处理入站消息(行.id, { 接口: 接(聊("小岚 13900001111", "你好，想看看影院方案")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(读草稿((await 草(行.id)).draftJson)?.候选).toEqual([c.id]);
  });
});

describe("5b 纯文字消息版：自动直写同样只给本人负责且不在公海的客户（删掉「本人私有客户」判断会红）", () => {
  const 文字 = async (客户id: string, 文: string) => {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `gate${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: 文 }) } } }), status: "pending" } });
    const r = await 处理入站消息(行.id, { 接口: {} as 飞书接口, 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(客户id)] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
    return { r, 行 };
  };
  it("本人负责、不在公海：直写 1 条（对照）", async () => {
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 我 } });
    const { r } = await 文字(c.id, "示例丙公司问六座报价");
    expect(r.结果).toBe("已写入");
    expect(写们.length).toBe(1);
  });
  it("AI 认出的客户在公海里：不直写，候选就是这一位", async () => {
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    const { r, 行 } = await 文字(c.id, "示例丙公司问六座报价");
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(读草稿((await 草(行.id)).draftJson)?.候选).toEqual([c.id]);
  });
  it("AI 认出的客户是同事负责的：不直写，候选就是这一位", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "示例丙公司", phone: "", salesOwnerId: 同事.id } });
    const { r, 行 } = await 文字(c.id, "示例丙公司问六座报价");
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(读草稿((await 草(行.id)).draftJson)?.候选).toEqual([c.id]);
  });
});

describe("1/8 读不出消息的包：附件先暂存、带回草稿", () => {
  const 坏包 = (附: Record<string, Uint8Array>) => zipSync({ "聊天记录.txt": strToU8("这里没有任何消息头"), ...附 });
  const 跑 = async (数据: Uint8Array, 暂存根: string) => {
    const 行 = await 落();
    const r = await 处理入站消息(行.id, { 接口: 接(数据), 识图: async () => null, 写卡, 回执发: async () => {}, 卡: { 不发卡: true, 暂存根 } });
    return { r, 行 };
  };
  it("附件已暂存、记进草稿的卡片态；页面据此给挑客户", async () => {
    const 暂 = path.join(根, "a");
    const { r, 行 } = await 跑(坏包({ "a.jpg": new Uint8Array([1, 2, 3]), "b.pdf": new Uint8Array([4, 5]) }), 暂);
    expect(r.结果).toBe("待挑");
    const 后 = await 草(行.id);
    expect(后.status).toBe("draft");
    expect(读卡片态(后.draftJson)?.附.map((a) => a.名).sort()).toEqual(["a.jpg", "b.pdf"]);
    expect(读暂存清单(行.id, 暂).length).toBe(2);
  });
  it("一样附件都没有：草稿照旧没有附件（页面提示重新转发）", async () => {
    const 暂 = path.join(根, "b");
    const { 行 } = await 跑(坏包({}), 暂);
    expect(读卡片态((await 草(行.id)).draftJson)?.附 ?? []).toEqual([]);
    expect(读暂存清单(行.id, 暂).length).toBe(0);
  });
  it("暂存目录开不了（根是个文件）：不抛、不丢草稿，附件记成没存", async () => {
    const 坏根 = path.join(根, "file-as-root");
    fs.writeFileSync(坏根, "x");
    const { r, 行 } = await 跑(坏包({ "a.jpg": new Uint8Array([1]) }), 坏根);
    expect(r.结果).toBe("待挑");
    const 后 = await 草(行.id);
    expect(后.status).toBe("draft");
    expect(读卡片态(后.draftJson)?.附 ?? []).toEqual([]);
  });
  it("重复投递：第二次不处理，附件不多存", async () => {
    const 暂 = path.join(根, "c");
    const { 行 } = await 跑(坏包({ "a.jpg": new Uint8Array([1, 2]) }), 暂);
    const 再 = await 处理入站消息(行.id, { 接口: 接(坏包({ "a.jpg": new Uint8Array([1, 2]) })), 识图: async () => null, 写卡, 回执发: async () => {}, 卡: { 不发卡: true, 暂存根: 暂 } });
    expect(再.结果).toBe("跳过");
    expect(读暂存清单(行.id, 暂).length).toBe(1);
  });
  it("单个附件超过上限：不列进可挂的附件、也不丢草稿", async () => {
    const 暂 = path.join(根, "d");
    const 大 = new Uint8Array(30 * 1024 * 1024);
    const { r, 行 } = await 跑(坏包({ "big.mp4": 大, "a.jpg": new Uint8Array([1]) }), 暂);
    expect(r.结果).toBe("待挑");
    const 态 = 读卡片态((await 草(行.id)).draftJson);
    expect(态?.附.map((a) => a.名)).toEqual(["a.jpg"]);
    expect(态?.没存.some((m) => m.名 === "big.mp4")).toBe(true);
  });
  it("压缩包解开后太大（炸弹）：拒收，不留暂存、草稿没有附件", async () => {
    const 暂 = path.join(根, "e");
    const 炸 = zipSync({ "聊天记录.txt": strToU8("没有消息头"), "z.bin": new Uint8Array(160 * 1024 * 1024) }, { level: 9 });
    const { r, 行 } = await 跑(炸, 暂);
    expect(r.结果).toBe("待挑");
    expect(读暂存清单(行.id, 暂).length).toBe(0);
    expect(读卡片态((await 草(行.id)).draftJson)?.附 ?? []).toEqual([]);
  }, 60_000);
  it("草稿被忽略后：附件按现有规则清掉", async () => {
    const 暂 = path.join(根, "f");
    const { 行 } = await 跑(坏包({ "a.jpg": new Uint8Array([1]) }), 暂);
    expect(读暂存清单(行.id, 暂).length).toBe(1);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "discarded" } });
    const 删 = await 清过期暂存((id) => prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { status: true, receivedAt: true } }), new Date((await 草(行.id)).receivedAt.getTime() + 1000), 暂);
    expect(删).toBe(1);
    expect(读暂存清单(行.id, 暂).length).toBe(0);
  });
});

describe("2 单条消息的包用收到时间", () => {
  it("收到时间文：本地 YYYY-MM-DD HH:mm", async () => {
    const { 收到时间文 } = await import("@/packs/feishu/lib/feishu-receipt-names");
    expect(收到时间文(new Date(年, 4, 6, 7, 8))).toBe(`${年}-05-06 07:08`);
    expect(收到时间文(null)).toBeUndefined();
  });
  it("单条包（只有「·正文」）：草稿文字里带收到时间，不出「：」开头", async () => {
    const 包 = zipSync({ "聊天记录.txt": strToU8("·请问示例产品多少钱\n") });
    const 行 = await 落(new Date(年, 4, 6, 7, 8));
    const r = await 处理入站消息(行.id, { 接口: 接(包), 识图: async () => null, 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
    expect(r.结果).toBe("待挑");
    const 文 = 读草稿((await 草(行.id)).draftJson)?.文 ?? "";
    expect(文).toContain("07:08");
    expect(文).toContain("请问示例产品多少钱");
    expect(文.startsWith("：")).toBe(false);
    expect(文).not.toContain("Invalid");
  });
});
