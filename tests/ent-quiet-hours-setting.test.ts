/**
 * T-0469 免打扰时段可以改（含 T-0672：早间提醒跟着免打扰结束走）。钉的是：
 *   - 设置入口：只有能改后台设置的人能改；填错给人话；两人同时改后存的为准并提示；留操作记录
 *   - 早间几类提醒（每日汇总、扫库、异议、待认领、月通知）的发出时刻 = 免打扰结束，默认 08:30 不变；改了不丢、同一天不重发
 *   - 夜里等着的超时提醒：新旧时段都避开（在途的细测在 ent-quiet-hours-inflight.test.ts）；重启（从库里重读）后不重发
 * 时钟全部注入；日子从固定毫秒往前找一个整齐的周一推出来，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 超时转扫一遍, 超时转生效key, 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 设接收时钟, 接收现在 } from "@/lib/enterprise/receive-clock";
import { 刷新公司自定日, 北京日, 是工作日, 设免打扰, 设公司自定日, 读免打扰, 在夜里, 免打扰key } from "@/lib/enterprise/cn-workday";
import { 过了早间提醒时刻, 早间提醒钟点of } from "@/lib/enterprise/morning-notice-time";
import { 按时段写, 免打扰时段问题 } from "@/lib/enterprise/quiet-hours";
import { 钟上扫库检测, 扫库扫水位键 } from "@/lib/enterprise/scan-notice";
import { 扫库检测开关key } from "@/lib/enterprise/scan-query";
import { 过了提醒时刻 } from "@/lib/enterprise/pending-claim-remind";
import { 过了三态提醒时刻 } from "@/lib/enterprise/tri-state-notice";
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
let 管一: 人, 管二: 人, 甲: 人, 上级: 人;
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
  管二 = await 造人("管二", "director", null);
  上级 = await 造人("上级", "sales_mgr", "内贸");
  甲 = await 造人("甲", "sales", "内贸", 上级.id);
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

describe("改设置", () => {
  it("系统管理员改了立刻生效、存进库、记前后值；没变化不留痕；销售、销售管理改不了", async () => {
    for (const u of [甲, 上级]) { 当(u); expect(await 设免打扰时段({ 起: 23, 止: 7 }, 默认)).toMatchObject({ ok: false }); }
    expect(读免打扰()).toMatchObject(默认);
    当(管一);
    expect(await 设免打扰时段(默认, 默认)).toEqual({ ok: true });
    expect(await prisma.auditLog.count({ where: { entityId: 免打扰key } })).toBe(0);
    expect(await 设免打扰时段({ 起: 23, 止: 7 }, 默认)).toEqual({ ok: true });
    expect(读免打扰()).toEqual({ 开着: true, 起: 23, 止: 7 });
    expect(await getSetting(免打扰key)).toEqual({ 起: 23, 止: 7 });
    const 志 = await prisma.auditLog.findMany({ where: { entityId: 免打扰key } });
    expect(志).toHaveLength(1);
    expect(志[0]!.summary).toContain("22:00–08:30");
    expect(志[0]!.summary).toContain("23:00–07:00");
  });

  it("开关关着时改时段，开关还是关着", async () => {
    await setSetting(规则.免打扰.key, false);
    expect(await 设免打扰时段({ 起: 23, 止: 7 }, 默认)).toEqual({ ok: true });
    expect(读免打扰()).toEqual({ 开着: false, 起: 23, 止: 7 });
    await 刷新公司自定日(true);
    expect(读免打扰()).toEqual({ 开着: false, 起: 23, 止: 7 });
  });

  it("填错给人话、不保存：起止相同、不是整点半点、结束不在 05:00–12:00、超过 16 小时、格式不对", async () => {
    const 错 = async (x: unknown) => { const r = await 设免打扰时段(x as never, 默认); expect(r.ok, JSON.stringify(x)).toBe(false); return r.ok ? "" : r.error; };
    expect(await 错({ 起: 8, 止: 8 })).toContain("不能相同");
    expect(await 错({ 起: 22.25, 止: 8 })).toContain("整点或半点");
    expect(await 错({ 起: 24, 止: 8 })).toContain("整点或半点");
    expect(await 错({ 起: 22, 止: 4.5 })).toContain("05:00 到 12:00");
    expect(await 错({ 起: 22, 止: 12.5 })).toContain("05:00 到 12:00");
    expect(await 错({ 起: 13, 止: 8 })).toContain("16 小时");
    for (const x of [null, {}, { 起: "22", 止: 8 }]) expect(await 错(x)).toContain("整点或半点");
    expect(await getSetting(免打扰key)).toBeFalsy();
    for (const x of [{ 起: 22, 止: 5 }, { 起: 20, 止: 12 }, { 起: 0, 止: 7 }]) expect(免打扰时段问题(x)).toBeNull();
  });

  it("两个管理员同时改：后存的为准，并告诉他刚才别人改成了什么；一样的不提示", async () => {
    expect(await 设免打扰时段({ 起: 23, 止: 7 }, 默认)).toEqual({ ok: true });
    当(管二);
    const r = await 设免打扰时段({ 起: 21, 止: 9 }, 默认);
    expect(r).toMatchObject({ ok: true });
    expect("提示" in r ? r.提示 : "").toContain("23:00–07:00");
    expect(读免打扰()).toMatchObject({ 起: 21, 止: 9 });
    expect(await 设免打扰时段({ 起: 21, 止: 9 }, 默认)).toEqual({ ok: true });
  });

  it("一个改开始、另一个在旧页面上只改结束：两头都留下，带回真存下的（T-1662）", async () => {
    expect(await 设免打扰时段({ 起: 21, 止: 默认.止 }, 默认)).toEqual({ ok: true });
    当(管二);
    const r = await 设免打扰时段({ 起: 默认.起, 止: 8 }, 默认);
    expect(r).toMatchObject({ ok: true, 值: { 起: 21, 止: 8 } });
    expect("提示" in r ? r.提示 : "").toContain("现在是 21:00–08:00");
    expect(读免打扰()).toMatchObject({ 起: 21, 止: 8 });
  });
});

describe("边界", () => {
  it("跨零点 23:00–06:30、不跨零点 00:00–07:00：开始前 1 分钟、开始整点、结束前 1 分钟、结束整点", () => {
    for (const [设, 前, 起, 末, 止] of [
      [{ 起: 23, 止: 6.5 }, "22:59", "23:00", "06:29", "06:30"],
      [{ 起: 0, 止: 7 }, "23:59", "00:00", "06:59", "07:00"],
    ] as const) {
      设免打扰(设);
      expect([前, 起, 末, 止].map((x) => 在夜里(钟(1, x)))).toEqual([false, true, true, false]);
    }
  });
});

describe("早间提醒跟着免打扰结束走", () => {
  it("默认 08:30；改成 07:00 / 09:30 后几类共用的判断一起变；免打扰关着也按设的结束时刻", () => {
    const 过 = (hm: string) => [过了早间提醒时刻, 过了提醒时刻, 过了三态提醒时刻].map((f) => f(钟(0, hm)));
    const 边 = (前: string, 到: string) => { expect(过(前)).toEqual([false, false, false]); expect(过(到)).toEqual([true, true, true]); };
    边("08:29", "08:30");
    设免打扰({ 起: 22, 止: 7 }); 边("06:59", "07:00"); expect(早间提醒钟点of()).toBe("07:00");
    设免打扰({ 起: 22, 止: 9.5 }); 边("09:29", "09:30");
    设免打扰({ 起: 22, 止: 9.5 }, false); 边("09:29", "09:30");
  });

  it("扫库发上级：结束改晚到 09:30，08:30 不发、09:30 发一条；发过后再改早 / 改晚、重启，同一天都不重发", async () => {
    await setSetting(扫库检测开关key, true);
    await setSetting(扫库扫水位键, 北京日(钟(0, "12:00")));
    await prisma.entScanTrigger.create({ data: { day: 北京日(钟(-1, "12:00")), userId: 甲.id, queries: 60, hits: 50 } });
    const 数 = () => prisma.entNotice.count({ where: { userId: 上级.id, kind: "扫库检测" } });
    await 设免打扰时段({ 起: 22, 止: 9.5 }, 默认);
    expect(await 钟上扫库检测(钟(0, "08:30"))).toBeNull();
    expect(await 钟上扫库检测(钟(0, "09:29"))).toBeNull();
    expect((await 钟上扫库检测(钟(0, "09:30")))?.发?.条).toBe(1);
    for (const 止 of [7, 10]) {
      await 设免打扰时段({ 起: 22, 止 }, 默认);
      await 刷新公司自定日(true); // 重启 = 从库里重读
      await 钟上扫库检测(钟(0, "10:00"));
      await 钟上扫库检测(钟(0, "11:00"));
      expect(await 数()).toBe(1);
    }
  });

  it("每个早间入口判时刻前都先从库里读一遍设置（重启后第一遍就按改过的）", () => {
    for (const [f, n] of [["tri-state-notice", 2], ["scan-notice", 1], ["objection-remind", 2], ["objection-judge", 1], ["pending-claim-remind", 1]] as const) {
      const 源 = readFileSync(`src/lib/enterprise/${f}.ts`, "utf8");
      expect(源.match(/await 刷新公司自定日\(\); \/\/ 早间提醒时刻/g) ?? [], f).toHaveLength(n);
    }
  });
});

describe("改时段时正在等的超时提醒", () => {
  /** 市场分给甲的一条线索，周一 21:50 拿到：22:20 该提醒，落夜里 → 默认周二 08:30 */
  const 造 = async () => {
    await setSetting("business", { projectMode: true });
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [管一.id]: "禁止", [管二.id]: "禁止", [上级.id]: "禁止" });
    await setSetting(超时转生效key, 钟(-1, "00:00").toISOString());
    invalidateSettingsCache();
    const 分于 = 钟(0, "21:50");
    const c = await prisma.customer.create({ data: { name: "客户一", phone: "", salesOwnerId: 甲.id } });
    const p = await prisma.project.create({ data: { name: "线索一", customerId: c.id, ownerId: 甲.id, creatorId: 管一.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 分于 } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 管一.id, kind: "transfer", fromOwnerId: 管一.id, toOwnerId: 甲.id, reason: "分配方式：自动分配", at: 分于, fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲.id, fromUserId: 管一.id, byUserId: 管一.id, month: 周一.slice(0, 7), counted: true, createdAt: 分于 } });
  };
  const 扫 = (t: Date) => { 设接收时钟(() => new Date(t)); return 超时转扫一遍(t); };
  const 数 = () => prisma.entNotice.count({ where: { userId: 甲.id, kind: 超时通知种类 } });

  it("当晚把结束改早到 07:00：改之前就在计时的仍按原时段，07:00 不发、08:30 发一次；重启、再扫都不重发", async () => {
    await 造();
    expect((await 扫(钟(0, "22:30"))).提醒).toBe(0);
    await 设免打扰时段({ 起: 22, 止: 7 }, 默认);
    expect((await 扫(钟(1, "07:00"))).提醒).toBe(0);
    expect((await 扫(钟(1, "08:29"))).提醒).toBe(0);
    await 刷新公司自定日(true);
    expect((await 扫(钟(1, "08:30"))).提醒).toBe(1);
    expect((await 扫(钟(1, "08:31"))).提醒).toBe(0);
    expect(await 数()).toBe(1);
  });

  it("改晚到 09:30：08:30 不发、09:30 发一次（不丢）", async () => {
    await 造();
    await 扫(钟(0, "22:30"));
    await 设免打扰时段({ 起: 22, 止: 9.5 }, 默认);
    expect((await 扫(钟(1, "08:30"))).提醒).toBe(0);
    expect((await 扫(钟(1, "09:29"))).提醒).toBe(0);
    expect((await 扫(钟(1, "09:30"))).提醒).toBe(1);
    expect(await 数()).toBe(1);
  });

  it("开始改晚到 23:30：改之前就在计时的当晚不补发，第二天 08:30 发一次", async () => {
    await 造();
    expect((await 扫(钟(0, "22:30"))).提醒).toBe(0);
    await 设免打扰时段({ 起: 23.5, 止: 8.5 }, 默认);
    expect((await 扫(钟(0, "22:31"))).提醒).toBe(0);
    expect((await 扫(钟(1, "08:30"))).提醒).toBe(1);
    expect((await 扫(钟(1, "08:31"))).提醒).toBe(0);
    expect(await 数()).toBe(1);
  });
});

describe("说明文字跟着时段走", () => {
  it("默认一字不变；改了以后开始侧、结束侧的钟点按同样的差挪", () => {
    for (const r of Object.values(规则)) expect(按时段写(r.说明, 默认)).toBe(r.说明);
    const 文 = 按时段写("22:00–08:30 不发，08:30 先提醒、09:00 再收回；21:50 拿到；早 8:30 发", { 起: 23.5, 止: 7 });
    expect(文).toBe("23:30–07:00 不发，07:00 先提醒、07:30 再收回；23:20 拿到；早 07:00 发");
    expect(按时段写("23:00 拿到", { 起: 23.5, 止: 7 })).toBe("00:30 拿到");
  });
});
