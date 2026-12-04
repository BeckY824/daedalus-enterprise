/**
 * E-838：夜扫「已回公海」站内通知，同一晚同一负责人只一条（幂等）。
 * ① 同一晚跑两次 → 1 条  ② 中途断、再跑补上另一段 → 仍 1 条，内容含两段客户数  ③ 次晚再跑 → 新一条  ④ 跨 00:00 边界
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

let 人: string[];
const 一位 = (id: string, 负责人: string, 第几次 = 1) => ({ id, name: `客户-${id}`, shortName: null, customerNo: null, 原负责人: 负责人, 第几次, bizLine: "内贸" as string | null });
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

describe("同一晚同一负责人只一条", () => {
  it("① 同一晚跑两次（同一批）→ 每位 1 条，内容不变", async () => {
    const org = await 读组织();
    const 批 = [一位("a1", 人[0]), 一位("a2", 人[0]), 一位("b1", 人[1])];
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
    await 已回公海通知([一位("a1", 人[0]), 一位("a2", 人[0])], org, "2026-11-01");
    await 等通知推完();
    await prisma.entNotice.updateMany({ where: { userId: 人[0] }, data: { readAt: new Date(), feishuStatus: "已推" } });
    await 已回公海通知([一位("a3", 人[0]), 一位("a4", 人[0]), 一位("a5", 人[0])], org, "2026-11-01");
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toContain("5 位");
    for (const id of ["a1", "a2", "a3", "a4", "a5"]) expect(回[0].body).toContain(`客户-${id}`);
    expect(回[0].readAt).toBeNull();
    expect(回[0].feishuStatus).toBe("已推");
  });

  it("③ 次晚再跑 → 新一条（key 带那一晚）", async () => {
    const org = await 读组织();
    await 已回公海通知([一位("a1", 人[0])], org, "2026-11-01");
    await 已回公海通知([一位("a2", 人[0])], org, "2026-11-02");
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(2);
    expect(回.map((x) => x.dedupeKey)).toEqual([`tri-pooled:2026-11-01:本人:${人[0]}`, `tri-pooled:2026-11-02:本人:${人[0]}`]);
    expect(回[1].title).not.toContain("今天 2 位"); // 次晚那条只含当晚的 1 位，不带前一晚的
  });

  it("④ 跨 00:00：那一晚 = 夜扫开始那刻的北京日，前后两段重跑仍并成 1 条", async () => {
    // 夜扫 23:58 开始（北京），00:03 才重跑：夜扫自己传下来的 今天 不变，补发那边用留痕 at 的北京日 = 同一天
    const 开始 = new Date("2026-11-01T23:58:00+08:00");
    const 重跑 = new Date("2026-11-02T00:03:00+08:00");
    expect(beijingDay(开始)).toBe("2026-11-01");
    expect(beijingDay(重跑)).toBe("2026-11-02");
    const org = await 读组织();
    await 已回公海通知([一位("a1", 人[0])], org, beijingDay(开始));
    await 已回公海通知([一位("a2", 人[0])], org, beijingDay(开始)); // 补发取留痕 at（开始时刻）的北京日
    const 回 = await 记(人[0]);
    expect(回).toHaveLength(1);
    expect(回[0].title).toContain("2 位");
    // 重跑那刻的下一个北京日的夜扫是另一晚
    await 已回公海通知([一位("a3", 人[0])], org, beijingDay(重跑));
    expect(await 记(人[0])).toHaveLength(2);
  });
});
