/**
 * T-0488：二字名客户列进候选 + 记住昵称（上次选的）。真入口、编造数据、注入替身。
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
const 问们: string[] = [];
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async (a: { question: string }) => (问们.push(a.question), { proposals: [], text: "" }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 唯一对方键, 可记昵称键, 直写预写原因, 上次选的标, 标上次选的 } from "@/packs/feishu/lib/feishu-pick-hints";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-who-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const 微包 = (对方: string, 正文: string, 我方 = "becky") =>
  zipSync({ "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", 正文, "", `·${我方}`, "2000年3月5日 09:06", "好的，下周给你报价"].join("\n")) });
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = (号 = 号我) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `ph${++seq}`, senderExternalId: 号, rawContent: 包事件, status: "pending" } });
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 写们: Proposal[] = [];
const 写卡 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => (写们.push(c), { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });
const 跑 = async (对方: string, 正文 = "你好，想了解一下报价", 号 = 号我, 我方 = "becky") => {
  const 行 = await 落(号);
  const r = await 处理入站消息(行.id, { 接口: 接(微包(对方, 正文, 我方)), 识图: async () => null, 出卡: async () => ({ 卡们: [] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
  const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
  return { r, 草: 读草稿(后.draftJson), 原: JSON.parse(后.draftJson ?? "{}") as { 上次选的?: string } };
};
const 人点原因 = "认出多位可能的客户，请挑一位";
/** 造一条以前已写入的入站行：对方昵称 + 选的客户 + 草稿原因（人点 / 系统直写靠它分） */
const 基准毫秒 = 1_000_000_000_000; // 固定的假时刻（只求先后有序）
let 序 = 0;
const 旧行 = async (客户id: string, 昵称: string, 原因: string, 额外: { status?: string; 号?: string; 我方?: string } = {}) => {
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "x", status: "已完成", customerId: 客户id, ownerId: (await prisma.user.findFirstOrThrow()).id } }); // 上次选的只认还在的跟进
  return prisma.inboundCommunicationIngest.create({
    data: {
      channel: "feishu", externalMessageId: `old${++seq}`, senderExternalId: 额外.号 ?? 号我, rawContent: "", status: 额外.status ?? "confirmed",
      customerId: 客户id, followUpId: f.id, receivedAt: new Date(基准毫秒 + ++序 * 60_000),
      draftJson: JSON.stringify({ 文: "x", 卡: null, 候选: [客户id], 原因, 卡片态: { 模式: "已写入", 客户名: "x", 要点: "x", 附: [], 条: [{ 谁: 昵称, 时间: "", 类: "文本", 文: "x" }, { 谁: 额外.我方 ?? "becky", 时间: "", 类: "文本", 文: "y" }] } }),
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

describe("二字名客户单独出现：只列候选、不直写", () => {
  it("聊天只说到苏衍：列进候选，没有写入", async () => {
    const a = await 建客户("苏衍");
    const { r, 草 } = await 跑("路人乙", "苏衍说下周来看场地");
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(草?.候选).toContain(a.id);
  });
  it("只出现在更长的名字里（苏衍商贸）不算点到二字名；长名自己列", async () => {
    const 短 = await 建客户("苏衍");
    const 长 = await 建客户("苏衍商贸");
    const { 草 } = await 跑("路人乙", "苏衍商贸的报价麻烦再确认");
    expect(草?.候选).toContain(长.id);
    expect(草?.候选).not.toContain(短.id);
  });
  it("长名之外另有一处单独的苏衍：两位都列", async () => {
    const 短 = await 建客户("苏衍");
    const 长 = await 建客户("苏衍商贸");
    const { 草 } = await 跑("路人乙", "苏衍商贸的报价麻烦再确认，另外苏衍本人周三来");
    expect([...(草?.候选 ?? [])].sort()).toEqual([短.id, 长.id].sort());
  });
  it("公海里的二字名客户不列；别人名下的不列", async () => {
    const 海 = await 建客户("苏衍");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const 别 = await prisma.customer.create({ data: { name: "贺舟", phone: "", salesOwnerId: 同事.id } });
    const { 草 } = await 跑("路人乙", "苏衍和贺舟都说周三");
    expect(草?.候选 ?? []).not.toContain(海.id);
    expect(草?.候选 ?? []).not.toContain(别.id);
  });
  it("多于 5 位：只列 5 位，原因末尾写「还有 N 位没列出」", async () => {
    const 名们 = ["苏衍", "贺舟", "林岚", "秦卓", "顾宁", "周衡", "沈明"];
    for (const n of 名们) await 建客户(n);
    const { 草 } = await 跑("路人乙", `${名们.join("、")}都来`);
    expect(草?.候选.length).toBe(5);
    expect(草?.原因).toContain("还有 2 位没列出");
  });
});

describe("记住昵称：只记人点选写成功的", () => {
  it("人点过的排候选第一位并记「上次选的」，不直写", async () => {
    const a = await 建客户("示例甲");
    const b = await 建客户("示例乙");
    await 旧行(a.id, "路人乙", 人点原因);
    const { r, 草, 原 } = await 跑("路人乙");
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(草?.候选[0]).toBe(a.id);
    expect(原.上次选的).toBe(a.id);
    void b;
  });
  it("系统直写的行（原因是直写预写原因）不算", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙", 直写预写原因);
    const { 草, 原 } = await 跑("路人乙");
    expect(草?.候选 ?? []).not.toContain(a.id);
    expect(原.上次选的).toBeUndefined();
  });
  it("同一昵称选过两位：最近一次排前，两位都列", async () => {
    const a = await 建客户("示例甲");
    const b = await 建客户("示例乙");
    await 旧行(a.id, "路人乙", 人点原因);
    await 旧行(b.id, "路人乙", 人点原因);
    const { 草 } = await 跑("路人乙");
    expect(草?.候选.slice(0, 2)).toEqual([b.id, a.id]);
  });
  it("撤销过的（状态已不是已写入）不算", async () => {
    const a = await 建客户("示例甲");
    await 旧行(a.id, "路人乙", 人点原因, { status: "discarded" });
    const { 草 } = await 跑("路人乙");
    expect(草?.候选 ?? []).not.toContain(a.id);
  });
  it("客户已删 / 已转走：不出现；别的发送人选的不借用", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const 删 = await 建客户("示例甲");
    const 转 = await 建客户("示例乙");
    const 别人的 = await 建客户("示例丙");
    await 旧行(删.id, "路人乙", 人点原因);
    await 旧行(转.id, "路人乙", 人点原因);
    await 旧行(别人的.id, "路人乙", 人点原因, { 号: "ou_other" });
    await prisma.customer.update({ where: { id: 删.id }, data: { deletedAt: new Date(基准毫秒 + 86_400_000) } });
    await prisma.customer.update({ where: { id: 转.id }, data: { salesOwnerId: 同事.id } });
    const { 草, 原 } = await 跑("路人乙");
    for (const i of [删.id, 转.id, 别人的.id]) expect(草?.候选 ?? []).not.toContain(i);
    expect(原.上次选的).toBeUndefined();
  });
  it("通用昵称（微信用户 / 我 / 纯符号）不记", async () => {
    const a = await 建客户("示例甲");
    for (const 昵 of ["微信用户", "我", "😀😀"]) {
      await 旧行(a.id, 昵, 人点原因);
      const { 草 } = await 跑(昵);
      expect(草?.候选 ?? []).not.toContain(a.id);
    }
    expect(可记昵称键("微信用户")).toBe(false);
    expect(可记昵称键("!!!")).toBe(false);
    expect(可记昵称键("路人乙")).toBe(true);
  });
  it("发送人的微信网名和系统姓名不同：对方是单字 / 表情 / 微信用户时，不把自己的网名当成对方", async () => {
    const a = await 建客户("示例甲");
    for (const 昵 of ["辉", "🌸", "微信用户"]) {
      await 旧行(a.id, 昵, 人点原因, { 我方: "小示" });
      const { 草, 原 } = await 跑(昵, undefined, undefined, "小示");
      expect(草?.候选 ?? [], 昵).not.toContain(a.id);
      expect(原.上次选的, 昵).toBeUndefined();
    }
  });
  it("网名和系统姓名不同、对方昵称正常：推得出自己的网名后照样记得", async () => {
    const a = await 建客户("示例甲"), b = await 建客户("示例乙");
    await 旧行(a.id, "路人乙", 人点原因, { 我方: "小示" });
    await 旧行(b.id, "路人丙", 人点原因, { 我方: "小示" });
    const { 原 } = await 跑("路人乙", undefined, undefined, "小示");
    expect(原.上次选的).toBe(a.id);
    expect(写们.length).toBe(0);
  });
  it("唯一对方键：两个都不认识 = 拿不准", () => {
    const 条 = [{ 谁: "小示" }, { 谁: "路人乙" }];
    expect(唯一对方键(条, "becky", new Set())).toBeNull();
    expect(唯一对方键(条, "becky", new Set(["小示", "路人乙"]))).toBeNull();
    expect(唯一对方键(条, "小示", new Set())).toBe("路人乙");
  });
  it("按钮加「上次选的」标，只标那一位", () => {
    expect(标上次选的(["甲 · NO.1", "乙 · NO.2"], ["a", "b"], "b")).toEqual(["甲 · NO.1", `${上次选的标}乙 · NO.2`]);
    expect(标上次选的(["甲"], ["a"], null)).toEqual(["甲"]);
  });
});
