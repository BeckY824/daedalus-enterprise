/**
 * X³ 历史对话的引用卡按「现在看不看得到」重算（T-0730，红队 r2 P1-8）。
 *
 * 读对话 原来只按提问人取，refs（涉及的客户、引用的沟通摘录）原样返回：客户转走、回公海（原负责人回避）之后，
 * 原负责人翻历史仍能在引用卡里读到当时的摘录、负责人、上次跟进。钉的是：
 * - 现在还看得到的客户 / 沟通：卡照旧；
 * - 转给别人的、在公海里且我回避的：卡还在（不删历史、编号不乱），但只剩「已无权限查看」的标记——名字、负责人、状态、上次跟进、摘录都不回给浏览器；
 * - 回答正文、提问原样（正文遮不遮口径没覆盖，见交回「请定」）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "jia", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 读对话 } from "@/app/(app)/dashboard/threads";

let 甲 = "", 乙 = "";
let 留着 = "", 转走 = "", 公海 = "";
let 留着跟进 = "", 转走跟进 = "", 公海跟进 = "";
let 会话 = "";
/** 固定注入的时钟（红线 3：不读真实今天）：远期一刻，回避 90 天冷却、沟通发生时刻都按它算 */
const 现在 = new Date(4102444800000);

const 造人 = async (email: string, role = "SALES") => (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
const 记 = async (customerId: string, ownerId: string, content: string) =>
  (await prisma.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "", content, occurredAt: 现在 } })).id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 造人("jia");
  乙 = await 造人("yi");
  mocks.user = { ...mocks.user, id: 甲 };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  invalidateSettingsCache();
  忘掉企业版范围();
  const 占位 = await 无负责人占位Id(prisma);
  留着 = (await prisma.customer.create({ data: { name: "还归甲的客户", phone: "", salesOwnerId: 甲, bizLine: "内贸" } })).id;
  转走 = (await prisma.customer.create({ data: { name: "已转给乙的客户", phone: "", salesOwnerId: 乙, bizLine: "内贸" } })).id;
  // 甲放回公海、还在回避期内（回避只认 poolPrevOwnerId 列 + 进公海时刻）
  公海 = (await prisma.customer.create({ data: { name: "甲放回公海的客户", phone: "", salesOwnerId: 占位, bizLine: "内贸", poolPrevOwnerId: 甲 } })).id;
  await prisma.customerPool.create({ data: { customerId: 公海, userId: 占位, reason: "手动", at: 现在 } });
  留着跟进 = await 记(留着, 甲, "留着那家的摘录");
  转走跟进 = await 记(转走, 甲, "转走那家的报价机密");
  公海跟进 = await 记(公海, 甲, "公海那家的预算机密");
  const c = await prisma.aiConversation.create({ data: { title: "问三家", ownerId: 甲 } });
  会话 = c.id;
  const refs = {
    records: [
      { n: 1, id: 留着跟进, date: "01-02", label: "电话", excerpt: "留着那家的摘录" },
      { n: 2, id: 转走跟进, date: "01-03", label: "电话", excerpt: "转走那家的报价机密" },
      { n: 3, id: 公海跟进, date: "01-04", label: "电话", excerpt: "公海那家的预算机密" },
    ],
    customers: [
      { id: 留着, name: "还归甲的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-02" },
      { id: 转走, name: "已转给乙的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-03" },
      { id: 公海, name: "甲放回公海的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-04" },
    ],
  };
  await prisma.aiMessage.create({ data: { conversationId: 会话, role: "user", text: "三家怎么样" } });
  await prisma.aiMessage.create({ data: { conversationId: 会话, role: "assistant", text: "三家都谈过价[1][2][3]", refs: JSON.stringify(refs) } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

type 卡 = { id: string; name?: string; owner?: string; lastFollowAt?: string; followStatus?: string; 无权限?: boolean };
type 引 = { n: number; id: string; excerpt: string; label: string; date: string; 无权限?: boolean };
const 读 = async () => {
  const c = await 以谁的身份(甲, () => 读对话(会话));
  const a = c!.messages[1];
  return { a, refs: a.refs as { customers: 卡[]; records: 引[] } };
};

describe("X³ 历史对话：引用卡按现在的可见范围重算", () => {
  it("还看得到的客户和沟通：卡照旧", async () => {
    const { refs } = await 读();
    expect(refs.customers[0]).toMatchObject({ id: 留着, name: "还归甲的客户" });
    expect(refs.customers[0].无权限).toBeUndefined();
    expect(refs.records[0]).toMatchObject({ n: 1, id: 留着跟进, excerpt: "留着那家的摘录" });
    expect(refs.records[0].无权限).toBeUndefined();
  });

  it("转给别人的客户：卡留着、标「无权限」，名字负责人状态上次跟进都不回", async () => {
    const { refs } = await 读();
    expect(refs.customers[1]).toEqual({ id: 转走, name: "", followStatus: "", 无权限: true });
    expect(refs.records[1]).toEqual({ n: 2, id: 转走跟进, date: "", label: "", excerpt: "", 无权限: true });
  });

  it("在公海里、我是回避的原负责人：同样只剩「无权限」", async () => {
    const { refs } = await 读();
    expect(refs.customers[2]).toEqual({ id: 公海, name: "", followStatus: "", 无权限: true });
    expect(refs.records[2]).toEqual({ n: 3, id: 公海跟进, date: "", label: "", excerpt: "", 无权限: true });
    const 全 = JSON.stringify(refs);
    for (const 词 of ["报价机密", "预算机密", "已转给乙的客户", "甲放回公海的客户"]) expect(全).not.toContain(词);
  });

  it("回答正文、提问原样不动；编号仍是 3 个，引用不变成死号", async () => {
    const { a, refs } = await 读();
    expect(a.text).toBe("三家都谈过价[1][2][3]");
    expect(refs.records.map((r) => r.n)).toEqual([1, 2, 3]);
  });

  it("客户领回来 / 转回来之后：卡恢复", async () => {
    await prisma.customer.update({ where: { id: 转走 }, data: { salesOwnerId: 甲 } });
    忘掉企业版范围();
    const { refs } = await 读();
    expect(refs.customers[1]).toMatchObject({ id: 转走, name: "已转给乙的客户" });
    expect(refs.records[1].excerpt).toBe("转走那家的报价机密");
  });
});
