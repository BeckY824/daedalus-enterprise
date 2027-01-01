/**
 * T-0440 收尾 4 条（K1–K7）：直写发令号那次就把原文 / 卡 / 附件清单落库、直写收尾出错按编号认并回执、已记到别的客户时卡上的话、没令号的老处理中行补发令号、找候选 / 转选项目只在还是 draft 时才盖。
 * 真测试库 + 注入替身；固定注入时钟，数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 真写入链（applyProposal → saveFollowUp）要认得当前人：身份取自测试里建的那位销售
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => ({ id: 我, name: "becky", email: "me", role: "SALES", title: "" }),
}));

import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import * as 选模块 from "@/packs/feishu/lib/feishu-project-pick";
import * as 提醒模块 from "@/lib/biz-core/reclaim-day";
import * as 记号模块 from "@/packs/feishu/lib/feishu-write-mark";
import { 带令, 新令, 写入记号, 记入站编号 } from "@/packs/feishu/lib/feishu-write-mark";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const T0 = 1_800_000_000_000;
/** 注入的固定钟：取一个比任何库里时间戳都早的时刻，「现在 − 写入时刻」恒为负，撤销窗口 / 占位闲置这类相对时间判断不会因真实时间走动而变（不依赖真实今天） */
const 固定钟 = 1_700_000_000_000;
const 号我 = "ou_me";
let 我 = "";
let 客户 = "";
let seq = 0;
const 更新们: { 号: string; 卡: unknown }[] = [];
const 写过: Proposal[] = [];
const 依赖 = (额外: Partial<回调依赖> = {}): 回调依赖 => ({
  现在: () => T0,
  更新卡: async (号, 卡) => { 更新们.push({ 号, 卡 }); },
  写卡: async (_u, c) => {
    写过.push(c);
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String((c as { content?: string }).content ?? ""), status: "已完成", customerId: (c as { customerId: string }).customerId, ownerId: 我 } });
    const 项 = (c as { projectId?: string }).projectId;
    if (项) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项, node: "潜客培育" } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: f.customerId, id: f.id } };
  },
  ...额外,
});
const 点 = (消息号: string, act: string, i?: number, 谁 = 号我) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 谁 }, action: { value: { act, ...(i !== undefined ? { i } : {}) }, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 跑 = async (事件: Record<string, unknown>, 依 = 依赖()) => {
  const r = await 处理卡片回调(事件, 依);
  await r.后台;
  return r.响应.toast;
};
const 建项目 = (n: string, 额外: Record<string, unknown> = {}) => prisma.project.create({ data: { name: n, customerId: 客户, ownerId: 我, creatorId: 我, ...额外 } });

async function 选人行() {
  const 草 = { 文: "聊了报价", 卡: { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }, 候选: [客户], 原因: "认出多位" };
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify(草) } });
  const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "选", 附: [] });
  await 存态(行.id, { ...态, 消息号: `om_${行.id}` });
  return { 行, 消息号: `om_${行.id}` };
}
const 读 = async (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  // 固定注入的钟（只固定 Date，不动计时器）：下面读 Date.now() 的地方拿到的都是 T0
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(固定钟);
  开关.clear();
  更新们.length = 0;
  写过.length = 0;
  开关.set("feishu-inbound", true);
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await prisma.$disconnect(); });

import * as 取模块 from "@/packs/feishu/lib/feishu-extract";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 读草稿 } from "@/packs/feishu/lib/feishu-direct";
describe("T-0440 收尾 4 条（K1–K7）", () => {
  const 门 = () => { let 开!: () => void; const 等 = new Promise<void>((r) => { 开 = r; }); return { 开, 等 }; };
  const 真写 = async (c: unknown) => (await import("@/app/(app)/dashboard/apply")).applyProposal(c as never);
  const 挑 = (id: string, 写: unknown = undefined, 谁客户 = 客户) => 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, id, 谁客户, 写 as never).then((r) => r as unknown, (e: Error) => ({ 抛: e.message })));
  const 拨过两分钟 = () => { const 真 = Date.now.bind(Date); return vi.spyOn(Date, "now").mockImplementation(() => 真() + 3 * 60_000); };
  const 真依 = () => 依赖({ 写卡: undefined });
  afterEach(() => vi.restoreAllMocks());
  const 直写 = async (微信: boolean, 写前: (c: unknown) => Promise<unknown>) => {
    await 建项目("项目甲"); 开关.set(直写功能键, true);
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: 微信 ? "file" : "text", content: JSON.stringify(微信 ? { file_key: "k" } : { text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "AI 摘要：聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    if (微信) vi.spyOn(取模块, "事件取文字").mockResolvedValue({ ok: true, text: "星河贸易有限公司报价", 微信: { 条: [], 附: [{ 序号: 1, 类: "图片", 名: "图1.jpg", 识出: "报价单", 大小: 10 }], 没存: [], 语音: 0, 图字: [] } } as never);
    const p = 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 定客户: async () => ({ 种: "唯一" as const, 客户id: 客户, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: (async (_u: unknown, c: unknown) => 写前(c)) as never, 回执发: async () => {}, 卡: { 不发卡: true } as never });
    await vi.waitFor(async () => { expect((await 读(行.id)).draftJson ?? "").toContain("写令"); });
    return { 行, p };
  };
  for (const 微信 of [false, true]) it(`K1 直写慢过 2 分钟又被点到：第一次回滚后原文 / 摘要${微信 ? " / 附件" : ""}还在、能挑了写`, async () => {
    const g = 门();
    const { 行, p } = await 直写(微信, async (c) => { await g.等; return 真写(c); });
    const 钟 = 拨过两分钟(); await 挑(行.id); 钟.mockRestore();
    g.开(); await p;
    const 后 = await 读(行.id); const 列 = await 以谁的身份(我, () => 待确认列表({ id: 我 }));
    const 再 = await 挑(行.id);
    expect.soft(读草稿(后.draftJson)?.文).toContain("星河贸易有限公司报价");
    expect.soft((读草稿(后.draftJson)?.卡 as { content?: string } | null)?.content).toContain("AI 摘要");
    expect.soft(列[0]?.能挑).toBe(true);
    expect.soft(再).toMatchObject({ ok: true });
    if (微信) expect.soft(读卡片态(后.draftJson)?.附?.length).toBe(1);
    expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("K2 没有令号的老处理中行（占位已 10 分钟）：在卡上点两次要能恢复", async () => {
    await 建项目("项目甲"); const { 行, 消息号 } = await 选人行();
    await defaultClient.$executeRawUnsafe(`UPDATE InboundCommunicationIngest SET status='processing', updatedAt=${Date.now() - 600_000} WHERE id='${行.id}'`);
    const 话: unknown[] = [];
    const 真钟 = Date.now.bind(Date); const 慢钟 = vi.spyOn(Date, "now").mockImplementation(() => 真钟() - 180_000); // 第一下在 3 分钟前点；点卡本身会把 updatedAt 刷成现在
    for (let i = 0; i < 4; i++) { if (i === 1) 慢钟.mockRestore(); await 跑(点(消息号, "pick", 0), 真依()); 话.push(JSON.stringify(更新们.at(-1)?.卡).match(/没有成功[^"]*/)?.[0]); }
    expect((await 读(行.id)).status).toBe("confirmed");
  });
  it("K2b 没有令号的老处理中行：页面 / 直接调用点两次要能恢复", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行();
    await defaultClient.$executeRawUnsafe(`UPDATE InboundCommunicationIngest SET status='processing', updatedAt=${Date.now() - 600_000} WHERE id='${行.id}'`);
    await 挑(行.id); await 挑(行.id);
    expect((await 读(行.id)).status).toBe("confirmed");
  });
  for (const 看不到 of [false, true]) it(`K3 已记到甲、再点乙（${看不到 ? "甲已转走看不到" : "看得到"}）：卡上写的是甲还是乙、有没有说明、撤销撤哪条`, async () => {
    const 乙客 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "云帆实业乙", phone: "", salesOwnerId: 我 } })).id;
    await 建项目("项目甲"); await prisma.project.create({ data: { name: "乙的项目", customerId: 乙客, ownerId: 我, creatorId: 我 } });
    const { 行, 消息号 } = await 选人行();
    const 草 = JSON.parse((await 读(行.id)).draftJson!); 草.候选 = [客户, 乙客];
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify(草) } });
    const 原认 = 记号模块.按编号认; void 原认;
    vi.spyOn(记号模块, "按编号认").mockImplementationOnce(async () => ({ 种: "查不了" as const }));
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    await 跑(点(消息号, "pick", 0), 真依());
    if (看不到) {
      const 别 = await defaultClient.user.create({ data: { email: "o", name: "别人", title: "销售", role: "SALES", password: "x" } });
      await defaultClient.entMember.create({ data: { userId: 别.id, bizRole: "sales" } });
      await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 别.id } }); await defaultClient.project.updateMany({ where: { customerId: 客户 }, data: { ownerId: 别.id } }); 忘掉企业版范围();
    }
    await 跑(点(消息号, "pick", 1), 真依());
    const 后 = await 读(行.id); const 卡文 = JSON.stringify(更新们.at(-1)?.卡);
    await 跑(点(消息号, "undo"), 依赖({ 写卡: undefined, 现在: () => Date.now() }));
    // 撤销只撤记在甲的那条；甲已转走（看不到）时撤不掉，甲那条还在、没误删
    expect(await defaultClient.followUp.count({ where: { deletedAt: null } })).toBe(看不到 ? 1 : 0);
    expect.soft(卡文).toContain("已经记过了");
    if (看不到) expect.soft(读卡片态(后.draftJson)?.客户名).not.toBe("云帆实业乙");
  });

  it("K4 直写写成、收尾出错、认到：发消息的人要收到「已写入」回执", async () => {
    await 建项目("项目甲"); 开关.set(直写功能键, true); const 回们: unknown[] = [];
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    await 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 写卡: (async (_u: unknown, c: unknown) => 真写(c)) as never, 回执发: (async (...a: unknown[]) => { 回们.push(a); }) as never, 卡: { 不发卡: true } as never });
    expect(await defaultClient.followUp.count()).toBe(1);
    expect(回们.length).toBe(1);
  });
  it("K12 直写写完返回以后、标已写入那一下才出错（3703 实操第 2 项）：照样已写入、行上有客户、收到回执，不落 failed", async () => {
    await 建项目("项目甲"); 开关.set(直写功能键, true); const 回们: unknown[] = [];
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    await defaultClient.$executeRawUnsafe(`CREATE TRIGGER zz_k12 BEFORE UPDATE OF followUpId ON InboundCommunicationIngest WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'zz'); END`);
    try {
    await 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 写卡: (async (_u: unknown, c: unknown) => 真写(c)) as never, 回执发: (async (...a: unknown[]) => { 回们.push(a); }) as never, 卡: { 不发卡: true } as never });
    } finally { await defaultClient.$executeRawUnsafe("DROP TRIGGER zz_k12"); }
    expect(await 读(行.id)).toMatchObject({ status: "confirmed", customerId: 客户 });
    expect(await defaultClient.followUp.count()).toBe(1);
    expect(回们.length).toBe(1);
  });
  for (const 有编号 of [true, false]) it(`K13 处理中的行、客户有两个在推项目，点选客户（${有编号 ? "已写成没标上" : "没写成、放了 10 分钟"}）：先核对，不能一直说正在处理`, async () => {
    await 建项目("项目甲"); await 建项目("项目乙"); const { 行, 消息号 } = await 选人行();
    const f = 有编号 ? await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "甲", status: "已完成", customerId: 客户, ownerId: 我 } }) : null;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing", followUpId: f?.id ?? null, draftJson: 带令((await 读(行.id)).draftJson, 新令(Date.now() - 600_000)) } });
    await 跑(点(消息号, "pick", 0), 真依());
    const 后 = await 读(行.id);
    if (f) expect(后).toMatchObject({ status: "confirmed", customerId: 客户, followUpId: f.id });
    else {
      expect(后.status).toBe("draft");
      await 跑(点(消息号, "pick", 0), 真依());
      expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("项目乙"); // 放回以后再点：照常出选项目的卡
    }
    expect(await defaultClient.followUp.count()).toBe(有编号 ? 1 : 0);
  });
  it("K5 点「不是这位」找候选期间，页上同时点了写入：令号不能被盖掉，过 2 分钟也要能恢复", async () => {
    await 建项目("项目甲"); const { 行, 消息号 } = await 选人行();
    const 草 = JSON.parse((await 读(行.id)).draftJson!); 草.卡片态.模式 = "写前确认"; 草.卡片态.条 = [{ 谁: "王先生", 文: "你好", 本人: false }];
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户, draftJson: JSON.stringify(草) } });
    const g = 门(); let 页: Promise<unknown> = Promise.resolve();
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => { 页 = 挑(行.id, async (c: unknown) => { await g.等; return 真写(c); }); await vi.waitFor(async () => { expect((await 读(行.id)).status).toBe("processing"); }); return []; } } as never));
    const 中 = await 读(行.id); g.开(); const r = await 页;
    expect.soft(中.draftJson).toContain("写令");
    expect(r).toMatchObject({ ok: true });
  });

  it("K6 第一次（甲项目）慢、第二次改选乙项目已占位，第一次先提交：记的必须是后选的乙", async () => {
    const 甲 = await 建项目("项目甲"), 乙 = await 建项目("项目乙"); const { 行 } = await 选人行(); const g = 门(), h = 门();
    const 点项 = (项: string, w?: unknown) => 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户, w as never, 项).then((r) => r as unknown, (e: Error) => ({ 抛: e.message })));
    const 占 = async (前: string | null) => vi.waitFor(async () => { const x = await 读(行.id); expect(x.status === "processing" && x.draftJson !== 前).toBe(true); });
    const 一 = 点项(甲.id, async (c: unknown) => { await g.等; return 真写(c); }); await 占(null);
    const 钟 = 拨过两分钟(); await 点项(甲.id); 钟.mockRestore(); const 前 = (await 读(行.id)).draftJson;
    const 二 = 点项(乙.id, async (c: object) => { await h.等; return 真写({ ...c, 进程: 2 }); }); await 占(前);
    g.开(); await 一; h.开(); expect.soft(await 二).toMatchObject({ ok: true });
    const 们 = await defaultClient.followUpProject.findMany({ select: { projectId: true } });
    expect(们.map((x) => (x.projectId === 乙.id ? "乙" : "甲"))).toEqual(["乙"]);
  });
  for (const 结局 of ["抛错", "返回失败"]) it(`K7 直写慢过 2 分钟、第二次已占位，第一次${结局}：不能把第二次的占位冲掉`, async () => {
    const g = 门(), h = 门();
    const { 行, p } = await 直写(false, async () => { await g.等; if (结局 === "抛错") throw new Error("库没通"); return { ok: false, error: "没写成" }; });
    const 钟 = 拨过两分钟(); await 挑(行.id); 钟.mockRestore(); const 前 = (await 读(行.id)).draftJson;
    const 二 = 挑(行.id, async (c: unknown) => { await h.等; return 真写(c); });
    await vi.waitFor(async () => { const x = await 读(行.id); expect(x.status === "processing" && x.draftJson !== 前).toBe(true); });
    g.开(); await p; expect.soft((await 读(行.id)).status).toBe("processing"); h.开(); expect(await 二).toMatchObject({ ok: true });
    expect(await defaultClient.followUp.count()).toBe(1);
  });

  it("K8 转选项目那一下行已被占位（页上正好点了写入）：不盖掉令号，行仍是处理中", async () => {
    await 建项目("项目甲"); await 建项目("项目乙"); const { 行, 消息号 } = await 选人行();
    const 真判 = 选模块.判项目;
    vi.spyOn(选模块, "判项目").mockImplementationOnce(async (...a: Parameters<typeof 真判>) => {
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing", draftJson: 带令((await 读(行.id)).draftJson, 新令(T0)) } });
      return 真判(...a);
    });
    await 跑(点(消息号, "pick", 0), 真依());
    const 后 = await 读(行.id);
    expect(后.status).toBe("processing");
    expect(后.draftJson).toContain("写令");
    expect(后.customerId).toBeNull();
  });
  it("K9 页上写失败后退回待写改到 0 行（令号已被换）：读现状回话，不把内部错误抛给页上", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行();
    const r = await 挑(行.id, async () => {
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: 带令((await 读(行.id)).draftJson, 新令(T0)) } });
      throw new Error("库没通");
    });
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("另一次点击");
    expect(await defaultClient.followUp.count()).toBe(0);
  });
  it("Z1 已记到甲项目没标上，卡上点乙：要说明记在甲", async () => {
    const 甲 = await 建项目("项目甲"); await 建项目("项目乙"); const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0), 真依());
    const 选 = (读卡片态((await 读(行.id)).draftJson)!.项目 as never as { 选: { 出卡于: number; 项们: { id: string }[] } }).选;
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "甲", status: "已完成", customerId: 客户, ownerId: 我 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 甲.id, node: "潜客培育" } });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing", followUpId: f.id, draftJson: 带令((await 读(行.id)).draftJson, 新令(Date.now())) } });
    const i = 选.项们.findIndex((x) => x.id !== 甲.id); const e = 点(消息号, "write", i);
    Object.assign(e.event.action.value, { v: 选.出卡于, p: 选.项们[i].id });
    await 跑(e, 真依());
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("不再重复写");
  });
  const 直写一条 = async (写卡: (c: unknown) => Promise<unknown>, 出卡: () => Promise<unknown>) => {
    await 建项目("项目甲"); 开关.set(直写功能键, true); const 回们: unknown[][] = [];
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    await 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: 出卡 as never, 定客户: async () => ({ 种: "唯一" as const, 客户id: 客户, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: (async (_u: unknown, c: unknown) => 写卡(c)) as never, 回执发: (async (...a: unknown[]) => { 回们.push(a); }) as never, 卡: { 不发卡: true } as never });
    return { 行: await 读(行.id), 回: JSON.stringify(回们), 次: 回们.length };
  };
  const 跟进卡 = () => ({ id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" });
  it("Z2 写卡返回失败、按编号认又查不了：也要有一句回执", async () => {
    vi.spyOn(记号模块, "按编号认").mockResolvedValueOnce({ 种: "查不了" });
    const r = await 直写一条(async () => ({ ok: false, error: "没权限" }), async () => ({ 卡们: [跟进卡()] }));
    expect(r.次).toBe(1); expect(r.回).toContain("没能核对");
  });
  it("Z3 写卡返回失败、其实已写成：回「已记到」，仍 1 条", async () => {
    const r = await 直写一条(async (c) => { await 真写(c); return { ok: false, error: "x" }; }, async () => ({ 卡们: [跟进卡()] }));
    expect(r.次).toBe(1); expect(r.回).toContain("已记到"); expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("Z4 写成后收尾出错、消息带附件和待办：回执照实说没挂上、没建", async () => {
    vi.spyOn(取模块, "事件取文字").mockResolvedValue({ ok: true, text: "星河贸易有限公司报价", 微信: { 条: [], 附: [{ 序号: 1, 类: "图片", 名: "图1.jpg", 识出: "报价单", 大小: 10 }], 没存: [], 语音: 0, 图字: [] } } as never);
    await defaultClient.$executeRawUnsafe(`CREATE TRIGGER zz_z4 BEFORE UPDATE OF followUpId ON InboundCommunicationIngest WHEN NEW.status='confirmed' BEGIN SELECT RAISE(ABORT,'zz'); END`);
    try {
      const r = await 直写一条(async (c) => 真写(c), async () => ({ 卡们: [跟进卡(), { id: "p1", kind: "add_plan", customerId: 客户, customerName: "x", title: "回电", reason: "r" }] }));
      expect(r.回).toContain("1 个附件没有挂上"); expect(r.回).toContain("1 条待办没有建");
    } finally { await defaultClient.$executeRawUnsafe("DROP TRIGGER zz_z4"); }
  });
  it("Z5 还没开始写就出错、认那次也查不了：一定没记上，照旧落待写", async () => {
    vi.spyOn(记号模块, "按编号认").mockResolvedValueOnce({ 种: "查不了" });
    const r = await 直写一条(async (c) => 真写(c), async () => { throw new Error("模型断了"); });
    expect(r.行.status).toBe("draft"); expect(r.回).not.toContain("可能已经记上");
  });
  it("K10 直写写成后收尾出错、按编号认的那次查库也失败：也要给发消息的人一句回执", async () => {
    await 建项目("项目甲"); 开关.set(直写功能键, true); const 回们: unknown[][] = [];
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    vi.spyOn(记号模块, "按编号认").mockResolvedValue({ 种: "查不了" });
    const r = await 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 写卡: (async (_u: unknown, c: unknown) => 真写(c)) as never, 回执发: (async (...a: unknown[]) => { 回们.push(a); }) as never, 卡: { 不发卡: true } as never });
    expect(r).toMatchObject({ 结果: "失败" });
    expect(回们.length).toBe(1);
    expect(JSON.stringify(回们[0])).toContain("核对");
  });
  it("K11 记编号只在「还没有编号」时才记：已有编号的行不会被第二条跟进盖掉（整笔回滚）", async () => {
    const { 行 } = await 选人行(); const 令 = 新令(T0);
    const 甲 = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "甲", status: "已完成", customerId: 客户, ownerId: 我 } });
    const 乙 = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "乙", status: "已完成", customerId: 客户, ownerId: 我 } });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing", followUpId: 甲.id, draftJson: 带令((await 读(行.id)).draftJson, 令) } });
    await expect(写入记号.run({ 入站id: 行.id, 用户id: 我, 令: 令.令 }, () => 记入站编号(prisma as never, 我, 乙.id))).rejects.toThrow();
    expect((await 读(行.id)).followUpId).toBe(甲.id);
  });
});
