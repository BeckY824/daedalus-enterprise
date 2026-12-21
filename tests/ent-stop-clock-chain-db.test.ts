/**
 * T-0423 续：按人停表引擎（下一步时刻 / 读停表版本）接进超时转扫描——关 = 停表在计时侧生效，总开关关着逐字节照旧。
 * 日子全从「基准周五 F」偏移出来，时钟注入，不写死日历日期。夜里按免打扰默认 22:00–08:30。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const 读版本次数 = vi.hoisted(() => ({ n: 0 }));
vi.mock("@/lib/enterprise/stop-clock-version", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/stop-clock-version")>();
  return { ...m, 读版本们: (...a: Parameters<typeof m.读版本们>) => { 读版本次数.n++; return m.读版本们(...a); } };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时转生效key, 盘点超时链, 超时时限们, 首条步后, 我超时未跟进的 } from "@/lib/enterprise/reply-overdue";
import { 本人接收key } from "@/lib/enterprise/receive-self";
import { 回收上限key } from "@/lib/enterprise/recycle-cap";
import { 设停表开关, 存停表设置, 读停表版本, 同步管理员暂停 } from "@/lib/enterprise/stop-clock-settings";
import { 查完再写 } from "@/lib/check-then-write";
import { 手拨后追加版本 } from "@/lib/enterprise/stop-clock-settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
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
async function 分来线索(owner: 人, 分于: Date, 补: Record<string, unknown> = {}, 留痕 = true) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}` } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 分于, ...补 } });
  if (留痕) await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板.id, kind: "transfer", fromOwnerId: 老板.id, toOwnerId: owner.id, reason: "分配方式：自动分配", at: 分于, fromPhase: p.phase, fromNode: p.node, toPhase: p.phase, toNode: p.node } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner.id, fromUserId: 老板.id, byUserId: 老板.id, month: 基月, counted: true, createdAt: 分于 } });
  return p.id;
}
const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 链 = (projectId: string) => prisma.entReplyOverdue.findUnique({ where: { projectId } });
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
const 付费 = async (开: boolean | undefined) => { await 写能力开关("receive-calendar", 开); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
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
afterEach(async () => { 设接收时钟(() => new Date(钉住的接收时刻)); vi.restoreAllMocks(); await 等通知推完(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); invalidateSettingsCache(); 设公司自定日([]); 设免打扰(undefined); });
afterAll(async () => { await prisma.$disconnect(); });


/** 休息日里 F+1 = 周六；S = 按人停表总开关打开的时刻（在所有分来之前） */
const S = () => 时(-6, "09:00");

describe("T-0423 续：关 = 停表接进超时转扫描", () => {
  it("总开关关着（默认）：本人存了夜间 / 周末接收也逐字节照旧——周五 21:50 分来，周一 08:30 提醒；周六、夜里什么都不动", async () => {
    await 付费(true);
    await 存停表设置(甲.id, { 夜间: true, 周末: true, 节假日: true }, 时(-6, "08:00"));
    const id = await 分来线索(甲, 时(0, "21:50"));
    for (const t of [时(0, "22:20"), 时(0, "23:30"), 时(1, "08:30"), 时(1, "12:00"), 时(2, "12:00"), 时(3, "08:29")]) expect(await 超时转扫一遍(t), String(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 链(id)).toBeNull();
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1 });
    expect((await 链(id))!.overdueAt?.getTime()).toBe(时(3, "08:30").getTime());
  });

  it("总开关开 + 标准版：周五 21:50 分来，22:00 前走 10 分钟、夜里和周末停表，周一 08:30 起接着走 20 分钟 = 08:50 提醒（不是 08:30）", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(0, "21:50"));
    for (const t of [时(0, "22:20"), 时(1, "12:00"), 时(2, "12:00"), 时(3, "08:30"), 时(3, "08:49")]) expect(await 超时转扫一遍(t), String(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "08:50"))).toMatchObject({ 提醒: 1 });
    expect((await 链(id))!.overdueAt?.getTime()).toBe(时(3, "08:50").getTime());
    // 再 30 分钟再提醒、再 30 分钟收回
    expect(await 超时转扫一遍(时(3, "09:19"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(3, "09:20"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(3, "09:49"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:50"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("总开关开 + 付费开 + 本人周末开：周六 10:00 分来，10:30 提醒、11:00 再提醒、11:30 收回（周末白天照走）", async () => {
    await 付费(true);
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(1, "10:29"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "10:30"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(1, "11:00"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(1, "11:30"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("总开关开 + 付费开 + 本人关了周末：周六白天扫也不动（扫描不再因休息日整遍跳过，但这人停表）", async () => {
    await 付费(true);
    await 设停表开关(true, S());
    await 存停表设置(甲.id, { 周末: false, 节假日: false }, 时(-5, "09:00"));
    const id = await 分来线索(甲, 时(1, "10:00"));
    for (const t of [时(1, "10:30"), 时(1, "11:30"), 时(2, "12:00")]) expect(await 超时转扫一遍(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 链(id)).toBeNull();
    expect(await 超时转扫一遍(时(3, "08:59"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 提醒: 1 }); // 周六 10:00 起点在休息日 → 周一 08:30 起走 30 分钟
  });

  it("总开关开 + 付费开 + 本人夜间开：周五 21:50 分来，夜里照走，22:20 提醒", async () => {
    await 付费(true);
    await 设停表开关(true, S());
    await 存停表设置(甲.id, { 夜间: true }, 时(-5, "09:00"));
    await 分来线索(甲, 时(0, "21:50"));
    expect(await 超时转扫一遍(时(0, "22:19"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(0, "22:20"))).toMatchObject({ 提醒: 1 });
  });

  it("本人关了「接收新线索」：停表，已走的分钟保留，重新打开后接着走（不重新计时）", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(-1, "10:00"));
    await 存停表设置(甲.id, { 接收: false }, 时(-1, "10:10")); // 已走 10 分钟
    expect(await 超时转扫一遍(时(-1, "11:00"))).toMatchObject({ 提醒: 0 });
    expect(await 链(id)).toBeNull();
    await 存停表设置(甲.id, { 接收: true }, 时(-1, "14:00"));
    expect(await 超时转扫一遍(时(-1, "14:19"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(-1, "14:20"))).toMatchObject({ 提醒: 1 }); // 剩 20 分钟
  });

  it("在途：总开关打开时刻 S 之前已发的提醒，下一步（再提醒）照旧算法走完（落在夜里 = 周一 08:30），不被改成停表累计（08:45）", async () => {
    const id = await 分来线索(甲, 时(0, "20:45"));
    expect(await 超时转扫一遍(时(0, "21:45"))).toMatchObject({ 提醒: 1 }); // 总开关还关着：旧口径 21:45 提醒
    await 设停表开关(true, 时(0, "21:50")); // S 在提醒之后
    for (const t of [时(0, "22:30"), 时(1, "12:00"), 时(3, "08:29")]) expect(await 超时转扫一遍(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1 }); // 旧算法：22:15 落夜里 → 周一 08:30
    expect((await 链(id))!.overdue2At?.getTime()).toBe(时(3, "08:30").getTime());
    // 这一步发在 S 之后，下一步起走引擎：08:30 + 30 = 09:00
    expect(await 超时转扫一遍(时(3, "08:59"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 转出: 1 });
  });

  it("约了回复时间的链：夜里照常（C），总开关开着也 23:30 提醒、00:00 收回；整天不接收的日子仍停", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(-4, "09:00"), { replyEndAt: 时(-4, "22:30") }, false); // 约了回复时间：不是按分配起算
    expect(await 超时转扫一遍(时(-4, "23:29"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(-4, "23:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(时(-3, "00:00"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("首页倒计时（超时时限们）：总开关关 = 周一 08:30（旧）；开 = 周一 08:50（停表累计），提醒发出后转走倒计时按停表算", async () => {
    const id = await 分来线索(甲, 时(0, "21:50"));
    const 时限 = async () => (await 超时时限们([{ id, 接手于: 时(0, "21:50") }], 时(0, "22:30"))).get(id);
    expect(await 时限()).toEqual({ 种: "超时", 截止: 时(3, "08:30") });
    await 设停表开关(true, S());
    expect(await 时限()).toEqual({ 种: "超时", 截止: 时(3, "08:50") });
    expect(await 超时转扫一遍(时(3, "08:50"))).toMatchObject({ 提醒: 1 });
    // 提醒发出后：再提醒 09:20、收回 09:50
    expect((await 超时时限们([{ id, 接手于: 时(0, "21:50") }], 时(3, "08:51"))).get(id)).toEqual({ 种: "转走", 截止: 时(3, "09:50") });
  });

  it("盘点超时链：总开关开着，下一步按停表算（周五 21:50 分来，周六盘点 = 还没到点）", async () => {
    await 设停表开关(true, S());
    await 分来线索(甲, 时(0, "21:50"));
    const 行们 = await 盘点超时链(时(1, "12:00"));
    expect(行们.find((r) => r.ownerId === 甲.id)?.下一步).toBeNull();
    const 周一 = await 盘点超时链(时(3, "08:50"));
    expect(周一.find((r) => r.ownerId === 甲.id)?.下一步).toBe("提醒");
    void 首条步后;
  });
});

describe("T-0423 审后修复①：停表中的人首页倒计时显示「停表中」，不显示旧口径时刻", () => {
  it("超时时限们：总开关开、本人关了接收 → 截止 = null（停表中）；总开关关 = 旧时刻（逐字节照旧）", async () => {
    const id = await 分来线索(甲, 时(-1, "10:00"));
    await 存停表设置(甲.id, { 接收: false }, 时(-1, "10:10"));
    const 时限 = async () => (await 超时时限们([{ id, 接手于: 时(-1, "10:00") }], 时(-1, "11:00"))).get(id);
    expect(await 时限()).toEqual({ 种: "超时", 截止: 时(-1, "10:30") }); // 关着：旧口径
    await 设停表开关(true, S());
    expect(await 时限()).toEqual({ 种: "超时", 截止: null }); // 开着、这位停表中：不给时刻
    await 存停表设置(甲.id, { 接收: true }, 时(-1, "12:00"));
    expect((await 超时时限们([{ id, 接手于: 时(-1, "10:00") }], 时(-1, "12:05"))).get(id)?.截止).toEqual(时(-1, "12:20")); // 恢复接收：剩 20 分钟
  });

  it("我超时未跟进的：提醒已发、转走倒计时中本人关了接收 → 停表中 = true、转走于 = null；总开关关 = 旧转走时刻、没有停表中", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(-1, "10:00"));
    expect(await 超时转扫一遍(时(-1, "10:30"))).toMatchObject({ 提醒: 1 });
    await 存停表设置(甲.id, { 接收: false }, 时(-1, "10:40"));
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(时(-1, "11:00"));
      const 条 = (await 我超时未跟进的(甲.id)).find((x) => x.id === id)!;
      expect(条.停表中).toBe(true);
      expect(条.转走于).toBeNull();
      await 设停表开关(false, 时(-1, "11:00"));
      const 旧 = (await 我超时未跟进的(甲.id)).find((x) => x.id === id)!;
      expect(旧.停表中).toBeUndefined();
      expect(旧.转走于).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe("T-0423 审后修复②：超时转扫一遍开头兜底扫管理员暂停", () => {
  it("手拨暂停后关掉「线索分配」规则：下一遍扫描把暂停翻回，钟恢复接着走（剩 20 分钟 = 11:20 提醒）", async () => {
    await 设停表开关(true, S());
    await 分来线索(甲, 时(-1, "10:00"));
    const 表 = (甲暂停: boolean) => ({ [老板.id]: "禁止", [甲上级.id]: "禁止", [丙.id]: "禁止", ...(甲暂停 ? { [甲.id]: "暂停" } : {}) });
    await setSetting(自动分配不参与key, 表(true));
    invalidateSettingsCache();
    expect(await 超时转扫一遍(时(-1, "10:10"))).toMatchObject({ 提醒: 0 }); // 暂停那一刻起停表（扫描里兜底追加版本）
    expect(await 超时转扫一遍(时(-1, "10:50"))).toMatchObject({ 提醒: 0 });
    await setSetting(规则.线索分配.key, false); // 规则关掉：没有任何「拨动暂停」的动作，只能靠兜底扫描
    invalidateSettingsCache();
    expect(await 超时转扫一遍(时(-1, "11:00"))).toMatchObject({ 提醒: 0 });
    const 末 = (await 读停表版本(甲.id, 时(-1, "11:01"), { 只读: true })).at(-1)!;
    expect(末.上下文.设置.接收).toBe(true);
    expect(await 超时转扫一遍(时(-1, "11:19"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(-1, "11:20"))).toMatchObject({ 提醒: 1 });
  });
});

describe("T-0423 审后修复③④⑤⑥⑦", () => {
  it("③ S 落在 分来 与 第一次提醒 之间：提醒正文的转走时刻按引擎算（周一 09:15），不是旧算法的 09:00；后面的步也按引擎走", async () => {
    await 分来线索(甲, 时(0, "21:15"));
    await 设停表开关(true, 时(0, "21:40"));
    expect(await 超时转扫一遍(时(0, "21:45"))).toMatchObject({ 提醒: 1 }); // 前一步（分来）早于 S：旧算法 21:45
    await 等通知推完();
    const 话 = (await prisma.entNotice.findMany({ where: { userId: 甲.id } })).map((n) => n.body ?? "").join("\n");
    expect(话).toContain("09:15 前");
    expect(话).not.toContain("09:00 前");
    expect(await 超时转扫一遍(时(3, "08:44"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(时(3, "08:45"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(3, "09:14"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:15"))).toMatchObject({ 转出: 1 });
  });

  it("④ S 之后照旧发 E-978 5B 晨提醒：21:50 的再提醒 + 30 分钟落夜里，周一 08:30 先晨提醒、09:00 才转（不是 08:50 直接转）", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(0, "20:50"));
    expect(await 超时转扫一遍(时(0, "21:20"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(0, "21:50"))).toMatchObject({ 提醒: 1 });
    for (const t of [时(0, "22:30"), 时(1, "12:00"), 时(2, "12:00"), 时(3, "08:29")]) expect(await 超时转扫一遍(t), String(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1, 转出: 0 }); // 晨提醒
    expect((await 链(id))!.overdue2At?.getTime()).toBe(时(3, "08:30").getTime());
    expect(await 超时转扫一遍(时(3, "08:59"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("④ 停表中的人不发晨提醒：周一早上关着接收，08:30 什么都不发，重新接收那一刻才发晨提醒（还是不直接转）", async () => {
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(0, "20:50"));
    await 超时转扫一遍(时(0, "21:20"));
    await 超时转扫一遍(时(0, "21:50"));
    await 存停表设置(甲.id, { 接收: false }, 时(1, "10:00"));
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    await 存停表设置(甲.id, { 接收: true }, 时(3, "09:30"));
    expect(await 超时转扫一遍(时(3, "09:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect((await 项目(id)).ownerId).toBe(甲.id);
  });

  it("⑤ 一遍扫描里同一个人的停表版本只读一次（3 条链 = 1 次，不是 3 次）", async () => {
    await 设停表开关(true, S());
    await 存停表设置(甲.id, { 夜间: true }, 时(-5, "09:00"));
    for (const m of ["10:00", "10:01", "10:02"]) await 分来线索(甲, 时(-1, m));
    读版本次数.n = 0;
    expect(await 超时转扫一遍(时(-1, "10:40"))).toMatchObject({ 提醒: 3 });
    const 按人读 = 读版本次数.n;
    expect(按人读).toBe(1);
  });

  it("⑥ 总开关关着：手拨暂停 / 回收的追加版本一行都不写；开着照写", async () => {
    await setSetting(自动分配不参与key, { [甲.id]: "暂停" });
    invalidateSettingsCache();
    expect(await 同步管理员暂停([甲.id], 时(-1, "10:00"))).toBe(0);
    expect(await 查完再写((tx) => 手拨后追加版本(tx, 甲.id, "暂停", 时(-1, "10:00")))).toBe(false);
    expect(await prisma.entReceiveVersion.count({ where: { userId: 甲.id } })).toBe(0);
    await 设停表开关(true, S());
    expect(await 同步管理员暂停([甲.id], 时(-1, "10:00"))).toBe(1);
  });

  it("审后2⑤ 同一遍两条到点、第 1 条转走触发回收上限暂停 → 第 2 条留在甲手上（缓存不吃旧版本）", async () => {
    await 设停表开关(true, S());
    await setSetting(回收上限key, { 超时: 1, 沉睡: null, 能自领公海: false, 启用于: 时(-5, "00:00").toISOString() });
    invalidateSettingsCache();
    const a = await 分来线索(甲, 时(0, "10:00"));
    const b = await 分来线索(甲, 时(0, "10:01"));
    expect(await 超时转扫一遍(时(0, "10:31"))).toMatchObject({ 提醒: 2 });
    expect(await 超时转扫一遍(时(0, "11:02"))).toMatchObject({ 提醒: 2 }); // 再提醒
    const r = await 超时转扫一遍(时(0, "11:32"));
    expect(r).toMatchObject({ 转出: 1 });
    const 主人们 = [(await 项目(a)).ownerId, (await 项目(b)).ownerId];
    expect(主人们.filter((x) => x === 甲.id)).toHaveLength(1);
    expect(await prisma.entReceiveVersion.count({ where: { userId: 甲.id } })).toBeGreaterThan(0);
  });

  it("审后2④ 周末接收的人（付费档）：周五 21:50 再提醒 → 周六第一个接收时刻 08:30 晨提醒、09:00 才转（不拖到周一）", async () => {
    await 付费(true);
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(0, "20:50"));
    expect(await 超时转扫一遍(时(0, "21:20"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(0, "21:50"))).toMatchObject({ 提醒: 1 });
    expect(await 超时转扫一遍(时(1, "08:29"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(1, "08:30"))).toMatchObject({ 提醒: 1, 转出: 0 }); // 晨提醒
    expect((await 链(id))!.overdue2At?.getTime()).toBe(时(1, "08:30").getTime());
    expect(await 超时转扫一遍(时(1, "08:59"))).toMatchObject({ 转出: 0 });
    expect(await 超时转扫一遍(时(1, "09:00"))).toMatchObject({ 转出: 1 });
    expect((await 项目(id)).ownerId).toBe(乙.id);
  });

  it("审后2④ 付费档但本人周末假日都不接收：照旧周一 08:30 晨提醒、09:00 转", async () => {
    await 付费(true);
    await 存停表设置(甲.id, { 周末: false, 节假日: false }, 时(-5, "09:00"));
    await 设停表开关(true, S());
    const id = await 分来线索(甲, 时(0, "20:50"));
    await 超时转扫一遍(时(0, "21:20"));
    await 超时转扫一遍(时(0, "21:50"));
    for (const t of [时(1, "08:30"), 时(1, "12:00"), 时(2, "12:00"), 时(3, "08:29")]) expect(await 超时转扫一遍(t), String(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect((await 链(id))!.overdue2At?.getTime()).toBe(时(3, "08:30").getTime());
    expect(await 超时转扫一遍(时(3, "09:00"))).toMatchObject({ 转出: 1 });
  });

  it("⑦ 开过再关（S 已记、开关关）：和从没开过一样逐字节照旧——周五 21:50 分来，周一 08:30 就提醒（不是停表累计的 08:50）", async () => {
    await 设停表开关(true, S());
    await 设停表开关(false, 时(-5, "09:00"));
    const id = await 分来线索(甲, 时(0, "21:50"));
    for (const t of [时(0, "22:20"), 时(1, "12:00"), 时(2, "12:00"), 时(3, "08:29")]) expect(await 超时转扫一遍(t), String(t)).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(时(3, "08:30"))).toMatchObject({ 提醒: 1 });
    expect((await 链(id))!.overdueAt?.getTime()).toBe(时(3, "08:30").getTime());
  });
});
