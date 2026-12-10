/**
 * E-1158 ② / E-850：已批准二次新建被放行时，卡头不再挂「本次录入已拦截」（四个入口各一条，含老客户无项目 / 老表单）；撞到待分配不放行、卡头照旧拦。
 * 原文：P-挂靠-06 / E-850 r3「批准即放行」：已批准二次新建（30 天内）的号码，撞到老客户后新建照常成功，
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
import { saveCustomer } from "@/app/(app)/customers/actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 查号码, 向导查号码 } from "@/app/(app)/customers/number-actions";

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


const 拦截话 = "本次录入已拦截";
const 造待分配 = (x: Awaited<ReturnType<typeof 现场>>) => prisma.project.update({ where: { id: x.项目.id }, data: { awaitAssignAt: new Date(固定钟.getTime() - 2 * 86400_000) } });

describe("E-1158 ②：已批准放行时卡头不挂「本次录入已拦截」（四个入口各一条）", () => {
  it("入口 1 新建客户表单：新表单带号、老客户无项目 → 保存成功，没有拦截话", async () => {
    const x = await 现场();
    await prisma.project.delete({ where: { id: x.项目.id } });
    await 批(x, "已批准");
    const r = await 作为(x.候选, () => saveCustomer(表单(x, true)));
    expect(r).toMatchObject({ ok: true });
    expect(JSON.stringify(r)).not.toContain(拦截话);
  });
  it("入口 1 新建客户表单：老表单（不带企业号码）、老客户有项目 → 保存成功，没有拦截话", async () => {
    const x = await 现场();
    await 批(x, "已批准");
    const r = await 作为(x.候选, () => saveCustomer(表单(x, false)));
    expect(r).toMatchObject({ ok: true });
    expect(JSON.stringify(r)).not.toContain(拦截话);
  });
  it("入口 2 建档向导：向导查号码（老客户无项目）卡头不含拦截话，仍标二次新建已批准", async () => {
    const x = await 现场();
    await prisma.project.delete({ where: { id: x.项目.id } });
    await 批(x, "已批准");
    const r = await 作为(x.候选, () => 向导查号码("手机号", 号码));
    expect(r).toMatchObject({ ok: true, 状态: "重复", 挂靠: { 二次新建已批准: true } });
    expect(r.ok && r.提示).not.toContain(拦截话);
    expect(r.ok && r.提示).toContain("已批准");
  });
  it("入口 3 新建线索（同一套号码查重面板）+ 首页「+」查重框：卡头不含拦截话；没批准的照旧拦", async () => {
    const x = await 现场();
    const 前 = await 作为(x.候选, () => 查号码("手机号", 号码));
    expect(前.ok && 前.提示).toContain(拦截话);
    await 批(x, "已批准");
    const 后 = await 作为(x.候选, () => 查号码("手机号", 号码));
    expect(后).toMatchObject({ ok: true, 状态: "重复", 挂靠: { 二次新建已批准: true } });
    expect(后.ok && 后.提示).not.toContain(拦截话);
    const 线索 = await 作为(x.候选, () => 同号再次录入(x.候选 as never, 好号(), { 入口: "新建线索" }));
    expect(线索).toMatchObject({ 走: false, 原因: "二次新建已批准" });
  });
  it("入口 4 首页 AI 建档：已批准 → 查重放行（回 null，卡能新建），不写沟通、不通知、不记提醒待办", async () => {
    const x = await 现场();
    await 批(x, "已批准");
    const 号 = 好号();
    const r = await 作为(x.候选, () => AI建档查重详([{ 类型: 号.类型, 值: 号.值, 键: 号.键 }] as never, { id: x.候选.id, name: x.候选.name }, { 入口: "AI建档", 内容: "编的备注" }));
    await 等通知推完();
    expect(r).toBeNull();
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(0);
    expect(await prisma.task.count({ where: { customerId: x.客户.id } })).toBe(0);
  });
  it("入口 4 首页 AI 建档：没批准 / 申请被拒 → 仍拦（回话并带申请挂靠）", async () => {
    const x = await 现场();
    const 号 = 好号();
    const 查 = () => 作为(x.候选, () => AI建档查重详([{ 类型: 号.类型, 值: 号.值, 键: 号.键 }] as never, { id: x.候选.id, name: x.候选.name }, { 入口: "AI建档", 内容: "编的备注" }));
    expect((await 查())?.话).toBeTruthy();
    await 批(x, "已拒绝");
    const r = await 查();
    expect(r?.话).toBeTruthy();
    expect(r?.挂靠?.二次新建已批准).toBeFalsy();
  });
});

describe("E-1158 ② 锁住：撞到待分配 + 已批准 → 不放行，卡头照旧拦", () => {
  it("向导 / 首页查重：不标已批准、卡头仍是拦截话；保存新旧表单都不新建", async () => {
    const x = await 现场();
    await 造待分配(x);
    await 批(x, "已批准");
    const r = await 作为(x.候选, () => 向导查号码("手机号", 号码));
    expect(r.ok && r.挂靠?.二次新建已批准).toBeFalsy();
    expect(r.ok && r.提示).toContain(拦截话);
    for (const 新 of [true, false]) {
      const s = await 作为(x.候选, () => saveCustomer(表单(x, 新)));
      expect(s).toMatchObject({ ok: false });
    }
    expect(await prisma.customer.count()).toBe(1);
  });
  it("首页 AI 建档：待分配 + 已批准 → 仍拦", async () => {
    const x = await 现场();
    await 造待分配(x);
    await 批(x, "已批准");
    const 号 = 好号();
    const r = await 作为(x.候选, () => AI建档查重详([{ 类型: 号.类型, 值: 号.值, 键: 号.键 }] as never, { id: x.候选.id, name: x.候选.name }, { 入口: "AI建档", 内容: "编的备注" }));
    expect(r?.话).toBeTruthy();
  });
});
