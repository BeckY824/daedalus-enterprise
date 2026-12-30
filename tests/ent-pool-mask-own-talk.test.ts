/**
 * 公海里的沟通，本人回看时号码也要打码（三处）：X³ my_recap 的「最近聊了」、飞书收件页的摘要和总结首行、复盘页「有效沟通」明细。
 * 只看客户在不在公海（同客户页沟通记录）：客户在公海才打；只有项目在公海、都不在公海一字不变；先打码再截，号码落在截断边界上也不漏。
 * 飞书收件页同一行的昵称、附件文件名，和「再总结一次」带回页面的总结，同一把尺。
 * 三种身份：原负责人、协助过的人、上级，各看自己记的那条。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
const 桩 = vi.hoisted(() => ({ 我: "", 总结: "" }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: 桩.我, name: `名${桩.我}`, email: `${桩.我}@t`, role: "SALES", title: "", avatar: null }) }));
vi.mock("@/packs/feishu/lib/feishu-summary", async (原) => ({ ...(await 原<object>()), 出总结: async () => ({ 种: "有", 文: 桩.总结 }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 没总结话 } from "@/packs/feishu/lib/feishu-summary";
import { 再总结飞书入站 } from "@/packs/feishu/ui/feishu-inbox/actions";
import { 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 最近几周 } from "@/packs/board/lib/eff-talk";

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
  it("客户在公海：三处都不露整号", async () => {
    await 造(人, "客户在", 短文);
    // 回顾走限定层，看不看得到这条不归这里定（正等业务定），只钉给出来的一定打了码
    for (const 句 of await 回顾(人)) expect.soft(句).toBe(`改打 ${码} 找采购`);
    expect.soft(await 收件(人)).toMatchObject([{ 摘要: `改打 ${码} 找采购`, 总结首行: `改打 ${码} 找采购` }]);
    expect.soft(await 明细(人)).toEqual([`改打 ${码} 找采购`]);
  });
  it.each(["都不在", "只项目在"] as const)("%s公海：一字不变", async (在) => {
    await 造(人, 在, 短文);
    expect.soft(await 回顾(人)).toEqual([短文]);
    expect.soft(await 收件(人)).toMatchObject([{ 摘要: 短文, 总结首行: 短文 }]);
    expect.soft(await 明细(人)).toEqual([短文]);
  });
});

describe("号码落在截断边界上：先打码再截", () => {
  it("客户在公海：回顾 60 字、收件页总结首行 60 字", async () => {
    await 造(协助, "客户在", 压线(60));
    const 句们 = [...(await 回顾(协助)), (await 收件(协助))[0].总结首行];
    expect(句们).toHaveLength(2);
    for (const 句 of 句们) { expect(句).toHaveLength(60); expect(句).toContain("138***"); expect(句).not.toContain("138000"); }
  });
  it("客户在公海：收件页摘要 80 字", async () => {
    await 造(协助, "客户在", 压线(80));
    const { 摘要 } = (await 收件(协助))[0];
    expect(摘要.endsWith("138***…")).toBe(true);
    expect(摘要).not.toContain("138000");
  });
  it.each(["都不在", "只项目在"] as const)("%s公海：照旧先截，一字不变", async (在) => {
    await 造(协助, 在, 压线(60));
    expect(await 回顾(协助)).toEqual([压线(60).slice(0, 60)]);
    expect((await 收件(协助))[0].总结首行).toBe(压线(60).slice(0, 60));
  });
});

describe("飞书收件页同一行的昵称、附件文件名", () => {
  const 长昵称 = `采购老王老王老王 ${号}`; // 去空格后号码从第 9 个字开始，截 20 字会切断
  const 附名 = `报价 ${号} 终版.pdf`;
  const 挂卡 = async (谁们: string[]) => {
    const 行 = await prisma.inboundCommunicationIngest.findFirstOrThrow();
    const 卡态 = { 模式: "已写入", 条: 谁们.map((谁) => ({ 谁, 时: "", 文: "在" })), 附: [{ 名: 附名 }] };
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...JSON.parse(行.draftJson!), 卡片态: 卡态 }) } });
  };
  it("客户在公海：昵称先打码再截、两个昵称都打，文件名打码", async () => {
    await 造(协助, "客户在", 短文);
    await 挂卡([长昵称]);
    expect.soft((await 收件(协助))[0]).toMatchObject({ 昵称: `采购老王老王老王${码}`.slice(0, 20), 附名们: [`报价 ${码} 终版.pdf`] });
    await 挂卡(["老李", 长昵称]);
    const { 昵称 } = (await 收件(协助))[0];
    expect.soft(昵称.startsWith("老李、采购老王老王老王138***")).toBe(true);
    expect.soft(昵称).not.toContain("1380");
  });
  it.each(["都不在", "只项目在"] as const)("%s公海：一字不变", async (在) => {
    await 造(协助, 在, 短文);
    await 挂卡([长昵称]);
    expect((await 收件(协助))[0]).toMatchObject({ 昵称: 长昵称.replace(/\s+/g, "").slice(0, 20), 附名们: [附名] });
  });
});

describe("飞书收件页：认号码要在去空格、截断之前", () => {
  const 改行 = async (data: { 谁?: string; 附?: string; 文?: string; 种?: string }) => {
    const 行 = await prisma.inboundCommunicationIngest.findFirstOrThrow();
    const 草 = JSON.parse(行.draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: {
      draftJson: JSON.stringify({ ...草, 卡片态: { 模式: "已写入", 条: data.谁 ? [{ 谁: data.谁, 时: "", 文: "在" }] : [], 附: data.附 ? [{ 名: data.附 }] : [] } }),
      ...(data.文 !== undefined || data.种 ? { rawContent: JSON.stringify({ event: { message: { message_type: data.种 ?? "text", content: JSON.stringify({ text: data.文 }) } } }) } : {}),
    } });
  };
  it.each([["英文名在前", `Tom ${号}`, `Tom${码}`], ["号码在前英文在后", `${号} Tom`, `${码}Tom`]])("昵称 %s：客户在公海打码", async (_名, 谁, 要) => {
    await 造(协助, "客户在", 短文);
    await 改行({ 谁 });
    expect((await 收件(协助))[0].昵称).toBe(要);
  });
  it.each([["换行", "138\n0000\n1234"], ["制表符", "138\t0000\t1234"]])("摘要：号码中间夹%s也打码", async (_名, 夹) => {
    await 造(协助, "客户在", 短文);
    await 改行({ 文: `改打 ${夹} 找采购` });
    const { 摘要 } = (await 收件(协助))[0];
    expect(摘要).toContain("138****1234");
    expect(摘要).not.toContain("0000");
  });
  it.each([["客户在", `报价 ${码} 终版.pdf`], ["都不在", `报价 ${号} 终版.pdf`]] as const)("只有文件的消息，摘要换成附件名：%s公海", async (在, 要) => {
    await 造(协助, 在, 短文);
    await 改行({ 种: "file", 附: `报价 ${号} 终版.pdf` });
    expect((await 收件(协助))[0].摘要).toBe(要);
  });
  it("沟通换到了别的客户（合并、项目换客户）：按沟通现在的客户判", async () => {
    await 造(协助, "都不在", 短文);
    const 新 = await prisma.customer.create({ data: { name: "编造新客户", phone: "13900000023", salesOwnerId: 原负责 } });
    await prisma.customerPool.create({ data: { customerId: 新.id, userId: 原负责, at: 刚才 } });
    await prisma.followUp.updateMany({ data: { customerId: 新.id } });
    expect((await 收件(协助))[0].摘要).toBe(`改打 ${码} 找采购`);
    const 行 = await prisma.inboundCommunicationIngest.findFirstOrThrow();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ 文: 短文, 总结: 没总结话 }) } });
    桩.我 = 协助;
    桩.总结 = 短文;
    忘掉企业版范围();
    const r = await 以谁的身份(协助, () => 再总结飞书入站(行.id));
    expect(JSON.stringify(r)).not.toContain(号);
  });
});

describe("飞书「再总结一次」带回页面的总结", () => {
  // 待挑行已经点过客户（几个项目待选）、客户后来进了公海：没写成跟进，不走「能不能改这条沟通」，按钮点得成
  const 点 = async (在: 哪里) => {
    await 造(协助, 在, 短文);
    const 行 = await prisma.inboundCommunicationIngest.findFirstOrThrow();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "draft", followUpId: null, draftJson: JSON.stringify({ 文: 短文, 总结: 没总结话 }) } });
    expect((await 收件(协助))[0].能再总结).toBe(true);
    桩.我 = 协助;
    桩.总结 = `谈了什么：${短文}\n下一步：再打 ${号}`;
    忘掉企业版范围();
    const r = await 以谁的身份(协助, () => 再总结飞书入站(行.id));
    return { r, 库里: JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!).总结 as string };
  };
  it("客户在公海：带回的打码，库里存的仍是原文", async () => {
    const { r, 库里 } = await 点("客户在");
    expect(r).toMatchObject({ ok: true, 总结: `谈了什么：改打 ${码} 找采购\n下一步：再打 ${码}` });
    expect(库里).toBe(桩.总结);
  });
  it.each(["都不在", "只项目在"] as const)("%s公海：一字不变", async (在) => {
    expect((await 点(在)).r).toMatchObject({ ok: true, 总结: 桩.总结 });
  });
});
