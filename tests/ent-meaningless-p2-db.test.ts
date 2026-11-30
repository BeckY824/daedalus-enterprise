/**
 * 有效沟通二期（P-沟通-16）存库那一半：保存动作放行能存、回醒目原因；③ 记标记；三条无效的沟通对钟不生效（不拨钟、不重置额度），
 * 和拨钟 / 额度同一个函数（tri-state-quota.ts 无效沟通原因of）。纯判定见 ent-meaningless-p2.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
/** 同事的客户（团队互看「加跟进」档）那条拼接 SQL 分支：单测里凑不出团队互看，开了这个开关就让 只读客户 直接说「加跟进」 */
const 互看 = vi.hoisted(() => ({ 加跟进: false }));
vi.mock("@/lib/team-scope", async (原) => {
  const m = await 原<typeof import("@/lib/team-scope")>();
  return { ...m, 只读客户: async (...a: Parameters<typeof m.只读客户>) => (互看.加跟进 ? ("加跟进" as const) : m.只读客户(...a)) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐 } from "./query-log";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 三态夜扫, 存沟通后重算三态, 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读组织 } from "@/lib/enterprise/org";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 沟通生效时刻 } from "@/lib/enterprise/tri-state-quota";
import { 读一位三态 } from "@/lib/enterprise/tri-state-hold";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { saveFollowUp, deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通 } from "@/lib/project/db";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 同号再次录入, 同号只记备注 } from "@/lib/enterprise/same-number-collab";
import { 同号节点, 同号标题不许用话, 同号留痕标题不能改话, 同号标题问题 } from "@/lib/enterprise/same-number-mark";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

/*
  保存动作用真实的现在（写入时间是数据库引擎记的，假不了 Date），所以按今天往回数：系统起算日设成 起算前 天前，
  今天就是第 起算前 天（默认 90 天沉睡、180 天待回收）
*/
const 今天 = beijingDay(new Date());
const 前 = (n: number) => 加天(今天, -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);

let 乙: string, 客户: string;
const 钟 = async () => (await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } })).state;
/** 记一条已完成的电话沟通；几天前 = 沟通日期填几天前（0 = 今天，零点，不会落到未来） */
const 记跟进 = (content: string, 几天前 = 0) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${前(几天前)} 00:00` });
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(起算前) }, 三态: { ...默认三态规则, 开: true } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
  mocks.user = { ...mocks.user, id: 乙 };
  // 企业版客户没有电话（E-260）：号记在主要联系人上
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, createdAt: 那天(400), contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true, createdAt: 那天(400) } } } })).id;
  // 11-17 沟通必须挂项目：客户页记的沟通要有一个在推项目（一个就自动挂它），和客户一样是 400 天前建的
  await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "商机", node: "明确需求", createdAt: 那天(400), updatedAt: 那天(400) } });
  // 这一份测三态「照存 + 轻提示」：无意义沟通不能保存（F-052，默认开）关着，「OK」这类短沟通照存
  await setSetting(规则.无意义沟通拦.key, false);
  invalidateSettingsCache();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  互看.加跟进 = false;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("二期三条：放行能存、不拨钟", () => {
  it("① 凑字：存得进去、回「凑字」、沉睡客户的钟不动", async () => {
    await 开三态(95);
    await 三态夜扫();
    expect(await 钟()).toBe("沉睡");
    expect(await 记跟进("哈哈哈哈哈哈")).toMatchObject({ ok: true, 短沟通: "凑字" });
    expect(await 钟()).toBe("沉睡");
    expect(await prisma.followUp.count({ where: { customerId: 客户, content: "哈哈哈哈哈哈" } })).toBe(1);
  });

  it("三态关着也醒目提示（不看三态开关），沟通照存", async () => {
    expect(await 记跟进("好的收到谢谢")).toMatchObject({ ok: true, 短沟通: "敷衍短句" });
  });

  it("② 敷衍短句：存得进去、回「敷衍短句」、不拨钟；夹在正常内容里照常有效", async () => {
    await 开三态(95);
    await 三态夜扫();
    expect(await 记跟进("好的收到谢谢")).toMatchObject({ ok: true, 短沟通: "敷衍短句" });
    expect(await 钟()).toBe("沉睡");
    expect(await 记跟进("好的，客户同意周五签合同")).toMatchObject({ ok: true });
    expect(await 钟()).toBe("活跃");
  });

  it("③ 24 小时内和自己上一条一字不差：存得进去、记标记、回「重复上一条」；第一条有效、第二条不再算（不重置额度）", async () => {
    await 开三态(95);
    await 三态夜扫();
    const 一 = await 记跟进("电话聊了预算和交付时间");
    expect(一).toMatchObject({ ok: true });
    expect((一 as { 短沟通?: string }).短沟通).toBeUndefined();
    expect(await 钟()).toBe("活跃");
    const 二 = await 记跟进("电话聊了预算和交付时间");
    expect(二).toMatchObject({ ok: true, 短沟通: "重复上一条" });
    const 标记 = await prisma.entFollowUpDup.findMany();
    expect(标记).toHaveLength(1);
    expect(标记[0].followUpId).toBe((二 as { id: string }).id);
    expect(标记[0].prevId).toBe((一 as { id: string }).id);
  });

  it("③ 重复的那条不拨钟：第一条是补录的 94 天前、第二条今天原样再记，钟不动", async () => {
    await 开三态(95);
    await 三态夜扫();
    const 一 = await 记跟进("电话聊了预算和交付时间", 94);
    await 存沟通后重算三态(客户);
    expect(await 钟()).toBe("沉睡");
    const 二 = await 记跟进("电话聊了预算和交付时间");
    // 两条都是今天写入的（沟通日期只是补录的那天）：第二条算重复，不拨钟，钟还是沉睡
    expect(二).toMatchObject({ ok: true, 短沟通: "重复上一条" });
    expect(一).toMatchObject({ ok: true });
    expect(await 钟()).toBe("沉睡");
  });

  it("③ 不同作者、不同客户、超过 24 小时、内容差一个字都不算重复", async () => {
    await 开三态(95);
    const 一 = (await 记跟进("电话聊了预算和交付时间")) as { id: string };
    const 别客户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "", salesOwnerId: 乙, contacts: { create: { name: "乙联系人", phone: "13800000002", isPrimary: true } } } })).id;
    await prisma.project.create({ data: { name: "项目乙", customerId: 别客户, ownerId: 乙, creatorId: 乙, phase: "商机", node: "明确需求" } });
    expect(await saveFollowUp({ customerId: 别客户, type: "PHONE", status: "已完成", content: "电话聊了预算和交付时间", occurredAt: `${前(0)} 00:00` })).toMatchObject({ ok: true });
    expect(await 记跟进("电话聊了预算和交付时间。")).toMatchObject({ ok: true });
    await prisma.followUp.update({ where: { id: 一.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await 记跟进("电话聊了预算和交付时间")).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpDup.count()).toBe(0);
  });

  it("改内容重判：把重复的那条改成不一样，标记没了", async () => {
    await 开三态(95);
    await 记跟进("电话聊了预算和交付时间");
    const 二 = (await 记跟进("电话聊了预算和交付时间")) as { id: string };
    expect(await prisma.entFollowUpDup.count()).toBe(1);
    const r = await saveFollowUp({ id: 二.id, customerId: 客户, type: "PHONE", status: "已完成", content: "电话确认了新的交付时间", occurredAt: `${前(0)} 00:00` });
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpDup.count()).toBe(0);
  });

  it("现有的拦照旧：开着「无意义沟通不能保存」时太短仍存不进去（P-沟通-15 不动）", async () => {
    await setSetting(规则.无意义沟通拦.key, true);
    invalidateSettingsCache();
    const r = await 记跟进("加微信");
    expect(r.ok).toBe(false);
    expect(await 记跟进("哈哈哈哈哈哈")).toMatchObject({ ok: true, 短沟通: "凑字" });
  });
});
