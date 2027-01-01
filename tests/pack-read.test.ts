/**
 * 读取口情况表（解耦验收第 6 条）：声明 / 没声明 × 看得到 / 看不到 × 客户、联系人号码、金额、沟通原文；
 * 包没装；切换视图看别人；先判权限再看全部。数据全是编造的，时间用固定瞬间。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 看全部 } from "@/lib/team-scope";
import { 读客户, 读联系人号码, 读金额, 读沟通原文 } from "@/lib/pack-read";
import { 包要看, type 资料类 } from "@/packs/needs";

const 甲 = "r_a", 乙 = "r_b";
const 客: Record<string, string> = {};

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  // 规则开着销售才按组织收窄；resetDb 清掉设置后默认是关的
  await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
  let i = 0;
  for (const id of [甲, 乙]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    客[id] = (await prisma.customer.create({ data: { name: `客户${id}`, phone: `1391300010${i++}`, salesOwnerId: id } })).id;
    await prisma.contact.create({ data: { name: `联系人${id}`, customerId: 客[id] } });
    await prisma.contract.create({ data: { customerId: 客[id], amount: 1, signedAt: new Date(1590969600000) } });
    await prisma.followUp.create({ data: { type: "PHONE", title: "沟通", content: "内容", customerId: 客[id], ownerId: id, occurredAt: new Date(1590969600000) } });
  }
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

/** 每一类读一次，回读到的客户 id（排好序） */
/** 人员、项目、附件三类在 pack-read-coach-channels.test.ts 里测 */
type 前四类 = Exclude<资料类, "人员" | "项目" | "附件">;
const 读法们: Record<前四类, (包: "看板" | "渠道") => Promise<(string | null)[]>> = {
  客户: async (包) => (await 读客户(包).customer.findMany({ select: { id: true } })).map((r) => r.id).sort(),
  联系人号码: async (包) => (await 读联系人号码(包).contact.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
  金额: async (包) => (await 读金额(包).contract.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
  沟通原文: async (包) => (await 读沟通原文(包).followUp.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
};
const 类们 = Object.keys(读法们) as 前四类[];

/** 读取口和直接查 prisma 在同一个身份下要读到一样的东西 */
const 直接查: Record<前四类, () => Promise<(string | null)[]>> = {
  客户: async () => (await prisma.customer.findMany({ select: { id: true } })).map((r) => r.id).sort(),
  联系人号码: async () => (await prisma.contact.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
  金额: async () => (await prisma.contract.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
  沟通原文: async () => (await prisma.followUp.findMany({ select: { customerId: true } })).map((r) => r.customerId).sort(),
};

describe.each(类们)("%s", (类) => {
  it("声明了、看得到：自己的读得到", async () => {
    expect(await 以谁的身份(甲, () => 读法们[类]("看板"))).toContain(客[甲]);
  });
  it("声明了、看不到：别人的读不到，和直接查一样", async () => {
    const [经口, 直接] = await 以谁的身份(甲, async () => [await 读法们[类]("看板"), await 直接查[类]()]);
    expect(经口).not.toContain(客[乙]);
    expect(经口).toEqual(直接);
  });
  it.each([["看得到", 甲], ["看不到", 乙]] as const)("没声明（本来%s）：一律拒", async (_, 人) => {
    const 原 = 包要看.渠道;
    包要看.渠道 = [];
    try {
      await expect(以谁的身份(人, () => 读法们[类]("渠道"))).rejects.toThrow(`渠道包没声明要看${类}`);
    } finally {
      包要看.渠道 = 原;
    }
  });
  it("包没装：声明了也拒", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "看板");
    await expect(读法们[类]("看板")).rejects.toThrow(`看板包没装，不能读${类}`);
  });
  it("切换视图看别人：跟着当前身份走，不另套身份", async () => {
    const 读到 = await 以谁的身份(乙, () => 读法们[类]("看板"));
    expect(读到).toEqual([客[乙]]);
  });
  it("先判权限再看全部：看全部里照样放开", async () => {
    const 读到 = await 以谁的身份(甲, () => 看全部(() => 读法们[类]("看板")));
    expect(读到).toEqual([客[甲], 客[乙]].sort());
  });
});

it("对照：同一身份直接查 prisma，读不到别人的", async () => {
  expect(await 以谁的身份(甲, () => 直接查.客户())).toEqual([客[甲]]);
});

describe("装机声明", () => {
  it("渠道声明了客户、沟通原文、人员、项目", () => expect(包要看.渠道).toEqual(["客户", "沟通原文", "人员", "项目"]));
});
