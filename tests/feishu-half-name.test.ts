/**
 * T-1532：飞书里只写客户名前半截、本人名下有几位相似客户时，选人卡列候选。真入口、编造数据、固定时钟。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { 补业务角色 } from "./helpers/ent-role-fill";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));
/** 搜客户被调用时先跑一下的钩子：模拟「读到草稿之后、写之前」别处动了这张卡 */
const 搜时钩: { f: (() => Promise<void>) | null } = { f: null };
vi.mock("@/packs/feishu/lib/feishu-inbox", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-inbox")>();
  return { ...m, 搜客户: async (q: string, me?: { id: string }) => { await 搜时钩.f?.(); return m.搜客户(q, me); } };
});
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

afterAll(() => prisma.$disconnect());

const T0 = 1_800_000_000_000; // 固定时钟
const 号我 = "ou_me";
let 我 = "";
let 发号 = 号我;
let seq = 0;
const 回们: string[] = [];
const 更新们: unknown[] = [];
const 更新卡行为: { f: (() => Promise<void>) | null } = { f: null };
const 依赖 = (现在 = T0) => ({
  回执发: async (_o: string, m: { 正文: string }) => { 回们.push(m.正文); },
  卡: { 现在: () => 现在, 发卡: async () => "om_x", 更新卡: async (_h: string, c: unknown) => { await 更新卡行为.f?.(); 更新们.push(c); } },
  识图: async () => null,
  认人: { 查: async () => ({ ok: true as const, openId: 发号 }) },
  接口: { 取消息: async () => [], 取资源: async () => new Uint8Array() },
});
const 文事件 = (text: string) => JSON.stringify({ event: { sender: { sender_id: { open_id: 发号, union_id: "on_u" } }, message: { message_id: `om_${++seq}`, message_type: "text", content: JSON.stringify({ text }) } } });
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 提案 = (): Proposal => ({ id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "要点内容", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 发 = async (text: string, 卡片: Proposal[] = [提案()]) => {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `hn${++seq}`, senderExternalId: 发号, rawContent: 文事件(text), status: "pending", receivedAt: new Date(T0) } });
  await 处理入站消息(行.id, { ...依赖(), 出卡: async () => ({ 卡们: 卡片 }), 总结: async () => "聊了样品" } as never);
  const r = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
  const d = 读草稿(r.draftJson)!;
  return { 候选: [...d.候选].sort(), 原因: d.原因, r };
};
const 号 = (...ids: { id: string }[]) => ids.map((c) => c.id).sort();

beforeEach(async () => {
  清回执记录(); 清认人缓存(); 发号 = 号我;
  await resetDb();
  开关.clear(); 开关.set("feishu-inbound", true); 开关.set(直写功能键, true);
  回们.length = 0;
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
  await 补业务角色();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

const 话 = "星河贸易刚电话聊了样品寄送的事";

describe("只写客户名前半截", () => {
  it("两位都以这半截开头：列两位，不自动写", async () => {
    const a = await 建客户("星河贸易深圳有限公司"), b = await 建客户("星河贸易广州有限公司");
    const x = await 发(话);
    expect(x.候选).toEqual(号(a, b));
    expect(x.原因).toContain("请挑一位");
    expect(x.r.status).toBe("draft");
    expect(await prisma.followUp.count()).toBe(0);
  });
  it("AI 没出跟进卡、半截在句子中间：也列", async () => {
    const a = await 建客户("星河贸易深圳有限公司"), b = await 建客户("星河贸易广州有限公司");
    expect((await 发("刚和星河贸易电话聊了样品", [])).候选).toEqual(号(a, b));
  });
  it("英文名半截按整词认", async () => {
    const a = await 建客户("Nova Trading Ltd"), b = await 建客户("Nova Tools GmbH");
    await 建客户("Novak Steel");
    expect((await 发("talked with Nova about samples")).候选).toEqual(号(a, b));
  });
  it("只有一位以这半截开头：照旧没认出，不写", async () => {
    await 建客户("星河贸易深圳有限公司");
    const x = await 发(话);
    expect(x.候选).toEqual([]);
    expect(x.原因).toContain("没能认出");
    expect(await prisma.followUp.count()).toBe(0);
  });
  it("超过 5 位：说有几位、请写全名，不列", async () => {
    for (const n of ["深圳", "广州", "北京", "上海", "天津", "重庆"]) await 建客户(`星河贸易${n}有限公司`);
    const x = await 发(话);
    expect(x.候选).toEqual([]);
    expect(x.原因).toContain("有 6 位");
    expect(x.原因).toContain("请写全名");
  });
  it("同事的、公海的、已删的不列不计", async () => {
    const 他 = (await prisma.user.create({ data: { email: "b", name: "bob", title: "销售", role: "SALES", password: "x" } })).id;
    await 补业务角色();
    const a = await 建客户("星河贸易深圳有限公司"), b = await 建客户("星河贸易广州有限公司");
    await 建客户("星河贸易北京有限公司", { salesOwnerId: 他 });
    const 海客 = await 建客户("星河贸易上海有限公司");
    await prisma.customerPool.create({ data: { customerId: 海客.id } });
    await 建客户("星河贸易天津有限公司", { deletedAt: new Date(T0) });
    const x = await 发(话);
    expect(x.候选).toEqual(号(a, b));
  });
  it("半截只有 1 个字、或是常用词 / 地名：不列", async () => {
    for (const n of ["星光电子", "星海电子", "你好科技", "你好贸易", "客户之家", "客户服务社", "深圳市甲厂", "深圳市乙厂"]) await 建客户(n);
    for (const t of ["星总说下周寄样品", "你好，刚聊了样品", "客户说下周寄样品", "人在深圳市里聊了样品"]) {
      const x = await 发(t);
      expect(x.候选).toEqual([]);
      expect(x.原因).toContain("没能认出");
    }
  });
  it("一句话提到两组相近的名字：只列一组，不把两组的位数加在一起", async () => {
    const a = await 建客户("星河贸易深圳有限公司"), b = await 建客户("星河贸易广州有限公司");
    for (const n of ["一厂", "二厂", "三厂", "四厂"]) await 建客户(`云杉木业${n}`);
    expect((await 发("星河贸易说要样品，云杉木业那边也问了")).候选).toEqual(号(a, b)); // 一样长，取先提到的
    expect((await 发("云杉木业问了交期，星河贸易说要样品")).候选).toHaveLength(4);
    for (const n of ["五厂", "六厂"]) await 建客户(`云杉木业${n}`);
    const x = await 发("云杉木业问了交期，星河贸易说要样品");
    expect(x.候选).toEqual(号(a, b));
    expect(x.原因).toContain("请挑一位");
  });
  it("只提到地名、国家、行业、常见英文词：名下有一堆这样开头的也不列", async () => {
    for (const h of ["义乌", "中山", "昆山", "美国", "新能源", "食品", "医疗器械", "自动化", "Global "]) for (const t of ["恒达", "明远"]) await 建客户(`${h}${t}有限公司`);
    for (const t of ["在义乌见了客户，聊了包装", "中山那家工厂要两台机器", "是做食品包装的，想要自动化设备", "新能源行业的客户，问交期", "美国客户问能不能走海运", "一家做医疗器械的公司要报价", "talked with the global team about samples", "人在昆山，下午去看现场"]) {
      expect((await 发(t)).候选, t).toEqual([]);
    }
  });
});
