/**
 * 渠道包 6 处改走读取口（解耦验收第 6 条）：同一批数据改前改后逐字相同（快照在改之前的代码上存的）。
 * 主管、本人、同级三个人看。数据全是编造的，时钟固定注入。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 提示们: [] as string[], user: { id: "boss", name: "名boss", email: "boss@t", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async (p: string) => { mocks.提示们.push(p); return { message: "编造话术" }; } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 我的最近用过 } from "@/packs/channels/lib/channel-recent";
import { 读客户数们, 读回收站用量 } from "@/packs/channels/lib/channel-stats-db";
import { saveChannel, deleteChannel, toggleChannel } from "@/packs/channels/ui/actions";
import { draftInvite } from "@/packs/channels/ui/ai";
import { 渠道口 } from "@/packs/channel-steps";

const 现在 = new Date("2020-06-17T04:00:00.000Z");
const 前 = (天: number) => new Date(现在.getTime() - 天 * 86400e3);
const 人们 = [["boss", "director", null, "ADMIN"], ["a1", "sales", "boss", "SALES"], ["a2", "sales", null, "SALES"]] as const;
const 是谁 = (id: (typeof 人们)[number][0]) => { Object.assign(mocks.user, { id, name: `名${id}`, email: `${id}@t`, role: 人们.find((x) => x[0] === id)![3] }); };
let 还原: (() => void)[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  还原 = [注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: 现在.toISOString() } })), 注入开关读取(() => true)];
  mocks.提示们 = [];
  是谁("boss");
  await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  for (const [id, bizRole, managerId, role] of 人们) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role } });
    await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  }
  for (const id of ["q1", "q2", "q3", "q4", "q5"]) await prisma.channel.create({ data: { id, name: `渠道${id}`, channelOwnerId: "a1" } });
  const 客户 = (id: string, 主: string, channelId: string | null, 天: number, 多: Record<string, unknown> = {}) =>
    raw.customer.create({ data: { id, name: `客户${id}`, phone: "", salesOwnerId: 主, channelId, createdAt: 前(天), addrCountry: `国${id}`, ...多 } });
  await 客户("c1", "a1", "q1", 5, { remark: "备注一" });
  await 客户("c2", "a1", "q2", 3, { attributionChannelId: "q2" });
  await 客户("c3", "a2", "q1", 4, { attributionChannelId: "q2" });
  await 客户("c4", "a1", "q3", 2, { deletedAt: 前(1) });
  await 客户("c5", "a2", null, 1, { attributionChannelId: "q3", deletedAt: 前(1) });
  await raw.project.create({ data: { id: "p1", name: "项目p1", customerId: "c1", ownerId: "a1", creatorId: "a1", channelId: "q4", createdAt: 前(6) } });
  await raw.contract.create({ data: { customerId: "c1", amount: 300, signedAt: 前(2) } });
  await raw.followUp.create({ data: { id: "f1", type: "PHONE", title: "沟通", content: "聊了一次", customerId: "c1", ownerId: "a1", occurredAt: 前(1) } });
  忘掉企业版范围();
});
afterEach(() => { 还原.forEach((f) => f()); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("渠道改走读取口：结果逐字不变", () => {
  it.each(["boss", "a1", "a2"] as const)("%s 看常用、客户数、回收站用量、起草邀请", async (我) => {
    是谁(我);
    const 出 = await 以谁的身份(我, async () => ({
      常用: await 我的最近用过(我),
      客户数: [...(await 读客户数们())].sort(),
      回收站: await 读回收站用量().then((x) => ({ 客户: [...x.客户].sort(), 项目: [...x.项目].sort() })),
      邀请: await draftInvite({ customerId: "c1" }),
      送模型: mocks.提示们,
    }));
    expect(出).toMatchSnapshot();
  });

  it("改负责人记的已有人数、删渠道的三种挡法", async () => {
    const 出 = await 以谁的身份("boss", async () => ({
      改: await saveChannel({ id: "q1", name: "渠道q1", phone: null, remark: null, channelOwnerId: "a2" }),
      有客户: await deleteChannel("q1"),
      回收站: await deleteChannel("q3"),
      删掉: await deleteChannel("q5"),
    }));
    const 记 = await prisma.auditLog.findMany({ where: { entity: "Channel", entityId: "q1" }, select: { summary: true, detail: true } });
    expect({ ...出, 记 }).toMatchSnapshot();
  });
});

it("没装渠道：装配层回空，动作照旧拒，不碰读取口", async () => {
  vi.stubEnv("CRM_PACKS_OFF", "渠道");
  expect(await 渠道口.我的最近用过("a1")).toEqual({ 渠道: [], 国家: [], 业务线: [] });
  expect(await 渠道口.带常用([{ id: "q1" }], "a1")).toEqual([{ id: "q1" }]);
  const 拒 = { ok: false, error: "这个版本没有开通渠道" };
  expect(await deleteChannel("q1")).toEqual(拒);
  expect(await toggleChannel("q1", false)).toEqual(拒);
  expect(await draftInvite({ customerId: "c1" })).toEqual(拒);
});
