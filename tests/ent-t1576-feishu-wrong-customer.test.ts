/**
 * T-1576：飞书回「记错了」只指路、不多出一条沟通；兜底写入明说打了电话的记手机通话；名字只差最后一个字的两位都列。
 * 真入口、编造数据、固定时钟。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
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

import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态 } from "@/packs/feishu/lib/feishu-card-flow";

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
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });


const 分 = 60_000;
/** 造一条刚由飞书写进去的：分前 = 几分钟前写的 */
const 写过 = async (分前: number, o: { 撤了?: boolean; 待办?: boolean; 改过?: boolean; 没卡?: boolean } = {}) => {
  const c = await 建客户("甲星贸易");
  const 时 = new Date(T0 - 分前 * 分);
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: o.改过 ? "改了" : "聊了样品", status: "已完成", customerId: c.id, ownerId: 我, createdAt: 时, ...(o.撤了 ? { deletedAt: 时 } : {}) } });
  const 态 = { ...初始态({ 模式: "已写入", 客户名: c.name, 要点: "聊了样品", 附: [], 写入内容: "聊了样品" } as never), ...(o.没卡 ? {} : { 消息号: "om_a" }), ...(o.待办 ? { 已写待办: ["0"] } : {}), ...(o.撤了 ? { 终: "撤销" } : {}) };
  await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: 文事件("聊了样品"), status: o.撤了 ? "discarded" : "confirmed", customerId: c.id, followUpId: f.id, receivedAt: 时, updatedAt: 时, draftJson: JSON.stringify({ 文: "聊了样品", 卡: null, 候选: [c.id], 原因: "", 卡片态: 态 }) } });
};
const 收 = async (text: string, raw = 文事件(text)) => {
  let 出卡了 = false;
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `r${++seq}`, senderExternalId: 发号, rawContent: raw, status: "pending", receivedAt: new Date(T0) } });
  await 处理入站消息(行.id, { ...依赖(), 出卡: async () => { 出卡了 = true; return { 卡们: [提案()] }; }, 总结: async () => "聊了样品" } as never);
  return { 出卡了, 行id: 行.id, 状态: (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).status, 话: 回们.join("|") };
};

describe("回「记错了」", () => {
  it("10 分钟内：指到撤销，不认客户、不多出沟通、不留在待挑", async () => {
    await 写过(3); await 建客户("乙星贸易");
    for (const 句 of ["记错了，是乙星贸易", "记错客户了", "不是这位", "搞错了，刚才那条是乙星贸易的", "记错了是乙星贸易"]) {
      回们.length = 0;
      const x = await 收(句);
      expect(x, 句).toMatchObject({ 出卡了: false, 状态: "discarded" });
      expect(x.话).toContain("在刚才那张卡上点「撤销这条跟进」，再把原话加上对的客户名重新发一次");
      expect(x.话).not.toContain("待办");
    }
    expect(await prisma.followUp.count()).toBe(1);
  });
  it("过了 10 分钟：说撤不了、请销售管理删", async () => {
    await 写过(11);
    const x = await 收("记错了，是乙星贸易");
    expect(x.话).toContain("超过 10 分钟撤不了，请销售管理在系统里删掉");
    expect(x.话).not.toContain("点「撤销");
  });
  it("没发出卡的指到飞书消息页；内容改动过的不指撤销", async () => {
    await 写过(3, { 没卡: true });
    expect((await 收("记错了")).话).toContain("到系统的飞书消息页点「撤销」");
    回们.length = 0; await prisma.inboundCommunicationIngest.deleteMany(); await prisma.followUp.deleteMany();
    await 写过(3, { 改过: true });
    expect((await 收("记错了")).话).toContain("它后来改动过，撤不了");
  });
  it("已撤销：只说重发；记过待办：多说一句", async () => {
    await 写过(3, { 撤了: true, 待办: true });
    const x = await 收("记错了");
    expect(x.话).toContain("已经撤销了，把原话加上对的客户名重新发一次");
    expect(x.话).not.toContain("待办");
    回们.length = 0; await prisma.inboundCommunicationIngest.deleteMany();
    await 写过(2, { 待办: true });
    expect((await 收("记错了")).话).toContain("前面记下的待办还留着");
    const 带尾 = (await 收("记错了，客户要的是200件不是100件")).话;
    expect(带尾).toContain("请到系统里改。您刚发的");
    expect(带尾).not.toContain("。。");
  });
  it("30 分钟内没写过、别人写的、带大段沟通、说的是别的错：照旧", async () => {
    await 写过(31);
    expect((await 收("记错了，是乙星贸易")).出卡了).toBe(true);
    await 写过(3);
    expect((await 收(`记错了，${"客户说样品下周三之前要寄到，".repeat(4)}`)).出卡了).toBe(true);
    expect((await 收("搞错了型号，客户要换一台")).出卡了).toBe(true);
    expect((await 收("不是这个客户的问题，物流耽误了")).出卡了).toBe(true);
    发号 = "ou_other";
    await prisma.user.create({ data: { email: "b", name: "bob", title: "销售", role: "SALES", password: "x", feishuOpenId: 发号 } });
    expect((await 收("记错了，是乙星贸易")).出卡了).toBe(true);
  });
  const 留卡 = (消息号: string | null, 分前: number) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `d${++seq}`, senderExternalId: 号我, rawContent: 文事件("聊了报价"), status: "draft", receivedAt: new Date(T0 - 分前 * 分), updatedAt: new Date(T0 - 分前 * 分), draftJson: JSON.stringify({ 文: "聊了报价", 卡: null, 候选: [], 原因: "x", 卡片态: { ...初始态({ 模式: "选人", 客户名: "", 要点: "聊了报价", 附: [] } as never), ...(消息号 ? { 消息号 } : {}) } }) } });
  const 引 = (text: string, 引用: string) => JSON.stringify({ event: { message: { message_type: "text", parent_id: 引用, content: JSON.stringify({ text }) } } });
  it("手上还有更晚的没处理的卡：指那张，不叫人撤记对的那条；引用了写过的那张就说那张", async () => {
    await 写过(5); await 留卡("om_b", 2);
    const x = await 收("不是这位，是乙星贸易");
    expect(x.话).toContain("请在那张卡上重新选客户");
    expect(x.话).not.toContain("撤销");
    回们.length = 0;
    expect((await 收("记错了", 引("记错了", "om_a"))).话).toContain("撤销这条跟进");
  });
  it("没处理的卡比写进去的早：照旧说撤销；引用的正是它就说它", async () => {
    await 写过(2); await 留卡("om_b", 5);
    expect((await 收("记错了")).话).toContain("撤销这条跟进");
    回们.length = 0;
    expect((await 收("记错了", 引("记错了", "om_b"))).话).toContain("请在那张卡上重新选客户");
  });
  it("引用较早的那条：只说那条、多早都认；引用认不出的不叫人撤最近那条", async () => {
    await 写过(40); const 晚 = await 建客户("乙星贸易");
    await prisma.inboundCommunicationIngest.updateMany({ data: { externalMessageId: "om_早" } });
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "聊了报价", status: "已完成", customerId: 晚.id, ownerId: 我, createdAt: new Date(T0 - 3 * 分) } });
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "om_晚", senderExternalId: 号我, rawContent: 文事件("聊了报价"), status: "confirmed", customerId: 晚.id, followUpId: f.id, receivedAt: new Date(T0 - 3 * 分), updatedAt: new Date(T0 - 3 * 分), draftJson: JSON.stringify({ 文: "聊了报价", 卡: null, 候选: [], 原因: "", 卡片态: { ...初始态({ 模式: "已写入", 客户名: 晚.name, 要点: "聊了报价", 附: [], 写入内容: "聊了报价" } as never), 消息号: "om_b" } }) } });
    for (const 引用 of ["om_a", "om_早"]) {
      回们.length = 0;
      const x = await 收("记错了", 引("记错了", 引用));
      expect(x.话, 引用).toContain("甲星贸易");
      expect(x.话, 引用).toContain("超过 10 分钟撤不了");
      expect(x.话, 引用).not.toContain("乙星");
    }
    回们.length = 0;
    const y = await 收("记错了", 引("记错了", "om_谁"));
    expect(y.话).toContain("没认出您引用的是哪一条");
    expect(y.话).not.toMatch(/撤销|乙星|甲星/);
  });
  it("30 分钟内没写进过、引用的是没处理的卡：指那张卡", async () => {
    await 留卡("om_b", 5);
    expect((await 收("记错了", 引("记错了", "om_b"))).话).toContain("请在那张卡上重新选客户");
  });
  it("后面带着别的话：说清这句没记；只说记错的不多话", async () => {
    await 写过(3);
    expect((await 收("记错了，客户要的是200件不是100件")).话).toContain("这句没有记成沟通，要记的话去掉开头的「记错了」再发一次");
    回们.length = 0;
    expect((await 收("记错了。")).话).not.toContain("没有记成沟通");
    回们.length = 0;
    for (const 句 of ["记错了，是乙星贸易", "记错了，是下周三交货"]) {
      回们.length = 0;
      const x = await 收(句);
      expect(x.话, 句).toContain("没有记成沟通");
      expect(x.话, 句).not.toContain("去掉开头");
    }
  });
  it("没撤销过但本人看不到了：不说已撤销、不露客户名", async () => {
    await 写过(3);
    await prisma.followUp.updateMany({ data: { deletedAt: new Date(T0) } });
    const x = await 收("记错了");
    expect(x.话).toContain("现在看不到了");
    expect(x.话).not.toContain("已经撤销");
    expect(x.话).not.toContain("甲星");
  });
  it("转发来的、群里的：照旧", async () => {
    await 写过(3);
    const { 挡记错 } = await import("@/packs/feishu/lib/feishu-wrong-customer");
    const 转 = JSON.stringify({ event: { message: { message_type: "merge_forward", content: "记错了" } } });
    const 群 = JSON.stringify({ event: { message: { chat_type: "group", message_type: "text", content: JSON.stringify({ text: "记错了" }) } } });
    for (const rawContent of [转, 群]) expect(await 挡记错({ 行: { id: "x", senderExternalId: 号我, rawContent, attachmentRef: null }, 我: { id: 我 } as never, 现在: T0 })).toBe(false);
  });
});

describe("认不出、挑完客户兜底写的方式", () => {
  const 写成 = async (text: string, raw = 文事件(text)) => {
    const c = await 建客户("丙星贸易");
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `p${++seq}`, senderExternalId: 号我, rawContent: raw, status: "draft", receivedAt: new Date(T0), draftJson: JSON.stringify({ 文: text, 卡: null, 候选: [], 原因: "", 成员id: 我 }) } });
    let 型 = "";
    await 挑客户写入({ id: 我, role: "SALES", name: "becky" } as never, 行.id, c.id, async (k) => { 型 = (k as { type: string }).type; return { ok: false, error: "只看卡" } as never; });
    return 型;
  };
  it.each([
    ["刚打了电话，客户要三台样品", "PHONE"], ["和王工通了电话聊报价", "PHONE"], ["电话里约了下周见面", "PHONE"], ["打了两次电话才定下来", "PHONE"],
    ["没打通电话，明天再说", "WECHAT"], ["打了电话没人接", "WECHAT"], ["等会儿打电话给他", "WECHAT"], ["客户给了电话，要寄样品", "WECHAT"], ["今天拜访了客户，之前打了电话", "WECHAT"],
  ])("%s → %s", async (文, 型) => { expect(await 写成(文)).toBe(型); });
  it("转发的聊天里说打了电话：照旧微信", async () => {
    expect(await 写成("刚打了电话", JSON.stringify({ event: { message: { message_type: "merge_forward", content: "x" } } }))).toBe("WECHAT");
  });
});

describe("名字只差最后一个字", () => {
  it.each([["星河贸易东", "星河贸易西", "星河贸易"], ["测9星河贸易甲", "测9星河贸易乙", "测9星河贸易"], ["星河（贸易）甲", "星河（贸易）乙", "星河（贸易）"]])("%s / %s：列两位", async (甲, 乙, 半) => {
    const a = await 建客户(甲), b = await 建客户(乙);
    expect((await 发(`${半}打了电话聊样品`)).候选).toEqual(号(a, b));
  });
});
