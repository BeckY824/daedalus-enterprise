/**
 * E-850 重复咨询 v1 · 沉睡支（收回公海 + 自动分配）、确认卡「是 / 否」、确认重复咨询 的权限。数据全是编造的。
 */
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 走重复咨询分支, 规整材料 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 沉睡支算名额key, 沉睡收回原因 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询收回后分配 } from "@/app/(app)/leads/assign-actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 读重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 选待办, 审二次新建申请 } from "@/app/(app)/projects/attach/repeat-actions";
import { 活跃支重复咨询, 提二次新建审批 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";

const 今天 = beijingDay(new Date());
const 前 = (n: number) => 加天(今天, -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);
/** 开三态；起算日在几天前（今天 = 第 n 天：默认 90 天沉睡） */
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(起算前) }, 三态: { ...默认三态规则, 开: true } });

type 人 = { id: string; name: string; email: string; role: string };
async function 造人(id: string, name: string, bizRole: string, line: string | null = "内贸"): Promise<人> {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}

/** 一位客户（400 天前建）+ 一条线索项目，都在 负责人 名下；候选两位销售、一位市场（录入人）、一位销售管理、一位总管理 */
async function 现场(opt: { 项目阶段?: string; 另有项目?: boolean } = {}) {
  const 负责人 = await 造人("owner1", "小甲", "sales");
  const 候选 = await 造人("cand1", "小乙", "sales");
  const 市场 = await 造人("mkt1", "小丙", "channel_ops", null);
  const 销管 = await 造人("smgr1", "小戊", "sales_mgr");
  const 总管 = await 造人("dir1", "小己", "director", null);
  const 渠道 = await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场.id } });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id, channelId: 渠道.id, createdAt: 那天(400), contacts: { create: { name: "", phone: 号码, isPrimary: true, createdAt: 那天(400) } } } });
  const 项目 = await prisma.project.create({
    data: { name: "编的项目甲", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: opt.项目阶段 ?? "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(400), updatedAt: 那天(400) },
  });
  if (opt.另有项目) {
    await prisma.project.create({ data: { name: "编的项目乙", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, channelId: 渠道.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(401), updatedAt: 那天(401) } });
  }
  return { 负责人, 候选, 市场, 销管, 总管, 渠道, 客户, 项目 };
}
const 项目of = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 客户of = (id: string) => prisma.customer.findUniqueOrThrow({ where: { id } });
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId } });
const 沉睡着 = async () => { await 开三态(95); invalidateSettingsCache(); };
const 活跃着 = async () => { await 开三态(25); invalidateSettingsCache(); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 号码 = "13800138000";
const 走 = async (我: 人, 客户Id: string) => {
  忘掉企业版范围();
  const r = await 以谁的身份(我.id, () => 走重复咨询分支({ id: 我.id, name: 我.name }, 客户Id, "测试"));
  忘掉企业版范围();
  await 等通知推完();
  return r;
};
const 造撞号 = (我: 人, 客户Id: string, ownerId: string) => prisma.entDupeHit.create({ data: { userId: 我.id, keyType: "手机号", keyValue: 号码, customerId: 客户Id, ownerId } });

describe("沉睡支", () => {
  it("收回公海时收起的录音，录的人马上收到「1 天后删」（T-0889）", async () => {
    const x = await 现场();
    await 沉睡着();
    await prisma.entCoachRecording.create({ data: { projectId: x.项目.id, authorId: x.总管.id, status: "待提交", sourceKind: "网页录" } });
    await 走(x.市场, x.客户.id);
    expect((await 通知们(x.总管.id)).filter((n) => n.kind === "录音").map((n) => n.title)).toEqual(["项目「编的项目甲」收回了公海，你的 1 条没发出的录音 1 天后删"]);
  });

  it("沉睡：当场收回公海（原因固定）+ 自动分给别人；原负责人回避、触发人排除；通知原负责人和触发人；默认计名额（E-855）", async () => {
    const x = await 现场();
    await 沉睡着();
    const r = await 走(x.市场, x.客户.id);
    expect(r.走了).toBe("沉睡支");
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.候选.id);
    // 收回公海留了一行（原因固定），分出去后客户不在公海
    expect(await prisma.auditLog.count({ where: { summary: { contains: 沉睡收回原因 } } })).toBeGreaterThan(0);
    const 分配 = await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: x.项目.id } });
    expect(分配).toMatchObject({ toUserId: x.候选.id, counted: true });
    expect(分配.toUserId).not.toBe(x.负责人.id);
    expect(分配.toUserId).not.toBe(x.市场.id);
    expect((await 通知们(x.负责人.id)).some((n) => n.title.includes("收回公海"))).toBe(true);
    expect((await 通知们(x.市场.id)).some((n) => n.title.includes("收回公海"))).toBe(true);
  });
  it("名额开关 true → 分配计名额", async () => {
    const x = await 现场();
    await 沉睡着();
    await setSetting(沉睡支算名额key, true);
    invalidateSettingsCache();
    const r = await 走(x.市场, x.客户.id);
    expect(r.走了).toBe("沉睡支");
    expect(await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: x.项目.id } })).toMatchObject({ counted: true });
  });
  it("名额开关显式 false → 不计", async () => {
    const x = await 现场();
    await 沉睡着();
    await setSetting(沉睡支算名额key, false);
    invalidateSettingsCache();
    await 走(x.市场, x.客户.id);
    expect(await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: x.项目.id } })).toMatchObject({ counted: false });
  });
  it("活跃：不收回、不分配、不动归属，走活跃支（负责人一条待办）", async () => {
    const x = await 现场();
    await 活跃着();
    const r = await 走(x.市场, x.客户.id);
    expect(r.走了).toBe("活跃支");
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await prisma.entRepeatTodo.count({ where: { projectId: x.项目.id, status: "待选" } })).toBe(1);
    expect(await prisma.entLeadAssign.count({ where: { projectId: x.项目.id } })).toBe(0);
  });
  it("名下有订单阶段项目：收回被拦，退回走活跃支，归属不动", async () => {
    const x = await 现场({ 项目阶段: "订单" });
    await 沉睡着();
    const r = await 走(x.市场, x.客户.id);
    expect(r.走了).toBe("活跃支");
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });
  it("触发人就是项目负责人：不收回，走活跃支分支的「没人可推」也不动归属", async () => {
    const x = await 现场();
    await 沉睡着();
    const r = await 走(x.负责人, x.客户.id);
    expect(r.走了).toBe("活跃支");
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });
  it("令牌函数不带令牌谁调都回不对外", async () => {
    const x = await 现场();
    const a = await 重复咨询收回公海("不是令牌", x.客户.id, "手动");
    expect(a.ok).toBe(false);
    const b = await 重复咨询收回后分配("不是令牌", 系统操作人, x.项目.id, x.负责人.id, "附", false, []);
    expect(b.ok).toBe(false);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });
});

describe("E-850 审查必改", () => {
  it("3b 客户负责人是市场、项目负责人是销售：活跃支把咨询推给项目负责人（销售），不丢", async () => {
    const x = await 现场();
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.市场.id } });
    const 乙 = await 造人("trig1", "小庚", "sales");
    await 活跃着();
    const r = await 走(乙, x.客户.id);
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    expect(await prisma.entRepeatTodo.findFirstOrThrow({ where: { projectId: x.项目.id } })).toMatchObject({ ownerId: x.负责人.id, status: "待选" });
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id, ownerId: x.负责人.id, content: { contains: "来源：重复咨询" } } })).toBe(1);
  });
  it("3b 没有任何在推项目：沟通记到客户上（客户负责人名下），不建待办，已推 = true；录入人就是负责人 = 已推 false（入口不能让录入消失）", async () => {
    const x = await 现场();
    await prisma.project.update({ where: { id: x.项目.id }, data: { result: "失败" } });
    await 活跃着();
    const r = await 走(x.市场, x.客户.id);
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id, ownerId: x.负责人.id, content: { contains: "来源：重复咨询" } } })).toBe(1);
    expect(await prisma.followUpProject.count()).toBe(0);
    const 自己 = await 走(x.负责人, x.客户.id);
    expect(自己.已推).toBe(false);
  });
  it("2 材料：确认卡把渠道、联系人、原文交上来，推给负责人的沟通带全；服务端规整（超长截断、非字符串丢弃）", async () => {
    const x = await 现场();
    await 活跃着();
    mocks.user = x.市场;
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    const r = await 以谁的身份(x.市场.id, () => 确认重复咨询(h.id, true, undefined, { 渠道: " 展会 ", 联系人: "编的联系人", 原文: "想再问下报价".padEnd(3000, "字"), ...({ 多余: 1 } as object) }));
    expect(r.ok).toBe(true);
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id, content: { contains: "来源：重复咨询" } } });
    expect(f.content).toContain("渠道：展会");
    expect(f.content).toContain("联系人：编的联系人");
    expect(f.content).toContain("原文：想再问下报价");
    expect(f.content.length).toBeLessThan(2300);
    expect(规整材料({ 渠道: 5, 联系人: "  ", 原文: null })).toEqual({ 渠道: null, 联系人: null, 原文: null });
  });
  it("5a 沉睡但同事（销售）在推客户下的项目：收回被拦，走活跃支，归属不动", async () => {
    const x = await 现场();
    await 沉睡着();
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.市场.id } });
    const r = await 走(await 造人("trig2", "小辛", "sales"), x.客户.id);
    expect(r.走了).toBe("活跃支");
    expect(await prisma.customerPool.count()).toBe(0);
    expect((await 项目of(x.项目.id)).ownerId).toBe(x.负责人.id);
  });
  it("11 触发人没有优先权也不被排除：候选里只剩触发人（销售）时分给他；原负责人仍被排除", async () => {
    const x = await 现场();
    await 沉睡着();
    await prisma.entMember.deleteMany({ where: { userId: { in: [x.候选.id, x.销管.id] } } });
    const 乙 = await 造人("trig3", "小壬", "sales");
    const r = await 走(乙, x.客户.id);
    expect(r.走了).toBe("沉睡支");
    expect((await 项目of(x.项目.id)).ownerId).toBe(乙.id);
  });
  it("13 系统收回公海不计客户退回次数", async () => {
    const x = await 现场();
    await 沉睡着();
    await 走(x.市场, x.客户.id);
    expect((await 客户of(x.客户.id)).poolReturns).toBe(0);
  });
  it("10 活跃支 90 分钟超时：负责人没有直属上级 → 总管理加为项目成员并通知", async () => {
    const x = await 现场();
    await 活跃着();
    await 走(x.市场, x.客户.id);
    const T = new Date(Date.now() + 91 * 60_000);
    const { 扫重复咨询待办 } = await import("@/lib/enterprise/repeat-inquiry-v1");
    expect((await 扫重复咨询待办(T)).超时).toBe(1);
    expect(await prisma.projectMember.findFirst({ where: { projectId: x.项目.id, userId: x.总管.id } })).toMatchObject({ inviteStatus: "JOINED" });
    expect((await prisma.entRepeatTodo.findFirstOrThrow()).memberUserId).toBe(x.总管.id);
  });
});

describe("确认卡「是 / 否」与确认重复咨询 的权限", () => {
  it("否：没有理由拒收，台账不记；填了理由记「填理由新建」并放行新建", async () => {
    const x = await 现场();
    mocks.user = x.市场;
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    const 空 = await 确认重复咨询(h.id, false, "   ");
    expect(空.ok).toBe(false);
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: h.id } })).repeatChoice).toBeNull();
    const 好 = await 确认重复咨询(h.id, false, "不是同一家公司");
    expect(好).toMatchObject({ ok: true, 可新建: true });
    expect(await prisma.entDupeHit.findUniqueOrThrow({ where: { id: h.id } })).toMatchObject({ repeatChoice: "填理由新建", repeatReason: "不是同一家公司" });
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });
  it("是：记「确认重复咨询」并走分支（沉睡 → 收回并分给别人）", async () => {
    const x = await 现场();
    await 沉睡着();
    mocks.user = x.市场;
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    const r = await 以谁的身份(x.市场.id, () => 确认重复咨询(h.id, true));
    expect(r.ok).toBe(true);
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: h.id } })).repeatChoice).toBe("确认重复咨询");
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
  });
  it("越权：别人的撞号记录点不动；没业务角色、纯教练 / 管理员（只读）都被挡，什么都不改", async () => {
    const x = await 现场();
    await 沉睡着();
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    // 别人（候选）点市场的撞号记录
    mocks.user = x.候选;
    expect((await 以谁的身份(x.候选.id, () => 确认重复咨询(h.id, true))).ok).toBe(false);
    // 没业务角色
    const 无 = await prisma.user.create({ data: { id: "nobiz", email: "nobiz@x.test", name: "无角色", title: "", role: "SALES", password: "x" } });
    mocks.user = { id: 无.id, name: 无.name, email: 无.email, role: "SALES" };
    const 无r = await 以谁的身份(无.id, () => 确认重复咨询(h.id, true));
    expect(无r).toMatchObject({ ok: false });
    // 只读：纯教练、管理员
    for (const [id, 角色] of [["coach1", "coach"], ["adm1", "admin"]] as const) {
      const u = await 造人(id, id, 角色, null);
      const hh = await 造撞号(u, x.客户.id, x.负责人.id);
      mocks.user = u;
      忘掉企业版范围();
      expect((await 以谁的身份(u.id, () => 确认重复咨询(hh.id, true))).ok).toBe(false);
      expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: hh.id } })).repeatChoice).toBeNull();
    }
    expect((await prisma.entDupeHit.findUniqueOrThrow({ where: { id: h.id } })).repeatChoice).toBeNull();
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
  });
});

describe("待办与审批界面的数据和键", () => {
  it("待办只出给负责人；候选不含自己、含触发人且排第一（E-849 拉录入的成员进项目）；选「自己继续跟」/ 邀请后栏里没了；别人选不动、没业务角色选不动", async () => {
    const x = await 现场();
    await 以谁的身份(x.市场.id, () => 活跃支重复咨询({ 我: { id: x.市场.id, name: x.市场.name }, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id }));
    忘掉企业版范围();
    const 栏 = await 读重复咨询栏(x.负责人);
    expect(栏.待办).toHaveLength(1);
    expect(栏.候选.map((u) => u.id)).not.toContain(x.负责人.id);
    expect(栏.候选[0].id).toBe(x.市场.id);
    expect(栏.候选.map((u) => u.id)).toContain(x.候选.id);
    expect((await 读重复咨询栏(x.候选)).待办).toHaveLength(0);
    const id = 栏.待办[0].id;
    // 消息联动：没选成不标；选成了只标这条待办的
    const 键 = [`repeat-todo:${id}`, "repeat-todo:别的单"];
    await 种消息(x.负责人.id, ...键);
    mocks.user = x.候选;
    expect((await 以谁的身份(x.候选.id, () => 选待办(id))).ok).toBe(false);
    expect(await 读了(...键)).toEqual([false, false]);
    mocks.user = x.负责人;
    expect((await 以谁的身份(x.负责人.id, () => 选待办(id, "不存在的人"))).ok).toBe(false);
    expect((await 以谁的身份(x.负责人.id, () => 选待办(id, x.候选.id))).ok).toBe(true);
    expect(await 读了(...键)).toEqual([true, false]);
    expect(await prisma.entRepeatTodo.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "邀请协同", memberUserId: x.候选.id });
    expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: x.项目.id, userId: x.候选.id } } })).toMatchObject({ inviteStatus: "JOINED" });
    忘掉企业版范围();
    expect((await 读重复咨询栏(x.负责人)).待办).toHaveLength(0);
  });
  it("自己继续跟", async () => {
    const x = await 现场();
    const r = await 以谁的身份(x.市场.id, () => 活跃支重复咨询({ 我: { id: x.市场.id, name: x.市场.name }, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id }));
    mocks.user = x.负责人;
    expect((await 以谁的身份(x.负责人.id, () => 选待办(r.触发 ? r.todoId ?? "" : ""))).ok).toBe(true);
    expect((await prisma.entRepeatTodo.findFirstOrThrow({})).status).toBe("自己继续跟");
  });
  it("二次新建审批：只出给审批人；批准 / 拒绝只有审批人能点，教练只读被挡", async () => {
    const x = await 现场();
    const g = await 提二次新建审批({ id: x.市场.id, name: x.市场.name }, 号码, new Date(), {});
    const 审 = g.approverId!;
    const 栏 = await 读重复咨询栏({ id: 审 });
    expect(栏.待审).toHaveLength(1);
    expect((await 读重复咨询栏(x.候选)).待审).toHaveLength(0);
    mocks.user = x.候选;
    expect((await 以谁的身份(x.候选.id, () => 审二次新建申请(g.id, true))).ok).toBe(false);
    const 教练 = await 造人("coach9", "教练", "coach", null);
    mocks.user = 教练;
    expect((await 以谁的身份(教练.id, () => 审二次新建申请(g.id, true))).ok).toBe(false);
    const 审人 = await prisma.user.findUniqueOrThrow({ where: { id: 审 } });
    mocks.user = { id: 审人.id, name: 审人.name, email: 审人.email, role: "SALES" };
    expect((await 以谁的身份(审, () => 审二次新建申请(g.id, false, "编的原因"))).ok).toBe(true);
    expect((await prisma.entRepeatCreateGate.findUniqueOrThrow({ where: { id: g.id } })).status).toBe("已拒绝");
  });
});

describe("入口层（首页 AI / 新建线索 / 建档 server action 共用的 同号再次录入）走 v1 三支", () => {
  const 好号 = () => { const r = 验号码("手机号", 号码); if (!r.ok) throw new Error("号码样例没过格式"); return r; };
  const 录 = async (我: 人, 内容 = "客户又来问了价格") => {
    忘掉企业版范围();
    const r = await 以谁的身份(我.id, () => 同号再次录入(我, 好号(), { 入口: "AI建档", 来源: "展会", 内容 }));
    忘掉企业版范围();
    await 等通知推完();
    return r;
  };
  it("活跃：不新建、不动归属、不发组员邀请；沟通推到负责人名下带来源、原文；负责人一条待办；台账记确认", async () => {
    const x = await 现场();
    await 活跃着();
    await 造撞号(x.市场, x.客户.id, x.负责人.id);
    const r = await 录(x.市场);
    expect(r.走).toBe(true);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    expect(await prisma.entRepeatTodo.count({ where: { projectId: x.项目.id, status: "待选" } })).toBe(1);
    expect(await prisma.projectMember.count({ where: { projectId: x.项目.id, userId: x.市场.id } })).toBe(0);
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.content).toContain("渠道：展会");
    expect(f.content).toContain("原文：客户又来问了价格");
    expect((await prisma.entDupeHit.findFirstOrThrow({ where: { userId: x.市场.id } })).repeatChoice).toBe("确认重复咨询");
  });
  it("沉睡：收回公海并自动分给别人，原负责人回避；录入人不收到组员邀请", async () => {
    const x = await 现场();
    await 沉睡着();
    const r = await 录(x.市场);
    expect(r.走).toBe(true);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.候选.id);
    expect(await prisma.projectMember.count({ where: { projectId: x.项目.id, userId: x.市场.id } })).toBe(0);
  });
  it("之前点过「不是同一客户」填了理由：放行（不走三支）；录入人就是负责人：走旧路径", async () => {
    const x = await 现场();
    await 沉睡着();
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    await prisma.entDupeHit.update({ where: { id: h.id }, data: { repeatChoice: "填理由新建", repeatReason: "不是同一家" } });
    const r = await 录(x.市场);
    expect(r.走).toBe(false);
    expect((await 客户of(x.客户.id)).salesOwnerId).toBe(x.负责人.id);
    const r2 = await 录(x.负责人);
    expect(r2.走 && r2.邀请).toBe("不用");
    expect(await prisma.entRepeatTodo.count()).toBe(0);
  });
  it("入口开关关掉（entry_v1 = false）：回旧路径", async () => {
    const x = await 现场();
    await 活跃着();
    await setSetting("enterprise.repeat_inquiry.entry_v1", false);
    invalidateSettingsCache();
    await 录(x.市场);
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    expect(await prisma.projectMember.count({ where: { projectId: x.项目.id, userId: x.市场.id } })).toBe(1);
  });
});

describe("E-850 复核必改：重复提交幂等、推给无效的人、沉睡支留材料", () => {
  it("A 确认卡点「是」后再点建档 / 首页 AI 同提案执行两次：负责人只有一条沟通、一条通知、一条待办", async () => {
    const x = await 现场();
    await 活跃着();
    mocks.user = x.市场;
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    await 以谁的身份(x.市场.id, () => 确认重复咨询(h.id, true, undefined, { 渠道: "展会", 原文: "又来问" }));
    await 走(x.市场, x.客户.id);
    await 走(x.市场, x.客户.id);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id, ownerId: x.负责人.id, content: { contains: "来源：重复咨询" } } })).toBe(1);
    expect(await prisma.entRepeatTodo.count({ where: { projectId: x.项目.id } })).toBe(1);
    expect((await 通知们(x.负责人.id)).filter((n) => n.kind === "重复咨询")).toHaveLength(1);
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id } });
    expect(f.content).toContain(`录入人：${x.市场.name}`);
  });
  it("B 项目负责人离职：不推给他，回落客户负责人（在职）", async () => {
    const x = await 现场();
    const 乙 = await 造人("trig1", "小庚", "sales");
    await prisma.user.update({ where: { id: x.负责人.id }, data: { active: false } });
    const 另 = await 造人("owner2", "小辛", "sales");
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: 另.id } });
    await 活跃着();
    const r = await 走(乙, x.客户.id);
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id, ownerId: 另.id } })).toBe(1);
    expect(await prisma.followUp.count({ where: { ownerId: x.负责人.id } })).toBe(0);
  });
  it("B 项目负责人是占位账号 / 项目待分配 / 客户负责人也离职：占位 → 已推 false、什么都没写；停用 → 交直属上级", async () => {
    const x = await 现场();
    const 乙 = await 造人("trig1", "小庚", "sales");
    const { 无负责人占位邮箱 } = await import("@/lib/pool");
    await prisma.user.update({ where: { id: x.负责人.id }, data: { email: 无负责人占位邮箱 } });
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.负责人.id } });
    await 活跃着();
    expect(await 走(乙, x.客户.id)).toMatchObject({ 已推: false });
    // 待分配项目：换回真人，但项目在待分配
    await prisma.user.update({ where: { id: x.负责人.id }, data: { email: "owner1@x.test" } });
    await prisma.project.update({ where: { id: x.项目.id }, data: { awaitAssignAt: new Date() } });
    await prisma.user.update({ where: { id: x.负责人.id }, data: { active: false } });
    // 客户负责人停用 = 接不了：交直属上级手动指定，留待补建，不再「回成功却什么都没记」（T-0577）
    expect(await 走(乙, x.客户.id)).toMatchObject({ 走了: "手动指定", 已推: true });
    expect(await prisma.entDupeHit.count({ where: { customerId: x.客户.id, unbuilt: { not: null } } })).toBe(1);
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.entRepeatTodo.count()).toBe(0);
  });
  it("建议 1 沉睡支：材料记成一条沟通写到分出去的项目上（归接手人），带录入人", async () => {
    const x = await 现场();
    await 沉睡着();
    mocks.user = x.市场;
    const h = await 造撞号(x.市场, x.客户.id, x.负责人.id);
    const r = await 以谁的身份(x.市场.id, () => 确认重复咨询(h.id, true, undefined, { 渠道: "展会", 联系人: "编的联系人", 原文: "又来问价格" }));
    expect(r.ok).toBe(true);
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id, content: { contains: "来源：重复咨询" } } });
    expect(f.content).toContain("原文：又来问价格");
    expect(f.content).toContain(`录入人：${x.市场.name}`);
    expect(f.ownerId).not.toBe(x.负责人.id);
    expect(await prisma.followUpProject.count({ where: { followUpId: f.id, projectId: x.项目.id } })).toBe(1);
  });
});
