/**
 * T-0902：退回公海途中（事务外读完、进事务之前）客户换了负责人、或同事新建了线索，不许只改一半。
 *   - 人工退回：这位整位不动，回一句请刷新；一批里别的照放，变了的单独报数，不占当日额度、不挂审批
 *   - 上级批准后放：没放成按老做法作废这条申请、写原因
 *   - 自动的（重复咨询收回、恢复后停用负责人去向、三态夜扫）：跳过这位，别的照收
 *   - 两人同时退、退回和转让同时到：只成一边，客户和线索总在同一处
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  /** 事务外读完、进事务之前插进来的那一下（只跑一次） */
  中间: null as null | (() => Promise<void>),
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/contract-owner", async (原) => {
  const 真 = await 原<typeof import("@/lib/contract-owner")>();
  return { ...真, 钉住老签约: async () => { await 真.钉住老签约(); const 插 = mocks.中间; mocks.中间 = null; if (插) await 插(); } };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 恢复后停用负责人去向 } from "@/lib/enterprise/restore-inactive-owner";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 每日上限设置键, 客户不在名下说明 } from "@/lib/enterprise/release-cap";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 批准放回, 退回原因选项, 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 补内贸线 } from "./helpers/seed-line";
import { saveBusiness, getBusiness } from "@/lib/business";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 乙: 人, 丙: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string, 位: { phase: string; node: string; result?: string } = { phase: "线索", node: "线索验证" }) =>
  (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, ...位 } })).id;
const 原因 = async () => (await 退回原因选项())[0];
const 开 = async (v = true) => { await setSetting(规则.退回前判断.key, v); invalidateSettingsCache(); };

beforeEach(async () => {
  mocks.中间 = null;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr");
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 态 = async (c: string) => ({
  池: !!(await raw.customerPool.findUnique({ where: { customerId: c } })),
  主: (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId,
  项: (await raw.project.findMany({ where: { customerId: c }, orderBy: { name: "asc" } })).map((p) => ({ 主: p.ownerId, 池: !!p.pooledAt })),
});
const 转给丙 = (c: string) => async () => {
  await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 丙.id } });
  await raw.project.updateMany({ where: { customerId: c }, data: { ownerId: 丙.id } });
};
const 归丙没动 = () => ({ 池: false, 主: 丙.id, 项: [{ 主: 丙.id, 池: false }] });
const 退 = async (u: 人, ids: string[], 判?: string) => 以(u, async () => 放进公海(ids, await 原因(), 判));
const 通知数 = async () => { await 等通知推完(); return raw.entNotice.count(); };

describe("人工退回途中变了", () => {
  beforeEach(async () => { await 补内贸线(); 忘掉企业版范围(); });
  for (const 开着 of [true, false]) it(`客户转给了别人：拒，客户和线索都不动（退回前判断 ${开着 ? "开" : "关"}）`, async () => {
    await 开(开着);
    const c = await 客户(乙.id, "转走的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    const r = await 退(乙, [c], 开着 ? "需培育" : undefined);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("请刷新") });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.count({ where: { targetId: c } })).toBe(0);
    expect(await raw.customerOwnerLog.count({ where: { customerId: c } })).toBe(0);
    expect(await 通知数()).toBe(0);
  });

  it("上级代退时转走：上级对新负责人也有权，照样拒", async () => {
    const c = await 客户(乙.id, "代退的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    expect((await 退(上级, [c])).ok).toBe(false);
    expect(await 态(c)).toEqual(归丙没动());
  });

  const 变法: [string, string, (c: string) => Promise<unknown>][] = [
    ["同事新建线索", "同事在推", (c) => 项目(丙.id, c, "同事的")],
    ["有了订单", "订单阶段", (c) => 项目(乙.id, c, "订单的", { phase: "订单", node: "备货生产" })],
    ["发起了交接", "转让交接", (c) => raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 乙.id, customerIds: JSON.stringify([c]) } })],
    ["线索进了验证", "验证", async (c) => { const p = await raw.project.findFirstOrThrow({ where: { customerId: c } }); await raw.entLeadVerify.create({ data: { projectId: p.id, pending: "市场复核" } }); }],
  ];
  for (const [名, 词, 做] of 变法) it(`${名}：拒并说清，整位不动`, async () => {
    const c = await 客户(乙.id, "变了的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { await 做(c); };
    expect(await 退(乙, [c])).toMatchObject({ ok: false, error: expect.stringContaining(词) });
    const s = await 态(c);
    expect(s.池).toBe(false);
    expect(s.主).toBe(乙.id);
    expect(s.项.every((p) => !p.池)).toBe(true);
  });

  it("一批里只有一位转走：别的照放，变了的单独报数、不占额度", async () => {
    const a = await 客户(乙.id, "照放的"), c = await 客户(乙.id, "转走的");
    await 项目(乙.id, a, "线索甲");
    await 项目(乙.id, c, "线索乙");
    mocks.中间 = 转给丙(c);
    expect(await 退(乙, [a, c])).toMatchObject({ ok: true, updated: 1, 刚变了: 1, 放了: [a] });
    expect(await 态(a)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.count({ where: { targetId: c } })).toBe(0);
  });

  it("两人同时退同一位：只成一次，另一位得到一句话，不抛错", async () => {
    const c = await 客户(乙.id, "同时退");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await 退(上级, [c])).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 退(乙, [c])).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    expect(await 态(c)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await raw.customerOwnerLog.count({ where: { customerId: c, kind: "pool-release" } })).toBe(1);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: c } })).poolReturns).toBe(1);
  });

  it("退回途中真的点了转让：转让算数，退回被拒", async () => {
    const c = await 客户(乙.id, "真转让");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true }); };
    expect((await 退(上级, [c])).ok).toBe(false);
    expect(await 态(c)).toEqual(归丙没动());
  });

  it("反过来：转让途中客户被放进了公海，转让整批拒", async () => {
    const c = await 客户(乙.id, "先进公海");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await 退(上级, [c])).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 以(上级, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    const s = await 态(c);
    expect(s).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(s.主).not.toBe(丙.id);
  });

  it("退回和转让两个请求同时到：不管谁先，客户和线索在同一处", async () => {
    for (let i = 0; i < 5; i++) {
      const c = await 客户(乙.id, `同时${i}`);
      await 项目(乙.id, c, "线索");
      const 因 = await 原因();
      await 以(上级, () => Promise.allSettled([放进公海([c], 因), assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" })]));
      const s = await 态(c);
      if (s.池) expect(s).toMatchObject({ 项: [{ 池: true }] });
      else expect(s).toEqual(归丙没动());
      if (s.池) expect([乙.id, 丙.id]).not.toContain(s.主);
    }
  });

  it("没人插进来：照旧整位进公海，回执不多一格", async () => {
    const c = await 客户(乙.id, "正常");
    const p = await 项目(乙.id, c, "线索");
    expect(await 退(乙, [c])).toEqual({ ok: true, updated: 1, unchanged: 0, 没权限: 0, 放了: [c], 公海项目: [p] });
  });
});

describe("批准后放回途中变了", () => {
  const 挂 = async (c: string) => {
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    await 退(乙, [await 客户(乙.id, "垫额度")]);
    expect(await 退(乙, [c])).toMatchObject({ ok: true, 待审批: 1 });
    return (await raw.entReleaseCap.findFirstOrThrow({ where: { targetId: c, status: "待审批" } })).id;
  };
  it("客户转走了：不放，申请作废，说法同点批准前就转走", async () => {
    const c = await 客户(乙.id, "审批客户");
    await 项目(乙.id, c, "线索");
    const id = await 挂(c);
    mocks.中间 = 转给丙(c);
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 0, 没成: [{ id, 原因: 客户不在名下说明 }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已作废", note: 客户不在名下说明 });
  });
  it("同事新建了线索：不放，申请作废写原因", async () => {
    const c = await 客户(乙.id, "审批客户");
    await 项目(乙.id, c, "线索");
    const id = await 挂(c);
    mocks.中间 = async () => { await 项目(丙.id, c, "同事的"); };
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 0 });
    expect(await 态(c)).toMatchObject({ 池: false, 主: 乙.id, 项: [{ 池: false }, { 池: false }] });
    expect(await raw.entReleaseCap.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已作废", note: expect.stringContaining("同事在推") });
  });
});

describe("自动进公海途中变了：跳过这位", () => {
  it("重复咨询收回：客户刚转走，不收、不记日志", async () => {
    const c = await 客户(乙.id, "沉睡的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    expect(await 重复咨询收回公海(重复咨询转令牌, c, "测试收回")).toMatchObject({ ok: false, 拦: true });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.auditLog.count({ where: { action: "pool" } })).toBe(0);
  });

  it("恢复后停用负责人去向：刚转走的不动也不通知；同事刚建线索的留着并写原因", async () => {
    await raw.user.update({ where: { id: 乙.id }, data: { active: false } });
    const c = await 客户(乙.id, "恢复的"), d = await 客户(乙.id, "恢复的二");
    await 项目(乙.id, c, "线索");
    await 项目(乙.id, d, "线索");
    mocks.中间 = 转给丙(c);
    expect(await 恢复后停用负责人去向(c, 总管.id)).toBeNull();
    expect(await 态(c)).toEqual(归丙没动());
    mocks.中间 = async () => { await 项目(丙.id, d, "同事的"); };
    expect(await 恢复后停用负责人去向(d, 总管.id)).toMatchObject({ 进了公海: false, 没进原因: [expect.stringContaining("同事在推")] });
    expect((await 态(d)).池).toBe(false);
  });

  it("三态夜扫自动进公海：收之前刚转走的跳过，别的照收，不留半截", async () => {
    await 补内贸线();
    const 天 = 86400_000, 现在 = new Date("2010-06-01T00:10:00+08:00"), 起 = beijingDay(new Date(现在.getTime() - 210 * 天));
    vi.useFakeTimers({ toFake: ["Date"], now: 现在 }); // 固定时钟：转让留痕也记在这一天
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const a = await 客户(乙.id, "照收的"), c = await 客户(乙.id, "转走的");
    await 项目(乙.id, a, "线索甲");
    await 项目(乙.id, c, "线索乙");
    const 早 = new Date(现在.getTime() - 230 * 天);
    await raw.customer.updateMany({ data: { createdAt: 早 } });
    await raw.project.updateMany({ data: { createdAt: 早 } });
    await 三态夜扫(new Date(现在.getTime() - 20 * 天));
    await raw.entCustomerClock.updateMany({ data: { noticeCount: 3, lastNoticeDay: beijingDay(new Date(现在.getTime() - 10 * 天)) } });
    mocks.中间 = async () => { expect(await 以(上级, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true, updated: 1 }); };
    await 三态夜扫(现在);
    expect(mocks.中间).toBeNull();
    expect(await 态(a)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.customerOwnerLog.count({ where: { customerId: c, kind: "pool-release" } })).toBe(0);
  });
});
