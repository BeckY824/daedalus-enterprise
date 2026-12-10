/**
 * P-挂靠-06 / E-850 r3「批准即放行」：已批准二次新建（30 天内）的号码，撞到老客户后新建照常成功，
 * 不写同号沟通、不通知负责人；与老客户有没有项目无关；新表单（带企业号码）和老表单（不带）两个入口一致。未批准 / 过期仍走同号再次录入。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 入口走v1key } from "@/lib/enterprise/repeat-inquiry-v1";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { AI建档查重 } from "@/lib/enterprise/ai-lead-dedupe";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 撞上客户 } from "@/lib/enterprise/dupe-ledger";

/** 固定注入时钟：全文件的「今天」「批准时刻」都从这个钟推，不依赖真实今天 */
const 固定钟 = new Date(2_000_000_000_000);
const 号码 = "13800138000";
const 好号 = () => {
  const r = 验号码("手机号", 号码);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
const 今天 = beijingDay(固定钟);
const 那天 = (n: number) => new Date(`${加天(今天, -n)}T00:00:00+08:00`);
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -起算前) }, 三态: { ...默认三态规则, 开: true } });

async function 人(id: string, name: string, bizRole: string, managerId?: string, line: string | null = "内贸") {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}
async function 现场(建于: number = 400) {
  const 总 = await 人("dir1", "总管", "director", undefined, null);
  const 销管 = await 人("smgr1", "销管", "sales_mgr", 总.id);
  const 负责人 = await 人("owner1", "小甲", "sales", 销管.id);
  const 候选 = await 人("cand1", "小乙", "sales", 销管.id);
  const 市场 = await 人("mkt1", "小丙", "channel_ops", undefined, null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 渠道.id, createdAt: 那天(建于), contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 那天(建于) } } } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(建于), updatedAt: 那天(建于) } });
  return { 总, 销管, 负责人, 候选, 市场, 渠道, 客户, 项目 };
}
function 作为<R>(u: { id: string; name: string; role: string; email: string }, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}

const 表单 = (x: Awaited<ReturnType<typeof 现场>>, 新: boolean) => ({
  name: "又建一次", phone: 新 ? "" : 号码, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: x.候选.id, channelId: x.渠道.id, referrerCustomerId: null, 企业资料: { bizLine: "内贸" },
  ...(新 ? { 企业号码: { 类型: "手机号", 值: 号码 } } : {}),
}) as never;
const 批 = (x: Awaited<ReturnType<typeof 现场>>, status: string, 前天数 = 0) =>
  prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: x.候选.id, payload: "{}", prevAt: new Date(固定钟.getTime() - 86400_000), approverId: x.销管.id, status, decidedAt: new Date(固定钟.getTime() - 前天数 * 86400_000) } });
const 通知数 = () => prisma.entNotice.count();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(固定钟);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  mocks.user = null;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("已批准二次新建：撞老客户照常新建", () => {
  for (const 新 of [true, false]) {
    for (const 有项目 of [false, true]) {
      it(`${新 ? "新表单（带企业号码）" : "老表单（不带企业号码）"} · 老客户${有项目 ? "有" : "无"}项目 + 已批准 → 新建成功、不写沟通不通知`, async () => {
        const x = await 现场();
        if (!有项目) await prisma.project.delete({ where: { id: x.项目.id } });
        await 批(x, "已批准");
        const 前通知 = await 通知数();
        const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
        await 等通知推完();
        expect(r).toMatchObject({ ok: true });
        expect(await prisma.customer.count()).toBe(2);
        expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(0);
        expect(await 通知数()).toBe(前通知);
      });
    }
    it(`${新 ? "新表单" : "老表单"} · 老客户无项目 + 未批准（待审批）→ 仍走同号再次录入，不新建`, async () => {
      const x = await 现场();
      await prisma.project.delete({ where: { id: x.项目.id } });
      await 批(x, "待审批");
      const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      expect(r).toMatchObject({ ok: false });
      expect(await prisma.customer.count()).toBe(1);
    });
    it(`${新 ? "新表单" : "老表单"} · 老客户无项目 + 批准已过期（40 天前）→ 仍走同号再次录入，写沟通并通知`, async () => {
      const x = await 现场();
      await prisma.project.delete({ where: { id: x.项目.id } });
      await 批(x, "已批准", 40);
      const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      expect(r).toMatchObject({ ok: false });
      expect(await prisma.customer.count()).toBe(1);
      if (!新) {
        expect(r).toMatchObject({ 同号协同: true });
        expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
        expect(await 通知数()).toBeGreaterThan(0);
      }
    });
  }
});

describe("已批准二次新建：不该放行的几种（固定时钟，新旧表单一致）", () => {
  const 钟前 = (天: number) => new Date(固定钟.getTime() - 天 * 86400_000);
  const 造 = (userId: string, approverId: string, status: string, 前天数: number) =>
    prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId, payload: "{}", prevAt: 钟前(前天数 + 1), approverId, status, decidedAt: 钟前(前天数) } });

  for (const 新 of [true, false]) {
    const 名 = 新 ? "新表单" : "老表单";
    it(`${名} · 别人的已批准申请 → 不放行`, async () => {
      const x = await 现场();
      await 造(x.负责人.id, x.销管.id, "已批准", 1);
      const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      expect(r).toMatchObject({ ok: false });
      expect(await prisma.customer.count()).toBe(1);
    });
    it(`${名} · 已驳回 → 不放行`, async () => {
      const x = await 现场();
      await 造(x.候选.id, x.销管.id, "已驳回", 1);
      const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      expect(r).toMatchObject({ ok: false });
      expect(await prisma.customer.count()).toBe(1);
    });
    it(`${名} · 老客户是待分配 + 已批准 → 结果与没批准时一样（批准不改变待分配的处理）`, async () => {
      const x = await 现场();
      await prisma.project.update({ where: { id: x.项目.id }, data: { awaitAssignAt: 钟前(2) } });
      const 无批 = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      const 前数 = await prisma.customer.count();
      await prisma.customer.deleteMany({ where: { id: { not: x.客户.id } } });
      await 造(x.候选.id, x.销管.id, "已批准", 1);
      const r = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      await 等通知推完();
      expect(r.ok).toBe(无批.ok);
      expect(await prisma.customer.count()).toBe(前数);
    });
    it(`${名} · 录入人就是老客户负责人 + 已批准 → 不放行`, async () => {
      const x = await 现场();
      await 造(x.负责人.id, x.销管.id, "已批准", 1);
      const r = await 作为(x.负责人, () => saveCustomer({ ...(表单(x, 新) as object), salesOwnerId: x.负责人.id } as never));
      await 等通知推完();
      expect(r).toMatchObject({ ok: false });
      expect(await prisma.customer.count()).toBe(1);
    });
  }
  it("新建线索入口（同号再次录入）· 已批准放行 / 别人的批准不放行，与手工建档一致", async () => {
    const x = await 现场();
    await 造(x.负责人.id, x.销管.id, "已批准", 1);
    const 他人 = await 作为(x.候选, () => 同号再次录入(x.候选 as never, 好号(), { 入口: "新建线索" }));
    expect(他人.走).toBe(true);
    await 造(x.候选.id, x.销管.id, "已批准", 1);
    const 本人 = await 作为(x.候选, () => 同号再次录入(x.候选 as never, 好号(), { 入口: "新建线索" }));
    expect(本人.走).toBe(false);
  });
});

/**
 * 同一组情形 × 所有入口：结果必须一致（共用判断 已批准二次新建可放行）。
 * 放行 = 新表单 / 老表单 / 手机同一 action 保存成功；新建线索、向导走 同号再次录入 回「二次新建已批准」；向导预检 撞的都点过否 为真；
 * 首页 AI 建档不写进现有项目的沟通；撞号卡显示「二次新建已批准」。AI 建档不列公海（公海本来就不写沟通，看不出差别，由其余入口锁）
 */
describe("已批准二次新建：每个入口对同一情形结果一致（表驱动）", () => {
  type X = Awaited<ReturnType<typeof 现场>>;
  const 情形: { 名: string; 设: (x: X) => Promise<unknown>; 放行: boolean; 免AI?: boolean }[] = [
    { 名: "有真人在跟的项目", 设: async () => {}, 放行: true },
    { 名: "无项目", 设: (x) => prisma.project.delete({ where: { id: x.项目.id } }), 放行: true },
    { 名: "公海", 设: (x) => prisma.customerPool.create({ data: { customerId: x.客户.id } }), 放行: false, 免AI: true },
    { 名: "同组（我是项目组员）", 设: (x) => prisma.projectMember.create({ data: { projectId: x.项目.id, userId: x.候选.id, inviteStatus: "JOINED" } }), 放行: false },
    { 名: "待分配（只有待分配线索占着）", 设: (x) => prisma.project.update({ where: { id: x.项目.id }, data: { awaitAssignAt: new Date(固定钟.getTime() - 2 * 86400_000) } }), 放行: false },
    {
      名: "待分配线索 + 另有真人在跟的项目",
      设: (x) => prisma.project.create({ data: { name: "编的待分配线索", customerId: x.客户.id, ownerId: x.负责人.id, creatorId: x.负责人.id, channelId: x.渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", awaitAssignAt: new Date(固定钟.getTime() - 2 * 86400_000) } }),
      放行: true,
    },
  ];
  const 入口: { 名: string; 跑: (x: X) => Promise<boolean>; 跳过?: (f: { 免AI?: boolean }) => boolean }[] = [
    { 名: "新表单（带企业号码）", 跑: async (x) => (await 作为(x.候选, () => saveCustomer(表单(x, true)))).ok },
    { 名: "老表单（不带企业号码，手机同一 action）", 跑: async (x) => (await 作为(x.候选, () => saveCustomer(表单(x, false)))).ok },
    { 名: "新建线索 / 向导（同号再次录入）", 跑: async (x) => { const r = await 作为(x.候选, () => 同号再次录入(x.候选 as never, 好号(), { 入口: "新建线索" })); return !r.走 && r.原因 === "二次新建已批准"; } },
    { 名: "向导预检（撞的都点过否）", 跑: (x) => 作为(x.候选, () => 撞的都点过否(prisma, x.候选.id, [x.客户.id], 号码)) },
    {
      名: "首页 AI 建档",
      跳过: (f) => !!f.免AI,
      跑: async (x) => {
        const 号 = 好号();
        await 作为(x.候选, () => AI建档查重([{ 类型: 号.类型, 值: 号.值, 键: 号.键 }] as never, { id: x.候选.id, name: x.候选.name }, { 入口: "AI建档", 内容: "编的备注" }));
        await 等通知推完();
        return (await prisma.followUp.count({ where: { customerId: x.客户.id } })) === 0;
      },
    },
    { 名: "撞号卡（二次新建已批准标记）", 跑: async (x) => !!(await 作为(x.候选, () => 撞上客户(x.候选.id, null, "手机号", 号码, x.客户.id)))?.二次新建已批准 },
  ];
  for (const f of 情形) {
    for (const e of 入口) {
      if (e.跳过?.(f)) continue;
      it(`${f.名} + 已批准 · ${e.名} → ${f.放行 ? "放行" : "不放行"}`, async () => {
        const x = await 现场();
        await f.设(x);
        await 批(x, "已批准", 1);
        expect(await e.跑(x)).toBe(f.放行);
      });
    }
  }
});
