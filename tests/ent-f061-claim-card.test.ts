/**
 * F-061 r2（Even 12-03）：号码查重撞公海按触发人的业务角色分两种卡
 *   - 销售、销售管理：出「是否领取该线索」卡（查号码 销售可领 = 客户 id、AI 建档 公海销售），点领取 = 公海页 领取，归自己
 *   - 市场成员、市场管理、总管理：出「按系统规则自动分配」卡（市场可领 / AI 建档 公海），点了走 查重领取 自动分配
 *   - 没业务角色 / 只看某人：不出卡
 *   - 领完再确认（同号再次录入）：查重领取新建的线索项目创建人 = 我，不再发邀请、不加误报待办
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 自动分配不参与key, 本月已分 } from "@/lib/biz-core/lead-assign";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 我刚领取新建 } from "@/lib/enterprise/same-number-collab";
import { 查重领取, 查重领取框数据, type 查重领取新项目 } from "@/actions/dedupe-claim-actions"; import { 领取 } from "@/app/(app)/customers/pool-actions"; import { type 查重领取沟通 } from "@/lib/enterprise/dedupe-claim-talk";
import { 查号码 } from "@/actions/number-actions";
import { 不是市场成员查重领取话, 没撞上公海话, 查重领取口径, 落对接人, 查重领取作废 } from "@/lib/enterprise/dedupe-claim";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 分配谁能用key } from "@/lib/biz-core/assign-use";
import { 原负责人不能领回提示 } from "@/lib/project-core/pool-rules";
import { 盘点超时链, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 超时提醒到期 } from "@/lib/biz-core/overdue-clock";
/** pool-actions.ts 里的那句（"use server" 文件不导出常量） */
const 无效不能领提示 = "标了无效的客户不能领取，要系统管理员先恢复";
import { 不能领公海话 } from "@/lib/biz-core/permissions";

type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人;
/** 老渠道 = 客户首次的来源（领了也不改）；新渠道 = 这次选的 */
let 老渠道: string, 新渠道: string;
let 进池 = 0;
async function 造人(key: string, name: string, bizRole: string, line?: string): Promise<人> {
  // 建号时间 = 进池先后：甲早于乙，没有回避时本月已分一样多就轮到甲
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x", createdAt: new Date(Date.UTC(2026, 0, 1 + ++进池)) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; };

let 序 = 0;
const 号of = (n: number) => `1390000${String(n).padStart(4, "0")}`;
/**
 * 客户公海里的客户：负责人还是 原（部署前进公海的老数据，原负责人 = 他）；创建人另记。
 * 来源是老渠道（渠道 + 归属渠道）；主联系人王经理（采购）手机就是查的号，另有一位李工。
 * 客户电话存空串、号码只挂在主联系人上（E-260 起企业版客户 Customer.phone 都是空串）
 */
async function 公海客户(原: string, 创建人?: string): Promise<{ id: string; 号: string; 王: string; 李: string }> {
  序 += 1;
  const 号 = 号of(序);
  const c = await prisma.customer.create({ data: { name: `公海客户${序}`, phone: "", salesOwnerId: 原, channelId: 老渠道, attributionChannelId: 老渠道 } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 原, reason: "手动" } });
  if (创建人) await prisma.customerCreator.create({ data: { customerId: c.id, userId: 创建人 } });
  const 李 = await prisma.contact.create({ data: { name: "李工", position: "技术", customerId: c.id, createdAt: new Date("2026-01-02T00:00:00Z") } });
  const 王 = await prisma.contact.create({ data: { name: "王经理", position: "采购", phone: 号, isPrimary: true, customerId: c.id, createdAt: new Date("2026-01-03T00:00:00Z") } });
  return { id: c.id, 号, 王: 王.id, 李: 李.id };
}
/** 新建线索项目那条路交的：这次选新渠道、对接人照带出来的王经理 */
const 新 = (c: { 王: string }, 补: Partial<查重领取新项目> = {}): 查重领取新项目 => ({ 渠道: 新渠道, 对接人: { 原id: c.王 }, ...补 });
const 联系人快照 = (customerId: string) => prisma.contact.findMany({ where: { customerId }, orderBy: { id: "asc" }, select: { id: true, name: true, position: true, phone: true, isPrimary: true } });
/** 线索公海里的项目：负责人清空、留痕里记着放回的人 */
async function 公海项目(customerId: string, 放的人: string, pooledAt: Date): Promise<string> {
  序 += 1;
  const p = await prisma.project.create({ data: { name: `公海项目${序}`, customerId, ownerId: "", creatorId: 放的人, pooledAt } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人, kind: "pool-release", fromOwnerId: 放的人, toPhase: "线索", toNode: "潜客培育", at: pooledAt } });
  return p.id;
}
const 沟通 = (补: Partial<查重领取沟通> = {}): 查重领取沟通 => ({ type: "PHONE", content: "客户来电咨询报价", occurredAt: "2026-11-19 10:00", ...补 });
/** 一行不写：客户还在公海、负责人没变、没有沟通、没有分配记录 */
async function 没动(customerId: string, 原: string) {
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: customerId }, include: { pool: true } });
  expect(c.pool).not.toBeNull();
  expect(c.salesOwnerId).toBe(原);
  expect(await prisma.followUp.count({ where: { customerId } })).toBe(0);
  expect(await prisma.entLeadAssign.count()).toBe(0);
  expect(await prisma.project.count({ where: { customerId, pooledAt: null } })).toBe(0);
  expect(await prisma.contact.count({ where: { customerId } })).toBe(2);
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("boss", "总管某", "director");
  市场 = await 造人("mkt", "渠运某", "channel_ops");
  甲 = await 造人("jia", "销售甲某", "sales", "内贸");
  乙 = await 造人("yi", "销售乙某", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止" });
  // 超时转生效时刻（11-20）：留痕用真实时钟，按早就生效了算
  await setSetting(超时转生效key, "2020-01-01T00:00:00.000Z");
  invalidateSettingsCache();
  老渠道 = (await prisma.channel.create({ data: { name: "展会|首次", channelOwnerId: 总管.id } })).id;
  新渠道 = (await prisma.channel.create({ data: { name: "小红书|笔记", channelOwnerId: 总管.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); 查重领取口径.新建线索项目 = true; });
afterAll(async () => { await prisma.$disconnect(); });


describe("F-061 r2：撞公海按角色分卡", () => {
  it("销售、销售管理：查号码给 销售可领（客户 id），不给 市场可领；领取归自己", async () => {
    const 销管 = await 造人("sm", "销管某", "sales_mgr", "内贸");
    for (const 谁 of [甲, 销管]) {
      const c = await 公海客户(总管.id);
      当(谁);
      const r = await 查号码("手机号", c.号);
      expect(r).toMatchObject({ ok: true, 状态: "公海待捞", 销售可领: c.id });
      expect(r).not.toHaveProperty("市场可领");
      const 领 = await 领取([c.id]);
      expect(领.ok).toBe(true);
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(谁.id);
    }
  });

  it("市场成员、市场管理、总管理：查号码给 市场可领，不给 销售可领；点了走自动分配（不落在自己名下）", async () => {
    const 市管 = await 造人("mm", "市管某", "marketing_mgr");
    const 管 = await 造人("dir2", "总管二", "director");
    for (const 谁 of [市场, 市管, 管]) {
      const c = await 公海客户(甲.id);
      当(谁);
      const r = await 查号码("手机号", c.号);
      expect(r).toMatchObject({ ok: true, 状态: "公海待捞", 市场可领: true });
      expect(r).not.toHaveProperty("销售可领");
      const 领 = await 查重领取("手机号", c.号, 沟通(), c.id, 新(c));
      expect(领.ok).toBe(true);
      const 现 = await prisma.customer.findUniqueOrThrow({ where: { id: c.id }, include: { pool: true } });
      expect(现.pool).toBeNull();
      expect(现.salesOwnerId).not.toBe(谁.id);
    }
  });

  it("没业务角色：不出卡（查号码两个键都没有）、查重领取拒绝", async () => {
    const c = await 公海客户(总管.id);
    const 无 = await 造人("none", "无角色某", "");
    当(无);
    const r = await 查号码("手机号", c.号);
    expect(r).not.toHaveProperty("销售可领");
    expect(r).not.toHaveProperty("市场可领");
    expect((await 查重领取("手机号", c.号, 沟通(), c.id, 新(c))).ok).toBe(false);
    await 没动(c.id, 总管.id);
  });

  it("AI 建档查重：销售撞公海带 公海销售（客户 id），市场成员带 公海；没角色两个都不带", async () => {
    const c = await 公海客户(总管.id);
    当(甲);
    const 销 = await AI建档查重详([{ 类型: "手机号", 值: c.号, 键: c.号 } as never], { id: 甲.id, name: 甲.name });
    expect(销?.公海销售).toMatchObject({ 客户id: c.id });
    expect(销?.公海).toBeUndefined();
    当(市场);
    const 市 = await AI建档查重详([{ 类型: "手机号", 值: c.号, 键: c.号 } as never], { id: 市场.id, name: 市场.name });
    expect(市?.公海).toBeDefined();
    expect(市?.公海销售).toBeUndefined();
    const 无 = await 造人("none2", "无角色二", "");
    当(无);
    const 空 = await AI建档查重详([{ 类型: "手机号", 值: c.号, 键: c.号 } as never], { id: 无.id, name: 无.name });
    expect(空?.公海).toBeUndefined();
    expect(空?.公海销售).toBeUndefined();
  });

  it("销售既是原负责人又是创建人、客户是自己退回公海的：不给销售可领，给原负责人是我和「是你退回公海的」", async () => {
    const 占位 = await prisma.user.create({ data: { email: 无负责人占位邮箱, name: "无负责人", role: "SALES", password: "x", active: false } });
    const c = await 公海客户(占位.id, 甲.id);
    await prisma.customerPool.update({ where: { customerId: c.id }, data: { userId: 甲.id } }); // 本人退的：放进公海那一行记的是他
    await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 甲.id, fromOwnerId: 甲.id, toOwnerId: 占位.id, kind: "pool-release" } });
    await prisma.customer.update({ where: { id: c.id }, data: { poolPrevOwnerId: 甲.id } }); // 回避只认列（E-417 包 2），直塞留痕要补列
    当(甲);
    const 查 = await 以谁的身份(甲.id, () => 查号码("手机号", c.号));
    expect(查).toMatchObject({ ok: true, 状态: "公海待捞", 原负责人是我: true });
    expect(查).not.toHaveProperty("销售可领");
    const 详 = await 以谁的身份(甲.id, () => AI建档查重详([{ 类型: "手机号", 值: c.号, 键: c.号 } as never], { id: 甲.id, name: 甲.name }));
    expect(详?.公海销售).toBeUndefined();
    expect(详?.话).toContain("是你退回公海的");
    expect(await 以谁的身份(甲.id, () => 领取([c.id]))).toEqual({ ok: false, error: 原负责人不能领回提示 });
    await 没动(c.id, 占位.id);
  });

  it("销售直接调查重领取：拒绝，客户不动", async () => {
    const c = await 公海客户(总管.id);
    当(甲);
    expect(await 查重领取("手机号", c.号, 沟通(), c.id, 新(c))).toEqual({ ok: false, error: 不是市场成员查重领取话 });
    await 没动(c.id, 总管.id);
  });

  it("市场成员直接调领取：拒绝，客户不动", async () => {
    const c = await 公海客户(总管.id);
    当(市场);
    expect(await 领取([c.id])).toEqual({ ok: false, error: 不能领公海话 });
    await 没动(c.id, 总管.id);
  });

  it("领完再确认：查重领取新建的线索项目 = 我刚领取新建，同号再次录入走不了、不给原负责人加误报待办", async () => {
    const c = await 公海客户(总管.id);
    当(市场);
    const 领 = await 查重领取("手机号", c.号, 沟通(), c.id, 新(c));
    expect(领.ok).toBe(true);
    expect(await 我刚领取新建(市场.id, c.id)).toBe(true);
    expect(await 我刚领取新建(甲.id, c.id)).toBe(false);
    const 前 = await prisma.task.count();
    const 再 = await AI建档查重详([{ 类型: "手机号", 值: c.号, 键: c.号 } as never], { id: 市场.id, name: 市场.name }, { 入口: "AI建档", 来源: "展会", 内容: "再点一次" } as never);
    expect(再).not.toBeNull();
    expect(await prisma.task.count()).toBe(前);
    expect(await prisma.projectMember.count({ where: { userId: 市场.id } })).toBe(0);
  });
});
