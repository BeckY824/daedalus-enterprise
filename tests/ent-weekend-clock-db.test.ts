/**
 * 1213A-69：周末、节假日开着接收的人，白天首次跟进照常计时（链上全流程，注入时钟）。
 * 日期全部从「基准周五 F」偏移出来（F+1 = 周六、F+2 = 周日、F+3 = 周一）：F 从北京「今天往前 14 天」起向前找，要求 F-5 ～ F+10 里每天 是工作日 都等于周一到周五，
 * 周几、休息日跟输入走，不写死日历日期、不依赖今天是星期几。人的「周末假日接收」每个用例显式设值，不靠默认值。
 * 纯函数和口径（起点怎么起算）见 ent-weekend-clock.test.ts；这里验：谁计谁不计、上线不积压、转给没开的人、同时跑不重复收回、停机补跑、15 分钟抄送。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时转生效key, 超时通知种类, 盘点超时链, 超时时限们 } from "@/lib/enterprise/reply-overdue";
import { 本人接收key, 存本人接收, 周末开于key } from "@/lib/enterprise/receive-self";
import { 周末钟起key, 读周末钟, 记周末钟起 } from "@/lib/enterprise/weekend-clock";
import { 扫未读抄送, 抄送通知种类, 抄送生效key } from "@/lib/enterprise/unread-cc";
import { 设规则 } from "@/app/(app)/settings/org-actions";
import { 设接收时钟, 接收现在 } from "@/lib/enterprise/receive-clock";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 北京日 as 时刻北京日, 北京日期 } from "./helpers/beijing-date";
import { 是工作日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const 日加 = (日: string, n: number) => 时刻北京日(new Date(Date.parse(`${日}T00:00:00Z`) + n * 86400e3));
const 基准周五 = (() => {
  let 日 = 日加(北京日期(-14), 0);
  while (new Date(`${日}T00:00:00Z`).getUTCDay() !== 5) 日 = 日加(日, -1);
  for (let i = 0; i < 300; i++, 日 = 日加(日, -7)) {
    let 整齐 = true;
    for (let n = -5; n <= 10 && 整齐; n++) {
      const d = 日加(日, n);
      const 周几 = new Date(`${d}T00:00:00Z`).getUTCDay();
      if (是工作日(d) !== (周几 >= 1 && 周几 <= 5)) 整齐 = false;
    }
    if (整齐) return 日;
  }
  throw new Error("找不到符合条件的基准周五");
})();
/** 基准周五起第 n 天的北京日期；1 = 周六、2 = 周日、3 = 周一 */
const 距 = (n: number) => 日加(基准周五, n);
const 时 = (n: number, hm: string) => 京(`${距(n)} ${hm}`);
const 基月 = 基准周五.slice(0, 7);

type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人, 甲上级: 人;
let 序 = 0;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
/** 市场（老板）分给 owner 的一条线索：转让留痕 + 分配记录，时刻 = 分于 */
async function 分来线索(owner: 人, 分于: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}` } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 分于 } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板.id, kind: "transfer", fromOwnerId: 老板.id, toOwnerId: owner.id, reason: "分配方式：自动分配", at: 分于, fromPhase: p.phase, fromNode: p.node, toPhase: p.phase, toNode: p.node } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner.id, fromUserId: 老板.id, byUserId: 老板.id, month: 基月, counted: true, createdAt: 分于 } });
  return p.id;
}
const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 链 = (projectId: string) => prisma.entReplyOverdue.findUnique({ where: { projectId } });
const 超时通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 超时通知种类 }, orderBy: { createdAt: "asc" } });
/** 每个人的接收设置显式设值（不靠默认） */
async function 设接收(表: Record<string, { 接收: boolean; 周末假日接收: boolean }>) {
  await setSetting(本人接收key, 表);
  invalidateSettingsCache();
}
/** 周末接收设置按「那一刻」判（本人关了周末假日接收的人，周六不能被转给）：接收时钟注入成扫描时刻，和线上「现在」一致 */
async function 扫于(t: Date) {
  设接收时钟(() => new Date(t));
  return 超时转扫一遍(t);
}
async function 开总开关(开: boolean, 起?: Date) {
  await setSetting(规则.周末白天计时.key, 开);
  if (起) await setSetting(周末钟起key, 起.toISOString());
  invalidateSettingsCache();
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  设公司自定日([]);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  await prisma.user.update({ where: { id: 老板.id }, data: { role: "ADMIN" } });
  登录.user = { ...登录.user, id: 老板.id };
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  甲上级 = await 造人("jiaboss", "甲上级");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲上级.id, bizRole: "sales_manager", line: "内贸" },
      { userId: 甲.id, bizRole: "sales", line: "内贸", managerId: 甲上级.id },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止", [甲上级.id]: "禁止", [丙.id]: "禁止" }); // 转出只能挑甲 / 乙，结果可预期
  await setSetting(超时转生效key, 时(-4, "00:00").toISOString());
  await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: true }, [丙.id]: { 接收: true, 周末假日接收: true } });
  invalidateSettingsCache();
});
const 钉住的接收时刻 = 接收现在();
afterEach(async () => { 设接收时钟(() => new Date(钉住的接收时刻)); vi.restoreAllMocks(); await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); 设公司自定日([]); 设免打扰(undefined); });
afterAll(async () => { await prisma.$disconnect(); });

describe("周末白天计时：谁计、谁不计", () => {
  it("总开关关着（默认）：开着周末接收的人周末也不计，周一 09:00 才提醒（和上线前一样）", async () => {
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(2, "12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 链(id)).toBeNull();
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 提醒: 1 });
  });

  it("按人停表开着、周六分来、中途关了接收再打开：首页写的收回时刻就是扫描真收回的时刻", async () => {
    const { 设停表开关, 存停表设置 } = await import("@/lib/enterprise/stop-clock-settings");
    const { 待回复客户of } = await import("@/lib/enterprise/reply-notice");
    await 开总开关(true, 时(0, "09:00"));
    const { 写能力开关 } = await import("@/lib/capability-store");
    await 写能力开关("receive-calendar", true); // 按周末接收停走表是接收日历那一档才有的
    invalidateSettingsCache();
    await 设停表开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    await 存停表设置(甲.id, { 接收: false }, 时(1, "10:20"));
    expect((await 待回复客户of(甲.id, 时(1, "10:25")))!.最早).toMatchObject({ projectId: id, 截止话: "停表中，暂不计时" });
    await 存停表设置(甲.id, { 接收: true }, 时(1, "14:00"));
    expect((await 待回复客户of(甲.id, 时(1, "14:05")))!.最早!.截止于).toBe(时(1, "15:10").toISOString());
    expect(await 扫于(时(1, "14:09"))).toMatchObject({ 提醒: 0 });
    expect(await 扫于(时(1, "14:10"))).toMatchObject({ 提醒: 1 });
    expect(await 扫于(时(1, "14:40"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 扫于(时(1, "15:09"))).toMatchObject({ 转出: 0 });
    expect(await 扫于(时(1, "15:10"))).toMatchObject({ 转出: 1 });
  });

  it("按人停表总开关打开之前分来的那条：第一次提醒按旧算法，首页写的也是", async () => {
    const { 设停表开关, 存停表设置 } = await import("@/lib/enterprise/stop-clock-settings");
    const { 待回复客户of } = await import("@/lib/enterprise/reply-notice");
    await 分来线索(甲, 时(3, "10:00"));
    await 设停表开关(true, 时(3, "10:05"));
    await 存停表设置(甲.id, { 接收: false }, 时(3, "10:06"));
    expect((await 待回复客户of(甲.id, 时(3, "10:10")))!.最早!.截止于).toBe(时(3, "11:30").toISOString());
    expect(await 扫于(时(3, "10:30"))).toMatchObject({ 提醒: 1 });
  });

  it("开着周末接收的人：周六 10:00 拿到 → 10:30 提醒、11:00 再提醒、11:30 收回转给下一位；周末白天照走", async () => {
    await 开总开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:29"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "10:59"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "11:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect((await 项目(id)).ownerId).toBe(甲.id);
    expect(await 超时转扫一遍(时(1, "11:29"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(1, "11:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
    expect((await 超时通知(甲.id)).filter((n) => n.dedupeKey?.startsWith("reply-overdue:"))).toHaveLength(2);
    expect((await 超时通知(甲.id)).filter((n) => n.dedupeKey?.startsWith("reply-overdue-out:"))).toHaveLength(1);
  });

  it("关了周末假日接收的人：周末整天不计（周六白天扫也什么都不做），周一 09:00 才提醒、09:30 再提醒、10:00 收回", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: false }, [乙.id]: { 接收: true, 周末假日接收: true } });
    const id = await 分来线索(甲, 时(1, "10:00"));
    for (const t of [时(1, "10:30"), 时(1, "11:30"), 时(2, "10:30"), 时(2, "21:00")]) expect(await 超时转扫一遍(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 链(id)).toBeNull();
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(3, "09:30"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(3, "10:00"))).toMatchObject({ 转出: 1 });
  });

  it("同一个周六里两个人并排：开着的被提醒，关着的不动", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: false } });
    const 甲的 = await 分来线索(甲, 时(1, "10:00"));
    const 乙的 = await 分来线索(乙, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(甲的)).not.toBeNull();
    expect(await 链(乙的)).toBeNull();
  });

  it("跨 22:00：周六 21:50 拿到，22:20 在夜里不动，周日 08:29 不动、08:30 提醒、09:00 再提醒、09:30 收回", async () => {
    await 开总开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "21:50"));
    expect(await 超时转扫一遍(时(1, "22:20"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(2, "03:00"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(2, "08:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(2, "08:30"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(2, "09:00"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(2, "09:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("跨周五夜到周六：周五 21:50 拿到，开着的人周六 08:30 提醒；关着的人周一 08:30", async () => {
    await 开总开关(true, 时(-3, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: false } });
    const 甲的 = await 分来线索(甲, 时(0, "21:50"));
    const 乙的 = await 分来线索(乙, 时(0, "21:50"));
    expect(await 超时转扫一遍(时(1, "08:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "08:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(甲的)).not.toBeNull();
    expect(await 链(乙的)).toBeNull();
    // 周一 08:30 一遍：关着的人的第一次提醒 + 开着的人早该走的再提醒（一遍一步），各一条
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 2 });
    expect(await 链(乙的)).not.toBeNull();
  });

  it("调休上班的周六（公司自定补班）：和开关无关，关着的人也照常计时", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: false } });
    设公司自定日([{ 日: 距(1), 类型: "补班", 说明: "" }]);
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(id)).not.toBeNull();
  });

  it("法定放假日（公司自定放假的周二，不写日历日期）：开着的人照常计时，关着的人顺延到假期后", async () => {
    await 开总开关(true, 时(0, "09:00"));
    设公司自定日([{ 日: 距(4), 类型: "放假", 说明: "" }]);
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: false } });
    const 甲的 = await 分来线索(甲, 时(4, "10:00"));
    const 乙的 = await 分来线索(乙, 时(4, "10:00"));
    expect(await 超时转扫一遍(时(4, "10:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(甲的)).not.toBeNull();
    expect(await 链(乙的)).toBeNull();
    // 假期后第一个工作日 09:00：关着的人的第一次提醒（08:30 起算）+ 开着的人早该走的再提醒，各一条
    expect(await 超时转扫一遍(时(5, "09:00"))).toMatchObject({ 提醒: 2 });
    expect(await 链(乙的)).not.toBeNull();
  });
});

describe("周末白天计时：上线与中途开关", () => {
  it("上线时周末里已在途的线索从上线后第一次扫的那一刻起算：不积压、不一上线就提醒 / 收回", async () => {
    // 周六 08:00、08:20 各拿到一条（总开关还没开）；周六 09:00 打开，没有「起」这一行，第一遍扫记成那一刻
    const a = await 分来线索(甲, 时(1, "08:00"));
    const b = await 分来线索(乙, 时(1, "08:20"));
    await 开总开关(true);
    expect(await 超时转扫一遍(时(1, "09:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await getSetting<string>(周末钟起key)).toBe(时(1, "09:00").toISOString());
    invalidateSettingsCache();
    expect(await 超时转扫一遍(时(1, "09:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "09:30"))).toMatchObject({ 提醒: 2 });
    expect(await 链(a)).not.toBeNull();
    expect(await 链(b)).not.toBeNull();
    // 一遍只走一步：再过 30 分钟是再提醒，再过 30 分钟才收回
    expect(await 超时转扫一遍(时(1, "10:00"))).toMatchObject({ 提醒: 2, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 转出: 2 });
  });

  it("上线前已发过提醒的链：剩下的步照旧按周末不计走，上线那一遍不会收回；周一照旧收回", async () => {
    // 周五 15:00 拿到、15:30 提醒、16:00 再提醒（总开关还关着）；周五夜里没人扫（停机），周六 09:00 打开
    const id = await 分来线索(甲, 时(0, "15:00"));
    expect(await 超时转扫一遍(时(0, "15:30"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(0, "16:00"))).toMatchObject({ 提醒: 1 });
    await 开总开关(true);
    await 记周末钟起(时(1, "09:00"));
    invalidateSettingsCache();
    expect(await 超时转扫一遍(时(1, "09:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect((await 项目(id)).ownerId).toBe(甲.id);
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("中途从开到关：周六 10:30 提醒过后他关了周末接收，11:00 的再提醒不再发，回到周一计", async () => {
    await 开总开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 1 });
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: false } });
    expect(await 超时转扫一遍(时(1, "11:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 提醒: 1 }); // 周一：上一次提醒是周六，30 分钟早过，再提醒
    expect((await 项目(id)).ownerId).toBe(甲.id);
  });

  it("中途从关到开：他周六 10:00 拿到时关着，15:00 翻开 → 从 15:00 起算（15:30 才提醒），不回头补", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: false } });
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "14:00"))).toMatchObject({ 提醒: 0 });
    await 存本人接收(甲.id, { 周末假日接收: true }, 时(1, "15:00"));
    invalidateSettingsCache();
    expect(((await getSetting<Record<string, string>>(周末开于key)) ?? {})[甲.id]).toBe(时(1, "15:00").toISOString());
    expect(await 超时转扫一遍(时(1, "15:00"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "15:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "15:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(id)).not.toBeNull();
  });

  it("总开关从关拨到开记下起点；翻开的人才有「开于」，一直开着的人没有", async () => {
    await 记周末钟起(时(1, "09:00"));
    await 存本人接收(甲.id, { 周末假日接收: true }, 时(1, "10:00")); // 本来就开着：没翻过，不记
    await 存本人接收(乙.id, { 周末假日接收: false }, 时(1, "10:00"));
    await 存本人接收(乙.id, { 周末假日接收: true }, 时(1, "11:00"));
    invalidateSettingsCache();
    const 开于 = (await getSetting<Record<string, string>>(周末开于key)) ?? {};
    expect(开于[甲.id]).toBeUndefined();
    expect(开于[乙.id]).toBe(时(1, "11:00").toISOString());
    await 开总开关(true);
    expect((await 读周末钟(时(1, "12:00"))).起).toEqual(时(1, "09:00"));
  });
});

describe("周末白天计时：总开关起点（设规则，同事务、重开不沿用旧起点）", () => {
  const 开关值 = () => getSetting<boolean>(规则.周末白天计时.key);
  const 起值 = () => getSetting<string>(周末钟起key);
  const 当时 = (t: Date) => { 设接收时钟(() => new Date(t)); invalidateSettingsCache(); };

  it("设规则 关 → 开 → 关 → 开：每次从关拨到开都记新起点；周六已再提醒后关、周日 10:00 重开，不沿用旧起点，不当场收回", async () => {
    当时(时(0, "09:00"));
    expect(await 设规则(true, "周末白天计时")).toEqual({ ok: true });
    expect(await 开关值()).toBe(true);
    expect(await 起值()).toBe(时(0, "09:00").toISOString());
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 扫于(时(1, "10:30"))).toMatchObject({ 提醒: 1 });
    expect(await 扫于(时(1, "11:00"))).toMatchObject({ 提醒: 1 });
    当时(时(1, "11:10"));
    expect(await 设规则(false, "周末白天计时")).toEqual({ ok: true });
    expect(await 开关值()).toBe(false);
    expect(await 起值()).toBe(时(0, "09:00").toISOString()); // 关的时候不动旧起点
    当时(时(2, "10:00"));
    expect(await 设规则(true, "周末白天计时")).toEqual({ ok: true });
    expect(await 起值()).toBe(时(2, "10:00").toISOString()); // 重开 = 新起点（周日 10:00），不是周五的旧值
    // 周六 11:00 的再提醒早于新起点：这条链剩下的步照旧不计周末，周日 10:00 重开不当场收回
    expect(await 扫于(时(2, "10:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫于(时(2, "12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect((await 项目(id)).ownerId).toBe(甲.id);
    // 周一照旧：收回那一步落在周末，08:30 先提醒一次（晨提醒），09:00 才收回
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 转出: 1 });
  });

  it("已经开着再拨开：不改起点；关着再拨关：不改起点", async () => {
    当时(时(0, "09:00"));
    await 设规则(true, "周末白天计时");
    当时(时(1, "09:00"));
    await 设规则(true, "周末白天计时");
    expect(await 起值()).toBe(时(0, "09:00").toISOString());
  });

  /** 让某个 key 的写入在库里直接失败（真实的库错误，不是替身）；返回撤掉的函数 */
  async function 让写入失败(key: string): Promise<() => Promise<void>> {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS 测试写失败 BEFORE UPDATE ON Setting WHEN NEW.key = '${key}' BEGIN SELECT RAISE(ABORT, '库忙'); END`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER IF NOT EXISTS 测试写失败插入 BEFORE INSERT ON Setting WHEN NEW.key = '${key}' BEGIN SELECT RAISE(ABORT, '库忙'); END`);
    return async () => {
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS 测试写失败");
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS 测试写失败插入");
    };
  }

  it("写起点失败：开关仍是关着，提示没打开，起点原样；重试成功才开", async () => {
    当时(时(0, "09:00"));
    await 设规则(true, "周末白天计时");
    await 设规则(false, "周末白天计时");
    const 旧起 = await 起值();
    当时(时(2, "10:00"));
    const 撤 = await 让写入失败(周末钟起key);
    try {
      const r = await 设规则(true, "周末白天计时");
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toContain("没有打开");
      expect(await 开关值()).toBe(false);
      expect(await 起值()).toBe(旧起);
    } finally { await 撤(); }
    expect(await 设规则(true, "周末白天计时")).toEqual({ ok: true });
    expect(await 开关值()).toBe(true);
    expect(await 起值()).toBe(时(2, "10:00").toISOString());
  });

  it("写开关失败：起点同事务回滚，仍是旧值（不出现起点变了、开关没开）", async () => {
    当时(时(0, "09:00"));
    await 设规则(true, "周末白天计时");
    await 设规则(false, "周末白天计时");
    const 旧起 = await 起值();
    当时(时(2, "10:00"));
    const 撤 = await 让写入失败(规则.周末白天计时.key);
    try {
      expect((await 设规则(true, "周末白天计时")).ok).toBe(false);
      expect(await 开关值()).toBe(false);
      expect(await 起值()).toBe(旧起);
    } finally { await 撤(); }
  });
});

describe("周末白天计时：工作日打开、免打扰关着", () => {
  it("工作日里打开：没提醒过的不被推迟——周五 09:45 分来（本来 10:15 提醒）、10:00 打开 → 10:15 照提醒，不晚到 10:30", async () => {
    await 开总开关(true, 时(0, "10:00"));
    const id = await 分来线索(甲, 时(0, "09:45"));
    expect(await 超时转扫一遍(时(0, "10:14"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(0, "10:15"))).toMatchObject({ 提醒: 1 });
    expect(await 链(id)).not.toBeNull();
  });

  it("免打扰关着：周六白天仍按 08:30–22:00（周六 22:30 不提醒、周日 08:30 才起算），工作日夜里照常 24 小时", async () => {
    await setSetting(规则.免打扰.key, false);
    设免打扰(undefined, false); // 进程里那份（刷新公司自定日 10 秒内不重读库）
    invalidateSettingsCache();
    await 开总开关(true, 时(0, "09:00"));
    const 夜 = await 分来线索(甲, 时(1, "21:50"));
    expect(await 超时转扫一遍(时(1, "22:20"))).toMatchObject({ 提醒: 0 }); // 周六夜里不计
    expect(await 超时转扫一遍(时(2, "08:29"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(2, "08:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(夜)).not.toBeNull();
    // 工作日（周一）夜里照常计时：23:00 分来 → 23:30 提醒
    const 周一夜 = await 分来线索(乙, 时(3, "23:00"));
    await 超时转扫一遍(时(3, "23:29"));
    expect(await 链(周一夜)).toBeNull();
    await 超时转扫一遍(时(3, "23:30"));
    expect(await 链(周一夜)).not.toBeNull();
  });
});

describe("周末白天计时：转人、同时跑、停机补跑", () => {
  it("周六收回时下一位关了周末接收：不转给他（注入周六的接收时钟）；没别人可转，线索留在原负责人，乙没收到任何东西", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: false } });
    const id = await 分来线索(甲, 时(1, "10:00"));
    await 扫于(时(1, "10:30"));
    await 扫于(时(1, "11:00"));
    expect(await 扫于(时(1, "11:30"))).toMatchObject({ 转出: 0 });
    expect(await 扫于(时(1, "12:30"))).toMatchObject({ 转出: 0 });
    expect((await 项目(id)).ownerId).toBe(甲.id);
    expect(await 超时通知(乙.id)).toHaveLength(0);
    expect(await prisma.projectNodeLog.count({ where: { projectId: id, kind: "transfer", toOwnerId: 乙.id } })).toBe(0);
  });

  /** 周五 20:00 分给甲，21:30 收回转给乙（工作日，乙能接）；乙的周末接收开关由参数定 */
  async function 周五晚转给乙(乙开: boolean) {
    await 开总开关(true, 时(-3, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: 乙开 } });
    const id = await 分来线索(甲, 时(0, "20:00"));
    await 扫于(时(0, "20:30"));
    await 扫于(时(0, "21:00"));
    expect(await 扫于(时(0, "21:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
    expect(await 链(id)).toMatchObject({ holderId: 乙.id, since: 时(0, "21:30"), transfers: 1 });
  }
  it("周五晚转给关了周末接收的乙：乙按自己的开关，周六周日不计，周一 08:30（顺延到的第一个工作日时刻）才提醒", async () => {
    await 周五晚转给乙(false);
    for (const t of [时(1, "09:00"), 时(1, "13:00"), 时(2, "10:00")]) expect(await 扫于(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 扫于(时(3, "08:29"))).toMatchObject({ 提醒: 0 });
    expect(await 扫于(时(3, "08:30"))).toMatchObject({ 提醒: 1 });
  });

  it("周五晚转给开着周末接收的乙：周六 08:30 提醒（22:00 起不计，顺延到 08:30）", async () => {
    await 周五晚转给乙(true);
    expect(await 扫于(时(1, "08:29"))).toMatchObject({ 提醒: 0 });
    expect(await 扫于(时(1, "08:30"))).toMatchObject({ 提醒: 1 });
  });

  it("下一位开着周末接收：转给他以后周六照样按 30 分钟起算（12:00 提醒）", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: true } });
    const id = await 分来线索(甲, 时(1, "10:00"));
    await 超时转扫一遍(时(1, "10:30"));
    await 超时转扫一遍(时(1, "11:00"));
    expect(await 超时转扫一遍(时(1, "11:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
    expect(await 超时转扫一遍(时(1, "11:59"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(1, "12:00"))).toMatchObject({ 提醒: 1 });
  });

  it("两个任务同时跑：到了收回那一遍并发扫两次，只收回一次（负责人只换一次、原负责人只收一条收回通知）", async () => {
    await 开总开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    await 超时转扫一遍(时(1, "10:30"));
    await 超时转扫一遍(时(1, "11:00"));
    const [x, y] = await Promise.all([超时转扫一遍(时(1, "11:30")), 超时转扫一遍(时(1, "11:30"))]);
    expect(x.转出 + y.转出).toBe(1);
    expect((await 项目(id)).ownerId).toBe(乙.id);
    expect((await 链(id))?.transfers).toBe(1);
    expect((await 超时通知(甲.id)).filter((n) => n.dedupeKey?.startsWith("reply-overdue-out:"))).toHaveLength(1);
    expect(await prisma.projectNodeLog.count({ where: { projectId: id, kind: "transfer", fromOwnerId: 甲.id, toOwnerId: 乙.id } })).toBe(1);
  });

  it("停机补跑：周六 10:00 拿到、停机到 15:00 才扫 → 一遍只走一步（先提醒），再隔 30 分钟再提醒、再隔 30 分钟才收回，不一遍收回", async () => {
    await 开总开关(true, 时(0, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "15:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "15:01"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "15:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "16:00"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("盘点与首页倒计时跟着人走：开着的人周六下一步 = 提醒、截止 = 周六 10:30；关着的人 = 周一 09:00", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: true }, [乙.id]: { 接收: true, 周末假日接收: false } });
    const 甲的 = await 分来线索(甲, 时(1, "10:00"));
    const 乙的 = await 分来线索(乙, 时(1, "10:00"));
    const 现在 = 时(1, "10:10");
    const 限 = await 超时时限们([{ id: 甲的, 接手于: 时(1, "10:00") }, { id: 乙的, 接手于: 时(1, "10:00") }], 现在);
    expect(限.get(甲的)).toEqual({ 种: "超时", 截止: 时(1, "10:30") });
    expect(限.get(乙的)).toEqual({ 种: "超时", 截止: 时(3, "09:00") });
    const 盘 = await 盘点超时链(时(1, "10:30"));
    expect(盘.find((x) => x.id === 甲的)).toMatchObject({ 下一步: "提醒" });
    expect(盘.find((x) => x.id === 乙的)).toMatchObject({ 下一步: null });
  });
});

describe("周末白天计时：15 分钟未读抄送上级", () => {
  async function 造提醒(owner: string, 发于: Date) {
    const 序号 = ++序;
    const p = await 分来线索(owner === 甲.id ? 甲 : 乙, 时(1, "09:00"));
    return prisma.entNotice.create({ data: { userId: owner, kind: 超时通知种类, title: `超时未跟进：${序号}`, body: "", dedupeKey: `reply-overdue:${p}:${owner}:${发于.toISOString()}`, createdAt: 发于 } });
  }
  const 抄送行 = () => prisma.entNotice.findMany({ where: { kind: 抄送通知种类 } });
  const 扫 = async (t: Date) => { const r = await 扫未读抄送(t); await 等通知推完(); return r; };

  beforeEach(async () => {
    await setSetting(抄送生效key, 时(0, "09:00").toISOString());
    invalidateSettingsCache();
  });

  it("总开关关着：周六不抄，周一 09:00 补抄（和上线前一样）", async () => {
    await 造提醒(甲.id, 时(1, "10:30"));
    expect(await 扫(时(1, "10:45"))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
    expect(await 扫(时(3, "09:00"))).toMatchObject({ 抄送: 1 });
  });

  it("总开关开着、本人开着周末接收：周六 10:45（满 15 分钟）照抄上级；夜里不抄", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 造提醒(甲.id, 时(1, "10:30"));
    expect(await 扫(时(1, "10:44"))).toMatchObject({ 抄送: 0 });
    expect(await 扫(时(1, "10:45"))).toMatchObject({ 抄送: 1 });
    expect((await 抄送行()).map((r) => r.userId)).toEqual([甲上级.id]);
    await 造提醒(甲.id, 时(1, "21:50"));
    expect(await 扫(时(1, "22:10"))).toMatchObject({ 抄送: 0 });
  });

  it("本人关了周末接收：周六不抄，下一个工作日补抄", async () => {
    await 开总开关(true, 时(0, "09:00"));
    await 设接收({ [甲.id]: { 接收: true, 周末假日接收: false } });
    await 造提醒(甲.id, 时(1, "10:30"));
    expect(await 扫(时(1, "10:45"))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
    expect(await 扫(时(3, "09:00"))).toMatchObject({ 抄送: 1 });
  });

  it("周六打开总开关：打开前（周五晚）发的未读提醒不补抄，周一 09:00 才补抄；打开以后发的周六照抄", async () => {
    await 开总开关(true, 时(1, "09:00"));
    await 造提醒(甲.id, 时(0, "21:00"));
    expect(await 扫(时(1, "09:30"))).toMatchObject({ 抄送: 0 });
    expect(await 抄送行()).toHaveLength(0);
    await 造提醒(甲.id, 时(1, "10:00"));
    expect(await 扫(时(1, "10:20"))).toMatchObject({ 抄送: 1 });
    expect(await 抄送行()).toHaveLength(1);
    expect(await 扫(时(3, "09:00"))).toMatchObject({ 抄送: 1 }); // 周五晚那条下一个工作日补抄
  });

  it("免打扰关着：周六 22:30 仍不抄（休息日白天范围仍是 08:30–22:00），白天照抄", async () => {
    await setSetting(规则.免打扰.key, false);
    设免打扰(undefined, false); // 进程里那份（刷新公司自定日 10 秒内不重读库）
    invalidateSettingsCache();
    await 开总开关(true, 时(0, "09:00"));
    await 造提醒(甲.id, 时(1, "21:30"));
    expect(await 扫(时(1, "22:30"))).toMatchObject({ 抄送: 0 });
    expect(await 扫(时(2, "08:45"))).toMatchObject({ 抄送: 1 });
  });
});
