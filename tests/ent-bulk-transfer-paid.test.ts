/**
 * T-0813（E-1412）：批量转让（电脑、手机勾选）和每人每月限额归付费开关管，两个能力键分开：bulk-transfer、lead-quota。没设 = 开。
 *   - 批量转让关着：一次转两位及以上服务端拒、一行没动，话里说没开通、指明一位一位转；单条转让、撤销、停用账号后的离职交接照常
 *   - 限额关着：不查满额、不显示配额、设不了；设过的数和「不设配额」的选择都留着，重新打开照旧生效
 *   - 不是企业版：不受这两个键影响
 * 数据全是编的，时钟固定。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/settings" }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "antd";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取, type 授权状态 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { deactivateUser } from "@/app/(app)/settings/actions";
import LeadAssignCard from "@/app/(app)/settings/LeadAssignCard";
import { 批量客户自动分配, 分配线索, 自动分配线索, 设配额, 设不设配额, 读不设配额, 本月分配情况, 分配候选人 } from "@/app/(app)/leads/assign-actions";
import { 我能做什么 } from "@/lib/enterprise/settings-scope-data";
import { 交接全部 } from "./helpers/offboard-auto-confirm";

type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 渠道: string, 序 = 0;
async function 造人(key: string, bizRole: string, line?: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x", createdAt: new Date(Date.now() - (1000 - ++序) * 86_400_000) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人, role = "SALES") => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role }; 忘掉企业版范围(); };
const 拨 = async (键: "bulk-transfer" | "lead-quota", 开: boolean | undefined) => { await 写能力开关(键, 开); invalidateSettingsCache(); };
const 客户 = (主: 人) => prisma.customer.create({ data: { name: `编的客户${++序}`, phone: "", salesOwnerId: 主.id, bizLine: "内贸", channelId: 渠道 } });
async function 线索(谁: 人 = 市场) {
  const c = await 客户(谁);
  const p = await prisma.project.create({ data: { name: `编的线索${序}`, customerId: c.id, ownerId: 谁.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", assignMode: "暂不分配", channelId: 渠道 } });
  return { c: c.id, p: p.id };
}
const 主们 = async (ids: string[]) => (await prisma.customer.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" } })).map((c) => c.salesOwnerId);
let 还原授权 = () => {};
const 授权 = (启用功能: string[]) => { 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 客户: "编的", 启用功能 } } as unknown as 授权状态)); };

const 现在 = new Date(1_700_013_600_000);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  await resetDb();
  清能力缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  市场 = await 造人("shi", "marketing_mgr");
  甲 = await 造人("jia", "sales", "内贸");
  乙 = await 造人("yi", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止" });
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 总管.id } })).id;
  invalidateSettingsCache();
  当(总管, "ADMIN");
});
afterEach(() => { 还原授权(); 还原授权 = () => {}; vi.unstubAllEnvs(); vi.useRealTimers(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

const 没批量 = /没有开通批量转让.*一位一位转/;
const 转 = (ids: string[], 给: 人) => assignSalesOwner(ids, 给.id, null, undefined, { 说明: "测试原因" });

describe("批量转让", () => {
  it("没设 / 打开：一次两位照转；关着：拒、一行没动；单条照转、重复勾同一位算一位", async () => {
    for (const 值 of [undefined, true]) {
      await 拨("bulk-transfer", 值);
      const a = await 客户(甲), b = await 客户(甲);
      expect(await 转([a.id, b.id], 乙)).toMatchObject({ ok: true, updated: 2 });
    }
    await 拨("bulk-transfer", false);
    const a = await 客户(甲), b = await 客户(甲), 记 = await prisma.customerOwnerLog.count();
    expect(await 转([a.id, b.id], 乙)).toMatchObject({ ok: false, error: expect.stringMatching(没批量) });
    expect(await 主们([a.id, b.id])).toEqual([甲.id, 甲.id]);
    expect(await prisma.customerOwnerLog.count()).toBe(记);
    expect(await 转([a.id], 乙)).toMatchObject({ ok: true, updated: 1 });
    expect(await 转([b.id, b.id], 乙)).toMatchObject({ ok: true, updated: 1 });
    expect(await 主们([a.id, b.id])).toEqual([乙.id, 乙.id]);
  });
  it("别的进程刚关掉、本进程缓存还是开：照样拒；有授权文件但没含：拒", async () => {
    const a = await 客户(甲), b = await 客户(甲);
    await 拨("bulk-transfer", true);
    await prisma.setting.update({ where: { key: "enterprise.cap.bulk-transfer" }, data: { value: "false" } });
    expect(await 转([a.id, b.id], 乙)).toMatchObject({ ok: false, error: expect.stringMatching(没批量) });
    await 拨("bulk-transfer", undefined);
    授权(["lead", "auto-assign"]);
    expect(await 转([a.id, b.id], 乙)).toMatchObject({ ok: false, error: expect.stringMatching(没批量) });
  });
  it("批量框里的自动分配同一把尺：两位拒，一位照分", async () => {
    await 拨("bulk-transfer", false);
    当(市场);
    const a = await 线索(), b = await 线索();
    expect(await 批量客户自动分配([a.c, b.c])).toMatchObject({ ok: false, error: expect.stringMatching(没批量) });
    expect(await 主们([a.c, b.c])).toEqual([市场.id, 市场.id]);
    expect(await 批量客户自动分配([a.c])).toMatchObject({ ok: true, 结果: [{ ok: true }] });
  });
  it("关之前批量转的，关着也能撤销", async () => {
    const a = await 客户(甲), b = await 客户(甲);
    const r = await 转([a.id, b.id], 乙);
    if (!r.ok) throw new Error(r.error);
    await 拨("bulk-transfer", false);
    expect(await 撤销改负责人(r.原值 ?? [], 乙.id, r.带过来)).toMatchObject({ ok: true });
    expect(await 主们([a.id, b.id])).toEqual([甲.id, 甲.id]);
  });
  it("关着：管理员停用账号、离职交接全部交给，几位客户一起走，不受影响", async () => {
    await 拨("bulk-transfer", false);
    const a = await 客户(甲), b = await 客户(甲);
    await deactivateUser(甲.id, "");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 甲.id } })).active).toBe(false);
    await 交接全部(甲.id, 乙.id);
    expect(await 主们([a.id, b.id])).toEqual([乙.id, 乙.id]);
  });
  it("不是企业版：存了关也照转", async () => {
    await 拨("bulk-transfer", false);
    vi.stubEnv("CRM_ENTERPRISE", "");
    const a = await 客户(总管), b = await 客户(总管);
    expect(await 转([a.id, b.id], 乙)).toMatchObject({ ok: true, updated: 2 });
  });
});

describe("每人每月限额", () => {
  const 没限额 = /没有开通每人每月限额/;
  const 分 = async (给: 人) => { const x = await 线索(); return 分配线索({ projectId: x.p, toUserId: 给.id, line: null, kind: "营销" } as never); };
  beforeEach(async () => {
    await setSetting(不设配额key, false);
    await prisma.entLeadQuota.create({ data: { userId: 甲.id, quota: 1, setById: 总管.id } });
    invalidateSettingsCache();
  });
  it("没设 / 打开：分满了拦；关着：不设上限，存的数和选择不动；再打开照旧拦", async () => {
    expect(await 分(甲)).toMatchObject({ ok: true });
    expect(await 分(甲)).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    await 拨("lead-quota", false);
    expect(await 分(甲)).toMatchObject({ ok: true });
    expect((await prisma.entLeadQuota.findUniqueOrThrow({ where: { userId: 甲.id } })).quota).toBe(1);
    expect((await prisma.setting.findUniqueOrThrow({ where: { key: 不设配额key } })).value).toBe("false");
    await 拨("lead-quota", true);
    expect(await 分(甲)).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
  });
  it("关着：自动分配没填配额的人也能接，说明里不提配额", async () => {
    const x = await 线索();
    await 拨("lead-quota", false);
    当(市场);
    const r = await 自动分配线索(x.p, { 项目: true });
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ 配额: null, 不显配额: true });
    expect(r.为什么).toContain("最少");
    expect(r.为什么).not.toMatch(/配额|限额/);
  });
  it("关着：设不了；设置里不给那个选项，分配表和候选人都标成不显示配额；打开着 = 照旧", async () => {
    expect(await 读不设配额()).toBe(false);
    expect((await 本月分配情况())!.find((r) => r.userId === 甲.id)).toMatchObject({ 配额: 1, 能设配额: true });
    expect((await 分配候选人())!.every((r) => !("不显配额" in r))).toBe(true);
    await 拨("lead-quota", false);
    expect(await 设配额(甲.id, 5)).toMatchObject({ ok: false, error: expect.stringMatching(没限额) });
    expect(await 设配额(甲.id, null)).toMatchObject({ ok: false, error: expect.stringMatching(没限额) });
    expect(await 设不设配额(true)).toMatchObject({ ok: false, error: expect.stringMatching(没限额) });
    expect((await prisma.entLeadQuota.findUniqueOrThrow({ where: { userId: 甲.id } })).quota).toBe(1);
    expect(await 读不设配额()).toBeNull();
    expect((await 本月分配情况())!.find((r) => r.userId === 甲.id)).toMatchObject({ 配额: null, 设的配额: null, 能设配额: false, 不显配额: true });
    expect((await 分配候选人())!.every((r) => r.不显配额 === true)).toBe(true);
  });
  it("设置那张卡：打开着有配额列；关着一个「配额」字都没有，已分和参与照常", async () => {
    const 画 = async () => renderToStaticMarkup(createElement(App, null, createElement(LeadAssignCard, { rows: (await 本月分配情况())! }))).replace(/<[^>]*>/g, "|");
    expect(await 画()).toMatch(/本月已分\|+配额\|/); // T-1091 起两列分开：表头「本月已分」后紧跟「配额」
    await 拨("lead-quota", false);
    const 关 = await 画();
    expect(关).not.toMatch(/配额|满额|限额/);
    expect(关).toContain("本月已分");
    expect(关).toContain("参与自动分配");
  });
  it("关着：「我能做什么」不提设配额；打开着照旧", () => {
    expect(我能做什么(["sales_mgr"], "成员", false).some((x) => x.事.includes("配额"))).toBe(true);
    expect(我能做什么(["sales_mgr"], "成员", false, true).some((x) => x.事.includes("配额"))).toBe(false);
  });
});
