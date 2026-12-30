/**
 * T-0513（231B B2）：聊天开始前后 24 小时内本人新建的客户，列进候选并写理由（只排候选、不标最像、不直写）；入站表 followUpId 索引。
 * 真入口、编造数据、注入替身；聊天时刻写死在微信包里（北京 2000-03-05 09:05），建档时刻用 createdAt 显式造，不读系统时钟。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { 补业务角色 } from "./helpers/ent-role-fill";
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

import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 建档理由标, 标建档, 合并候选 } from "@/packs/feishu/lib/feishu-pick-hints";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-b2-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const 北京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
/** 聊天里每条 [时间, 谁, 正文]；时间写「2000年3月5日 09:05」这种 */
type 句 = [string, string, string];
const 微包 = (句们: 句[]) => zipSync({ "聊天记录.txt": strToU8(句们.map(([时, 谁, 文]) => [`·${谁}`, 时, 文, ""].join("\n")).join("\n")) });
const 默认聊天: 句[] = [["2000年3月5日 09:05", "路人乙", "你好，想了解一下报价"], ["2000年3月5日 09:06", "becky", "好的，下周给你报价"]];
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = () => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `b2${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
const 建客户 = (name: string, 建于: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, createdAt: 北京(建于), ...额外 } });
const 写们: Proposal[] = [];
const 写卡 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => (写们.push(c), { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });
const 跑 = async (聊天: 句[] = 默认聊天) => {
  const 行 = await 落();
  const r = await 处理入站消息(行.id, { 接口: 接(微包(聊天)), 识图: async () => null, 出卡: async () => ({ 卡们: [] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
  const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
  return { r, 草: 读草稿(后.draftJson), 原: JSON.parse(后.draftJson ?? "{}") as { 建档候选?: string[]; 上次选的?: string } };
};

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  写们.length = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
  await 补业务角色();
});

describe("231B B2：聊天开始前后 24 小时内本人新建的客户进候选", () => {
  it("聊天前 3 小时新建的：列进候选、记进建档候选、不直写、不写「最像」", async () => {
    const a = await 建客户("示例甲", "2000-03-05 06:00");
    const { r, 草, 原 } = await 跑();
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(草?.候选).toContain(a.id);
    expect(原.建档候选).toEqual([a.id]);
    expect(草?.原因).toContain("聊天那天新建");
    expect(草?.原因).not.toContain("最像");
  });
  it("边界：恰好前 24 小时、恰好后 24 小时算；差 1 分钟不算（期望 [前24h, 后24h] 两位）", async () => {
    const 前整 = await 建客户("边前整", "2000-03-04 09:05");
    const 前差 = await 建客户("边前差", "2000-03-04 09:04");
    const 后整 = await 建客户("边后整", "2000-03-06 09:05");
    const 后差 = await 建客户("边后差", "2000-03-06 09:06");
    const { 草 } = await 跑();
    const 候 = new Set(草?.候选 ?? []);
    expect([前整.id, 后整.id].every((i) => 候.has(i))).toBe(true);
    expect([前差.id, 后差.id].some((i) => 候.has(i))).toBe(false);
  });
  it("别人名下的、公海里的、已删的都不列", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const 别 = await prisma.customer.create({ data: { name: "别人的", phone: "", salesOwnerId: 同事.id, createdAt: 北京("2000-03-05 08:00") } });
    const 海 = await 建客户("公海的", "2000-03-05 08:00");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    const 删 = await 建客户("删掉的", "2000-03-05 08:00", { deletedAt: 北京("2000-03-05 08:30") });
    const { 草 } = await 跑();
    for (const x of [别, 海, 删]) expect(草?.候选 ?? []).not.toContain(x.id);
  });
  it("窗口里多于 5 位：只列离聊天开始最近的 5 位", async () => {
    const 们: { id: string }[] = [];
    for (let i = 0; i < 7; i++) 们.push(await 建客户(`示例${i}`, `2000-03-05 0${i}:00`));
    const { 草 } = await 跑();
    expect(草?.候选.length).toBe(5);
    // 09:05 起算：离得最近的 5 位是 06:00 ～ 02:00 之后的 …… 即 i = 6、5、4、3、2（06:00、05:00、04:00、03:00、02:00）
    expect([...(草?.候选 ?? [])].sort()).toEqual([2, 3, 4, 5, 6].map((i) => 们[i].id).sort());
  });
  it("窗口内本人新建超 200 位：最近的一位在聊天之后也必须进候选（不被按时间升序截掉）", async () => {
    const 起 = 北京("2000-03-05 09:05").getTime();
    await prisma.customer.createMany({ data: Array.from({ length: 250 }, (_, i) => ({ name: `批${i}`, phone: "", salesOwnerId: 我, createdAt: new Date(起 - (2 + 249 - i) * 60_000) })) });
    const 后 = await prisma.customer.create({ data: { name: "聊天后最近", phone: "", salesOwnerId: 我, createdAt: new Date(起 + 60_000) } });
    const { 草 } = await 跑();
    expect(草?.候选).toContain(后.id);
  });
  it("排在二字名等其他候选前面", async () => {
    const 老 = await 建客户("苏衍", "1999-01-01 08:00");
    const 新 = await 建客户("示例新", "2000-03-05 08:00");
    const { 草 } = await 跑([["2000年3月5日 09:05", "路人乙", "苏衍说下周来看场地"], ["2000年3月5日 09:06", "becky", "好的"]]);
    expect(草?.候选.indexOf(新.id)).toBeLessThan(草?.候选.indexOf(老.id) ?? -1);
    expect(草?.候选).toContain(老.id);
  });
  it("聊天里有加好友的话：以那一条的时刻为准（首条是 3 月 5 日，加好友在 3 月 9 日 → 只列 3 月 9 日前后新建的）", async () => {
    const 近首条 = await 建客户("近首条", "2000-03-05 08:00");
    const 近加好友 = await 建客户("近加好友", "2000-03-09 08:00");
    const { 草 } = await 跑([
      ["2000年3月5日 09:05", "路人乙", "你好，想了解一下报价"],
      ["2000年3月9日 09:05", "路人乙", "我通过了你的朋友验证请求，现在我们可以开始聊天了"],
      ["2000年3月9日 09:06", "becky", "好的"],
    ]);
    expect(草?.候选).toContain(近加好友.id);
    expect(草?.候选 ?? []).not.toContain(近首条.id);
  });
  it("单条转发（没有昵称，时间是收到那一刻）：不用它当聊天开始时刻", async () => {
    const { 聊天开始时刻 } = await import("@/packs/feishu/lib/feishu-pick-hints");
    expect(聊天开始时刻([{ 谁: "", 时间: "2000-03-05 09:05", 文: "转发的一句话" }])).toBeNull();
    expect(聊天开始时刻([{ 谁: "路人乙", 时间: "2000-03-05 09:05", 文: "你好" }])).toBe(北京("2000-03-05 09:05").getTime());
  });
  it("聊天没有可解析的时刻：不加（不报错）", async () => {
    await 建客户("示例甲", "2000-03-05 08:00");
    const { r, 草 } = await 跑([["", "路人乙", "你好"], ["", "becky", "好的"]]);
    expect(r.结果).toBe("待挑");
    expect(草?.候选 ?? []).toEqual([]);
  });
});

describe("231B B2：理由标与合并顺序", () => {
  it("标建档：只给建档候选那几位的按钮加「聊天那天新建·」，已带「上次选的·」的不重复加", () => {
    expect(标建档(["甲", "乙", "丙"], ["a", "b", "c"], ["b"])).toEqual(["甲", `${建档理由标}乙`, "丙"]);
    expect(标建档(["上次选的·甲"], ["a"], ["a"])).toEqual(["上次选的·甲"]);
    expect(标建档(["甲"], ["a"], [])).toEqual(["甲"]);
  });
  it("合并候选：上次选的 → 建档 → 原有 → 二字名，去重，最多 5 位", () => {
    const r = 合并候选(["u"], ["o1", "b1"], ["t1"], ["b1", "b2"]);
    expect(r.列).toEqual(["u", "b1", "b2", "o1", "t1"]);
    expect(合并候选([], [], [], ["a", "b", "c", "d", "e", "f"])).toMatchObject({ 列: ["a", "b", "c", "d", "e"], 没列出: 1 });
  });
  it("合并候选：原有候选不空时，聊天那天新建最多占 3 位，原有的不被全挤出前 5", () => {
    const r = 合并候选([], ["o1", "o2"], [], ["b1", "b2", "b3", "b4", "b5"]);
    expect(r.列).toEqual(["b1", "b2", "b3", "o1", "o2"]);
    expect(r.建档列).toEqual(["b1", "b2", "b3"]);
    expect(r.没列出).toBe(2);
    // 上次选的占位后，新建仍最多 3 位
    expect(合并候选(["u"], ["o1", "o2"], [], ["b1", "b2", "b3", "b4"]).列).toEqual(["u", "b1", "b2", "b3", "o1"]);
  });
});

describe("231B：入站表按 followUpId 查有索引", () => {
  it("InboundCommunicationIngest_followUpId_idx 在库里、迁移文件幂等", async () => {
    const 索引们 = (await prisma.$queryRawUnsafe<{ name: string }[]>(`PRAGMA index_list("InboundCommunicationIngest")`)).map((r) => r.name);
    expect(索引们).toContain("InboundCommunicationIngest_followUpId_idx");
    const sql = fs.readFileSync(path.join(process.cwd(), "migrations", "20261220010000-inbound-followup-idx.sql"), "utf8");
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "InboundCommunicationIngest_followUpId_idx" ON "InboundCommunicationIngest"\("followUpId"\)/);
  });
});
