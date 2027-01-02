/**
 * E-850 重复咨询 v1（lib/enterprise/repeat-inquiry-v1.ts）：确认卡结果记台账、活跃支（沟通 + 二选一待办 + 30 分钟提醒 + 90 分钟加直属上级，到此为止）、
 * 同号码 30 天内第二次新建拦下转直属上级、24 小时转总管理、沉睡支算名额设置默认值。数据全是编造的。
 */
import { 北京时刻 } from "./helpers/beijing-date";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 权限组织 } from "@/lib/biz-core/org";
import { 重复客户处理待办数 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import {
  记撞号确认, 活跃支重复咨询, 选重复咨询待办, 扫重复咨询待办, 判二次新建, 提二次新建审批, 审二次新建, 扫二次新建超时,
  撞的都点过否, 二次新建挡号码, 沉睡支算名额, 沉睡支算名额key, 客户当前状态, 超时分钟, 提醒间隔分钟,
} from "@/lib/enterprise/repeat-inquiry-v1";
import { 卡点随项目换人 } from "@/lib/biz-core/blocker-move";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 转这些项目, 转项目要的列 } from "@/lib/enterprise/carry-over-batch";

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

/** 按「提交后加几小时」算到点的用例都从工作日上午起算：拿跑的那一刻当起点，晚上跑时到点落在夜里免打扰，会等到早上才转（T-1781） */
const 上午 = 北京时刻("2001-02-06 10:00");
/** 库里的建档、提交时刻也挪到那天上午 */
const 建档挪到上午 = async () => { await prisma.customer.updateMany({ data: { createdAt: 上午 } }); await prisma.project.updateMany({ data: { createdAt: 上午 } }); await prisma.entRepeatCreateGate.updateMany({ data: { createdAt: 上午 } }); };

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
    // 选过的不能再改（先否后是 / 先是后否 都被拒）：已确认过
    expect(await 记撞号确认(hit.id, x.乙.id, true)).toMatchObject({ ok: false, error: expect.stringContaining("已确认过") });
    expect(await prisma.entDupeHit.findUnique({ where: { id: hit.id }, select: { repeatChoice: true } })).toEqual({ repeatChoice: "填理由新建" });
    const hit2 = await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id } });
    expect((await 记撞号确认(hit2.id, x.乙.id, true)).ok).toBe(true);
    expect(await prisma.entDupeHit.findUnique({ where: { id: hit2.id }, select: { repeatChoice: true, repeatReason: true } })).toEqual({ repeatChoice: "确认重复咨询", repeatReason: null });
    expect(await 记撞号确认(hit2.id, x.乙.id, false, "改口")).toMatchObject({ ok: false, error: expect.stringContaining("已确认过") });
    expect((await prisma.entDupeHit.findUnique({ where: { id: hit2.id } }))?.repeatChoice).toBe("确认重复咨询");
  });
  it("撞号记录超过 24 小时不能再确认；客户已在公海的不用确认", async () => {
    const x = await 现场();
    const 旧 = await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id, createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await 记撞号确认(旧.id, x.乙.id, true)).toMatchObject({ ok: false, error: expect.stringContaining("过期") });
    expect((await prisma.entDupeHit.findUnique({ where: { id: 旧.id } }))?.repeatChoice).toBeNull();
    const 新 = await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id } });
    await prisma.customerPool.create({ data: { customerId: x.客户.id, reason: "手动", userId: x.负责人.id } });
    expect(await 记撞号确认(新.id, x.乙.id, false, "不是同一家")).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
  });
  it("「否」放行绑号码：同一客户、同一号码（加空格、+86 也算）才放行，换号不放行", async () => {
    const x = await 现场();
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id, repeatChoice: "填理由新建", repeatReason: "编的" } });
    expect(await 撞的都点过否(prisma, x.乙.id, [x.客户.id], "13800138000")).toBe(true);
    expect(await 撞的都点过否(prisma, x.乙.id, [x.客户.id], "+86 138 0013 8000")).toBe(true);
    expect(await 撞的都点过否(prisma, x.乙.id, [x.客户.id], "13900139000")).toBe(false);
    expect(await 撞的都点过否(prisma, x.乙.id, [x.客户.id])).toBe(true);
    expect(await 撞的都点过否(prisma, x.乙.id, [])).toBe(false);
  });
  it("已批准的二次新建申请放行（E-850 r3）：本人 + 同号规整键 + 30 天内；驳回 / 待审批 / 他人批准 / 过期都不放行", async () => {
    const x = await 现场();
    const 建 = (userId: string, status: string, 号 = "13800138000", decidedAt: Date | null = new Date()) => prisma.entRepeatCreateGate.create({ data: { numberValue: 号, userId, payload: "{}", prevAt: new Date(), approverId: x.负责人.id, status, decidedAt } });
    const 过 = (号 = "13800138000") => 撞的都点过否(prisma, x.乙.id, [x.客户.id], 号);
    expect(await 过()).toBe(false);
    await 建(x.乙.id, "待审批", "13800138000", null);
    expect(await 过()).toBe(false);
    await 建(x.乙.id, "已拒绝");
    expect(await 过()).toBe(false);
    await 建(x.负责人.id, "已批准"); // 他人的批准不算
    expect(await 过()).toBe(false);
    await 建(x.乙.id, "已批准", "13900139000", new Date(Date.now() - 31 * 24 * 3600_000)); // 过期
    expect(await 过("13900139000")).toBe(false);
    await 建(x.乙.id, "已批准");
    expect(await 过()).toBe(true);
    expect(await 过("+86 138 0013 8000")).toBe(true);
    expect(await 过("13700137000")).toBe(false);
  });
});

describe("活跃支", () => {
  const 触发 = (x: Awaited<ReturnType<typeof 现场>>, 现在: Date) => 跑(() => 活跃支重复咨询({ 我: x.乙, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id, 渠道: "编的渠道", 联系人: "编的人", 原文: "想再了解一下", 现在 }));

  it("推一条沟通到现负责人名下 + 一条待办；不动归属；录入人就是负责人不触发；同项目已有没选的不重复建待办（沟通照写）", async () => {
    const x = await 现场();
    const T = new Date("2026-12-05T02:00:00Z");
    const r = await 触发(x, T);
    expect(r.触发).toBe(true);
    const f = await prisma.followUp.findFirst({ where: { customerId: x.客户.id } });
    expect(f?.ownerId).toBe(x.负责人.id);
    expect(f?.content).toContain("来源：重复咨询");
    expect(f?.content).toContain("渠道：编的渠道");
    expect(f?.content).toContain("原文：想再了解一下");
    await 等通知推完();
    // E-905：负责人首条通知写清去哪选、90 分钟默认谁；不出现「挂靠」
    const 首条 = await prisma.entNotice.findMany({ where: { userId: x.负责人.id, dedupeKey: { startsWith: "repeat-todo:" } } });
    expect(首条).toHaveLength(1);
    expect(首条[0].body).toContain("点这条通知");
    expect(首条[0].title).toContain("编的客户"); // 写明是哪位客户，不带号码（T-1546）
    expect(首条[0].title + 首条[0].body).not.toContain("13800138000");
    expect(首条[0].body).toContain("重复客户处理");
    expect(首条[0].body).not.toContain("项目 →");
    expect(首条[0].body).toContain("直属上级");
    expect(首条[0].title + 首条[0].body).not.toContain("挂靠");
    const t = await prisma.entRepeatTodo.findFirst({ where: { projectId: x.项目.id } });
    expect([t?.status, t?.ownerId, t!.dueAt.getTime() - T.getTime()]).toEqual(["待选", x.负责人.id, 超时分钟 * 分]);
    expect((await prisma.customer.findUnique({ where: { id: x.客户.id } }))?.salesOwnerId).toBe(x.负责人.id);
    expect((await prisma.project.findUnique({ where: { id: x.项目.id } }))?.ownerId).toBe(x.负责人.id);
    // 10 分钟窗以外再来一次（同一人 10 分钟内重复提交算同一次，见 E-850 复核 A）
    await 触发(x, new Date(T.getTime() + 11 * 分));
    expect(await prisma.entRepeatTodo.count()).toBe(1);
    // 已有没选的待办：这次的沟通照写，只是不再建待办
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(2);
    expect((await 活跃支重复咨询({ 我: x.负责人, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id })).触发).toBe(false);
  });

  it("重复提交幂等：同一触发人 + 客户 10 分钟内再来 = 不再写沟通、不再发通知、不再建待办，仍回触发 true；不同人照写", async () => {
    const x = await 现场();
    const 丙 = await 人("sales3", "丙", "sales", x.销管.id);
    const T = new Date("2026-12-05T02:00:00Z");
    const a = await 触发(x, T);
    const b = await 触发(x, new Date(T.getTime() + 3 * 分));
    await 等通知推完();
    expect(a.触发 && b.触发).toBe(true);
    expect(b.触发 && b.followUpId).toBe(a.触发 && a.followUpId);
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
    expect(await prisma.entRepeatTodo.count()).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id } })).toBe(1);
    await 以谁的身份("sales3", () => 活跃支重复咨询({ 我: 丙, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id, 现在: new Date(T.getTime() + 4 * 分) }));
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(2);
  });
  it("同名不同人不误判重复（判重用录入人 id）；同一人 10 分钟内再点仍判重", async () => {
    const x = await 现场();
    const 同名 = await 人("sales4", "乙", "sales", x.销管.id); // 姓名和 sales2 一样
    const T = new Date("2026-12-05T02:00:00Z");
    await 触发(x, T);
    await 以谁的身份("sales4", () => 活跃支重复咨询({ 我: 同名, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id, 现在: new Date(T.getTime() + 2 * 分) }));
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(2);
    const fs = await prisma.followUp.findMany({ where: { customerId: x.客户.id }, select: { content: true } });
    expect(fs.every((f) => f.content?.includes("录入人：乙\n"))).toBe(true);
    // 守门：沟通正文不带内部 id（时间线、导出、AI 读沟通都会露出正文）；录入人存在结构化表里
    expect(fs.some((f) => /录入人ID|sales[0-9]/.test(f.content ?? ""))).toBe(false);
    expect(await prisma.entRepeatEntry.count({ where: { customerId: x.客户.id } })).toBe(2);
    await 触发(x, new Date(T.getTime() + 5 * 分));
    await 以谁的身份("sales4", () => 活跃支重复咨询({ 我: 同名, customerId: x.客户.id, projectId: x.项目.id, ownerId: x.负责人.id, 现在: new Date(T.getTime() + 6 * 分) }));
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(2);
  });
  it("无项目分支重复提交：一条沟通、一条通知（通知键按触发人 + 客户 + 日期）", async () => {
    const x = await 现场();
    const T = new Date("2026-12-05T02:00:00Z");
    for (const d of [0, 2]) await 跑(() => 活跃支重复咨询({ 我: x.乙, customerId: x.客户.id, projectId: null, ownerId: x.负责人.id, 现在: new Date(T.getTime() + d * 分) }));
    await 等通知推完();
    expect(await prisma.followUp.count({ where: { customerId: x.客户.id } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id } })).toBe(1);
  });
  it("P-挂靠-07 默认协同的人三种说法一致：有直属上级写「直属上级」、只有总管理写「总管理」、两者都没有就去掉「90 分钟内不选…」那句，超时实际加的人和首条通知说的一样", async () => {
    const 基 = 1_700_020_000_000; // 注入的固定时钟（北京白天）
    const T = new Date(基); // 期望值只跟 T 算
    for (const 情形 of ["直属上级", "总管理", "都没有"] as const) {
      await resetDb();
      invalidateSettingsCache();
      忘掉企业版范围();
      await setSetting("business", { projectMode: true } as never);
      const 总 = 情形 === "都没有" ? null : await 人("dir1", "总管", "director");
      const 销管 = 情形 === "直属上级" ? await 人("mgr1", "销管", "sales_mgr", 总!.id) : null;
      const 负责人 = await 人("owner1", "负责人", "sales", 销管?.id);
      const 乙 = await 人("sales2", "乙", "sales", 销管?.id);
      const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13800138000", salesOwnerId: 负责人.id } });
      const 项目 = await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索", node: "线索验证" } });
      await 跑(() => 活跃支重复咨询({ 我: 乙, customerId: 客户.id, projectId: 项目.id, ownerId: 负责人.id, 渠道: "编的渠道", 联系人: "编的人", 原文: "想再了解一下", 现在: T }));
      await 等通知推完();
      const 首条 = (await prisma.entNotice.findMany({ where: { userId: 负责人.id, dedupeKey: { startsWith: "repeat-todo:" } } }))[0];
      const 超时句 = 首条.body.match(/90 分钟内不选，系统默认把你的(.+?)加为项目组员/);
      const 期望 = 情形 === "直属上级" ? 销管!.id : 情形 === "总管理" ? 总!.id : null;
      if (情形 === "都没有") expect(首条.body).not.toContain("90 分钟内不选");
      else expect(超时句?.[1]).toBe(情形);
      await 扫重复咨询待办(new Date(T.getTime() + 超时分钟 * 分));
      const t = await prisma.entRepeatTodo.findFirst();
      expect([t?.status, t?.memberUserId]).toEqual(["超时默认协同", 期望]);
      await 等通知推完();
      const 主条 = await prisma.entNotice.findMany({ where: { userId: 负责人.id, dedupeKey: { startsWith: "repeat-todo-timeout-owner" } } });
      if (情形 === "都没有") expect(主条).toHaveLength(0);
      else expect(主条[0].title + 主条[0].body).toContain(`默认把${情形}加为`);
    }
  });

  it("P-挂靠-07 30 分钟提醒一次、60 分钟再一次；90 分钟没选把直属上级加为项目组员，标超时默认协同，之后不再动（没有转触发人）", async () => {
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
    // 超时通知拆两条：上级收上级文案、负责人收负责人文案，各 1 条，不串
    const 上条 = await prisma.entNotice.findMany({ where: { userId: x.销管.id, dedupeKey: { startsWith: "repeat-todo-timeout" } } });
    const 主条 = await prisma.entNotice.findMany({ where: { userId: x.负责人.id, dedupeKey: { startsWith: "repeat-todo-timeout" } } });
    expect(上条.map((n) => n.dedupeKey)).toEqual([`repeat-todo-timeout:${t!.id}:安排`]);
    expect(上条[0].title).toContain("请安排谁回");
    expect(上条[0].title + 上条[0].body).not.toContain("不用再选");
    expect(上条[0].body).toContain("项目转给别人");
    expect(主条.map((n) => n.dedupeKey)).toEqual([`repeat-todo-timeout-owner:${t!.id}`]);
    expect(主条[0].body).toContain("你 90 分钟内没选");
    expect(主条[0].body).toContain("直属上级");
    expect(主条[0].body).not.toContain("不用再选");
    // E-905：负责人超时那条写清下次去哪选；三条通知都不出现「挂靠」
    expect(主条[0].body).toContain("客户页右上角点「重复客户处理」");
    const 提醒条 = await prisma.entNotice.findMany({ where: { userId: x.负责人.id, dedupeKey: { startsWith: "repeat-todo-remind" } } });
    expect(提醒条.length).toBeGreaterThan(0);
    for (const n of 提醒条) expect(n.body).toContain("客户页右上角点「重复客户处理」");
    for (const n of [...上条, ...主条, ...提醒条]) expect(n.body).not.toContain("项目 →");
    for (const n of [...上条, ...主条, ...提醒条]) expect(n.title).toContain("编的客户");
    for (const n of [...上条, ...主条, ...提醒条]) expect(n.title + n.body).not.toContain("挂靠");
  });

  it("F-081 超时后再选：回「已过 90 分钟，上级已加为项目组员」，不说已经选过；选过的仍说已经选过了", async () => {
    const x = await 现场();
    const T = new Date(946_728_000_000);
    await 触发(x, T);
    const t = (await prisma.entRepeatTodo.findFirst())!;
    await 扫重复咨询待办(new Date(T.getTime() + 90 * 分));
    expect(await 选重复咨询待办(x.负责人, t.id, { 自己跟: true })).toEqual({ ok: false, error: "已过 90 分钟，上级已加为项目组员" });
    await prisma.entRepeatTodo.update({ where: { id: t.id }, data: { status: "自己继续跟" } });
    expect(await 选重复咨询待办(x.负责人, t.id, { 自己跟: true })).toEqual({ ok: false, error: "这条待办已经选过了" });
  });

  it("没选之前项目换了负责人：待办跟着走、新负责人被提醒也能选，90 分钟照原来的钟算；原来那位不再要处理（T-1585）", async () => {
    const x = await 现场();
    const T = 北京时刻("2001-02-03 10:00");
    await 触发(x, T);
    const t = (await prisma.entRepeatTodo.findFirst())!;
    const 首条 = await prisma.entNotice.findFirstOrThrow({ where: { userId: x.负责人.id, dedupeKey: { startsWith: "repeat-todo:" } } });
    await prisma.project.update({ where: { id: x.项目.id }, data: { ownerId: x.乙.id } });
    await prisma.$transaction((tx) => 卡点随项目换人(tx as never, x.项目.id, x.负责人.id, x.乙.id));
    expect(await prisma.entRepeatTodo.findUnique({ where: { id: t.id } })).toMatchObject({ ownerId: x.乙.id, status: "待选", dueAt: t.dueAt });
    expect((await prisma.entRepeatTodo.findUnique({ where: { id: t.id } }))!.nextRemindAt!.getTime()).not.toBe(t.nextRemindAt!.getTime()); // 下次提醒提到现在
    expect((await 消息现况们({ id: x.负责人.id, role: "SALES" }, [首条]))[首条.id]).toMatchObject({ 态: "已办", 话: "已转给别人" });
    await prisma.entRepeatTodo.update({ where: { id: t.id }, data: { nextRemindAt: T } });
    expect(await 扫重复咨询待办(new Date(T.getTime() + 分))).toEqual({ 提醒: 1, 超时: 0 });
    const 新的 = await prisma.entNotice.findFirstOrThrow({ where: { userId: x.乙.id, dedupeKey: { startsWith: "repeat-todo-remind:" } } });
    expect((await 消息现况们({ id: x.乙.id, role: "SALES" }, [新的]))[新的.id]).toMatchObject({ 态: "要办" });
    expect((await 选重复咨询待办(x.负责人, t.id, { 自己跟: true })).ok).toBe(false);
    expect((await 选重复咨询待办(x.乙, t.id, { 自己跟: true })).ok).toBe(true);
  });

  it.each([["客户带几个项目转（卡点跟着）", true], ["离职全部交给（卡点另外交接）", false]])("整批换负责人：%s，待选的都跟过去，选过的不动（T-1585）", async (_名, 卡点跟着) => {
    const x = await 现场();
    const 又一个 = await prisma.project.create({ data: { name: "编的项目二", customerId: x.客户.id, ownerId: x.负责人.id, creatorId: x.负责人.id, phase: "线索", node: "线索验证" } });
    await 触发(x, 北京时刻("2001-02-03 10:00"));
    const t = (await prisma.entRepeatTodo.findFirstOrThrow());
    const { id: _id, ...同 } = t;
    const 二 = await prisma.entRepeatTodo.create({ data: { ...同, projectId: 又一个.id } });
    const 选过 = await prisma.entRepeatTodo.create({ data: { ...同, projectId: 又一个.id, status: "自己继续跟" } });
    const 们 = await prisma.project.findMany({ where: { id: { in: [x.项目.id, 又一个.id] } }, select: 转项目要的列 });
    await prisma.$transaction((tx) => 转这些项目(tx as never, 们, x.乙.id, x.销管.id, 卡点跟着));
    const 后 = new Map((await prisma.entRepeatTodo.findMany()).map((r) => [r.id, r.ownerId]));
    expect([后.get(t.id), 后.get(二.id), 后.get(选过.id)]).toEqual([x.乙.id, x.乙.id, x.负责人.id]);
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
    // 直接加进组的：被请的人收到一条，点开就是那个项目（T-1584）
    const 收 = await prisma.entNotice.findMany({ where: { userId: x.乙.id, dedupeKey: { startsWith: "repeat-joined:" } } });
    expect(收).toMatchObject([{ title: expect.stringContaining("请你协同"), link: `/projects/${x.项目.id}` }]);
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
  it("号码先规整再比：加空格 / +86 一样拦；审批人 = 直属上级，没上级给总管理（系统管理员本身就是总管理，没有总管理也就没有别的系统管理员可给）", async () => {
    const x = await 现场();
    const 判 = await 判二次新建("+86 138 0013 8000", x.乙.id);
    expect(判.拦).toBe(true);
    const g = await 提二次新建审批(x.乙, "138 0013 8000", (判 as { 上次: Date }).上次, {});
    expect(await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } })).toMatchObject({ numberValue: "13800138000", approverId: x.销管.id });
    expect((await 提二次新建审批(x.乙, "13800138000", new Date(), {})).id).toBe(g.id);
    const 孤 = await 人("lone1", "孤", "sales");
    expect((await 提二次新建审批(孤, "13800138000", new Date(), {})).approverId).toBe(x.总.id);
  });
  it("24 小时超时：第一次直接给总管理（不逐级，跳过中间的销售管理）；只转一次", async () => {
    const 总 = await 人("dirA", "总A", "director");
    await 人("sys9", "系管", "director"); // 有下一位可转，才看得出“只转一次”
    const 管甲 = await 人("mgrB", "管乙", "sales_mgr", 总.id);
    const 管乙 = await 人("mgrC", "管丙", "sales_mgr", 管甲.id);
    const 员 = await 人("sale9", "员", "sales", 管乙.id);
    const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13700137000", salesOwnerId: 员.id } });
    await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 员.id, creatorId: 员.id, phase: "线索", node: "线索验证" } });
    await 建档挪到上午();
    const T = 上午;
    const g = await 提二次新建审批(员, "13700137000", T, {});
    await 建档挪到上午();
    expect(g.approverId).toBe(管乙.id);
    expect(await 扫二次新建超时(new Date(T.getTime() + 25 * 60 * 分))).toBe(1);
    expect((await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } }))?.approverId).toBe(总.id);
    expect(await 扫二次新建超时(new Date(T.getTime() + 49 * 60 * 分))).toBe(0); // 第三天上午 11 点，不在夜里；再过一个 24 小时也不往系统管理员转
  });
  it("审批通知写明是哪位客户和申请时间，不带号码；没填名字的只写时间（T-1546）", async () => {
    const x = await 现场();
    const T = 北京时刻("2001-02-03 10:00");
    await 提二次新建审批(x.乙, "13800138000", T, { 客户: { name: "编造公司" } });
    await 提二次新建审批(x.乙, "13700137000", T, {});
    await 等通知推完();
    const 文 = (await prisma.entNotice.findMany({ where: { userId: x.销管.id, body: { contains: "申请时间：" } } })).map((n) => n.title + n.body);
    expect(文).toHaveLength(2);
    expect(文.filter((t) => t.includes("客户：编造公司；"))).toHaveLength(1);
    expect(文.filter((t) => t.includes("客户："))).toHaveLength(1);
    for (const t of 文) expect(t).not.toMatch(/1[38]\d00137000|13800138000/);
  });
  it("超时升级同 dedup-trace 开关：关着不升级、开着照旧", async () => {
    const x = await 现场();
    await 建档挪到上午();
    const T = 上午;
    const g = await 提二次新建审批(x.乙, "13800138000", T, {});
    await 建档挪到上午();
    const 超时 = new Date(T.getTime() + 25 * 60 * 分);
    const 还1 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: T.toISOString(), 试验田: true } }));
    const 还2 = 注入开关读取((k) => (k === "dedup-trace" ? false : undefined));
    try {
      expect(await 扫二次新建超时(超时)).toBe(0);
      expect((await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } }))?.approverId).toBe(x.销管.id);
    } finally { 还2(); 还1(); }
    expect(await 扫二次新建超时(超时)).toBe(1);
    expect((await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } }))?.approverId).toBe(x.总.id);
  });
  it("30 天内有新建 → 拦；转新建人直属上级；24 小时没处理转总管理；批准后放行；超过 30 天不拦", async () => {
    const x = await 现场();
    await 建档挪到上午();
    const T = 上午;
    const 判 = await 判二次新建("13800138000", x.乙.id, T);
    expect(判.拦).toBe(true);
    const g = await 提二次新建审批(x.乙, "13800138000", (判 as { 上次: Date }).上次, { 名: "编的" });
    await 建档挪到上午();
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

  it("取不到任何审批人（没上级、没总管理、没别的系统管理员）：不拦，放行新建，台账记已批准 + 日志留「无审批人，自动放行」", async () => {
    const 孤 = await 人("solo2", "孤", "sales");
    const 客户 = await prisma.customer.create({ data: { name: "编的客户", phone: "13800138000", salesOwnerId: 孤.id } });
    await prisma.project.create({ data: { name: "编的项目", customerId: 客户.id, ownerId: 孤.id, creatorId: 孤.id, phase: "线索", node: "线索验证" } });
    await prisma.entDupeHit.create({ data: { userId: 孤.id, keyType: "手机号", keyValue: "13800138000", customerId: 客户.id, repeatChoice: "填理由新建", repeatReason: "不是同一家" } });
    expect((await 判二次新建("13800138000", 孤.id)).拦).toBe(true);
    const 话 = await 二次新建挡号码(孤, ["138 0013 8000"], {});
    expect(话).toBeNull();
    const g = await prisma.entRepeatCreateGate.findFirst({ where: { userId: 孤.id } });
    expect(g).toMatchObject({ approverId: null, status: "已批准" });
    expect(await prisma.auditLog.count({ where: { entity: "EntRepeatCreateGate", entityId: g!.id, summary: { contains: "无审批人，自动放行" } } })).toBe(1);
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

describe("座机号二次新建（复核建议 3）", () => {
  it("座机 / 带分机：点过「否」的台账按规整写法存，加空格横线括号一样认同一个号、拦下", async () => {
    const x = await 现场();
    await prisma.customer.update({ where: { id: x.客户.id }, data: { phone: "01012345678" } });
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "01012345678", customerId: x.客户.id, repeatChoice: "填理由新建", repeatReason: "编的" } });
    const 话 = await 跑(() => 二次新建挡号码(x.乙, ["010-1234 5678"], {}));
    expect(话).toContain("第二次新建");
    expect(await prisma.entRepeatCreateGate.count({ where: { userId: x.乙.id, numberValue: "01012345678" } })).toBe(1);
  });
});

describe("沉睡支算名额设置", () => {
  it("默认计（E-855 Even 12-04 定）；显式存 false 才不计", async () => {
    expect(await 沉睡支算名额()).toBe(true);
    await setSetting(沉睡支算名额key, false);
    invalidateSettingsCache();
    expect(await 沉睡支算名额()).toBe(false);
    await setSetting(沉睡支算名额key, true);
    invalidateSettingsCache();
    expect(await 沉睡支算名额()).toBe(true);
  });
});

describe("客户页页头「重复客户处理」角标的数", () => {
  it("只数等我动手的：重复咨询待我选 + 二次新建等我审批；已取消的查看申请不计；别人的、已处理的不算；没有待办 = 0", async () => {
    const x = await 现场();
    const 数 = async (u: { id: string; name: string }) => { 忘掉企业版范围(); return 重复客户处理待办数({ ...u, role: "SALES" } as never, await 权限组织()); };
    expect(await 数(x.负责人)).toBe(0);
    const 基 = Date.now();
    const 到期 = new Date(基 + 90 * 分);
    await prisma.entRepeatTodo.create({ data: { ownerId: x.负责人.id, triggerUserId: x.乙.id, customerId: x.客户.id, projectId: x.项目.id, status: "待选", dueAt: 到期 } });
    await prisma.entRepeatTodo.create({ data: { ownerId: x.负责人.id, triggerUserId: x.乙.id, customerId: x.客户.id, projectId: x.项目.id, status: "自己跟", dueAt: 到期 } });
    await prisma.entRepeatCreateGate.create({ data: { numberValue: "13800138000", userId: x.乙.id, payload: "{}", prevAt: new Date(基), approverId: x.负责人.id, status: "待审批" } });
    await prisma.entRepeatCreateGate.create({ data: { numberValue: "13900139000", userId: x.乙.id, payload: "{}", prevAt: new Date(基), approverId: x.负责人.id, status: "已批准", decidedAt: new Date(基) } });
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id, action: "申请挂靠", status: "待处理", approverId: x.负责人.id } });
    expect(await 数(x.负责人)).toBe(2);
    expect(await 数(x.乙)).toBe(0);
  });

  it("待补建计数：这条线的管理人有数，非管理人 0；已处理的不算", async () => {
    const x = await 现场();
    const 基 = Date.now();
    const 记 = (状态: string, 偏移分: number) => JSON.stringify({ 状态, 类: "到上限", 线: null, 交的时间: new Date(基 - 偏移分 * 分).toISOString() });
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138000", customerId: x.客户.id, action: "新建", status: "已处理", unbuilt: 记("待补建", 5) } });
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: "13800138001", customerId: x.客户.id, action: "新建", status: "已处理", unbuilt: 记("已关闭", 10) } });
    const 数 = async (u: { id: string; name: string }) => { 忘掉企业版范围(); return 重复客户处理待办数({ ...u, role: "SALES" } as never, await 权限组织()); };
    expect(await 数(x.总)).toBe(1);
    expect(await 数(x.乙)).toBe(0);
    expect(await 数(x.负责人)).toBe(0);
  });

  it("只读角色（管理员）返回 null；非企业版（没有权限组织）返回 null", async () => {
    const x = await 现场();
    const 管 = await 人("adm1", "只读管", "admin");
    忘掉企业版范围();
    expect(await 重复客户处理待办数({ ...管, role: "SALES" } as never, await 权限组织())).toBeNull();
    expect(await 重复客户处理待办数({ ...x.总, role: "SALES" } as never, null)).toBeNull();
  });
});
