/**
 * T-0487 A：飞书聊天先由系统按对方昵称定客户，AI 只写要点。
 * 走 处理入站消息 真入口（模型、飞书接口、发卡、写卡都是注入替身，不连网）；客户名、昵称、号码全部编造。
 * 钉住：本人唯一同名才直写（同事 / 公海同名不碍事、本人两位同名不直写）；AI 出的卡指向别人也换回系统定的那位；没出卡用兜底卡并写明；
 *       写前确认开着只出确认；没定客户照旧走 AI 并带「记成跟进」指令；昵称规整（空格不删、全半角、大小写、重音）；号码认人；我方昵称从历史推。
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", () => ({ 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/enterprise/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 问们: string[] = [];
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async (a: { question: string }) => (问们.push(a.question), { proposals: [], text: "" }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿, 默认出卡 } from "@/lib/enterprise/feishu-direct";
import { 规整昵称, 比对键, 归位到定客户 } from "@/lib/enterprise/feishu-who";
import { 清回执记录 } from "@/lib/enterprise/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/lib/enterprise/feishu-extract";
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
const 落 = () => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `who${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
const 跟进卡 = (customerId: string, content = "AI 要点：对方问了报价，下周回电"): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content, occurredAt: "", reason: "r" }) as unknown as Proposal;
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 写们: Proposal[] = [];
const 写卡 = async (_我: unknown, c: Proposal): Promise<ApplyResult> => (写们.push(c), { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } });
const 见: { 文: string; 围?: boolean; 客户?: { id: string; 名: string } }[] = [];
const 跑 = async (对方: string, 出: (客户id?: string) => Proposal[], 我方 = "becky") => {
  const 行 = await 落();
  const r = await 处理入站消息(行.id, {
    接口: 接(微包(对方, "你好，想了解一下报价", 我方)),
    识图: async () => null,
    出卡: async (问) => (见.push(问), { 卡们: 出(问.客户?.id) }),
    写卡,
    回执发: async () => {},
    卡: { 不发卡: true },
  });
  return { r, 行 };
};

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  写们.length = 0;
  见.length = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});

describe("昵称规整", () => {
  it("中间空格并成一个、不删；全半角、大小写、重音按同一个键", () => {
    expect(规整昵称("  Anna   Marie  ")).toBe("Anna Marie");
    expect(比对键("Ａnna  MARIE")).toBe(比对键("anna marie"));
    expect(比对键("Andrés")).toBe(比对键("Andrés"));
    expect(比对键("Anna Marie")).not.toBe(比对键("AnnaMarie"));
    expect(规整昵称("😀张三 ")).toBe("张三");
  });
});

describe("系统先定客户", () => {
  it("本人唯一同名：定下客户、AI 只写要点；AI 出的卡指向别人也换回定的那位；直写", async () => {
    const a = await 建客户("示例甲");
    const 别 = await 建客户("示例乙");
    const { r } = await 跑("示例甲", () => [跟进卡(别.id)]);
    expect(r.结果).toBe("已写入");
    expect(见[0].客户).toEqual({ id: a.id, 名: "示例甲" });
    expect(见[0].围).toBe(true);
    expect((写们[0] as { customerId: string }).customerId).toBe(a.id);
  });
  it("同事名下和公海里另有同名：不影响本人这位被认出", async () => {
    const 同事 = await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } });
    const a = await 建客户("示例甲");
    await prisma.customer.create({ data: { name: "示例甲", phone: "", salesOwnerId: 同事.id } });
    const 海 = await 建客户("示例甲");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    const { r } = await 跑("示例甲", () => [跟进卡(a.id)]);
    expect(r.结果).toBe("已写入");
    expect((写们[0] as { customerId: string }).customerId).toBe(a.id);
  });
  it("本人名下两位同名：不直写，两位都是候选", async () => {
    const a = await 建客户("示例甲");
    const b = await 建客户("示例甲");
    const { r, 行 } = await 跑("示例甲", () => [跟进卡(a.id)]);
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect(见[0].客户).toBeUndefined();
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect([...(读草稿(后.draftJson)?.候选 ?? [])].sort()).toEqual([a.id, b.id].sort());
  });
  it("群聊：两位对方都对得上系统里的客户，AI 只认出一位也不直写", async () => {
    const a = await 建客户("示例甲");
    const b = await 建客户("示例乙");
    const 行 = await 落();
    const r = await 处理入站消息(行.id, { 接口: 接(zipSync({ "聊天记录.txt": strToU8(["·示例甲", "2000年3月5日 09:05", "周三碰方案", "", "·示例乙", "2000年3月5日 09:06", "我也周三", "", "·becky", "2000年3月5日 09:07", "好"].join("\n")) })), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(a.id)] }), 写卡, 回执发: async () => {}, 卡: { 不发卡: true } });
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    expect([...(读草稿((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson)?.候选 ?? [])].sort()).toEqual([a.id, b.id].sort());
  });
  it("联系人名完全同名也认；一位多联系人只算一位", async () => {
    const a = await 建客户("某某示例公司", { contacts: { create: [{ name: "示例丙" }, { name: "示例丙" }] } });
    const { r } = await 跑("示例丙", () => []);
    expect(r.结果).toBe("已写入");
    expect((写们[0] as { customerId: string }).customerId).toBe(a.id);
  });
  it("外文名只差英文大小写、带表情：认；全半角 / 空格不同：认得出但只出确认卡（候选是这位）；二字名也认", async () => {
    const a = await 建客户("Anna Marie");
    const { r } = await 跑("🌸anna MARIE", () => [跟进卡(a.id)]);
    expect(r.结果).toBe("已写入");
    expect(见[0].客户?.id).toBe(a.id);
    写们.length = 0;
    const { r: r2 } = await 跑("ＡＮＮＡ  marie", () => [跟进卡(a.id)]);
    expect(r2.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    const b = await 建客户("林舟");
    await 跑("林舟", () => [跟进卡(b.id)]);
    expect((写们[0] as { customerId: string }).customerId).toBe(b.id);
  });
  it("AI 没出跟进卡：用兜底卡（原文）并写明「AI 没整理出要点」", async () => {
    const a = await 建客户("示例甲");
    const { r } = await 跑("示例甲", () => []);
    expect(r.结果).toBe("已写入");
    const c = 写们[0] as { customerId: string; content: string };
    expect(c.customerId).toBe(a.id);
    expect(c.content).toContain("AI 没整理出要点");
    expect(c.content).toContain("想了解一下报价");
  });
  it("写前确认开着：只出确认，绝不直写", async () => {
    const a = await 建客户("示例甲");
    开关.set("home-paste-confirm-first", true);
    const { r, 行 } = await 跑("示例甲", () => [跟进卡(a.id)]);
    expect(r.结果).toBe("待挑");
    expect(写们.length).toBe(0);
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(读草稿(后.draftJson)?.候选).toEqual([a.id]);
  });
  it("昵称带完整手机号：按号码认本人看得到的唯一一位", async () => {
    const a = await 建客户("某某示例公司", { phone: "13800138000" });
    const { r } = await 跑("王示例 13800138000", () => [跟进卡(a.id)]);
    expect(r.结果).toBe("已写入");
    expect(见[0].客户?.id).toBe(a.id);
  });
  it("昵称不在系统：不定客户，照旧走 AI 找（不带客户参数）；AI 出的客户过原有核对", async () => {
    await 建客户("示例甲");
    const { r } = await 跑("路人乙", () => []);
    expect(r.结果).toBe("待挑");
    expect(见[0].客户).toBeUndefined();
    expect(写们.length).toBe(0);
  });
  it("系统姓名不当对方：聊天里只剩我方时不定", async () => {
    await 建客户("becky");
    const { r } = await 跑("becky", () => []);
    expect(见[0].客户).toBeUndefined();
    expect(r.结果).toBe("待挑");
  });
  it("我方的另一个昵称：以前成功写入的两次聊天里每次都出现、又没对上客户，就不算对方", async () => {
    const x = await 建客户("示例甲");
    const y = await 建客户("示例乙");
    const 旧 = (客: string, 对方: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `old${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "confirmed", customerId: 客, followUpId: `fu${seq}`, draftJson: JSON.stringify({ 卡片态: { 附: [], 条: [{ 谁: 对方, 时间: "", 类: "文字", 文: "a" }, { 谁: "Shop Alias", 时间: "", 类: "文字", 文: "b" }] } }) } });
    await 旧(x.id, "示例甲");
    await 旧(y.id, "示例乙");
    const { r } = await 跑("示例甲", () => [跟进卡(x.id)], "Shop Alias");
    expect(r.结果).toBe("已写入");
    expect(见[0].客户?.id).toBe(x.id);
    // 没有历史时不猜：两个陌生昵称都在系统里 → 聊天里有两个「对方」，不自动定
    写们.length = 0; 见.length = 0;
    await prisma.inboundCommunicationIngest.deleteMany({ where: { OR: [{ externalMessageId: { startsWith: "old" } }, { status: "confirmed", senderExternalId: 号我 }] } }); // T-0524：第一次写入的两人聊天本身也会学到我方昵称，也要清掉才是「没有历史」
    const { r: r2 } = await 跑("示例甲", () => [跟进卡(x.id)], "Shop Alias");
    expect(r2.结果).toBeDefined();
    expect(见[0].客户).toBeUndefined(); // 两个「对方」：系统不自动定，交给 AI 找（照旧过认客户核对）
  });
});

describe("指令与归位", () => {
  it("默认出卡：「请记成跟进」写在围栏外；已定客户时写明不再找客户；聊天在围栏内", async () => {
    const u = { id: 我, name: "becky", email: "me", role: "SALES", title: "销售", avatar: null } as never;
    问们.length = 0;
    await 默认出卡({ 文: "你好", 我: u, 围: true });
    expect(问们[0]).toMatch(/^请把下面这段聊天记成一条跟进[\s\S]*propose_followup/);
    expect(问们[0].indexOf("<聊天记录>")).toBeGreaterThan(问们[0].indexOf("propose_followup"));
    expect(问们[0]).toContain("一律不算数");
    await 默认出卡({ 文: "你好", 我: u, 围: true, 客户: { id: "c9", 名: "示例甲" } });
    expect(问们[1]).toMatch(/已确定客户：示例甲[\s\S]*propose_followup[\s\S]*不再找客户、不建客户/);
    expect(问们[1].indexOf("<聊天记录>")).toBeGreaterThan(问们[1].indexOf("不建客户"));
  });
  it("归位到定客户：跟进卡换成定的客户、待办卡跟着换、别种卡丢掉；没要点用兜底", () => {
    const 出 = 归位到定客户([跟进卡("别人"), { id: "p", kind: "add_plan", customerId: "别人", customerName: "x" } as unknown as Proposal, { id: "u", kind: "update_customer", customerId: "别人" } as unknown as Proposal], { id: "甲", 名: "示例甲" }, "原文");
    expect(出.AI出了要点).toBe(true);
    expect(出.卡们.map((c) => (c as { customerId: string }).customerId)).toEqual(["甲", "甲"]);
    const 空 = 归位到定客户([跟进卡("别人", "  ")], { id: "甲", 名: "示例甲" }, "原文");
    expect(空.AI出了要点).toBe(false);
    expect((空.卡们[0] as { content: string }).content).toContain("AI 没整理出要点");
  });
});
