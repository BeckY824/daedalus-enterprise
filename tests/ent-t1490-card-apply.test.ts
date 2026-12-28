/**
 * T-1490 补用例：转客户原因必填（E-1603，开关 reason-write）的服务端两个入口，开、关各一遍。
 *   - X³ 改档案卡：出卡带「换人须转让」记号；只确认备注写得进、负责人不变；没有记号的旧卡确认换人拒、一格不写
 *   - 超时收回定时任务：没有人在场写原因，照样走得完
 * 时间一律相对一个固定注入的时刻算，不写日历日期。
 */
import { 北京日, 北京时刻 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 原因填写开着 } from "@/lib/enterprise/reason-text-db";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 公海超时收回 } from "@/lib/project/db";
import type { Proposal } from "@/lib/agent/proposals";

const 天 = 86_400_000;
const 今 = 北京时刻("2000-06-06 10:00");
const 前 = (n: number) => new Date(今.getTime() - n * 天);

let 老板: { id: string; name: string };
let 甲: { id: string; name: string };
let 乙: { id: string; name: string };
let 客户: string;

async function 人(email: string, name: string, bizRole: string, role = "SALES") {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return { id: u.id, name: u.name };
}

async function 铺(开: boolean) {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  老板 = await 人("boss@x", "老板", "director", "ADMIN");
  甲 = await 人("a@x", "销售甲", "sales");
  乙 = await 人("b@x", "销售乙", "sales");
  客户 = (await prisma.customer.create({ data: { name: "某某单位", phone: "", salesOwnerId: 甲.id, bizLine: "内贸", remark: "原备注" } })).id;
  await 写能力开关("reason-write", 开);
  mocks.user = { ...mocks.user, id: 甲.id, name: 甲.name };
}

const 读客户 = () => prisma.customer.findUniqueOrThrow({ where: { id: 客户 } });

/** 走 X³ 的改档案工具出一张卡：换负责人 + 改备注 */
async function 出卡(): Promise<Extract<Proposal, { kind: "update_customer" }>> {
  const ctx: ToolContext = { userId: 甲.id, userName: 甲.name, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [] };
  const r = await 以谁的身份(甲.id, () => TOOL_MAP.get("propose_customer_update")!.run({ id: 客户, changes: { salesOwnerName: 乙.name, remark: "新备注" }, reason: "测" }, ctx));
  expect(ctx.proposals, r.summary).toHaveLength(1);
  return ctx.proposals[0] as Extract<Proposal, { kind: "update_customer" }>;
}
const 确认 = (p: Proposal) => 以谁的身份(甲.id, () => applyProposal(p));

describe.each([{ 开: true }, { 开: false }])("T-1490 转客户原因必填 · 开关 reason-write 开=$开", ({ 开 }) => {
  beforeEach(async () => {
    await 铺(开);
    expect(原因填写开着()).toBe(开);
  });

  it("X³ 出卡：改负责人时都带「换人须转让」记号（换人只走客户转让）", async () => {
    const 卡 = await 出卡();
    expect(卡.changes.map((c) => c.field).sort()).toEqual(["remark", "salesOwnerName"]);
    expect(卡.换人须转让).toBe(true);
  });

  it("换人加改备注、只确认备注：备注写进库，负责人没变", async () => {
    const 卡 = await 出卡();
    const r = await 确认({ ...卡, changes: 卡.changes.filter((c) => c.field === "remark") });
    expect(r).toMatchObject({ ok: true });
    expect(await 读客户()).toMatchObject({ remark: "原备注\n新备注", salesOwnerId: 甲.id });
  });

  it("没有记号的旧卡确认换人：拒，一格不写，说清去哪转", async () => {
    const { 换人须转让: _记号, ...旧卡 } = await 出卡();
    const 前档 = await 读客户();
    const 前日志 = await prisma.auditLog.count();
    const r = await 确认(旧卡);
    expect(r).toEqual({ ok: false, error: "换负责人要写原因，这张卡写不了；请到客户页点「客户转让」" });
    expect(await 读客户()).toEqual(前档);
    expect(await prisma.auditLog.count()).toBe(前日志);
  });

  it("超时收回：没人写原因也走得完", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 起 = 北京日(前(100));
    const 节点 = { 潜客培育: 60, 线索验证: 60, 线索推进: 60 };
    await setSetting("orgRules", { 超时回收: { 开: true, 节点天数: 节点, 外贸节点天数: 节点, 起算日: 起, 仅记录用也回收: true }, 阶段: { 推进权限: "负责人可推", 出口叫法: {}, 前两节点要沟通: true } });
    const p = await prisma.project.create({ data: { name: "超时项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, bizLine: "内贸", createdAt: 前(100) } });
    invalidateSettingsCache();
    // 开关值在收回这一刻读
    expect(原因填写开着()).toBe(开);
    expect(await 公海超时收回(老板, 今)).toBe(1);
    expect(原因填写开着()).toBe(开);
    const 收后 = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(收后.pooledAt).not.toBeNull();
    expect(收后.ownerId).not.toBe(甲.id);
    vi.unstubAllEnvs();
  });
});
