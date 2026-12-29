/** T-1679：飞书文字里写了客户全名，模型没给客户也要认到（只出要人点的卡）。客户名全部编造。 */
import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { encryptSecret, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/lib/enterprise/feishu-direct";
import { 读卡片态 } from "@/lib/enterprise/feishu-card-flow";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import type { Proposal } from "@/lib/agent/proposals";

/** 固定时钟（只换 Date）：签名时间戳按它算，不读真实今天 */
const T0 = 1_800_000_000_000;
const VT = "vt_fake_e2e_token";
const EK = "fake-encrypt-key-for-e2e";
const 号我 = "ou_e2e_me";
let 我 = "";
let 同事 = "";
let 序 = 0;
const 发出: string[] = [];
let 还原: Array<() => void> = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  await resetDb();
  invalidateSettingsCache();
  开关.clear();
  发出.length = 0;
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  vi.stubEnv("ENT_FEISHU_ENCRYPT_KEY", "");
  vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", "");
  还原 = [
    注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound"], 签发时间: "x" } })),
    注入开关读取((k: string) => 开关.get(k)),
  ];
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("禁止外网"); }));
  await setSetting(连接键("feishu"), { encryptKey: encryptSecret(EK), verificationToken: encryptSecret(VT) });
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  同事 = (await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 同事, bizRole: "sales" } });
  忘掉企业版范围();
});
afterEach(() => {
  vi.useRealTimers();
  for (const f of 还原.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  invalidateSettingsCache();
});
afterAll(() => prisma.$disconnect());

/** 企业版沟通要挂项目：每位客户建一个在推项目（只有一个 = 自动挂） */
const 客 = async (name: string, x: object = {}) => {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...x } });
  await prisma.project.create({ data: { name: `${name}项目`, customerId: c.id, ownerId: 我, creatorId: 我 } });
  return c;
};
const 行 = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 全名 = "编造公司云杉mr807甲";
const 话们 = [
  `${全名}：今天电话沟通，对方确认样品规格没问题，下周三再发报价`,
  `${全名}：今天上门拜访，对方说包装材质要改成可降解的，让我们下周给新样品`,
  `${全名}：刚和对方微信确认，样品寄出地址不变，周五前发快递`,
];
const 卡 = (customerId: string, customerName = 全名): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName, type: "WECHAT", title: "", content: "要点", occurredAt: "", reason: "r" } as unknown as Proposal);
const 答们: Record<string, (id: string) => Proposal[]> = {
  给对: (id) => [卡(id)],
  给空: () => [],
  名带后缀: () => [卡("no-such-id", `${全名}有限公司`)],
  只出待办: (id) => [{ id: "p1", kind: "add_plan", customerId: id, customerName: 全名, subject: "发样品", method: "", reason: "r", plannedAt: "" } as unknown as Proposal],
};
async function 收文(文: string, 卡们: Proposal[]) {
  const raw = JSON.stringify({ event: { message: { message_id: `om_t${++序}`, message_type: "text", content: JSON.stringify({ text: 文 }) } } });
  const r = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t1679-${序}`, senderExternalId: 号我, rawContent: raw, status: "pending" } });
  await 处理入站消息(r.id, {
    出卡: async () => ({ 卡们 }),
    总结: async () => ({ 种: "失败" as const }),
    回执发: async () => {},
    卡: { 发卡: async () => `om_c${序}`, 更新卡: async () => {} },
  });
  const 后 = await 行(r.id);
  return { 行: 后, 草: JSON.parse(后.draftJson ?? "{}") as { 候选?: string[]; 卡?: { customerId?: string } | null }, 态: 读卡片态(后.draftJson) };
}
/** 要人点的「写入」卡：认到这一位、没写库 */
async function 认到(结: Awaited<ReturnType<typeof 收文>>, id: string) {
  expect(结.态?.模式).toBe("写前确认");
  expect(结.草.候选).toEqual([id]);
  expect(结.草.卡?.customerId).toBe(id);
  expect(await prisma.followUp.count()).toBe(0);
}
const 没认到 = (结: Awaited<ReturnType<typeof 收文>>) => expect(结.态?.模式).not.toBe("写前确认");

describe("T-1679 本人一段话里写了客户全名：不管模型给没给都认到", () => {
  beforeEach(() => { 开关.set(飞书写前确认键, true); });
  for (const [名, 答] of Object.entries(答们)) {
    it.each([0, 1, 2])(`模型${名}，第 %i 条`, async (i) => {
      const c = await 客(全名);
      await 认到(await 收文(话们[i], 答(c.id)), c.id);
    });
  }
  it("写前确认没开：模型给空也只出要人点的卡，不直写", async () => {
    开关.set(飞书写前确认键, false);
    const c = await 客(全名);
    await 认到(await 收文(话们[1], []), c.id);
  });
  it("第一条已写入后再发第二条，一样认得出", async () => {
    const c = await 客(全名);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 我, type: "WECHAT", title: "", content: 话们[0] } });
    const 结 = await 收文(话们[1], []);
    expect(结.草.候选).toEqual([c.id]);
    expect(结.态?.模式).toBe("写前确认");
  });
  it("文中两位客户全名：照旧选人", async () => {
    await 客(全名);
    await 客("编造公司青松乙");
    没认到(await 收文(`${全名}和编造公司青松乙：今天一起开会`, []));
  });
  it("另一位是同事的客户：照旧，不认", async () => {
    await 客(全名);
    await 客("编造公司青松乙", { salesOwnerId: 同事 });
    没认到(await 收文(`${全名}和编造公司青松乙：今天一起开会`, []));
  });
  it("前半截：取写得最长的那位", async () => {
    await 客(全名);
    const 长 = await 客(`${全名}上海`);
    await 认到(await 收文(`${全名}上海：今天电话沟通`, []), 长.id);
  });
  it("写的是同事名下更长的名字：不落到本人的短名客户", async () => {
    await 客(全名);
    await 客(`${全名}上海`, { salesOwnerId: 同事 });
    没认到(await 收文(`${全名}上海：今天电话沟通`, []));
  });
  it("同事名下同名：照旧", async () => {
    await 客(全名);
    await 客(全名, { salesOwnerId: 同事 });
    没认到(await 收文(话们[1], []));
  });
  it("同事的客户：照旧，不露名字", async () => {
    await 客(全名, { salesOwnerId: 同事 });
    const 结 = await 收文(话们[1], []);
    没认到(结);
    expect(结.草.卡 ?? null).toBeNull();
  });
  it("两个字的名字：不放宽", async () => {
    await 客("云杉");
    没认到(await 收文("云杉：今天电话沟通", []));
  });
  it("粘贴的多人聊天（带时间行）：不受影响", async () => {
    await 客(全名);
    没认到(await 收文(`小王 09:05\n${全名}的报价看了吗\n小李 09:06\n看了`, []));
  });
  it("模型给了另一位真实客户：不改判，出选人卡，两位都在候选里", async () => {
    const 甲 = await 客(全名);
    const 乙 = await 客("编造公司青松乙股份");
    const 结 = await 收文(`${全名}介绍来的青松，今天谈了价格`, [卡(乙.id, 乙.name)]);
    没认到(结);
    expect(结.草.候选).toEqual(expect.arrayContaining([甲.id, 乙.id]));
    expect(结.草.卡?.customerId).toBe(乙.id);
    expect(await prisma.followUp.count()).toBe(0);
  });
  it("本人的话以时:分结尾：照样认", async () => {
    const c = await 客(全名);
    await 认到(await 收文(`${全名}：今天电话沟通，约了明天 14:30`, []), c.id);
  });
  it("时:分在最后单独一行、前面是本人的话：照样认", async () => {
    const c = await 客(全名);
    await 认到(await 收文(`${全名}：今天电话沟通，下次见面\n约了明天 14:30`, []), c.id);
  });
  it("模型给同一客户两张跟进卡：要点都在", async () => {
    const c = await 客(全名);
    const 结 = await 收文(话们[1], [卡(c.id), { ...卡(c.id), id: "c2", content: "第二条要点" } as Proposal]);
    await 认到(结, c.id);
    expect((结.草.卡 as { content?: string }).content).toBe("要点\n第二条要点");
  });
});
