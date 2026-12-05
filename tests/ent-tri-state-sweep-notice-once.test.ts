/**
 * E-838：夜扫「已回公海」站内通知，同一晚同一负责人只一条（幂等）。
 * ① 同一晚跑两次 → 1 条  ② 中途断、再跑补上另一段 → 仍 1 条，内容含两段客户数  ③ 次晚再跑 → 新一条  ④ 跨 00:00 边界
 * ⑤ 重跑内容没变 → 不更新、已读保持已读  ⑥ 补发走真实入口（三态夜扫 → 补发回海提醒，从留痕取北京日）
 * 不留底（Setting 表里没有 tri-pooled-night）：重跑时从当晚 entCustomerStateLog 的「自动进公海」留痕重建这一晚全部客户，所以每位客户都造真实留痕
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 已回公海通知 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { setSetting } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";

let 人: string[];
const 一位 = (id: string, 负责人: string, 第几次 = 1) => ({ id, name: `客户-${id}`, shortName: null, customerNo: null, 原负责人: 负责人, 第几次, bizLine: "内贸" as string | null });
/** 造一位真进了公海的客户：客户 + 公海 + 状态留痕（自动进公海）+ 换负责人留痕（pool-release，from = 原负责人）；at = 夜扫开始时刻 */
const 进公海 = async (id: string, 负责人: string, at: Date, 第几次 = 1) => {
  await prisma.customer.create({ data: { id, name: `客户-${id}`, phone: `139${String(Math.abs([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 1e8).padStart(8, "0")}`, salesOwnerId: 负责人, bizLine: "内贸", createdAt: new Date("2026-10-01T10:00:00+08:00") } });
  await prisma.customerPool.create({ data: { customerId: id, reason: "自动", at } });
  for (let i = 1; i < 第几次; i++) await prisma.entCustomerStateLog.create({ data: { customerId: id, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海（前一次）", at: new Date(at.getTime() - i * 86400_000 * 10) } });
  await prisma.entCustomerStateLog.create({ data: { customerId: id, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海", at } });
  await prisma.customerOwnerLog.create({ data: { customerId: id, userId: 负责人, kind: "pool-release", fromOwnerId: 负责人, toOwnerId: null, at: new Date(at.getTime() + 1000) } });
  return 一位(id, 负责人, 第几次);
};
const 记 = (u: string) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: "tri-pooled:" } }, select: { title: true, body: true, dedupeKey: true, readAt: true, feishuStatus: true }, orderBy: { dedupeKey: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人 = [];
  for (const [i, n] of ["乙", "丙"].entries()) {
    const id = (await prisma.user.create({ data: { email: `u${i}`, name: n, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    人.push(id);
  }
});
afterEach(() => vi.unstubAllEnvs());

const 晚1 = new Date("2026-11-01T23:58:00+08:00");
const 晚2 = new Date("2026-11-02T22:00:00+08:00");

describe("同一晚同一负责人只一条", () => {
  it("① 同一晚跑两次（同一批）→ 每位 1 条，内容不变", async () => {
    const org = await 读组织();
    const 批 = [await 进公海("a1", 人[0], 晚1), await 进公海("a2", 人[0], 晚1), await 进公海("b1", 人[1], 晚1)];
    await 已回公海通知(批, org, "2026-11-01");
    await 等通知推完();
    const 前 = await 记(人[0]);
    await 已回公海通知(批, org, "2026-11-01");
    await 等通知推完();
    expect(await 记(人[0])).toEqual(前);
    expect(前).toHaveLength(1);
    expect(前[0].title).toContain("2 位");
    expect(await 记(人[1])).toHaveLength(1);
  });

  it("② 中途断：第一次只处理一部分，再跑补上另一部分 → 被断那位仍 1 条，含两段的客户数，且回未读、飞书不重推", async () => {
    const org = await 读组织();
    const 前段 = [await 进公海("a1", 人[0], 晚1), await 进公海("a2", 人[0], 晚1)];
    await 已回公海通知(前段, org, "2026-11-01");
    await 等通知推完();
    await prisma.entNotice.updateMany({ where: { userId: 人[0] }, data: { readAt: new Date(), feishuStatus: "已推" } });
    const 后段 = [await 进公海("a3", 人[0], 晚1), await 进公海("a4", 人[0], 晚1), await 进公海("a5", 人[0], 晚1)];
    await 已回公海通知(后段, org, "2026-11-01"); // 重跑只带后段：前段从留痕重建
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toContain("5 位");
    for (const id of ["a1", "a2", "a3", "a4", "a5"]) expect(回[0].body).toContain(`客户-${id}`);
    expect(回[0].readAt).toBeNull();
    expect(回[0].feishuStatus).toBe("已推");
  });

  it("③ 次晚再跑 → 新一条（key 带那一晚），次晚那条不带前一晚的客户", async () => {
    const org = await 读组织();
    await 已回公海通知([await 进公海("a1", 人[0], 晚1)], org, "2026-11-01");
    await 已回公海通知([await 进公海("a2", 人[0], 晚2)], org, "2026-11-02");
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(2);
    expect(回.map((x) => x.dedupeKey)).toEqual([`tri-pooled:2026-11-01:本人:${人[0]}`, `tri-pooled:2026-11-02:本人:${人[0]}`]);
    expect(回[1].title).toContain("客户-a2");
    expect(回[1].title).not.toContain("a1");
  });

  it("④ 跨 00:00：那一晚 = 夜扫开始那刻的北京日，前后两段重跑仍并成 1 条", async () => {
    // 夜扫 23:58 开始（北京），00:03 才重跑：夜扫自己传下来的 今天 不变，补发那边用留痕 at 的北京日 = 同一天
    const 重跑 = new Date("2026-11-02T00:03:00+08:00");
    expect(beijingDay(晚1)).toBe("2026-11-01");
    expect(beijingDay(重跑)).toBe("2026-11-02");
    const org = await 读组织();
    await 已回公海通知([await 进公海("a1", 人[0], 晚1)], org, beijingDay(晚1));
    await 已回公海通知([await 进公海("a2", 人[0], 晚1)], org, beijingDay(晚1));
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toContain("2 位");
    // 重跑那刻的下一个北京日的夜扫是另一晚
    await 已回公海通知([await 进公海("a3", 人[0], 晚2)], org, beijingDay(重跑));
    expect(await 记(人[0])).toHaveLength(2);
  });

  it("⑤ 重跑内容没变 → 不更新：已读保持已读、标题正文不动", async () => {
    const org = await 读组织();
    const 批 = [await 进公海("a1", 人[0], 晚1), await 进公海("a2", 人[0], 晚1)];
    await 已回公海通知(批, org, "2026-11-01");
    await 等通知推完();
    await prisma.entNotice.updateMany({ where: { userId: 人[0] }, data: { readAt: new Date("2026-11-02T09:00:00+08:00") } });
    const 前 = await prisma.entNotice.findMany({ where: { userId: 人[0] }, select: { title: true, body: true, readAt: true } });
    await 已回公海通知([批[1]], org, "2026-11-01"); // 重跑只带其中一位，重建后仍是同样两位
    expect(await prisma.entNotice.findMany({ where: { userId: 人[0] }, select: { title: true, body: true, readAt: true } })).toEqual(前);
    expect(前[0].readAt).not.toBeNull();
  });

  it("⑥ 补发走真实入口：三态夜扫 → 补发回海提醒从留痕取北京日，跨 00:00 仍并进 11-01 那条，且 Setting 里没有 tri-pooled-night", async () => {
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const org = await 读组织();
    await 已回公海通知([await 进公海("a1", 人[0], 晚1)], org, "2026-11-01"); // 夜扫发到一半崩：只发了 a1
    const 后 = [await 进公海("a2", 人[0], 晚1), await 进公海("b1", 人[1], 晚1)]; // a2 / b1 已进公海、通知没发
    expect(后).toHaveLength(2);
    await 三态夜扫(new Date("2026-11-02T00:10:00+08:00")); // 次日 00:10 的夜扫：先补发
    await 等通知推完();
    const 甲 = await 记(人[0]);
    expect(甲.map((x) => x.dedupeKey)).toEqual([`tri-pooled:2026-11-01:本人:${人[0]}`]);
    expect(甲[0].title).toContain("2 位客户（11-01 自动）");
    for (const id of ["a1", "a2"]) expect(甲[0].body).toContain(`客户-${id}`);
    expect((await 记(人[1])).map((x) => x.dedupeKey)).toEqual([`tri-pooled:2026-11-01:本人:${人[1]}`]);
    expect(await prisma.setting.findFirst({ where: { key: { contains: "tri-pooled-night" } } })).toBeNull();
  });
});
