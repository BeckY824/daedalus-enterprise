/**
 * T-0701：设置页「功能开关」里加「按人停表」总开关（原来只有代码函数 设停表开关 能写，设置页没入口），接收日历是它的子开关。
 * 核：开关表有、接收日历挂在它下面；只有系统管理员能拨（同组开关同一道门）；写的是原来那个函数（接管起点 + 档位记录一并写）；
 *     拨一次记一条操作日志（同值重复拨不记）；先后两人拨以后写为准、各记一条；设置页开关现状带出它实际生效的值。
 * 数据都是编的；时钟用注入的（设接收时钟），不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 开关现状, 读开关改动 } from "@/app/(app)/settings/switch-actions";
import { 设停表总开关 } from "@/app/(app)/settings/stop-clock-switch-actions";
import { 开关of, 开关后果of, 父关着打不开 } from "@/lib/enterprise/switch-table";
import { 停表开着, 读停表起, 停表开关key, 停表起key } from "@/lib/enterprise/stop-clock-settings";
import { 档位记key } from "@/lib/enterprise/receive-tier";
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 清能力缓存 } from "@/lib/capability-store";

let 系统甲: string, 系统乙: string, 销售: string, 销管: string;
let 现 = new Date(2_000_000_000_000);
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 值 = async () => { const r = await 开关现状(); if (!r.ok) throw new Error(r.error); return r.值 as Record<string, boolean>; };
const 日志 = () => prisma.auditLog.findMany({ where: { entityId: 停表开关key }, orderBy: { at: "asc" } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  现 = new Date(2_000_000_000_000);
  设接收时钟(() => 现);
  const 建人 = async (email: string, bizRole: string, role: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  系统甲 = await 建人("sysa", "director", "ADMIN");
  系统乙 = await 建人("sysb", "director", "ADMIN");
  销售 = await 建人("s", "sales", "SALES");
  销管 = await 建人("m", "sales_manager", "MANAGER");
  当(系统甲, "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); 设接收时钟(null); 清能力缓存(); });

describe("开关表和设置页卡片", () => {
  it("开关表有「按人停表」：线索组、默认关、打开 / 关掉都先说后果；接收日历挂在它下面（父关着只拦打开）", () => {
    const s = 开关of.stop_clock;
    expect(s, "开关表缺 stop_clock").toBeDefined();
    expect(s).toMatchObject({ 名: "按人停表", g: "lead", 默认: false });
    expect(s.关不问, "关掉影响全员的计时，要先说后果").toBeFalsy();
    expect(开关后果of("stop_clock", true, {}).后果.map((x) => x.话).join("")).toContain("在途计时从此刻起按各人设置算，之前已走的分钟保留");
    expect(开关of.receive_calendar.parent).toBe("stop_clock");
    expect(父关着打不开(s.名)).toContain("按人停表");
  });
  it("设置页卡片渲了它：拨块 + testid + 锚；放在接收日历前面；走新动作", () => {
    const 源 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/settings/seg/FeatureSwitches.tsx"), "utf8");
    expect(源).toContain('键: "stop_clock"');
    expect(源).toContain('data-set-id="org.switch.stop_clock"');
    expect(源).toContain('testid: "feat-switch-stop-clock"');
    expect(源).toContain("设停表总开关(v)");
    expect(源.indexOf('键: "stop_clock"')).toBeLessThan(源.indexOf('键: "receive_calendar"'));
  });
});

describe("拨它：谁能拨、写什么、日志", () => {
  it("系统管理员打开：总开关 = true、接管起点 = 此刻（注入时钟）、档位记录第一格写入、日志一条；设置页开关现状跟着变", async () => {
    expect((await 值()).stop_clock).toBe(false);
    expect(await 停表开着()).toBe(false);
    expect(await 设停表总开关(true)).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await 停表开着()).toBe(true);
    expect((await 读停表起())?.getTime(), "接管起点 = 注入的此刻").toBe(现.getTime());
    expect(await prisma.setting.findUnique({ where: { key: 档位记key } }), "档位记录第一格").not.toBeNull();
    expect((await 值()).stop_clock).toBe(true);
    const 们 = await 日志();
    expect(们).toHaveLength(1);
    expect(们[0].userId).toBe(系统甲);
    expect(们[0].summary).toBe("打开按人停表");
    expect(JSON.parse(们[0].detail ?? "{}"), "日志带改前 / 改后值（P-全局-16）").toMatchObject({ 前: false, 后: true });
  });
  it("销售、销售管理拒绝：开关不动、起点不写、没有日志", async () => {
    for (const [id, role] of [[销售, "SALES"], [销管, "MANAGER"]] as const) {
      当(id, role);
      const r = await 设停表总开关(true);
      expect(r.ok, `${role} 应被拒`).toBe(false);
      expect(r).toMatchObject({ error: expect.stringContaining("系统管理员") });
    }
    invalidateSettingsCache();
    expect(await 停表开着()).toBe(false);
    expect(await prisma.setting.findUnique({ where: { key: 停表起key } })).toBeNull();
    expect(await 日志()).toHaveLength(0);
  });
  it("已开再点打开：不重写起点（在途钟不被重新当成「开启前」）、不重复记日志；非布尔参数拒绝", async () => {
    await 设停表总开关(true);
    const 起1 = (await 读停表起())!.getTime();
    现 = new Date(现.getTime() + 3_600_000);
    expect(await 设停表总开关(true)).toEqual({ ok: true });
    invalidateSettingsCache();
    expect((await 读停表起())!.getTime(), "起点不动").toBe(起1);
    expect(await 日志()).toHaveLength(1);
    expect((await 设停表总开关("x" as unknown as boolean)).ok).toBe(false);
  });
  it("关回：总开关 = false，起点留着，日志再多一条「关掉」；再打开起点换成新的此刻", async () => {
    await 设停表总开关(true);
    const 起1 = (await 读停表起())!.getTime();
    现 = new Date(现.getTime() + 3_600_000);
    expect(await 设停表总开关(false)).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await 停表开着()).toBe(false);
    expect((await 读停表起())!.getTime()).toBe(起1);
    现 = new Date(现.getTime() + 3_600_000);
    await 设停表总开关(true);
    invalidateSettingsCache();
    expect((await 读停表起())!.getTime(), "再打开 = 新的接管起点").toBe(现.getTime());
    expect((await 日志()).map((x) => x.summary)).toEqual(["打开按人停表", "关掉按人停表", "打开按人停表"]);
  });
  it("两位系统管理员先后拨：后写为准、各一条日志（谁拨的记谁）", async () => {
    当(系统甲, "ADMIN");
    await 设停表总开关(true);
    当(系统乙, "ADMIN");
    await 设停表总开关(false);
    invalidateSettingsCache();
    expect(await 停表开着(), "后写的乙关掉为准").toBe(false);
    const 们 = await 日志();
    expect(们.map((x) => [x.userId, x.summary])).toEqual([[系统甲, "打开按人停表"], [系统乙, "关掉按人停表"]]);
  });
  it("两位同时点打开：不报错、终态是开、起点是有效时刻", async () => {
    const [a, b] = await Promise.all([
      (async () => { 当(系统甲, "ADMIN"); return 设停表总开关(true); })(),
      (async () => { 当(系统乙, "ADMIN"); return 设停表总开关(true); })(),
    ]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    invalidateSettingsCache();
    expect(await 停表开着()).toBe(true);
    expect(await 读停表起()).not.toBeNull();
    expect((await 日志()).length).toBeGreaterThanOrEqual(1);
  });
});

describe("T-0868：说明说实话、开关全览查得到是谁拨的", () => {
  it("开关全览：打开 / 关掉按人停表都写得出是谁、什么动作；没拨过就没有", async () => {
    const 上次 = async () => { const r = await 读开关改动(); if (!r.ok) throw new Error(r.error); return r.上次.stop_clock; };
    expect(await 上次()).toBeUndefined();
    expect(await 设停表总开关(true)).toEqual({ ok: true });
    expect(await 上次()).toMatchObject({ 动作: "打开", 谁: expect.stringMatching(/.+/) });
    expect(await 设停表总开关(false)).toEqual({ ok: true });
    expect(await 上次()).toMatchObject({ 动作: "关掉" });
  });
  it("只开按人停表、没开接收日历：说明写清只认「接收新线索」，设了不接收的日子照样会分到；不再说「原样生效」", () => {
    const 停 = 开关of.stop_clock, 历 = 开关of.receive_calendar;
    expect(停.开后果).not.toContain("原样生效");
    for (const 话 of [停.what, 停.开后果, 历.off]) {
      expect(话).toContain("接收新线索");
      expect(话).toMatch(/照样会分到/);
      expect(话).not.toContain("请假"); // 请假并进「接收新线索」开关，说明里不再提
    }
    // 关着按人停表时周末假日不分给他的，只打开这一个反而会分到：打开前要看得见
    expect(停.开后果).toContain("原来周末假日不分给他的，打开后也会分到");
  });
});
