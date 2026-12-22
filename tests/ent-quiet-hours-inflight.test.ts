/**
 * T-0469 补：改免打扰时段时已经在计时的线索、当天发过的早间提醒。钉的是：
 *   - 改之前就在计时的线索：不早于提醒里写明的时刻收回（改早结束、改晚开始、连改几次、关掉开关、按人停表开着都一样）；新来的按新时段
 *   - 结束改晚：先发收回前那次提醒，再过 30 分钟才收回；客户回收要等三次预告都发过
 *   - 当天早间提醒发过，再改早 / 改晚都不重发，各类各自去重
 *   - 改设置后设置缓存还没换掉的那几秒里领的线索，也按写明的时刻收
 * 时钟全部注入；日子从固定毫秒往前找一个整齐的周一推出来，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 注入待认领起点 } from "./helpers/pending-claim-start";
import { getSetting, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 超时转扫一遍, 超时转生效key, 超时通知种类, 超时时限们 } from "@/lib/enterprise/reply-overdue";
import { 设接收时钟, 接收现在 } from "@/lib/enterprise/receive-clock";
import { 刷新公司自定日, 北京日, 是工作日, 设免打扰, 设公司自定日, 读免打扰, 在途算, 在用免打扰 } from "@/lib/enterprise/cn-workday";
import { 时段缓存毫秒, 旧免打扰key } from "@/lib/enterprise/quiet-hours";
import { 钟上待认领提醒 } from "@/lib/enterprise/pending-claim-remind";
import { 待认领提醒开关key, 待认领提醒起点key } from "@/lib/enterprise/pending-claim-remind-core";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上待裁提醒, 钟上手工退回提醒 } from "@/lib/enterprise/objection-remind";
import { 设停表开关 } from "@/lib/enterprise/stop-clock-settings";
import { 补建批次 } from "@/lib/project/system-created";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 设规则 } from "@/app/(app)/settings/org-actions";
import { 设免打扰时段 } from "@/app/(app)/settings/quiet-actions";

const 天 = 86_400_000;
/** 整齐的周一：往后 7 天周一到周五都上班、周末都休息 */
const 周一 = (() => {
  for (let t = 1_760_000_000_000, i = 0; i < 400; i++, t -= 天) {
    const 们 = Array.from({ length: 7 }, (_, n) => 北京日(new Date(t + n * 天)));
    if (new Date(`${们[0]}T00:00:00Z`).getUTCDay() === 1 && 们.every((d, n) => 是工作日(d) === n < 5)) return 们[0]!;
  }
  throw new Error("找不到整齐的周一");
})();
const 钟 = (n: number, hm: string) => new Date(new Date(`${周一}T${hm}:00+08:00`).getTime() + n * 天);
const 默认 = { 起: 22, 止: 8.5 };

type 人 = { id: string; name: string };
let 管一: 人, 甲: 人, 乙: 人, 上级: 人;
const 造人 = async (名: string, bizRole: string, line: string | null, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: 名, name: 名, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line, managerId: managerId ?? null } });
  return { id: u.id, name: 名 };
};
const 当 = (u: 人) => { 登录.user = { ...登录.user, id: u.id, name: u.name, email: u.name }; };
const 原接收 = 接收现在();

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  设公司自定日([]);
  设免打扰(undefined);
  管一 = await 造人("管一", "director", null);
  上级 = await 造人("上级", "sales_mgr", "内贸");
  甲 = await 造人("甲", "sales", "内贸", 上级.id);
  乙 = await 造人("乙", "sales", "内贸", 上级.id);
  当(管一);
});
afterEach(async () => {
  await 等通知推完();
  设接收时钟(() => new Date(原接收));
  设免打扰(undefined);
  设公司自定日([]);
  vi.unstubAllEnvs();
  忘掉企业版范围();
  invalidateSettingsCache();
});


/** 市场分给甲的一条线索（周一 hm 拿到）；约 = 客户约定的回复时间 */
let 序 = 0;
const 造线索 = async (于: Date, 约?: Date) => {
  const c = await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: 甲.id, creatorId: 管一.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 于, ...(约 ? { replyStartAt: 约, replyEndAt: 约 } : {}) } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 管一.id, kind: "transfer", fromOwnerId: 管一.id, toOwnerId: 甲.id, reason: "分配方式：自动分配", at: 于, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲.id, fromUserId: 管一.id, byUserId: 管一.id, month: 周一.slice(0, 7), counted: true, createdAt: 于 } });
  return p.id;
};
const 开分配 = async () => {
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [管一.id]: "禁止", [上级.id]: "禁止" });
  await setSetting(超时转生效key, 钟(-1, "00:00").toISOString());
  invalidateSettingsCache();
};
const 扫 = (t: Date) => { 设接收时钟(() => new Date(t)); return 超时转扫一遍(t); };
const 改 = async (t: Date, 时段: { 起: number; 止: number }) => { 设接收时钟(() => new Date(t)); expect(await 设免打扰时段(时段, 默认)).toMatchObject({ ok: true }); await 刷新公司自定日(true); };
const 在谁 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id }, select: { ownerId: true } })).ownerId;
const 正文们 = async (id: string) => (await prisma.entNotice.findMany({ where: { userId: 甲.id, kind: 超时通知种类, dedupeKey: { contains: id } }, orderBy: { createdAt: "asc" }, select: { body: true } })).map((x) => x.body ?? "");
/** 从 n 日 hm 起每 10 分钟扫一遍到 末（含），回这条被收回的时刻（HH:MM，没收回 = null）和各次提醒发出的时刻 */
const 走到收回 = async (id: string, 从: Date, 末: Date) => {
  const 提: string[] = [];
  for (let t = 从.getTime(); t <= 末.getTime(); t += 10 * 60_000) {
    const 点 = new Date(t + 8 * 3_600_000).toISOString().slice(11, 16);
    const 前 = (await 正文们(id)).length;
    await 扫(new Date(t));
    if ((await 在谁(id)) !== 甲.id) return { 收回: 点, 提 };
    if ((await 正文们(id)).length > 前) 提.push(点);
  }
  return { 收回: null, 提 };
};

describe("改时段时已经在计时的线索", () => {
  beforeEach(开分配);
  /** 20:40 拿到、21:10 第一次提醒，正文写明次日 09:00 前 */
  const 写明九点 = async () => {
    const id = await 造线索(钟(0, "20:40"));
    await 扫(钟(0, "21:10"));
    const 文 = await 正文们(id);
    expect(文).toHaveLength(1);
    expect(文[0]).toContain("09:00 前");
    return id;
  };
  for (const [名, 时段们] of [
    ["结束改早到 07:00", [{ 起: 22, 止: 7 }]],
    ["开始改晚到 23:30（22:10 已不在新时段里）", [{ 起: 23.5, 止: 8.5 }]],
    ["开始改早、结束改早（新时段的结束落在旧时段里）", [{ 起: 21.5, 止: 8 }]],
    ["连改两次", [{ 起: 23, 止: 7 }, { 起: 0, 止: 6 }]],
  ] as const) it(`${名}：08:30 才发收回前那次提醒，09:00 才收回`, async () => {
    const id = await 写明九点();
    for (const m of 时段们) await 改(钟(0, "21:20"), m);
    const r = await 走到收回(id, 钟(0, "21:30"), 钟(1, "10:00"));
    expect(r.收回).toBe("09:00");
    expect(r.提.at(-1)).toBe("08:30");
  });

  it("结束改晚到 09:30：先 09:30 提醒，10:00 才收回（收回等提醒发出满 30 分钟）", async () => {
    const id = await 写明九点();
    await 改(钟(0, "21:20"), { 起: 22, 止: 9.5 });
    expect(await 走到收回(id, 钟(0, "21:30"), 钟(1, "11:00"))).toEqual({ 收回: "10:00", 提: ["21:40", "09:30"] });
  });

  it("早上提醒已发、写明 09:00，再把结束改晚到 12:00：重新提醒一次，12:30 才收回", async () => {
    const id = await 写明九点();
    await 走到收回(id, 钟(0, "21:30"), 钟(1, "08:30"));
    await 改(钟(1, "08:40"), { 起: 22, 止: 12 });
    const r = await 走到收回(id, 钟(1, "08:50"), 钟(1, "13:00"));
    expect(r.收回 === null || r.收回 >= "12:00").toBe(true);
    expect(r.收回).toBe("12:30");
  });

  it("关掉「免打扰」开关：在计时的照样等到 09:00", async () => {
    const id = await 写明九点();
    设接收时钟(() => 钟(0, "21:20"));
    expect(await 设规则(false, "免打扰")).toEqual({ ok: true });
    await 刷新公司自定日(true);
    expect((await 走到收回(id, 钟(0, "21:30"), 钟(1, "10:00"))).收回).toBe("09:00");
  });

  it("约了回复时间的线索（1 小时 + 30 分钟）：写明 09:00 的，结束改早也不提前", async () => {
    const id = await 造线索(钟(0, "15:00"), 钟(0, "20:40"));
    await 扫(钟(0, "21:40"));
    expect((await 正文们(id)).at(-1)).toContain("09:00 前");
    await 改(钟(0, "21:50"), { 起: 23, 止: 7 });
    const r = await 走到收回(id, 钟(0, "22:00"), 钟(1, "10:00"));
    expect(r).toEqual({ 收回: "09:00", 提: ["08:30"] });
  });

  it("按人停表开着：同样不早于写明的 09:00", async () => {
    await 设停表开关(true, 钟(-1, "00:00"));
    const id = await 写明九点();
    await 改(钟(0, "21:20"), { 起: 23, 止: 7 });
    expect((await 走到收回(id, 钟(0, "21:30"), 钟(1, "10:00"))).收回).toBe("09:00");
  });

  it("首页倒计时跟着写明的时刻；改之后才拿到的线索按新时段", async () => {
    const id = await 写明九点();
    await 改(钟(0, "21:20"), { 起: 22, 止: 7 });
    expect((await 超时时限们([{ id, 接手于: 钟(0, "20:40") }], 钟(0, "21:25"))).get(id)?.截止).toEqual(钟(1, "09:00"));
    const 新 = await 造线索(钟(0, "21:30"));
    const r = await 走到收回(新, 钟(0, "21:40"), 钟(1, "10:00"));
    expect(r.提).toEqual(["07:00", "07:30"]);
    expect(r.收回).toBe("08:00");
  });

  it("夜里关开关后几秒领的线索（进程里还是旧时段）：截止按旧时段写，也按旧时段收；缓存换掉以后领的当晚就收", async () => {
    const 点 = (秒: number) => new Date(钟(0, "22:05").getTime() + 秒 * 1000);
    const 在 = (t: Date) => { 设接收时钟(() => new Date(t)); vi.spyOn(Date, "now").mockReturnValue(t.getTime()); };
    let id: string;
    try {
      在(点(-2));
      await 刷新公司自定日(true);
      在(点(0));
      expect(await 设规则(false, "免打扰")).toEqual({ ok: true });
      在(点(3));
      id = await 造线索(点(3));
      expect((await 超时时限们([{ id, 接手于: 点(3) }], 点(3))).get(id)?.截止).toEqual(钟(1, "09:00"));
      expect(读免打扰().开着).toBe(true); // 真的还是旧的那份
    } finally { vi.restoreAllMocks(); }
    await 刷新公司自定日(true);
    expect(读免打扰().开着).toBe(false);
    const 新 = await 造线索(点(15));
    const 晚 = await 走到收回(新, 钟(0, "22:10"), 钟(0, "23:50"));
    expect(晚.收回).not.toBeNull();
    expect(await 走到收回(id, 钟(1, "00:00"), 钟(1, "10:30"))).toEqual({ 收回: "10:00", 提: ["09:00", "09:30"] });
  });

  it("放宽的几秒 = 设置缓存时长，多 1 毫秒都不算在途", () => {
    const 改于 = 钟(0, "22:05").getTime();
    设免打扰(默认, false, [{ ...默认, 开着: true, 改于 }]);
    const 份 = (差: number) => 在途算(new Date(改于 + 差), () => 在用免打扰().length);
    expect([份(0), 份(时段缓存毫秒), 份(时段缓存毫秒 + 1)]).toEqual([2, 2, 1]);
  });

  it("来回拨同一个开关：一样的旧时段只留最晚那一份，不把别的旧时段挤掉", async () => {
    await 改(钟(0, "12:00"), { 起: 23, 止: 7 });
    for (let i = 0; i < 24; i++) { 设接收时钟(() => 钟(0, `13:${10 + i}`)); expect(await 设规则(i % 2 === 1, "免打扰")).toEqual({ ok: true }); }
    expect(await getSetting(旧免打扰key)).toEqual([
      { 开着: true, ...默认, 改于: 钟(0, "12:00").getTime() },
      { 开着: true, 起: 23, 止: 7, 改于: 钟(0, "13:32").getTime() },
      { 开着: false, 起: 23, 止: 7, 改于: 钟(0, "13:33").getTime() },
    ]);
  });
});

describe("早间提醒：当天发过的不因改时段重发，预告没发不回收", () => {
  const 造异议 = (id: string, 态: string, 裁?: Date) => prisma.entTransferObjection.create({ data: {
    ownerLogId: id, customerId: id, kind: "客户", targetKey: id, targetName: id, objectorUserId: 甲.id, operatorUserId: 上级.id, toOwnerId: 乙.id,
    status: 态, expiresAt: 钟(60, "00:00"), reason: "在跟", submittedAt: 钟(-30, "10:00"), ...(裁 ? { judgedAt: 裁, judgedById: 管一.id, judgeNote: "撤回" } : {}),
  } });
  const 三态起 = async (天数: number) => {
    await prisma.customer.create({ data: { name: "客户三", phone: "", salesOwnerId: 甲.id, createdAt: 钟(-天数 - 30, "10:00") } });
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 北京日(钟(-天数, "12:00")) }, 三态: { ...默认三态规则, 开: true } });
  };

  it("每日汇总、待裁定、待手工退回、待认领：08:30 发过，改到 10:00、07:00 都不发第二次", async () => {
    await 三态起(90);
    await 造异议("裁一", "待裁定");
    await 造异议("退一", "待手工退回", 钟(-30, "10:00"));
    注入待认领起点({ 补建: 钟(-60, "00:00") });
    await setSetting(待认领提醒开关key, true);
    await setSetting(待认领提醒起点key, 钟(-14, "12:00").toISOString());
    const c = await prisma.customer.create({ data: { name: "客户补", phone: "", salesOwnerId: 甲.id } });
    await prisma.project.create({ data: { customerId: c.id, name: "补一", phase: "线索", node: "潜客培育", ownerId: 甲.id, creatorId: "system", importBatch: 补建批次, createdAt: 钟(-20, "12:00") } });
    await 三态夜扫(钟(0, "00:10"));
    const 头们 = ["tri-daily:", "objection-remind:", "objection-manual-return:", "pcr:"];
    const 数 = () => Promise.all(头们.map((h) => prisma.entNotice.count({ where: { dedupeKey: { startsWith: h } } })));
    const 跑 = async (t: Date) => { for (const f of [钟上三态提醒, 钟上待裁提醒, 钟上手工退回提醒, 钟上待认领提醒]) await f(t); await 等通知推完(); };
    await 跑(钟(0, "08:29"));
    expect(await 数()).toEqual([0, 0, 0, 0]);
    await 跑(钟(0, "08:30"));
    const 首 = await 数();
    expect(首.map((n) => n > 0)).toEqual([true, true, true, true]);
    await 改(钟(0, "08:40"), { 起: 22, 止: 10 });
    await 跑(钟(0, "10:00"));
    expect(await 数()).toEqual(首);
    await 改(钟(0, "10:10"), { 起: 22, 止: 7 });
    await 跑(钟(0, "10:20"));
    expect(await 数()).toEqual(首);
  });

  it("结束改到 12:00：客户「即将回收」预告 12:00 才发；三次预告没发够、最后一次没满间隔都不进公海", async () => {
    await 三态起(210); // 天数早已到进公海那天，但一次预告都没发过
    await 改(钟(-1, "12:00"), { 起: 22, 止: 12 });
    const 三 = await prisma.customer.findFirstOrThrow({ where: { name: "客户三" } });
    const 发于: number[] = [];
    let 收于: number | null = null;
    for (let n = 0; n <= 32 && 收于 === null; n++) {
      await 三态夜扫(钟(n, "00:10"));
      if (await prisma.customerPool.findFirst({ where: { customerId: 三.id } })) { 收于 = n; break; }
      expect(await 钟上三态提醒(钟(n, "08:30"))).toBeNull();
      const 前 = (await prisma.entCustomerClock.findUnique({ where: { customerId: 三.id } }))?.noticeCount ?? 0;
      await 钟上三态提醒(钟(n, "12:00"));
      if (((await prisma.entCustomerClock.findUnique({ where: { customerId: 三.id } }))?.noticeCount ?? 0) > 前) 发于.push(n);
    }
    expect(发于).toEqual([0, 10, 20]);
    expect(收于).toBe(30);
  });
});
