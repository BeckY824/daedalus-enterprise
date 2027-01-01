/**
 * T-1629：协助奖由市场管理确认。数据全是编造的，时刻用固定时钟。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ 看不到: false, user: { id: "", name: "人", email: "a@x", role: "MEMBER", title: "", avatar: null as string | null, 视图由: undefined as { id: string; name: string } | undefined } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

vi.mock("@/lib/biz-core/visible-customers", async (原) => {
  const 真 = await 原<typeof import("@/lib/biz-core/visible-customers")>();
  return { ...真, 看得到的客户: async (...a: Parameters<typeof 真.看得到的客户>) => (mocks.看不到 ? new Set<string>() : 真.看得到的客户(...a)) };
});

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 取归属名单 } from "@/packs/channels/lib/credit-load";
import { 读归属显示名单 } from "@/packs/channels/lib/credit-list";
import { 该给多少 } from "@/packs/channels/lib/credit-pay";
import { decideChannelAssist } from "@/packs/channels/ui/credit-actions";

const 起 = new Date(1_700_020_000_000).getTime();
const 天 = (n: number) => new Date(起 + n * 86_400_000);
const 设置 = { 提成比例: 10, 贡献奖: 100, 协助奖: 50, 小额奖: 20 };
type 人 = { id: string; name: string; role: string };
let 市管: 人, 运营: 人, 销售: 人, 老板: 人;
let 项目Id = "", 来访Id = "";

async function 建人(email: string, name: string, role: string, bizRole: string): Promise<人> {
  const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return { id, name, role };
}
const 定 = (me: 人, ok: boolean, note?: string, p = 项目Id, v = 来访Id) => {
  Object.assign(mocks.user, me);
  忘掉企业版范围();
  return decideChannelAssist(p, v, ok, note);
};
const 协助行 = async () => (await 取归属名单({ 看的人: 市管 })).find((r) => r.种类 === "协助奖")!;
const 记录 = () => prisma.auditLog.findMany({ where: { action: "channel-assist-decide" } });
const 行数 = () => prisma.entChannelCreditOk.count();

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"], now: 天(30) });
  mocks.user.视图由 = undefined;
  mocks.看不到 = false;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  老板 = await 建人("boss", "老板", "ADMIN", "director");
  市管 = await 建人("m1", "市场管理甲", "MEMBER", "marketing_mgr");
  运营 = await 建人("c1", "渠道运营甲", "MEMBER", "channel_ops");
  销售 = await 建人("s1", "销售甲", "SALES", "sales");
  const 另一运营 = await 建人("c2", "渠道运营乙", "MEMBER", "channel_ops");
  const 渠道 = async (name: string, owner: 人) => {
    const c = await prisma.channel.create({ data: { name, channelOwnerId: owner.id, createdById: 销售.id } });
    await prisma.entChannelTenure.create({ data: { channelId: c.id, userId: owner.id, startAt: 天(-200), byUserId: 老板.id } });
    return c;
  };
  const a = await 渠道("编造渠道甲", 运营), b = await 渠道("编造渠道乙", 另一运营);
  const k = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id, channelId: a.id, channelOwnerId: 运营.id, createdAt: 天(0) } });
  来访Id = (await prisma.entChannelVisit.create({ data: { customerId: k.id, channelId: b.id, channelOwnerId: 另一运营.id, at: 天(10), byUserId: 销售.id, entry: "测试", state: "活跃" } })).id;
  const p = await prisma.project.create({ data: { name: "编造项目", customerId: k.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", contractAmount: 1000, createdAt: 天(1) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 销售.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "", at: 天(20) } });
  项目Id = p.id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("协助奖确认", () => {
  it("点算：确认为真、不再要确认、该给照算", async () => {
    expect(await 协助行()).toMatchObject({ 要市场管理确认: true, 确认: null });
    expect(await 定(市管, true)).toEqual({ ok: true });
    const r = await 协助行();
    expect(r).toMatchObject({ 要市场管理确认: false, 确认: { ok: true, note: null, byUserId: 市管.id, at: 天(30).getTime() } });
    expect(该给多少(r, 设置)).toEqual([{ 币种: "CNY", 数: 50 }]);
  });

  it("系统管理员也能定", async () => {
    expect(await 定(老板, true)).toEqual({ ok: true });
  });

  it("点不算没写原因：拒绝、不落行；超过 200 字也拒绝", async () => {
    for (const note of [undefined, "   "]) expect(await 定(市管, false, note)).toEqual({ ok: false, error: "判不算要写一下原因" });
    expect(await 定(市管, false, "长".repeat(201))).toEqual({ ok: false, error: "原因最多 200 字" });
    expect(await 行数()).toBe(0);
  });

  it("点不算写了原因：行留着、该给为空、原因里的号码打码后再存", async () => {
    expect(await 定(市管, false, "是同一个人打的 13800000002")).toEqual({ ok: true });
    const r = await 协助行();
    expect(r).toMatchObject({ 要市场管理确认: false, 确认: { ok: false } });
    expect(r.确认!.note).toContain("是同一个人打的");
    expect(r.确认!.note).not.toContain("13800000002");
    expect(该给多少(r, 设置)).toBeNull();
  });

  it("定过又改主意：存新的，两条操作记录", async () => {
    await 定(市管, false, "先不算");
    await 定(市管, true);
    expect((await 协助行()).确认).toMatchObject({ ok: true, note: null });
    expect(await 行数()).toBe(1);
    expect(await 记录()).toHaveLength(2);
  });

  it("名单上没有的项目和来访：拒绝、不落行", async () => {
    for (const [p, v] of [["没有的项目", 来访Id], [项目Id, "没有的来访"]]) expect((await 定(市管, true, undefined, p, v)).ok).toBe(false);
    expect(await 行数()).toBe(0);
  });

  it("市场管理看不到这位客户时直接调：拒绝、不落行", async () => {
    // 看得到谁由限定层定，这里只换掉那一格结果，验动作认不认它
    mocks.看不到 = true;
    const 看 = (await 读归属显示名单(市管)).find((r) => r.种类 === "协助奖")!;
    expect(看.customerId).toBeNull();
    expect((await 定(市管, true)).ok).toBe(false);
    expect(await 行数()).toBe(0);
  });
  it("不是协助奖的行（老客户从公海再来，只出提成、贡献奖）：拒绝", async () => {
    await prisma.entChannelVisit.update({ where: { id: 来访Id }, data: { state: "公海" } });
    const 行 = await 取归属名单({ 看的人: 市管 });
    expect(行.filter((r) => r.因来访Id === 来访Id).length).toBeGreaterThan(0);
    expect(行.some((r) => r.种类 === "协助奖")).toBe(false);
    expect(行.every((r) => !("确认" in r))).toBe(true);
    expect((await 定(市管, true)).ok).toBe(false);
    expect(await 行数()).toBe(0);
  });

  it("渠道运营、销售调：拒绝、不落行", async () => {
    for (const me of [运营, 销售]) expect((await 定(me, true)).ok).toBe(false);
    expect(await 行数()).toBe(0);
  });

  it("两人同时定同一条：只有一行，两条记录", async () => {
    Object.assign(mocks.user, 市管);
    忘掉企业版范围();
    const 果 = await Promise.all([decideChannelAssist(项目Id, 来访Id, true), decideChannelAssist(项目Id, 来访Id, false, "后来的")]);
    expect(果).toEqual([{ ok: true }, { ok: true }]);
    expect(await 行数()).toBe(1);
    expect(await 记录()).toHaveLength(2);
  });

  it("切换视图看别人：拒绝、不落行", async () => {
    mocks.user.视图由 = { id: 老板.id, name: 老板.name };
    expect(await 定(市管, true)).toEqual({ ok: false, error: "视图模式下不能确认协助奖" });
    expect(await 行数()).toBe(0);
  });
});
