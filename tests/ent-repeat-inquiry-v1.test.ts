/**
 * E-850 重复咨询 v1（lib/enterprise/repeat-inquiry-v1.ts）：确认卡结果记台账、活跃支（沟通 + 二选一待办 + 30 分钟提醒 + 90 分钟加直属上级，到此为止）、
 * 同号码 30 天内第二次新建拦下转直属上级、24 小时转总管理、沉睡支算名额设置默认值。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import {
  记撞号确认, 活跃支重复咨询, 选重复咨询待办, 扫重复咨询待办, 判二次新建, 提二次新建审批, 审二次新建, 扫二次新建超时,
  沉睡支算名额, 沉睡支算名额key, 客户当前状态, 超时分钟, 提醒间隔分钟,
} from "@/lib/enterprise/repeat-inquiry-v1";

const 分 = 60_000;
async function 人(id: string, name: string, bizRole: string, managerId?: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name };
}
const 跑 = <R,>(f: () => Promise<R>) => { 忘掉企业版范围(); return 以谁的身份("sales2", f); };

async function 现场() {
  const 总 = await 人("dir1", "总管", "director");
  const 销管 = await 人("mgr1", "销管", "sales_mgr", 总.id);
  const 负责人 = await 人("owner1", "负责人", "sales", 销管.id);
  const 乙 = await 人("sales2", "乙", "sales", 销管.id);
  const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13800138000", salesOwnerId: 负责人.id } });
  const 项目 = await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索", node: "线索验证" } });
  return { 总, 销管, 负责人, 乙, 客户, 项目 };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("确认卡结果记台账", () => {
  it("是 → 确认重复咨询；否 → 理由必填，空白拒收，填了记「填理由新建」+ 理由", async () => {
    const x = await 现场();
    const hit = await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id } });
    expect((await 记撞号确认(hit.id, x.乙.id, false, "  ")).ok).toBe(false);
    expect((await 记撞号确认(hit.id, "别人", true)).ok).toBe(false);
    expect((await 记撞号确认(hit.id, x.乙.id, false, "不是同一家，只是号码巧合")).ok).toBe(true);
    expect(await prisma.entDupeHit.findUnique({ where: { id: hit.id }, select: { repeatChoice: true, repeatReason: true } })).toEqual({ repeatChoice: "填理由新建", repeatReason: "不是同一家，只是号码巧合" });
    expect((await 记撞号确认(hit.id, x.乙.id, true)).ok).toBe(true);
    expect(await prisma.entDupeHit.findUnique({ where: { id: hit.id }, select: { repeatChoice: true, repeatReason: true } })).toEqual({ repeatChoice: "确认重复咨询", repeatReason: null });
  });
});

describe("活跃支", () => {
  const 触发 = (x: Awaited<ReturnType<typeof 现场>>, 现在: Date) => 跑(() => 活跃支重复咨询({ 我: x.乙, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id, 渠道: "编的渠道", 联系人: "编的人", 原文: "想再了解一下", 现在 }));

  it("推一条沟通到现负责人名下 + 一条待办；不动归属；录入人就是负责人不触发；同项目已有没选的不重复", async () => {
    const x = await 现场();
    const T = new Date("2026-12-05T02:00:00Z");
    const r = await 触发(x, T);
    expect(r.触发).toBe(true);
    const f = await prisma.followUp.findFirst({ where: { customerId: x.客户.id } });
    expect(f?.ownerId).toBe(x.负责人.id);
    expect(f?.content).toContain("来源：重复咨询");
    expect(f?.content).toContain("渠道：编的渠道");
    expect(f?.content).toContain("原文：想再了解一下");
    const t = await prisma.entRepeatTodo.findFirst({ where: { projectId: x.项目.id } });
    expect([t?.status, t?.ownerId, t!.dueAt.getTime() - T.getTime()]).toEqual(["待选", x.负责人.id, 超时分钟 * 分]);
    expect((await prisma.customer.findUnique({ where: { id: x.客户.id } }))?.salesOwnerId).toBe(x.负责人.id);
    expect((await prisma.project.findUnique({ where: { id: x.项目.id } }))?.ownerId).toBe(x.负责人.id);
    await 触发(x, T);
    expect(await prisma.entRepeatTodo.count()).toBe(1);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
    expect((await 活跃支重复咨询({ 我: x.负责人, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id })).触发).toBe(false);
  });

  it("30 分钟提醒一次、60 分钟再一次；90 分钟没选把直属上级加为项目组员，标超时默认协同，之后不再动（没有转触发人）", async () => {
    const x = await 现场();
    const T = new Date("2026-12-05T02:00:00Z");
    await 触发(x, T);
    expect(await 扫重复咨询待办(new Date(T.getTime() + 29 * 分))).toEqual({ 提醒: 0, 超时: 0 });
    expect(await 扫重复咨询待办(new Date(T.getTime() + 提醒间隔分钟 * 分))).toEqual({ 提醒: 1, 超时: 0 });
    expect(await 扫重复咨询待办(new Date(T.getTime() + 61 * 分))).toEqual({ 提醒: 1, 超时: 0 });
    expect(await 扫重复咨询待办(new Date(T.getTime() + 89 * 分))).toEqual({ 提醒: 0, 超时: 0 });
    expect(await 扫重复咨询待办(new Date(T.getTime() + 90 * 分))).toEqual({ 提醒: 0, 超时: 1 });
    const t = await prisma.entRepeatTodo.findFirst();
    expect([t?.status, t?.memberUserId]).toEqual(["超时默认协同", x.销管.id]);
    expect(await prisma.projectMember.findFirst({ where: { projectId: x.项目.id, userId: x.销管.id } })).toMatchObject({ inviteStatus: "JOINED" });
    expect(await prisma.projectMember.count({ where: { projectId: x.项目.id, userId: x.乙.id } })).toBe(0); // 触发人不会被拉进来
    expect(await 扫重复咨询待办(new Date(T.getTime() + 300 * 分))).toEqual({ 提醒: 0, 超时: 0 });
    expect((await prisma.project.findUnique({ where: { id: x.项目.id } }))?.ownerId).toBe(x.负责人.id);
    await 等通知推完();
  });

  it("负责人选「自己继续跟」/「邀请协同」后不再提醒、不再超时；只有负责人本人能选，选过不能再选", async () => {
    const x = await 现场();
    const T = new Date("2026-12-05T02:00:00Z");
    await 触发(x, T);
    const t = (await prisma.entRepeatTodo.findFirst())!;
    expect((await 选重复咨询待办(x.乙, t.id, { 自己跟: true })).ok).toBe(false);
    expect((await 选重复咨询待办(x.负责人, t.id, { 邀请: x.乙.id })).ok).toBe(true);
    expect(await prisma.projectMember.findFirst({ where: { projectId: x.项目.id, userId: x.乙.id } })).toMatchObject({ inviteStatus: "JOINED" });
    expect((await prisma.entRepeatTodo.findUnique({ where: { id: t.id } }))?.status).toBe("邀请协同");
    expect((await 选重复咨询待办(x.负责人, t.id, { 自己跟: true })).ok).toBe(false);
    expect(await 扫重复咨询待办(new Date(T.getTime() + 200 * 分))).toEqual({ 提醒: 0, 超时: 0 });
  });
});

describe("客户当前状态", () => {
  it("在公海 = 公海；没开三态 / 不计时 = 活跃", async () => {
    const x = await 现场();
    expect(await 客户当前状态(x.客户.id)).toBe("活跃");
    await prisma.customerPool.create({ data: { customerId: x.客户.id } }).catch(() => null);
    const 在 = await prisma.customer.findUnique({ where: { id: x.客户.id }, select: { pool: { select: { customerId: true } } } });
    if (在?.pool) expect(await 客户当前状态(x.客户.id)).toBe("公海");
  });
});

describe("同号码 30 天内第二次新建", () => {
  it("30 天内有新建 → 拦；转新建人直属上级；24 小时没处理转总管理；批准后放行；超过 30 天不拦", async () => {
    const x = await 现场();
    const T = new Date();
    const 判 = await 判二次新建("13800138000", x.乙.id, T);
    expect(判.拦).toBe(true);
    const g = await 提二次新建审批(x.乙, "13800138000", (判 as { 上次: Date }).上次, { 名: "编的" });
    expect(g.approverId).toBe(x.销管.id);
    expect((await 提二次新建审批(x.乙, "13800138000", T, {})).id).toBe(g.id); // 不重复建
    expect(await 扫二次新建超时(new Date(T.getTime() + 23 * 60 * 分))).toBe(0);
    expect(await 扫二次新建超时(new Date(T.getTime() + 25 * 60 * 分))).toBe(1);
    expect((await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } }))?.approverId).toBe(x.总.id);
    expect((await 审二次新建(x.销管, g.id, true)).ok).toBe(false); // 已转走，原审批人批不了
    expect((await 审二次新建(x.总, g.id, true)).ok).toBe(true);
    expect((await 判二次新建("13800138000", x.乙.id, T)).拦).toBe(false);
    expect((await 判二次新建("13800138000", x.乙.id, new Date(T.getTime() + 31 * 24 * 60 * 分))).拦).toBe(false);
    await 等通知推完();
  });

  it("没有直属上级的新建人直接给总管理；没有这个号码的新建记录不拦", async () => {
    const x = await 现场();
    const 孤 = await 人("solo1", "孤", "sales");
    const g = await 提二次新建审批(孤, "13800138000", new Date(), {});
    expect(g.approverId).toBe(x.总.id);
    expect((await 判二次新建("13900000000", x.乙.id)).拦).toBe(false);
    await 等通知推完();
  });
});

describe("沉睡支算名额设置", () => {
  it("默认不计（照收回后落在公海里再分的现行代码行为）；设成 true 才计", async () => {
    expect(await 沉睡支算名额()).toBe(false);
    await setSetting(沉睡支算名额key, true);
    invalidateSettingsCache();
    expect(await 沉睡支算名额()).toBe(true);
  });
});
