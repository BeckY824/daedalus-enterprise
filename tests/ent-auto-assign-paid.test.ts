/**
 * T-0577 甲：「自动分配」归付费开关管（能力键 auto-assign：没设 = 开，存 false 才关；有授权文件但没含 = 关）。
 *   - 关着：每个写入口服务端都拒、什么都没动；指定分配照常；可选的分配方式里没有它
 *   - 关之前排好的定时自动分配：到点不分，通知排的人和能分配的人写明原因，线索留在待分配；指定的定时照常
 *   - 重复咨询沉睡支：客户照收回公海、留在公海等分配；超时自动转是标准版，照转
 *   - 写入那一刻以库里的开关为准（进程缓存还是旧的也拦得住）
 * 数据全是编的；到点用传进去的「现在」。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取, type 授权状态 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 我能用的分配方式 } from "@/lib/enterprise/dict";
import { 我的轮到 } from "@/lib/enterprise/assign-eta";
import { 读组织 } from "@/lib/enterprise/org";
import { 页面可自动分配, 批量可自动分配 } from "@/lib/enterprise/cust-auto-assign";
import { 要按方向指定 } from "@/lib/enterprise/assign-direction-pick";
import { 定时分配扫一遍, 系统操作人 } from "@/lib/enterprise/scheduled-assign";
import { 超时转令牌, 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { 北京日 } from "./helpers/beijing-date";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 查重领取, 查重领取框数据 } from "@/app/(app)/customers/pool-actions";
import { 改定时分配, 取消定时分配, 定时分配现在分 } from "@/app/(app)/leads/schedule-actions";
import {
  分配线索, 自动分配线索, 批量自动分配, 向导自动分配, 客户自动分配, 批量客户自动分配, 批量客户自动分配预看, 超时转出, 重复咨询转出,
} from "@/app/(app)/leads/assign-actions";

const 没开通 = /没有开通自动分配/;
const 键 = "auto-assign", 库键 = "enterprise.cap.auto-assign";
type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 渠道: string;
let 序 = 0;
async function 造人(key: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x", createdAt: new Date(Date.now() - (1000 - ++序) * 86_400_000) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 拨 = async (开: boolean | undefined) => { await 写能力开关(键, 开); invalidateSettingsCache(); };
/** 别的进程关掉：只改库，本进程的能力缓存还以为开着 */
const 别处关掉 = async () => { await 写能力开关(键, true); await prisma.setting.update({ where: { key: 库键 }, data: { value: "false" } }); };
/** 市场名下、暂不分配的一条线索（客户一起） */
async function 线索(谁: 人 = 市场) {
  序++;
  const c = await prisma.customer.create({ data: { name: `编的客户${序}`, phone: "", salesOwnerId: 谁.id, bizLine: "内贸", channelId: 渠道 } });
  const p = await prisma.project.create({ data: { name: `编的线索${序}`, customerId: c.id, ownerId: 谁.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", assignMode: "暂不分配", channelId: 渠道 } });
  return { c: c.id, p: p.id };
}
const 主 = async (x: { c: string; p: string }) => [
  (await prisma.project.findUniqueOrThrow({ where: { id: x.p } })).ownerId, (await prisma.customer.findUniqueOrThrow({ where: { id: x.c } })).salesOwnerId,
];
const 卡 = (补: Record<string, unknown>) => {
  序++;
  return { id: `k${序}`, kind: "add_lead", customerId: "", customerName: "", reason: "测试", name: `编的公司${序}`, contact: "周经理", phone: `1380000${String(序).padStart(4, "0")}`, source: "展会", status: "待跟进", remark: "", 业务线: "内贸", 节点: "潜客培育", ...补 } as never;
};
const 两小时后 = () => {
  const 墙 = 时刻转北京墙钟(new Date(Date.now() + 2 * 3_600_000))!;
  return { 墙, at: new Date(`${墙.replace(" ", "T")}:00+08:00`) };
};
const 记录数 = () => prisma.entLeadAssign.count();
let 还原授权 = () => {};
const 授权 = (启用功能: string[]): 授权状态 => ({ 状态: "有效", 授权: { 客户: "编的", 启用功能 } } as unknown as 授权状态);

// 固定时钟：工作日北京 10:00，只替换 Date，定时器照走
const 现在 = new Date(1_700_013_600_000);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 现在 }); });
afterEach(() => { vi.useRealTimers(); });

beforeEach(async () => {
  await resetDb();
  清能力缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director");
  市场 = await 造人("shi", "marketing_mgr");
  甲 = await 造人("jia", "sales", "内贸");
  乙 = await 造人("yi", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止" });
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 总管.id } })).id;
  invalidateSettingsCache();
  当(市场);
});
afterEach(() => { 还原授权(); 还原授权 = () => {}; vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 人点的写入口：回 null = 分出去了，字符串 = 拒的原因 */
const 话 = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error ?? "");
const 入口们: [string, (x: { c: string; p: string }) => Promise<string | null>][] = [
  ["新线索行末", async (x) => 话(await 自动分配线索(x.p, { 项目: true }))],
  ["新线索批量", async (x) => { const r = await 批量自动分配([x.p], { 项目: true }); return r.ok ? 话(r.结果[0]) : r.error; }],
  ["建档向导", async (x) => 话(await 向导自动分配(x.p))],
  ["客户转让框", async (x) => 话(await 客户自动分配(x.c))],
  ["客户批量转让", async (x) => { const r = await 批量客户自动分配([x.c]); return r.ok ? 话(r.结果[0]) : r.error; }],
];

describe("人点的写入口", () => {
  for (const [名, 点] of 入口们) {
    it(`${名}：没设 / 存 true 照分；存 false 服务端拒、一行没动`, async () => {
      for (const 值 of [undefined, true]) {
        await 拨(值);
        const x = await 线索();
        expect(await 点(x)).toBeNull();
        expect([甲.id, 乙.id]).toContain((await 主(x))[0]);
      }
      await 拨(false);
      const x = await 线索(), 前 = await 记录数();
      expect(await 点(x)).toMatch(没开通);
      expect(await 主(x)).toEqual([市场.id, 市场.id]);
      expect((await prisma.project.findUniqueOrThrow({ where: { id: x.p } })).awaitAssignAt).toBeNull();
      expect(await 记录数()).toBe(前);
    });
    it(`${名}：点的时候缓存还是开着、库里刚被关掉：以写入那一刻为准，不分`, async () => {
      const x = await 线索();
      await 别处关掉();
      expect(await 点(x)).toMatch(没开通);
      expect(await 主(x)).toEqual([市场.id, 市场.id]);
      expect(await 记录数()).toBe(0);
    });
  }

  it("首页 AI 新线索卡：关着选自动分配（含定时）整笔不建；指定分配照常。开着照分", async () => {
    await 拨(false);
    expect(await applyProposal(卡({ 分配方式: 1 }))).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect(await applyProposal(卡({ 分配方式: 1, 定时分配: 两小时后().墙 }))).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect(await prisma.project.count()).toBe(0);
    expect(await applyProposal(卡({ 分配方式: 0, ownerId: 乙.id }))).toMatchObject({ ok: true });
    expect((await prisma.project.findFirstOrThrow()).ownerId).toBe(乙.id);
    await 拨(true);
    expect(await applyProposal(卡({ 分配方式: 1 }))).toMatchObject({ ok: true });
    expect(await prisma.entLeadAssign.count({ where: { way: "自动分配" } })).toBe(1);
  });

  it("页面不摆：可选的分配方式、转让框、「快轮到我」都没有自动分配；开着都有", async () => {
    const x = await 线索();
    const 看 = { id: x.c, salesOwnerId: 市场.id, bizLine: "内贸", pool: null };
    const 现 = async () => [(await 我能用的分配方式(mocks.user)).some((m) => m.i === 1), await 页面可自动分配(mocks.user, 看), (await 我的轮到(await 读组织(), 甲.id)) !== null];
    expect(await 现()).toEqual([true, true, true]);
    await 拨(false);
    expect(await 现()).toEqual([false, false, false]);
    expect((await 我能用的分配方式(mocks.user)).map((m) => m.i)).toContain(0);
  });
});

describe("关着时指定分配照常，限制也照旧", () => {
  it("线索指定、客户转让指定能分；暂停的人照样不能指定；批量框照旧按方向列人", async () => {
    await 拨(false);
    const 一 = await 线索(), 二 = await 线索(), 三 = await 线索();
    expect(await 分配线索({ projectId: 一.p, toUserId: 甲.id } as never)).toMatchObject({ ok: true });
    expect((await 主(一))[0]).toBe(甲.id);
    expect(await assignSalesOwner([二.c], 甲.id)).toMatchObject({ ok: true });
    expect((await 主(二))[1]).toBe(甲.id);
    const 看 = { id: 三.c, salesOwnerId: 市场.id, bizLine: "内贸", pool: null };
    expect(await 要按方向指定(mocks.user, await 读组织(), 看)).toBe(三.p);
    expect(await 批量可自动分配(mocks.user)).toBe(true); // 框照样先预看（要拿按方向列的人），预看里一位都不能自动分
    expect(await 批量客户自动分配预看([三.c])).toMatchObject({ ok: true, 可: [], 定向: { 默认线: "内贸" } });
    await setSetting(自动分配不参与key, { [总管.id]: "禁止", [乙.id]: "暂停" });
    invalidateSettingsCache();
    expect(await assignSalesOwner([三.c], 乙.id)).toMatchObject({ ok: false, error: expect.stringContaining("暂停") });
    expect((await 主(三))[1]).toBe(市场.id);
  });
});

describe("定时自动分配", () => {
  const 排 = async (补: Record<string, unknown>) => {
    const { 墙, at } = 两小时后();
    expect(await applyProposal(卡({ ...补, 定时分配: 墙 }))).toMatchObject({ ok: true });
    return { at, p: (await prisma.project.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).id };
  };
  it("排好以后关掉：到点不分、留在待分配，排的人和能分配的人都收到、写明没开通；再扫不重复", async () => {
    const { at, p } = await 排({ 分配方式: 1 });
    await 拨(false);
    expect(await 定时分配扫一遍(at)).toMatchObject({ 执行: 0, 没分出去: 1 });
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: p } });
    expect([后.ownerId, 后.scheduledAssignAt, 后.pooledAt]).toEqual([市场.id, null, null]);
    expect(后.awaitAssignAt).not.toBeNull();
    const 收 = async (u: 人) => (await prisma.entNotice.findMany({ where: { userId: u.id } })).filter((n) => 没开通.test(n.body ?? ""));
    expect(await 收(市场)).not.toHaveLength(0);
    expect(await 收(总管)).toHaveLength(1);
    const 条 = await prisma.entNotice.count();
    expect(await 定时分配扫一遍(new Date(at.getTime() + 60_000))).toMatchObject({ 执行: 0, 没分出去: 0 });
    expect(await prisma.entNotice.count()).toBe(条);
    expect(await 记录数()).toBe(0);
  });
  it("关着：改时间、改成现在分配被拒且定时还在，取消照常；指定的定时到点照分", async () => {
    const 自 = await 排({ 分配方式: 1 });
    await 拨(false);
    expect(await 改定时分配(自.p, { 时间: 两小时后().墙 })).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect(await 定时分配现在分(自.p)).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 自.p } })).scheduledAssignAt).toEqual(自.at);
    expect(await 取消定时分配(自.p)).toMatchObject({ ok: true });
    const 指 = await 排({ 分配方式: 0, ownerId: 乙.id });
    expect(await 定时分配扫一遍(指.at)).toMatchObject({ 执行: 1, 没分出去: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 指.p } })).ownerId).toBe(乙.id);
  });
  it("开着到点照分", async () => {
    const { at, p } = await 排({ 分配方式: 1 });
    expect(await 定时分配扫一遍(at)).toMatchObject({ 执行: 1 });
    expect([甲.id, 乙.id]).toContain((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId);
  });
});

describe("公海查重领取", () => {
  async function 公海客户() {
    序++;
    const 号 = `1390000${String(序).padStart(4, "0")}`;
    const c = await prisma.customer.create({ data: { name: `公海客户${序}`, phone: "", salesOwnerId: 甲.id, channelId: 渠道, bizLine: "内贸" } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 甲.id, reason: "手动" } });
    await 回填放回人列(prisma);
    const 联 = await prisma.contact.create({ data: { name: "王经理", phone: 号, isPrimary: true, customerId: c.id } });
    return { id: c.id, 领: () => 查重领取("手机号", 号, { type: "PHONE", content: "客户来电咨询报价", occurredAt: 时刻转北京墙钟(new Date(Date.now() - 3_600_000))! }, null, { 渠道, 对接人: { 原id: 联.id } }), 框: () => 查重领取框数据("手机号", 号) };
  }
  it("关着：框改成选人（T-0811），不选人提交照拒；缓存旧、库里刚关掉也整笔回滚；开着照领", async () => {
    const x = await 公海客户();
    const 在公海 = () => prisma.customerPool.count({ where: { customerId: x.id } });
    await 拨(false);
    expect(await x.框()).toMatchObject({ ok: true, 指定: { 选项: [{ value: 乙.id }] } });
    expect(await x.领()).toMatchObject({ ok: false, error: expect.stringMatching(/没有开通自动分配.*请选一位销售/) });
    await 别处关掉();
    expect(await x.领()).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect([await 在公海(), await 记录数(), await prisma.project.count(), await prisma.followUp.count()]).toEqual([1, 0, 0, 0]);
    await 拨(true);
    expect(await x.框()).not.toHaveProperty("指定");
    expect(await x.领()).toMatchObject({ ok: true, 接手人: 乙.name });
    expect(await 在公海()).toBe(0);
  });
});

describe("后台：重复咨询、超时转", () => {
  const 日前 = (n: number) => 北京日(new Date(Date.now() - n * 86_400_000));
  async function 沉睡客户() {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 日前(95) }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const x = await 线索(甲);
    const 早 = new Date(Date.now() - 400 * 86_400_000);
    await prisma.customer.update({ where: { id: x.c }, data: { createdAt: 早 } });
    await prisma.project.update({ where: { id: x.p }, data: { createdAt: 早 } });
    return x;
  }
  it("沉睡支：关着照收回公海、留在公海等分配，不分给人；开着照分", async () => {
    const x = await 沉睡客户();
    await 拨(false);
    const r = await 走重复咨询分支(市场, x.c, "测试");
    expect(r).toMatchObject({ 走了: "沉睡支", 已推: true, 提示: expect.stringContaining("留在公海等分配") });
    expect(r.提示).toMatch(没开通);
    expect(await prisma.customerPool.count({ where: { customerId: x.c } })).toBe(1);
    expect(await 记录数()).toBe(0);
    await 拨(true);
    const y = await 沉睡客户();
    expect(await 走重复咨询分支(市场, y.c, "测试")).toMatchObject({ 走了: "沉睡支", 提示: expect.stringContaining("自动分给") });
    expect(await 主(y)).toEqual([乙.id, 乙.id]);
  });
  it("同号再次录入换人那条关着不换；超时自动转是标准版，关着照转；豁免借它转出的不算标准版，不转", async () => {
    await 拨(false);
    const x = await 线索(甲), y = await 线索(甲);
    expect(await 重复咨询转出(重复咨询转令牌, 系统操作人, x.p, 甲.id, "测试")).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect(await 超时转出(超时转令牌, 系统操作人, x.p, 甲.id, [甲.id], "测试", new Date(), false)).toMatchObject({ ok: false, error: expect.stringMatching(没开通) });
    expect((await 主(x))[0]).toBe(甲.id);
    expect(await 超时转出(超时转令牌, 系统操作人, y.p, 甲.id, [甲.id], "测试")).toMatchObject({ ok: true, 接手人Id: 乙.id });
  });
});

describe("授权", () => {
  it("有授权没含 = 关；含了 = 开；含了但存 false = 关", async () => {
    const 点 = async () => 话(await 自动分配线索((await 线索()).p, { 项目: true }));
    还原授权 = 注入授权读取(() => 授权(["lead"]));
    expect(await 点()).toMatch(没开通);
    还原授权();
    还原授权 = 注入授权读取(() => 授权(["lead", 键]));
    expect(await 点()).toBeNull();
    await 拨(false);
    expect(await 点()).toMatch(没开通);
  });
});
