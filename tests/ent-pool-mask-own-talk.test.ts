/**
 * 公海里的沟通，本人回看时号码也要打码（三处）：X³ my_recap 的「最近聊了」、飞书收件页的摘要和总结首行、复盘页「有效沟通」明细。
 * 客户在公海、只有项目在公海都打；不在公海一字不变；先打码再截，号码落在截断边界上也不漏。
 * 三种身份：原负责人、协助过的人、上级，各看自己记的那条。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { 待确认列表 } from "@/lib/enterprise/feishu-inbox";
import { 有效沟通钻取of } from "@/lib/project/eff-talk-db";
import { 最近几周 } from "@/lib/project/eff-talk";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 刚才 = new Date(现在.getTime() - 3600_000);
const 原负责 = "pm_owner", 协助 = "pm_helper", 上级 = "pm_boss", 接手 = "pm_next";
const 身份们 = [["原负责人", 原负责], ["协助过的人", 协助], ["上级", 上级]] as const;
const 号 = "13800001234", 码 = "138****1234";
const 短文 = `改打 ${号} 找采购`;
/** 号码从第 n-6 个字开始：先截到 n 个字就只剩前 6 位，认不出是号码 */
const 压线 = (n: number) => `${"谈".repeat(n - 7)} ${号} 找采购`;

type 哪里 = "都不在" | "客户在" | "只项目在";
async function 造(人: string, 在: 哪里, 文: string) {
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000021", salesOwnerId: 在 === "客户在" ? 原负责 : 人 } });
  const 进 = 在 !== "都不在";
  const p = await prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 进 ? "" : 人, creatorId: 接手, phase: "线索", node: "潜客培育", ...(进 ? { pooledAt: 刚才, poolPrevOwnerId: 原负责 } : {}) } });
  if (在 === "客户在") await prisma.customerPool.create({ data: { customerId: c.id, userId: 原负责, at: 刚才 } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 文, customerId: c.id, ownerId: 人, occurredAt: 刚才, projectNode: { create: { projectId: p.id, node: "潜客培育" } } } });
  await prisma.inboundCommunicationIngest.create({ data: {
    channel: "feishu", externalMessageId: `m_${f.id}`, senderExternalId: `ou_${人}`, status: "confirmed", customerId: c.id, followUpId: f.id, receivedAt: 刚才,
    rawContent: JSON.stringify({ event: { message: { message_type: "text", content: JSON.stringify({ text: 文 }) } } }), draftJson: JSON.stringify({ 文, 总结: 文 }),
  } });
}

const 回顾 = async (人: string) => {
  忘掉企业版范围();
  const r = await 以谁的身份(人, async () => TOOLS.find((x) => x.name === "my_recap")!.run({ days: 7 }, { userId: 人, userName: 人, b: await getBusiness(), recordOffset: 0, proposals: [] }));
  return (r.data as { 跟过的人: { 最近聊了: string }[] }).跟过的人.map((x) => x.最近聊了);
};
const 收件 = async (人: string) => { 忘掉企业版范围(); return 以谁的身份(人, () => 待确认列表({ id: 人 }, 现在.getTime())); };
const 明细 = async (人: string) => { 忘掉企业版范围(); return (await 以谁的身份(人, () => 有效沟通钻取of([人], { 人, 周们: 最近几周(现在, 4) }))).行.map((x) => x.内容); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const id of [上级, 原负责, 协助, 接手]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES", feishuOpenId: `ou_${id}` } });
    await prisma.entMember.create({ data: { userId: id, bizRole: id === 上级 ? "sales_mgr" : "sales", managerId: id === 上级 ? null : 上级 } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

// 三处各自断言（soft），一处红不挡后面两处
describe.each(身份们)("%s 看自己记的沟通", (_名, 人) => {
  it("只有项目在公海：三处都打码", async () => {
    await 造(人, "只项目在", 短文);
    expect.soft(await 回顾(人)).toEqual([`改打 ${码} 找采购`]);
    expect.soft(await 收件(人)).toMatchObject([{ 摘要: `改打 ${码} 找采购`, 总结首行: `改打 ${码} 找采购` }]);
    expect.soft(await 明细(人)).toEqual([`改打 ${码} 找采购`]);
  });
  it("客户在公海：三处都不露整号", async () => {
    await 造(人, "客户在", 短文);
    // 回顾走限定层，看不看得到这条不归这里定（正等业务定），只钉给出来的一定打了码
    for (const 句 of await 回顾(人)) expect.soft(句).toBe(`改打 ${码} 找采购`);
    expect.soft(await 收件(人)).toMatchObject([{ 摘要: `改打 ${码} 找采购`, 总结首行: `改打 ${码} 找采购` }]);
    expect.soft(await 明细(人)).toEqual([`改打 ${码} 找采购`]);
  });
  it("都不在公海：一字不变", async () => {
    await 造(人, "都不在", 短文);
    expect.soft(await 回顾(人)).toEqual([短文]);
    expect.soft(await 收件(人)).toMatchObject([{ 摘要: 短文, 总结首行: 短文 }]);
    expect.soft(await 明细(人)).toEqual([短文]);
  });
});

describe("号码落在截断边界上：先打码再截", () => {
  it.each(["客户在", "只项目在"] as const)("%s公海：回顾 60 字、收件页总结首行 60 字", async (在) => {
    await 造(协助, 在, 压线(60));
    const 句们 = [...(await 回顾(协助)), (await 收件(协助))[0].总结首行];
    expect(句们).toHaveLength(2);
    for (const 句 of 句们) { expect(句).toHaveLength(60); expect(句).toContain("138***"); expect(句).not.toContain("138000"); }
  });
  it.each(["客户在", "只项目在"] as const)("%s公海：收件页摘要 80 字", async (在) => {
    await 造(协助, 在, 压线(80));
    const { 摘要 } = (await 收件(协助))[0];
    expect(摘要.endsWith("138***…")).toBe(true);
    expect(摘要).not.toContain("138000");
  });
  it("不在公海：照旧先截，一字不变", async () => {
    await 造(协助, "都不在", 压线(60));
    expect(await 回顾(协助)).toEqual([压线(60).slice(0, 60)]);
    expect((await 收件(协助))[0].总结首行).toBe(压线(60).slice(0, 60));
  });
});
