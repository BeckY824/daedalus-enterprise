/**
 * F-077：确认移交落空（等确认期间客户已被自动流转走 / 退回 / 换了人）、或申请超时作废时，也通知接手人（站内 + 飞书照开关）。
 *   - 落空发一条、发给确认人；按时确认、客户还在的不发
 *   - 重跑（同一笔再走一遍通知）不重复；按交接 id 去重
 *   - 超时作废：接手人也收到「已作废、不用确认」，同一笔只一条；不补历史（只在作废那一遍发）
 *   - 飞书开关关着：只有站内行（飞书状态「没推」）、不发请求
 * 钟用假 Date，不写死日历日期。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 交接通知 } from "@/lib/enterprise/notice-sources";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 补内贸线 } from "./helpers/seed-line";

type 人 = { id: string; role: string };
let 老板: 人, 组长: 人, 销售: 人, 接手: 人, 同事: 人;
let 号 = 0;
async function 建(email: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
const 客户 = (salesOwnerId: string) => prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } });
const 一笔 = () => prisma.entHandover.findFirstOrThrow();
const 落空们 = (userId: string, hid: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: `handover:${hid}:落空` } });
const 作废接手们 = (userId: string, hid: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: `handover:${hid}:作废:接手` } });
const 天 = 24 * 60 * 60_000;

/** 负责人本人发起的先过直属上级审核（T-1752）：组长走真的 审核通过交接；审完换回原来登录的人，返回审过的那一行 */
async function 过审() {
  const h = await prisma.entHandover.findFirstOrThrow({ where: { status: "待审核" } });
  const 原 = mocks.user;
  当(组长);
  expect(await 审核通过交接(h.id, h.toUserId)).toMatchObject({ ok: true });
  mocks.user = 原;
  return prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } });
}

beforeEach(async () => {
  await resetDb();
  号 = 0;
  老板 = await 建("boss", "ADMIN");
  组长 = await 建("lead", "MANAGER");
  销售 = await 建("sales");
  接手 = await 建("taker");
  同事 = await 建("peer");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 组长.id, bizRole: "sales_mgr" },
      { userId: 销售.id, managerId: 组长.id, bizRole: "sales" },
      { userId: 接手.id, managerId: 组长.id, bizRole: "sales" },
      { userId: 同事.id, managerId: 组长.id, bizRole: "sales" },
    ],
  });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.handover_confirm", false);
  当(销售);
  await 补内贸线();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("确认移交落空 → 通知确认人", () => {
  it("客户在等确认期间被转走：确认人收到一条落空通知（站内），重复走通知不重发", async () => {
    const a = await 客户(销售.id);
    await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "测试原因" });
    const h = await 过审();
    // 模拟等确认期间被自动流转走
    await prisma.customer.update({ where: { id: a.id }, data: { salesOwnerId: 同事.id } });
    当(接手);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true, 客户: 0 });
    const 发 = await 落空们(接手.id, h.id);
    expect(发).toHaveLength(1);
    expect(发[0].title).toContain("落空");
    expect(发[0].kind).toBe("交接");
    // 同一笔再走一遍通知（定时重跑 / 两处同时触发）：不重复
    await 交接通知({ id: 接手.id, name: 接手.id }, h.id, "已确认", undefined, []);
    await 交接通知({ id: 接手.id, name: 接手.id }, h.id, "已确认", undefined, []);
    expect(await 落空们(接手.id, h.id)).toHaveLength(1);
    // 别人不收
    expect(await 落空们(销售.id, h.id)).toHaveLength(0);
  });

  it("两位客户只有一位被转走：说落空 1 位；两位都还在：不发", async () => {
    const a = await 客户(销售.id);
    const b = await 客户(销售.id);
    await assignSalesOwner([a.id, b.id], 接手.id, null, undefined, { 说明: "测试原因" });
    const h = await 过审();
    await prisma.customer.update({ where: { id: a.id }, data: { salesOwnerId: 同事.id } });
    当(接手);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true, 客户: 1 });
    const 发 = await 落空们(接手.id, h.id);
    expect(发).toHaveLength(1);
    expect(发[0].title).toContain("1 位");
  });

  it("按时确认、客户都还在：不发落空通知", async () => {
    const a = await 客户(销售.id);
    await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "测试原因" });
    const h = await 过审();
    当(接手);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true, 客户: 1 });
    expect(await 落空们(接手.id, h.id)).toHaveLength(0);
  });

  it("飞书推送关着：只有站内行，飞书状态是「没推」、不发请求", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    try {
      const a = await 客户(销售.id);
      await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "测试原因" });
      const h = await 过审();
      await prisma.customer.update({ where: { id: a.id }, data: { salesOwnerId: 同事.id } });
      当(接手);
      await 确认交接(h.id);
      await 等通知推完();
      const 发 = await 落空们(接手.id, h.id);
      expect(发).toHaveLength(1);
      expect(发[0].feishuStatus).not.toBe("已推");
      expect(f).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("申请超时作废 → 接手人也收到", () => {
  /** 7 天从审核通过那一刻起算（handover-expire.ts：reviewedAt ?? createdAt） */
  const 过了 = async (h: { reviewedAt: Date | null }, 毫秒: number) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(h.reviewedAt!.getTime() + 毫秒));
    return 挂起移交作废();
  };

  it("作废那一遍给接手人记一条「已作废、不用确认」；再扫不重发；作废前（预告期）不发", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_700_020_000_000 }); // 注入的固定时钟（北京上午）：到点落在夜里会推到早上（T-1781）
    const a = await 客户(销售.id);
    await assignSalesOwner([a.id], 接手.id, null, undefined, { 说明: "测试原因" });
    const h = await 过审();
    await prisma.entHandover.update({ where: { id: h.id }, data: { createdAt: h.reviewedAt! } }); // 落库时刻由数据库按真钟记，挪到注入的钟上
    await 过了(h, 6 * 天 + 60_000);
    expect(await 作废接手们(接手.id, h.id)).toHaveLength(0);
    expect(await 过了(h, 7 * 天 + 60_000)).toBe(1);
    const 发 = await 作废接手们(接手.id, h.id);
    expect(发).toHaveLength(1);
    expect(发[0].title).toContain("已因超过 7 天没处理自动作废");
    await 过了(h, 7 * 天 + 120_000);
    await 过了(h, 8 * 天);
    expect(await 作废接手们(接手.id, h.id)).toHaveLength(1);
  });
});
