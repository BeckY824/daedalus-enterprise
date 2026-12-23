/**
 * T-0835：每人每月限额开着、那人本月已分满时，新建时直接指定给他的几处入口和线索页「分配」一样拦，同一句原因，一行不写；换个人照样建成。
 *   - 「不设配额」开着（没存过也算）、限额开关关着、规则「线索分配」没开：哪里都不拦
 *   - 建给自己、客户转让不看
 * 数据全是编的，时钟固定。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { 挡分配方式 } from "@/lib/enterprise/dict";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 指定满额问题 } from "@/lib/enterprise/assign-eta";
import { 规则 } from "@/lib/enterprise/rules";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { saveCustomer, assignSalesOwner } from "@/app/(app)/customers/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";

const 现在 = new Date(1_700_013_600_000);
const 满话 = "他这个月已经分了 0 条，配额 0 条，分满了：找他的上级调配额，或者分给别人";
type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 满: 人, 空: 人, 渠道: string, 序 = 0;
async function 造人(key: string, bizRole: string, line?: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", createdAt: new Date(现在.getTime() - (1000 - ++序) * 86_400_000) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); 忘掉企业版范围(); };
const 跟进 = { type: "PHONE", content: "电话里聊了需求", occurredAt: `${北京日(现在)} 09:00`, 节点: "潜客培育" };
const 客户 = (给: 人) => ({
  name: `编的客户${++序}`, phone: `1390000${String(序).padStart(4, "0")}`, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中",
  expectedSignAt: null, remark: null, salesOwnerId: 给.id, channelId: 渠道, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
});
const 联系人 = { name: "王经理", position: "采购", phone: "" };
async function 市场客户() {
  return prisma.customer.create({ data: { name: `编的老客户${++序}`, phone: "", salesOwnerId: 市场.id, bizLine: "内贸", channelId: 渠道 } });
}
type 回 = { ok: boolean; error?: string };
/** 直接指定的各处入口（首页 X³ 建客户 = saveCustomer、建线索 = 建档向导，走的同一个动作） */
const 入口: Record<string, (给: 人) => Promise<回>> = {
  "新建向导 / 首页 X³ 建线索": (给) => 建档向导({ 客户: 客户(给), 联系人, 项目: { name: "", 跟客户起名: true, amount: 0, ownerId: 给.id, 分配方式: 0, 业务线: "内贸" }, 跟进 } as never) as Promise<回>,
  "只建客户、选了指定分配": (给) => 建档只建客户({ 客户: { ...客户(给), 项目分配: { 分配方式: 0 } }, 联系人, 跟进 } as never) as Promise<回>,
  "新建客户 / 首页 X³ 建客户": (给) => saveCustomer(客户(给) as never) as Promise<回>,
  "客户页新建项目": async (给) => 给客户建项目({ customerId: (await 市场客户()).id, 项目: { name: "编的项目", amount: 0, ownerId: 给.id, 分配方式: 0, 业务线: "内贸" }, 跟进 } as never) as Promise<回>,
};
/** 「编的老客户」是入口自己先备的现成客户，不算写出来的 */
const 数 = async () => [await prisma.customer.count({ where: { name: { not: { startsWith: "编的老客户" } } } }), await prisma.project.count(), await prisma.entLeadAssign.count(), await prisma.followUp.count()];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  await resetDb();
  清能力缓存();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  市场 = await 造人("shi", "marketing_mgr");
  满 = await 造人("man", "sales", "内贸");
  空 = await 造人("kong", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  渠道 = (await prisma.channel.create({ data: { name: "编的展会", channelOwnerId: 总管.id } })).id;
  await prisma.entLeadQuota.create({ data: { userId: 满.id, quota: 0, setById: 总管.id } });
  await 设(不设配额key, false);
  当(市场);
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); vi.useRealTimers(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe.each(Object.keys(入口))("%s", (名) => {
  it("分满了：拦、话和线索页「分配」一样、一行不写；换个人就建成", async () => {
    const 前 = await 数();
    expect(await 入口[名](满)).toMatchObject({ ok: false, error: 满话 });
    expect(await 数()).toEqual(前);
    const r = await 入口[名](空);
    expect(r.ok, r.error).toBe(true);
  });
  it("现有客户（「不设配额」开着，没存过也算）、限额开关关着：零变化，照样建成", async () => {
    await 设(不设配额key, true);
    const a = await 入口[名](满);
    expect(a.ok, a.error).toBe(true);
    await prisma.setting.delete({ where: { key: 不设配额key } });
    invalidateSettingsCache();
    const b = await 入口[名](满);
    expect(b.ok, b.error).toBe(true);
    await 设(不设配额key, false);
    await 写能力开关("lead-quota", false);
    invalidateSettingsCache();
    const c = await 入口[名](满);
    expect(c.ok, c.error).toBe(true);
  });
});

describe("同一处判定", () => {
  it("线索页「分配」也是这句", async () => {
    const c = await 市场客户();
    const p = await prisma.project.create({ data: { name: "编的线索", customerId: c.id, ownerId: 市场.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
    expect(await 分配线索({ projectId: p.id, toUserId: 满.id, line: null, kind: "营销" } as never)).toMatchObject({ ok: false, error: 满话 });
    expect(await 指定满额问题(满.id)).toBe(满话);
    expect(await 指定满额问题(空.id)).toBeNull();
  });
  it("规则「线索分配」没开：不拦", async () => {
    await 设(规则.线索分配.key, false);
    expect(await 指定满额问题(满.id)).toBeNull();
  });
  it("销售建给自己、客户转让：不看", async () => {
    const c = await 市场客户();
    expect(await assignSalesOwner([c.id], 满.id)).toMatchObject({ ok: true });
    当(满);
    const r = await saveCustomer(客户(满) as never);
    expect(r.ok, r.ok ? "" : r.error).toBe(true);
  });
});

describe("批量导入：不算指定分配、不占本月已分（多是搬历史客户），不拦", () => {
  it("限额开着、人已分满：导给他照常写进，试跑数 = 写完数", async () => {
    const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 总管.id, 建议器: null, 表: [{ 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "编造甲", "13800000001", "man"], ["C2", "编造乙", "13800000002", "kong"]], 行号: [2, 3], 提醒: [] }] });
    expect(await 指定满额问题(满.id)).toBe(满话);
    expect(报告.按类.customer.新建).toBe(2);
    await 定这批业务线(批次Id, "内贸");
    const 写 = await 写一批(批次Id, 总管);
    expect(写).toMatchObject({ 新建: 报告.按类.customer.新建, 失败: 0 });
    expect(await prisma.customer.count({ where: { salesOwnerId: 满.id } })).toBe(1);
  });
});

describe("规则没开的话", () => {
  it("限额开着：带「配额」的原话；限额关着：不提配额", async () => {
    await 设(规则.线索分配.key, false);
    const 话们 = async () => [
      ((await 分配线索({ projectId: "x", toUserId: 满.id, line: null, kind: "营销" } as never)) as { error?: string }).error,
      await 挡分配方式({ id: 市场.id, role: "SALES" }, 1),
    ];
    for (const 话 of await 话们()) expect(话).toContain("规则「线索分配和配额」没开");
    await 写能力开关("lead-quota", false);
    invalidateSettingsCache();
    for (const 话 of await 话们()) expect(话).toContain("规则「线索分配」没开");
  });
});
