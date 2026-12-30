/**
 * T-0520 乙 A：记住的昵称直接出确认卡（只出卡、不直写）。真入口、编造数据、注入替身、固定时钟。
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
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 含我名的我方键们 } from "@/packs/feishu/lib/feishu-pick-hints";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-rem-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const 微包 = (对方: string, 我方 = "becky") =>
  zipSync({ "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", "你好，想了解一下报价", "", `·${我方}`, "2000年3月5日 09:06", "好的，下周给你报价"].join("\n")) });
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 写们: Proposal[] = [];
const 写卡 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => (写们.push(c), { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });
const 跑 = async (对方: string, 我方 = "becky") => {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rm${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
  const r = await 处理入站消息(行.id, { 接口: 接(微包(对方, 我方)), 识图: async () => null, 出卡: async () => ({ 卡们: [] }), 写卡, 回执发: async () => {}, 卡: { 发卡: async () => `om_${++seq}`, 更新卡: async () => {}, 现在: () => 1_800_000_000_000 } });
  const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
  return { r, 行: 后, 草: 读草稿(后.draftJson), 态: 读卡片态(后.draftJson) };
};
const 人点原因 = "认出多位可能的客户，请挑一位";
const 基准毫秒 = 1_000_000_000_000;
let 序 = 0;
const 旧行 = async (客户id: string, 昵称: string, 额外: { 我方?: string; 否认?: string[]; 删跟进?: boolean; 状态?: string } = {}) => {
  // 上次选的只认还在的跟进（T-0521 11）：每条旧行配一条真跟进
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "x", status: "已完成", customerId: 客户id, ownerId: 我, ...(额外.删跟进 ? { deletedAt: new Date(基准毫秒) } : {}) } });
  return prisma.inboundCommunicationIngest.create({
    data: {
      channel: "feishu", externalMessageId: `rmold${++seq}`, senderExternalId: 号我, rawContent: "", status: 额外.状态 ?? "confirmed",
      customerId: 客户id, followUpId: f.id, receivedAt: new Date(基准毫秒 + ++序 * 60_000),
      draftJson: JSON.stringify({ 文: "x", 卡: null, 候选: [客户id], 原因: 人点原因, ...(额外.否认 ? { 否认: 额外.否认 } : {}), 卡片态: { 模式: "已写入", 客户名: "x", 要点: "x", 附: [], 条: [{ 谁: 昵称, 时间: "", 类: "文本", 文: "x" }, { 谁: 额外.我方 ?? "becky", 时间: "", 类: "文本", 文: "y" }] } }),
    },
  });
};

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  写们.length = 0;
  序 = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});

describe("A1 记住的昵称：恰好一位 → 确认卡，本人点了才写", () => {
  it("人点过一位、仍有效：出写前确认卡，卡上写明上次选的，不直写", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙");
    const { r, 行, 草, 态 } = await 跑("路人乙");
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(行.status).toBe("draft");
    expect(行.customerId).toBe(a.id);
    expect(草?.候选).toEqual([a.id]);
    expect(态?.模式).toBe("写前确认");
    expect(态?.记忆话).toBe("上次「路人乙」选的是这位");
  });
  it("卡上的话：蓝卡标题 + 上次选的那句 + 不是这位按钮", async () => {
    const { 画卡 } = await import("@/packs/feishu/lib/feishu-card-flow");
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙");
    const { 态 } = await 跑("路人乙");
    const 文 = JSON.stringify(画卡(态!));
    expect(文).toContain("认出了客户，要写入吗");
    expect(文).toContain("上次「路人乙」选的是这位");
    expect(文).toContain("不是这位");
  });
  it("仍要本人点：写前确认的卡点「写入」才写", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙");
    const { 行 } = await 跑("路人乙");
    expect(写们.length).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: a.id } })).toBe(1); // 只有造旧行时配的那条
    void 行;
  });
  it("客户已不在本人名下 / 已删 / 在公海：不出确认卡（也不进候选）", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const 转 = await 建客户("示例乙");
    await 旧行(转.id, "路人丙");
    await prisma.customer.update({ where: { id: 转.id }, data: { salesOwnerId: 同事.id } });
    const 删 = await 建客户("示例丁");
    await 旧行(删.id, "路人丁");
    await prisma.customer.update({ where: { id: 删.id }, data: { deletedAt: new Date(基准毫秒 + 86_400_000) } });
    const 海 = await 建客户("示例戊");
    await 旧行(海.id, "路人戊");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    for (const [昵, c] of [["路人丙", 转], ["路人丁", 删], ["路人戊", 海]] as const) {
      const { 态, 草 } = await 跑(昵);
      expect(态?.模式, 昵).toBe("选人");
      expect(草?.候选 ?? [], 昵).not.toContain(c.id);
    }
  });
  it("对方昵称太通用（微信用户）不记，仍出选人卡", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "微信用户");
    const { 态 } = await 跑("微信用户");
    expect(态?.模式).toBe("选人");
  });
  it("系统直写的行不算人点（直写预写原因）", async () => {
    const a = await 建客户("示例甲");
    const 行 = await 旧行(a.id, "路人乙");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: 行.draftJson!.replace(人点原因, "已认出客户，上一次没写成，请确认后再写") } });
    const { 态 } = await 跑("路人乙");
    expect(态?.模式).toBe("选人");
  });
});

describe("A1/A2 点过不是这位 / 选过两位", () => {
  it("同一昵称以前选过两位不同客户：仍出选人卡，两位都在最前，不自动挑", async () => {
    const a = await 建客户("示例甲"), b = await 建客户("示例乙");
    await 建客户("示例丙");
    await 旧行(a.id, "路人乙");
    await 旧行(b.id, "路人乙");
    const { 态, 草 } = await 跑("路人乙");
    expect(态?.模式).toBe("选人");
    expect(草?.候选.slice(0, 2)).toEqual([b.id, a.id]);
    expect(写们.length).toBe(0);
  });
  it("甲被「不是这位」否认后另选了乙：以后只认乙，出确认卡", async () => {
    const a = await 建客户("示例甲"), b = await 建客户("示例乙");
    await 旧行(a.id, "路人乙");
    await 旧行(b.id, "路人乙", { 否认: [a.id] });
    const { 态, 草 } = await 跑("路人乙");
    expect(态?.模式).toBe("写前确认");
    expect(草?.候选).toEqual([b.id]);
  });
  it("点「不是这位」：回到选人卡，并把这位记进否认；候选不含这位", async () => {
    const a = await 建客户("示例甲"), b = await 建客户("示例乙");
    await 旧行(a.id, "路人乙");
    const { 行 } = await 跑("路人乙");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...JSON.parse(行.draftJson!), 候选: [a.id, b.id], 卡片态: { ...读卡片态(行.draftJson)!, 消息号: "om_card" } }) } });
    const r = await 处理卡片回调(
      { header: { event_id: "ev_nt", event_type: "card.action.trigger" }, event: { operator: { open_id: 号我 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: "om_card" } } },
      { 现在: () => 1_800_000_000_000, 更新卡: async () => {}, 搜昵称: async () => [] },
    );
    await r.后台;
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    const j = JSON.parse(后.draftJson!) as { 否认?: string[]; 候选: string[] };
    expect(读卡片态(后.draftJson)?.模式).toBe("选人");
    expect(j.否认).toEqual([a.id]);
    expect(j.候选).not.toContain(a.id);
  });
});

describe("A3 首次就能分清我方：昵称里含发送人姓名", () => {
  it("我方网名含系统姓名、历史只有一次：照样认出（以前要两次才推得出）", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙", { 我方: "becky-市场部" });
    const { 态 } = await 跑("路人乙", "becky-市场部");
    expect(态?.模式).toBe("写前确认");
  });
  it("含我名的昵称正好是本人名下联系人的同名：不当我方", async () => {
    const a = await 建客户("示例甲");
    await prisma.contact.create({ data: { customerId: a.id, name: "becky-市场部" } });
    expect(await 含我名的我方键们(我, "becky", [{ 谁: "becky-市场部" }, { 谁: "路人乙" }])).toEqual(new Set());
    expect([...(await 含我名的我方键们(我, "becky", [{ 谁: "becky-售后" }, { 谁: "路人乙" }]))]).toEqual(["becky-售后"]);
  });
  it("姓名不足两个字不推", async () => {
    expect(await 含我名的我方键们(我, "李", [{ 谁: "李先生" }])).toEqual(new Set());
  });
});

describe("审后修：9 / 11 / 7", () => {
  it("11 在系统里直接删掉的那条跟进，对应的「上次选的」不再算数", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙", { 删跟进: true });
    const { 态 } = await 跑("路人乙");
    expect(态?.记忆话).toBeUndefined();
  });
  it("7 点了「不是这位」后没写成 / 被忽略：否认也记住，下次同昵称不再直接认成那位（撤销的照旧不算选过）", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙");
    await 旧行(a.id, "路人乙", { 否认: [a.id], 状态: "discarded" });
    const { 态, 草 } = await 跑("路人乙");
    expect(态?.记忆话).toBeUndefined();
    expect(草?.上次选的 ?? null).toBeNull();
  });
  it("9 聊天里已有与本人系统姓名完全相同的昵称：别的含名昵称不再当我方", async () => {
    const { 含我名的我方键们 } = await import("@/packs/feishu/lib/feishu-pick-hints");
    const 谁 = (n: string) => ({ 谁: n });
    expect([...(await 含我名的我方键们(我, "becky", [谁("becky"), 谁("becky 的助理"), 谁("路人乙")]))]).toEqual([]);
    expect([...(await 含我名的我方键们(我, "becky", [谁("becky 的助理"), 谁("路人乙")]))]).toEqual(["becky 的助理"]);
  });
});
