/**
 * T-1629 癸：归属名单动作，谁能看、看不见的客户不给名字。数据全是编造的，时刻用固定时钟。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const 开关 = vi.hoisted(() => ({ 看不到客户: false, 看不到金额: false }));
vi.mock("@/lib/biz-core/visible-customers", async (原) => {
  const 真 = await 原<typeof import("@/lib/biz-core/visible-customers")>();
  return { ...真, 看得到的客户: async (ids: string[]) => (开关.看不到客户 ? new Set<string>() : 真.看得到的客户(ids)) };
});
vi.mock("@/lib/project/amount-mask", async (原) => ({
  ...(await 原<typeof import("@/lib/project/amount-mask")>()),
  金额遮角色: () => (开关.看不到金额 ? { 市场管理: false, 渠道运营: true } : null),
  项目金额遮: () => 开关.看不到金额,
}));
const mocks = vi.hoisted(() => ({ user: { id: "", name: "人", email: "a@x", role: "MEMBER", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { exportChannelCredits, listChannelCredits } from "@/packs/channels/ui/credit-actions";

const 起 = new Date(1_700_020_000_000).getTime();
const 天 = (n: number) => new Date(起 + n * 86_400_000);
type 人 = { id: string; name: string; role: string };
let 市管: 人, 运营: 人, 销售: 人, 老板: 人;

async function 建人(email: string, name: string, role: string, bizRole: string): Promise<人> {
  const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole } });
  return { id, name, role };
}
const 看 = async (me: 人) => {
  Object.assign(mocks.user, me);
  忘掉企业版范围();
  return listChannelCredits();
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.看不到客户 = 开关.看不到金额 = false;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  老板 = await 建人("boss", "老板", "ADMIN", "director");
  市管 = await 建人("m1", "市场管理甲", "MEMBER", "marketing_mgr");
  运营 = await 建人("c1", "渠道运营甲", "MEMBER", "channel_ops");
  销售 = await 建人("s1", "销售甲", "SALES", "sales");
  const ch = await prisma.channel.create({ data: { name: "编造渠道", channelOwnerId: 运营.id, createdById: 销售.id } });
  await prisma.entChannelTenure.create({ data: { channelId: ch.id, userId: 运营.id, startAt: 天(-200), byUserId: 老板.id } });
  const k = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id, channelId: ch.id, channelOwnerId: 运营.id, createdAt: 天(0) } });
  const p = await prisma.project.create({ data: { name: "编造项目", customerId: k.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", contractAmount: 1000, createdAt: 天(1) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 销售.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "", at: 天(5) } });
});
afterEach(() => vi.unstubAllEnvs());

describe("归属名单导出", () => {
  const 导 = async (me: 人, 键们: string[]) => { Object.assign(mocks.user, me); 忘掉企业版范围(); return exportChannelCredits(键们); };
  const 日志数 = () => prisma.auditLog.count({ where: { action: "export", entity: "EntChannelCredit" } });
  it("只给点名的行、和名单同样遮，记一行导出日志；名单外的键不给", async () => {
    const 单 = await 看(市管);
    if (!单.ok) throw new Error(单.error);
    const r = await 导(市管, [单.行[0].键, "没有这行"]);
    expect(r).toEqual({ ok: true, 行: [单.行[0]], 没了: 1 });
    expect(await 日志数()).toBe(1);
  });
  it("取名单后又多出一单更新的成交：旧记号导出的还是原来那几行", async () => {
    const 单 = await 看(市管);
    if (!单.ok) throw new Error(单.error);
    const 渠 = await prisma.channel.findFirstOrThrow({ where: { name: "编造渠道" } });
    const k2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000001", salesOwnerId: 销售.id, channelId: 渠.id, channelOwnerId: 运营.id, createdAt: 天(2) } });
    const p2 = await prisma.project.create({ data: { name: "编造项目二", customerId: k2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", contractAmount: 2000, createdAt: 天(3) } });
    await prisma.projectNodeLog.create({ data: { projectId: p2.id, userId: 销售.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "", at: 天(9) } });
    const 新 = await 看(市管);
    expect(新.ok && 新.行.length).toBeGreaterThan(单.行.length);
    expect(await 导(市管, 单.行.map((r) => r.键))).toEqual({ ok: true, 行: 单.行, 没了: 0 });
    expect(new Set(单.行.map((r) => r.键)).size).toBe(单.行.length);
    expect(单.行.every((r) => !/^\d{1,3}$/.test(r.键))).toBe(true);
  });
  it("销售被拒；一行都对不上时不记日志", async () => {
    expect((await 导(销售, ["x"])).ok).toBe(false);
    expect((await 导(市管, ["没有这行"])).ok).toBe(false);
    expect(await 日志数()).toBe(0);
  });
});

describe("归属名单动作", () => {
  it("销售直接调被拒", async () => {
    expect((await 看(销售)).ok).toBe(false);
  });

  it("市场管理、渠道运营、老板看到同一批行；看得见客户的给名字和项目名，看不见的三样都空", async () => {
    const 份: Extract<Awaited<ReturnType<typeof 看>>, { ok: true }>["行"][] = [];
    for (const me of [老板, 市管, 运营]) {
      const r = await 看(me);
      expect(r.ok).toBe(true);
      if (r.ok) 份.push(r.行);
    }
    expect(份.map((行) => 行.map((x) => x.种类).sort())).toEqual(Array(3).fill(份[0].map((x) => x.种类).sort()));
    const 提 = (i: number) => 份[i].find((x) => x.种类 === "渠道提成")!;
    expect([提(0).客户名, 提(0).项目名, 提(0).给名]).toEqual([expect.stringContaining("编造客户一"), "编造项目", "渠道运营甲"]);
    for (const 行 of 份.flat()) {
      if (行.customerId === null) expect([行.客户名, 行.项目名]).toEqual([null, null]);
      else expect(行.客户名).toContain("编造客户一");
    }
  });

  it("看不见的客户：不给 id、客户名、项目名、金额，归谁和哪天照给", async () => {
    开关.看不到客户 = true;
    const r = await 看(运营);
    expect(r.ok && r.行.length > 0).toBe(true);
    if (r.ok) for (const x of r.行) expect([x.customerId, x.客户名, x.项目名, x.金额]).toEqual([null, null, null, null]);
    if (r.ok) expect(r.行.find((x) => x.种类 === "渠道提成")!.给名).toBe("渠道运营甲");
  });

  it("看不到金额的人：金额空，其余照出", async () => {
    开关.看不到金额 = true;
    const r = await 看(运营);
    const 提 = r.ok ? r.行.find((x) => x.种类 === "渠道提成") : undefined;
    expect([提?.金额, 提?.项目名]).toEqual([null, "编造项目"]);
  });
});
