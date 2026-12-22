/**
 * T-0427（E-1240 回 四）系统管理员批量开关「接收设置」：真库、真动作；登录人、切换视图是桩。
 * 工作日 / 休息日按公司日历现扫，时刻全是注入的，不写日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 本人不接收名单, 读本人接收, 读本人接收表, 存本人接收 } from "@/lib/enterprise/receive-self";
import { 设停表开关, 加请假, 读请假, 读停表版本, 下一步时刻 } from "@/lib/enterprise/stop-clock-settings";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 批量写接收 } from "@/lib/enterprise/receive-batch";

const 桩 = vi.hoisted(() => ({ 我: { id: "", name: "", email: "", role: "SALES" }, 切换: false }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 桩.我 }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 桩.切换 }));
vi.mock("next/cache", async (原) => ({ ...(await 原<object>()), revalidatePath: () => {} }));
import { 预览批量改接收, 批量改接收 } from "@/app/(app)/settings/receive-actions";

const 时 = 3600_000, 天 = 24 * 时;
async function 找日(休息: boolean): Promise<Date> {
  await 刷新公司自定日();
  for (let i = 0; i < 800; i++) {
    const d = new Date(接收现在().getTime() + i * 天);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
async function 建人(名: string, 角色 = "sales", line: string | null = "内贸", active = true) {
  const id = (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES", active } })).id;
  if (角色) await prisma.entMember.create({ data: { userId: id, bizRole: 角色, line } });
  忘掉企业版范围();
  return id;
}
const 登录 = (id: string, name: string) => { 桩.我 = { id, name, email: name, role: "SALES" }; };
const 日志们 = () => prisma.auditLog.findMany({ where: { summary: { contains: "批量改接收设置" } }, orderBy: { at: "asc" } });

let 管: string;
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  桩.切换 = false;
  管 = await 建人("管理员", "director", null);
  登录(管, "管理员");
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

describe("批量改接收", () => {
  it("关「接收新线索」：选中的都关、只动这一项，没选的不动；自动分配挑人跳过他们；每人一条日志看得出是批量", async () => {
    const a = await 建人("甲"), b = await 建人("乙"), c = await 建人("丙");
    await 存本人接收(b, { 周末假日接收: false });
    const r = await 批量改接收([a, b, a], "接收", false);
    expect(r).toMatchObject({ ok: true, 改了: 2, 跳过: [] });
    expect(await 读本人接收(a)).toEqual({ 接收: false, 周末假日接收: true });
    expect(await 读本人接收(b), "乙的周末那一项保持原样").toEqual({ 接收: false, 周末假日接收: false });
    expect(await 读本人接收表(), "没选的丙不写").not.toHaveProperty(c);
    const 不接 = await 本人不接收名单(await 找日(false));
    expect(不接).toEqual(expect.arrayContaining([a, b]));
    expect(不接).not.toContain(c);
    const 志 = await 日志们();
    expect(new Set(志.map((x) => x.entityId))).toEqual(new Set([a, b]));
    expect(志[0]!.summary).toContain("共 2 人");
    const d = 志.map((x) => JSON.parse(x.detail!));
    expect(d[0]).toMatchObject({ 批量: true, 项: "接收", from: true, to: false });
    expect(d[0].批次, "同一批同一个编号").toBe(d[1].批次);
  });
  it("开「周末、节假日也接收」：两人都开、接收那一项不动；本人之后仍能自己关", async () => {
    const a = await 建人("甲"), b = await 建人("乙");
    await 存本人接收(a, { 周末假日接收: false });
    await 存本人接收(b, { 接收: false, 周末假日接收: false });
    expect(await 批量改接收([a, b], "周末假日接收", true)).toMatchObject({ ok: true, 改了: 2 });
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: true });
    expect(await 读本人接收(b), "乙自己关的总开关不被带开").toEqual({ 接收: false, 周末假日接收: true });
    await 存本人接收(a, { 周末假日接收: false });
    expect(await 本人不接收名单(await 找日(true))).toContain(a);
  });
  it("跳过并写明原因：只读管理员、停用的、自己、本来就是这样的；其余照改", async () => {
    const a = await 建人("甲"), 读 = await 建人("只读", "admin", null), 停 = await 建人("走了", "sales", "内贸", false), 已 = await 建人("已关");
    await 存本人接收(已, { 接收: false });
    const r = await 批量改接收([a, 读, 停, 已, 管, "没这个人"], "接收", false);
    expect(r).toMatchObject({ ok: true, 改了: 1 });
    const 因 = new Map((r as { 跳过: { name: string; 因: string }[] }).跳过.map((x) => [x.name, x.因]));
    expect(因.get("只读")).toContain("管理员只读");
    expect(因.get("走了")).toContain("停用");
    expect(因.get("已关")).toContain("本来就是关");
    expect(因.get("管理员")).toContain("自己的");
    expect(因.size).toBe(5);
    expect((await 日志们()).map((x) => x.entityId)).toEqual([a]);
  });
  it("只有系统管理员能用：销售、市场管理、销售管理、只读管理员、切换视图都拒，什么都没写", async () => {
    const a = await 建人("甲");
    for (const 角 of ["sales", "marketing_mgr", "manager", "admin"]) {
      登录(await 建人(`试${角}`, 角, 角 === "sales" ? "内贸" : null), `试${角}`);
      expect(await 批量改接收([a], "接收", false), 角).toMatchObject({ ok: false });
      expect(await 预览批量改接收([a], "接收", false), 角).toMatchObject({ ok: false });
    }
    登录(管, "管理员"); 桩.切换 = true;
    expect(await 批量改接收([a], "接收", false)).toMatchObject({ ok: false });
    expect(await 读本人接收表()).toEqual({});
  });
  it("乱传参数拒；空名单拒", async () => {
    const a = await 建人("甲");
    expect(await 批量改接收([a], "夜间" as never, true)).toMatchObject({ ok: false });
    expect(await 批量改接收([a], "接收", "x" as never)).toMatchObject({ ok: false });
    expect(await 批量改接收([], "接收", true)).toMatchObject({ ok: false });
  });
  it("两人先后改：以后保存的为准，后一次如实写改了几个、跳过几个", async () => {
    const a = await 建人("甲"), b = await 建人("乙");
    const [r1, r2] = await Promise.all([批量写接收(管, [a, b], "接收", false, 接收现在()), 批量写接收(管, [a], "周末假日接收", false, 接收现在())]);
    expect([r1.改了.length, r2.改了.length], "改不同的项互不覆盖").toEqual([2, 1]);
    expect(await 读本人接收(a)).toEqual({ 接收: false, 周末假日接收: false });
    expect(await 批量改接收([a, b], "接收", true)).toMatchObject({ 改了: 2 });
    expect(await 批量改接收([a, b], "接收", true)).toMatchObject({ ok: true, 改了: 0 });
    expect((await 读本人接收(a)).接收).toBe(true);
  });
  it("中途出错整批回滚：一个人都不改", async () => {
    const a = await 建人("甲"), b = await 建人("乙");
    const 版 = await import("@/lib/enterprise/stop-clock-version");
    const 原 = 版.追加版本;
    let 次 = 0;
    const 假 = vi.spyOn(版, "追加版本").mockImplementation(async (...x) => { if (++次 === 2) throw new Error("第二个人写坏了"); return 原(...x); });
    try { await expect(批量写接收(管, [a, b], "接收", false, 接收现在())).rejects.toThrow("第二个人写坏了"); } finally { 假.mockRestore(); }
    invalidateSettingsCache();
    expect(await 读本人接收表()).toEqual({});
  });
});

describe("预览：点之前那句", () => {
  it("关到没人能接：列出哪条线没人了；还有人就不提醒；预览不写库", async () => {
    const a = await 建人("甲"), b = await 建人("乙"), 外 = await 建人("外", "sales", "外贸");
    expect(await 预览批量改接收([a], "接收", false)).toMatchObject({ ok: true, 要改: ["甲"], 没人接: [], 周末计时: await 规则开着("周末白天计时") });
    expect(await 预览批量改接收([a, b], "接收", false)).toMatchObject({ 没人接: ["内贸"] });
    expect(await 预览批量改接收([a, b, 外], "接收", false)).toMatchObject({ 没人接: ["内贸", "外贸"] });
    await 存本人接收(b, { 接收: false });
    expect(await 预览批量改接收([a], "周末假日接收", false), "乙总开关关着，周末也不算能接").toMatchObject({ 没人接: ["内贸"] });
    expect(await 预览批量改接收([b], "接收", true)).toMatchObject({ 要改: ["乙"], 没人接: [] });
    expect(await 读本人接收表()).not.toHaveProperty(a);
  });
  it("按人停表开着 + 标准版：只有「接收新线索」能批量，周末那一项拒；付费开着才放行，并同步周末、节假日两格", async () => {
    const a = await 建人("甲");
    await 设停表开关(true, new Date(接收现在().getTime() - 30 * 天));
    expect(await 批量改接收([a], "周末假日接收", false)).toMatchObject({ ok: false });
    expect(await 预览批量改接收([a], "接收", false)).toMatchObject({ ok: true, 停表: true });
    await 写能力开关("receive-calendar", true); invalidateSettingsCache();
    expect(await 批量改接收([a], "周末假日接收", false)).toMatchObject({ ok: true, 改了: 1 });
    expect((await 读本人接收表())[a]).toMatchObject({ 周末接收: false, 节假日接收: false, 接收: true });
  });
});

describe("已分到手的、正在停表的", () => {
  it("请假停表的人批量开关后请假还在；已走的分钟不倒算，关着那段停、打开后接着算（和本人自己拨同一口径）", async () => {
    const 假人 = await 建人("请假人"), a = await 建人("甲"), 自 = await 建人("自己拨");
    // 三个时刻都在同一个工作日白天，注入
    const t0 = new Date(`${北京日(await 找日(false))}T10:00:00+08:00`);
    const t1 = new Date(t0.getTime() + 10 * 60_000), t2 = new Date(t0.getTime() + 时);
    await 设停表开关(true, new Date(t0.getTime() - 30 * 天));
    await 写能力开关("receive-calendar", true); invalidateSettingsCache();
    const 今 = 北京日(t0);
    await 加请假(假人, 今, 今, t0);
    const 前版 = await 读停表版本(假人, t1);
    await 批量写接收(管, [a, 假人], "接收", false, t1);
    await 存本人接收(自, { 接收: false }, t1);
    expect(下一步时刻(true, t0, 30, await 读停表版本(a, t1), new Date(0)), "关着 = 停表").toBeNull();
    await 批量写接收(管, [a, 假人], "接收", true, t2);
    await 存本人接收(自, { 接收: true }, t2);
    const 到 = 下一步时刻(true, t0, 30, await 读停表版本(a, t2), new Date(0));
    expect(到, "先走 10 分钟，停 50 分钟，再走 20 分钟").toEqual(new Date(t2.getTime() + 20 * 60_000));
    expect(下一步时刻(true, t0, 30, await 读停表版本(自, t2), new Date(0))).toEqual(到);
    expect((await 读请假([假人])).get(假人)).toEqual([{ 起: 今, 止: 今 }]);
    const 后版 = await 读停表版本(假人, t2);
    expect(后版.at(-1)!.上下文.设置, "他的其余设置照旧").toEqual(前版.at(-1)!.上下文.设置);
  });
});
