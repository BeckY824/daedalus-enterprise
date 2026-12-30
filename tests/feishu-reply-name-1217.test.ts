/**
 * T-0520 乙 B：在飞书里回一句客户名认人。真入口（处理入站消息）、编造数据、注入替身、固定时钟；配了机器人应用 / 没配两种都跑。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
const 出卡次数 = { n: 0 };
const 搜过: { 词: string; 谁: string | undefined }[] = [];
vi.mock("@/packs/feishu/lib/feishu-inbox", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-inbox")>();
  return { ...m, 搜客户: (q: string, me?: { id: string }) => (搜过.push({ 词: q, 谁: me?.id }), m.搜客户(q, me)) };
});
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => (出卡次数.n++, { proposals: [], text: "" }) }));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 读卡片态, 初始态, 存态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 像客户名, 读短文字, 回复有效毫秒 } from "@/packs/feishu/lib/feishu-reply-name";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

afterAll(() => prisma.$disconnect());

const T0 = 1_800_000_000_000; // 固定时钟
const 号我 = "ou_me";
let 我 = "";
let 发号 = "ou_me"; // 配了机器人应用时是乙应用下的号
let seq = 0;
const 回们: string[] = [];
const 更新们: unknown[] = [];
const 更新抛 = { 开: false };
const 依赖 = (现在 = T0) => ({
  回执发: async (_o: string, m: { 正文: string }) => { 回们.push(m.正文); },
  卡: { 现在: () => 现在, 发卡: async () => "om_x", 更新卡: async (_h: string, c: unknown) => { if (更新抛.开) throw new Error("boom"); 更新们.push(c); } },
  识图: async () => null,
  认人: { 查: async () => ({ ok: true as const, openId: 号我 }) },
  接口: { 取消息: async () => [], 取资源: async () => new Uint8Array() },
});
const 文事件 = (text: string, type = "text") => JSON.stringify({ event: { sender: { sender_id: { open_id: 发号, union_id: "on_u" } }, message: { message_id: `om_${++seq}`, message_type: type, content: JSON.stringify({ text }) } } });
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 提案 = (客户: string): Proposal => ({ id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "要点内容", occurredAt: "", reason: "r" }) as unknown as Proposal;
/** 一张还没处理的选人卡，卡出来于 距今 偏移毫秒 */
async function 选人卡(偏移 = 60_000, 状态 = "draft") {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `pk${++seq}`, senderExternalId: 发号, rawContent: "{}", status: 状态, receivedAt: new Date(T0 - 偏移), draftJson: JSON.stringify({ 文: "原文", 卡: 提案(""), 候选: [], 原因: "没能认出是哪位客户，请挑一位" }) } });
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "没能认出", 附: [], 待办卡: [], AI要点: "聊了报价" }), 消息号: "om_card" });
  return 行;
}
const 回复 = async (text: string, 额外: { type?: string; 附?: string | null; 现在?: number } = {}) => {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: 发号, rawContent: 文事件(text, 额外.type), attachmentRef: 额外.附 ?? null, status: "pending", receivedAt: new Date(T0) } });
  const r = await 处理入站消息(行.id, 依赖(额外.现在));
  return { r, 行: await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } }) };
};
const 读卡 = async (id: string) => { const r = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } }); return { r, 态: 读卡片态(r.draftJson), j: JSON.parse(r.draftJson!) as { 候选: string[] } }; };

beforeEach(async () => {
  清回执记录(); 清认人缓存(); 发号 = 号我;
  await resetDb();
  开关.clear(); 开关.set("feishu-inbound", true); 开关.set(直写功能键, true);
  回们.length = 0; 搜过.length = 0; 更新们.length = 0; 出卡次数.n = 0; 更新抛.开 = false;
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("怎么判「像客户名」", () => {
  it("像：客户名 / 简称 / 编号 / 手机号；不像：整句、标点、多行、超长、寒暄、太短", () => {
    for (const t of ["示例甲", "示例甲科技有限公司", "NO.00012", "13800000000", "示例（北京）"]) expect(像客户名(t), t).toBe(t);
    for (const t of ["好的", "谢谢", "示", "", "  ", "这位是示例甲，周三见。", "示例甲\n示例乙", "x".repeat(31), "@人 示例甲", "http://a.b", "他是示例甲吗？"]) expect(像客户名(t), t).toBeNull();
  });
  it("只认纯文字消息、没附件", () => {
    expect(读短文字(文事件("示例甲"), null)).toBe("示例甲");
    expect(读短文字(文事件("示例甲", "post"), null)).toBeNull();
    expect(读短文字(文事件("示例甲", "merge_forward"), null)).toBeNull();
    expect(读短文字(文事件("示例甲"), "[{}]")).toBeNull();
  });
});

describe("回一句客户名：没配 / 配了机器人应用都通", () => {
  for (const 配 of [false, true]) {
    it(`唯一一位：选人卡改成确认卡，这条短文字不存跟进（${配 ? "配了机器人应用" : "没配"}）`, async () => {
      if (配) {
        vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "cli_bot"); vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "s"); vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", "k0123456789abcdef"); // gitleaks:allow
        发号 = "ou_bot_me";
      }
      const a = await 建客户("示例甲");
      await 建客户("示例乙");
      const 卡 = await 选人卡();
      const { r, 行 } = await 回复("示例甲");
      expect(r.结果).toBe("跳过");
      expect(行.status).toBe("discarded");
      expect(行.followUpId).toBeNull();
      expect(出卡次数.n).toBe(0);
      const { r: 后, 态, j } = await 读卡(卡.id);
      expect(态?.模式).toBe("写前确认");
      expect(态?.客户名).toBe("示例甲");
      expect(j.候选).toEqual([a.id]);
      expect(后.customerId).toBe(a.id);
      expect(更新们.length).toBe(1);
      expect(await prisma.followUp.count()).toBe(0);
    });
  }
  it("2–5 位：候选换成这几位，选版换新（旧按钮作废）", async () => {
    const 们 = [await 建客户("示例丙一"), await 建客户("示例丙二"), await 建客户("示例丙三")];
    await 建客户("别家");
    const 卡 = await 选人卡();
    await 回复("示例丙");
    const { 态, j } = await 读卡(卡.id);
    expect(态?.模式).toBe("选人");
    expect([...j.候选].sort()).toEqual(们.map((c) => c.id).sort());
    expect(态?.选版).toBe(T0);
    expect(态?.要点).toContain("找到 3 位");
  });
  it("超过 5 位：只列 5 位，写明还有 N 位没列出", async () => {
    for (let i = 1; i <= 7; i++) await 建客户(`示例丁${i}`);
    const 卡 = await 选人卡();
    await 回复("示例丁");
    const { 态, j } = await 读卡(卡.id);
    expect(j.候选.length).toBe(5);
    expect(态?.要点).toContain("还有 2 位");
    expect(态?.要点).toContain("请写全一点");
  });
  it("有选人卡时不带问号的问话（客户名最近怎样）：回提问那句，不回「没找到」，选人卡还能用", async () => {
    await 建客户("编造公司甲");
    await 建客户("编造公司名字特别长的那一家");
    const 卡 = await 选人卡();
    for (const 话 of ["编造公司甲最近怎样", "编造公司名字特别长的那一家最近怎样"]) {
      回们.length = 0;
      const { 行 } = await 回复(话);
      expect(行.status).toBe("discarded");
      expect(回们.join()).toContain("这里只记沟通，查数请到系统里问 X³");
      expect(回们.join()).not.toContain("没找到");
      const { r, 态 } = await 读卡(卡.id);
      expect(r.status).toBe("draft");
      expect(态?.模式).toBe("选人");
    }
    await 回复("编造公司甲");
    expect((await 读卡(卡.id)).态?.模式).toBe("写前确认");
  });
  it("客户名本身带「现在怎样」：搜得到的先认客户；对不上任何客户的问话照旧回「没找到」", async () => {
    await 建客户("编造公司现在怎样");
    const 卡 = await 选人卡();
    await 回复("查无此人最近怎样");
    expect(回们.join()).toContain("没找到「查无此人最近怎样」");
    await 回复("编造公司现在怎样");
    expect((await 读卡(卡.id)).态?.模式).toBe("写前确认");
  });
  it("一位都没有：回「没找到」，不新建客户，卡不动", async () => {
    const 卡 = await 选人卡();
    const 前 = await prisma.customer.count();
    await 回复("查无此人");
    expect(回们.some((t) => t.includes("没找到「查无此人」。请写全名或到系统里搜；如果是要记的内容，请写成带标点的一句话再发"))).toBe(true);
    expect(await prisma.customer.count()).toBe(前);
    expect((await 读卡(卡.id)).态?.模式).toBe("选人");
  });
  it("候选只走本人看得到的搜索（带发送人身份的 搜客户），公海名按原规则打码", async () => {
    const 海 = await 建客户("13800000009");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    const 卡 = await 选人卡();
    await 回复("13800000009");
    expect(搜过.length).toBe(1);
    expect(搜过[0]).toEqual({ 词: "13800000009", 谁: 我 });
    expect(JSON.stringify(更新们)).not.toContain("13800000009");
    expect((await 读卡(卡.id)).j.候选.length).toBeLessThanOrEqual(1);
  });
  it("按联系人名 / 客户编号 / 完整手机号也能认", async () => {
    const a = await 建客户("示例己", { phone: "13900000001" });
    await prisma.contact.create({ data: { customerId: a.id, name: "联系人庚" } });
    for (const 词 of ["联系人庚", "13900000001"]) {
      const 卡 = await 选人卡();
      await 回复(词);
      expect((await 读卡(卡.id)).j.候选, 词).toEqual([a.id]);
      await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { status: "discarded" } });
    }
  });
});

describe("不适用：完全照旧", () => {
  it("没有待处理的选人卡：照旧当聊天处理（不吞）", async () => {
    await 建客户("示例甲");
    const { 行 } = await 回复("示例甲");
    expect(行.status).not.toBe("discarded");
    expect(出卡次数.n).toBeGreaterThan(0);
  });
  it("选人卡超过 30 分钟 / 已写成 / 别人的：不算待处理", async () => {
    await 建客户("示例甲");
    await 选人卡(回复有效毫秒 + 1000);
    await 选人卡(60_000, "confirmed");
    const { 行 } = await 回复("示例甲");
    expect(行.status).not.toBe("discarded");
  });
  it("整句 / 多行 / 超长 / 带附件 / 转发：照旧，不动选人卡", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    for (const 额 of [{ t: "这位是示例甲，周三见。" }, { t: "示例甲\n示例乙" }, { t: "字".repeat(40) }, { t: "示例甲", 附: "[{}]" }, { t: "示例甲", type: "merge_forward" }]) {
      const { 行 } = await 回复(额.t, { type: 额.type, 附: 额.附 });
      expect(行.status, JSON.stringify(额).slice(0, 20)).not.toBe("discarded");
    }
    expect((await 读卡(卡.id)).态?.模式).toBe("选人");
  });
  it("卡没真正发出去（没有消息号）/ 搜不到又是一整句闲聊（超 12 字）：照旧", async () => {
    await 建客户("示例甲");
    const 无号 = await 选人卡();
    await prisma.inboundCommunicationIngest.update({ where: { id: 无号.id }, data: { draftJson: JSON.stringify({ ...JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 无号.id } })).draftJson!), 卡片态: { ...(await 读卡(无号.id)).态, 消息号: null } }) } });
    expect((await 回复("示例甲")).行.status).not.toBe("discarded");
    await 选人卡();
    expect((await 回复("同名公司那边又回复了一些别的事情")).行.status).not.toBe("discarded");
  });
  it("发送人没绑系统账号：照旧拒（不认人、不改卡）", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: "ou_stranger", rawContent: 文事件("示例甲"), status: "pending" } });
    const r = await 处理入站消息(行.id, 依赖());
    expect(r.结果).toBe("未绑成员");
    expect((await 读卡(卡.id)).态?.模式).toBe("选人");
  });
});

describe("并发：同一张卡在网页被写入 / 飞书被回复，只有一边成", () => {
  it("网页先占位写入（找卡之前状态已离开 draft）：这条回复走「没有待处理的卡」那条路，当聊天处理，不改卡、不回「已处理过」", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { status: "processing" } });
    const { 行 } = await 回复("示例甲");
    expect(行.status).not.toBe("discarded");
    expect(出卡次数.n).toBeGreaterThan(0);
    expect(回们.some((t) => t.includes("已经处理过"))).toBe(false);
    expect((await 读卡(卡.id)).态?.模式).toBe("选人");
    expect(更新们.length).toBe(0);
  });
  it("飞书这边先改成确认卡：网页再按旧的挑 = 以现在库里为准，只写一条", async () => {
    const a = await 建客户("示例甲");
    const 卡 = await 选人卡();
    await 回复("示例甲");
    const 写 = async (_c: Proposal) => ({ ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: a.id, id: "fu_1" } });
    const [甲, 乙] = await Promise.all([挑客户写入({ id: 我 }, 卡.id, a.id, 写), 挑客户写入({ id: 我 }, 卡.id, a.id, 写)]);
    expect([甲.ok, 乙.ok].filter(Boolean).length).toBe(1);
  });
  // 两条回复同时到的稳定性断言（不看先后、连跑 20 遍）在 tests/feishu-reply-guard-1217.test.ts
});

describe("审后修（必改 2）：改卡出错不丢短句", () => {
  it("改卡抛错：这条回复状态不是已忽略、有「没处理成」回执、库里的卡换回原样；重回一次照常认出，成功后再重跑同一行不处理两遍", async () => {
    const a = await 建客户("示例甲");
    const 卡 = await 选人卡();
    const 坏 = { ...依赖(), 卡: { 现在: () => T0, 发卡: async () => "om_x", 更新卡: async () => { throw new Error("飞书挂了"); } } };
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: 发号, rawContent: 文事件("示例甲"), status: "pending", receivedAt: new Date(T0) } });
    await 处理入站消息(行.id, 坏);
    expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).status).not.toBe("discarded");
    expect(回们.some((t) => t.includes("没处理成，请再回一次"))).toBe(true);
    const 后 = await 读卡(卡.id);
    expect(后.态?.模式).toBe("选人");
    expect(后.j.候选).toEqual([]);
    const ok = await 回复("示例甲");
    expect(ok.行.status).toBe("discarded");
    expect((await 读卡(卡.id)).j.候选).toEqual([a.id]);
    const 更新数 = 更新们.length;
    await 处理入站消息(ok.行.id, 依赖());
    expect(更新们.length).toBe(更新数);
    expect((await 读卡(卡.id)).j.候选).toEqual([a.id]);
  });
});

describe("审后修：3 4 5 6 10", () => {
  const 回复带 = async (text: string, 额外: { 引用?: string; 会话?: string; 收到?: number; 现在?: number } = {}) => {
    const ev = JSON.parse(文事件(text));
    if (额外.引用) ev.event.message.parent_id = 额外.引用;
    if (额外.会话) ev.event.message.chat_type = 额外.会话;
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: 发号, rawContent: JSON.stringify(ev), status: "pending", receivedAt: new Date(额外.收到 ?? T0) } });
    await 处理入站消息(行.id, 依赖(额外.现在));
    return prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
  };
  const 换号 = async (id: string, 号: string) => { const 态 = (await 读卡(id)).态!; await 存态(id, { ...态, 消息号: 号 }); };
  it("3 没找到客户的短句标「已看」，回话带「写成带标点的一句话」，手机号打码", async () => {
    await 选人卡();
    const 行 = await 回复带("13800000077");
    expect(行.status).toBe("seen");
    const 话 = 回们.join("|");
    expect(话).toContain("如果是要记的内容，请写成带标点的一句话再发");
    expect(话).toContain("138****0077");
    expect(话).not.toContain("13800000077");
  });
  it("4 带引用先按消息号对卡；对不上取最近一张；晚于这条回复的卡不认", async () => {
    const a = await 建客户("示例甲");
    const 旧 = await 选人卡(120_000); await 换号(旧.id, "om_old");
    const 新 = await 选人卡(60_000); await 换号(新.id, "om_new");
    await 回复带("示例甲", { 引用: "om_old" });
    expect((await 读卡(旧.id)).j.候选).toEqual([a.id]);
    expect((await 读卡(新.id)).j.候选).toEqual([]);
    await 回复带("示例甲", { 引用: "om_nobody" });
    expect((await 读卡(新.id)).j.候选).toEqual([a.id]);
    const 晚 = await 选人卡(-5_000); await 换号(晚.id, "om_late");
    await 回复带("示例甲", { 引用: "om_late" });
    expect((await 读卡(晚.id)).j.候选).toEqual([]);
  });
  it("4 30 分钟从「最近一次换出选人卡」较晚的算（卡本身已出来快 30 分钟，换卡后再等到卡出来 30 分钟之后、换卡 30 分钟之内回，仍认；只按卡出来的时间算的旧代码会放过）", async () => {
    await 建客户("示例丙一"); await 建客户("示例丙二");
    const 卡 = await 选人卡(回复有效毫秒 - 60_000);
    await 回复带("示例丙");
    expect((await 读卡(卡.id)).态?.选版).toBe(T0);
    const 晚 = T0 + 回复有效毫秒 - 30_000; // 距卡出来 > 30 分钟，距换卡 < 30 分钟
    await 回复带("示例丙一", { 现在: 晚 });
    expect((await 读卡(卡.id)).j.候选.length).toBe(1);
    // 距换卡也超过 30 分钟：不认
    await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { status: "confirmed" } });
    const 卡2 = await 选人卡(回复有效毫秒 - 60_000); await 换号(卡2.id, "om_two");
    await 存态(卡2.id, { ...(await 读卡(卡2.id)).态!, 选版: T0 });
    const 行 = await 回复带("示例丙二", { 现在: T0 + 回复有效毫秒 + 1000 });
    expect(行.status).not.toBe("discarded");
  });
  it("5 回复认出、还没写入的确认卡：30 分钟内再回一句客户名能改人（换卡、旧按钮作废）；已写入的不动", async () => {
    const a = await 建客户("示例甲"); const b = await 建客户("示例乙");
    const 卡 = await 选人卡();
    await 回复带("示例甲");
    expect((await 读卡(卡.id)).j.候选).toEqual([a.id]);
    const 版前 = (await 读卡(卡.id)).态?.选版;
    await 回复带("示例乙", { 收到: T0 + 1000, 现在: T0 + 1000 });
    const 后 = await 读卡(卡.id);
    expect(后.j.候选).toEqual([b.id]);
    expect(后.态?.模式).toBe("写前确认");
    expect(后.态?.选版).not.toBe(版前 === undefined ? "x" : 版前 - 1);
    // 真点旧钮：甲的确认卡上的「写入」「不是这位」（带甲的选版 sv）在换成乙之后不许生效
    const 按钮们 = (卡: unknown) => { const 出: { act: string; sv?: number }[] = []; JSON.stringify(卡, (_k, v) => { if (v && typeof v === "object" && (v as { type?: unknown }).type === "callback") 出.push((v as { value: { act: string; sv?: number } }).value); return v; }); return 出; };
    const 甲卡钮 = 按钮们(更新们[0]);
    const 旧写 = 甲卡钮.find((b) => b.act === "write")!; const 旧不是 = 甲卡钮.find((b) => b.act === "notthis")!;
    expect(旧写.sv).toBe(版前);
    expect(按钮们(更新们[更新们.length - 1]).find((b) => b.act === "write")?.sv).toBe(后.态?.选版);
    const 点旧 = (值: object) => ({ header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" }, event: { operator: { open_id: 发号 }, action: { value: 值, tag: "button" }, context: { open_message_id: "om_card" } } });
    const 依旧 = { 现在: () => T0 + 2000, 更新卡: async () => {}, 认人: { 查: async () => ({ ok: true as const, openId: 号我 }) } };
    for (const 钮 of [旧写, 旧不是]) {
      const r = await 处理卡片回调(点旧(钮), 依旧); await r.后台;
      expect(r.响应.toast.type).toBe("warning");
    }
    const 点后 = await 读卡(卡.id);
    expect(await prisma.followUp.count()).toBe(0);
    expect(点后.r.status).toBe("draft");
    expect(点后.j.候选).toEqual([b.id]);
    expect(点后.态?.忙).toBeUndefined();
    // 老卡不带 sv 的钮照旧能点（不是这位：回到选人）
    const r老 = await 处理卡片回调(点旧({ act: "notthis" }), 依旧); await r老.后台;
    expect(r老.响应.toast.type).not.toBe("warning");
    await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { status: "confirmed" } });
    const 行 = await 回复带("示例甲", { 收到: T0 + 2000 });
    expect(行.status).not.toBe("discarded");
  });
  it("5b 改卡出错：短句标「已看」（飞书消息页看得到），库里的卡换回原样，回「没处理成，请再回一次」", async () => {
    const a = await 建客户("示例甲");
    const 卡 = await 选人卡();
    更新抛.开 = true;
    const 行 = await 回复带("示例甲");
    expect(行.status).toBe("seen");
    expect((await 读卡(卡.id)).j.候选).toEqual([]);
    expect(a.id).toBeTruthy();
    expect(回们.some((t) => t.includes("没处理成，请再回一次"))).toBe(true);
  });
  it("6 纯数字只认完整 11 位手机号或编号整号；两个字的词要全同才直接出确认卡", async () => {
    await 建客户("示例甲科技", { phone: "13900000002" });
    await 建客户("甲乙科技");
    await 选人卡();
    expect((await 回复带("1390000")).status).not.toBe("discarded");
    expect((await 回复带("甲乙")).status).toBe("discarded");
    const 卡 = (await prisma.inboundCommunicationIngest.findMany({ where: { draftJson: { contains: "om_card" } } }))[0];
    expect(读卡片态(卡.draftJson)?.模式).toBe("选人");
  });
  it("10 入站能看出不是单聊（chat_type 不是 p2p）：不走回客户名这条路", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    expect((await 回复带("示例甲", { 会话: "group" })).status).not.toBe("discarded");
    expect((await 读卡(卡.id)).j.候选).toEqual([]);
    expect((await 回复带("示例甲", { 会话: "p2p" })).status).toBe("discarded");
  });
});
