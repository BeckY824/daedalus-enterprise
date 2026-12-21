/**
 * T-0423 续：付费开关（receive-calendar）切换时，在途钟只从切换时刻往后按新档位算，不回溯（总控口径 B）。
 * 切换前已走的分钟按旧档位保留；切换后按新档位；来回切也不重算已走的。日子全从「今天往后现扫」，时钟用注入的时刻。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 设停表开关, 存停表设置, 读停表版本 } from "@/lib/enterprise/stop-clock-settings";
import { 走表毫秒分段, 到点可执行 } from "@/lib/enterprise/stop-clock-engine";

const 分 = 60_000;
const 日 = 24 * 3600 * 1000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
/** 连着两天都是工作日的第一天（夜里跨零点也不碰休息日） */
async function 找连续工作日(): Promise<string> {
  await 刷新公司自定日();
  for (let i = 1; i < 800; i++) {
    const a = 北京日(new Date(今天零点() + i * 日));
    const b = 北京日(new Date(今天零点() + (i + 1) * 日));
    if (是工作日(a) && 是工作日(b)) return a;
  }
  throw new Error("日历里找不到连续两个工作日");
}
const 时 = (d: string, hm: string, 加天 = 0) => new Date(北京时刻(`${d} ${hm}`).getTime() + 加天 * 日);
async function 建人(名: string) {
  return (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
}
const 付费 = async (开: boolean | undefined) => { await 写能力开关("receive-calendar", 开); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); 设公司自定日([]); 设免打扰({ 起: 22, 止: 8.5 }, undefined);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 设停表开关(true, new Date(今天零点() - 30 * 日));
});
afterEach(() => { vi.unstubAllEnvs(); 设公司自定日([]); invalidateSettingsCache(); 清能力缓存(); });

describe("B 付费开关切换：不回溯", () => {
  it("标准版 → 付费：切换前的夜里分钟按旧档位（不走），切换后按本人存的（夜间开 = 走）", async () => {
    const u = await 建人("甲");
    const d = await 找连续工作日();
    await 付费(false);
    await 存停表设置(u, { 夜间: true }, 时(d, "12:00"));
    await 读停表版本(u, 时(d, "20:00")); // 标准版在 20:00 被看到
    await 付费(true);
    await 读停表版本(u, 时(d, "23:00")); // 23:00 看到切成付费
    const vs = await 读停表版本(u, 时(d, "23:30"));
    // 22:00–23:00 是切换前（标准版夜里停）= 0；23:00–次日 01:00 是切换后（夜间开）= 120 分钟
    expect(走表毫秒分段(时(d, "22:00"), 时(d, "23:00"), vs) / 分, "切换前的夜里分钟保留旧档位").toBe(0);
    expect(走表毫秒分段(时(d, "23:00"), 时(d, "01:00", 1), vs) / 分, "切换后按新档位").toBe(120);
    expect(走表毫秒分段(时(d, "22:00"), 时(d, "01:00", 1), vs) / 分, "整段 = 切换前 0 + 切换后 120，不回溯成 180").toBe(120);
  });

  it("付费 → 标准版：切换前的夜里分钟按付费档位保留，切换后停", async () => {
    const u = await 建人("乙");
    const d = await 找连续工作日();
    await 付费(true);
    await 存停表设置(u, { 夜间: true }, 时(d, "12:00"));
    await 读停表版本(u, 时(d, "20:00"));
    await 付费(false);
    await 读停表版本(u, 时(d, "23:00"));
    const vs = await 读停表版本(u, 时(d, "23:30"));
    expect(走表毫秒分段(时(d, "22:00"), 时(d, "23:00"), vs) / 分, "切换前已走的 60 分钟保留").toBe(60);
    expect(走表毫秒分段(时(d, "23:00"), 时(d, "01:00", 1), vs) / 分, "切换后标准版夜里停").toBe(0);
  });

  it("到点：切换前走了的分钟计入（付费 → 标准版后，夜里 22:50 起的 30 分钟钟在切换后接着走不到）", async () => {
    const u = await 建人("丙");
    const d = await 找连续工作日();
    await 付费(true);
    await 存停表设置(u, { 夜间: true }, 时(d, "12:00"));
    await 读停表版本(u, 时(d, "20:00"));
    await 付费(false);
    await 读停表版本(u, 时(d, "23:10")); // 22:50 起的钟，23:10 时切成标准版：已走 20 分钟
    const vs = await 读停表版本(u, 时(d, "23:10"));
    // 标准版夜里停：剩 10 分钟要等到次日 08:30 后走完 = 08:40
    expect(到点可执行(时(d, "22:50"), 30 * 分, vs)?.getTime()).toBe(时(d, "08:40", 1).getTime());
  });

  it("来回切不重算：只是同一时刻反复读，版本不增加", async () => {
    const u = await 建人("丁");
    const d = await 找连续工作日();
    await 付费(true);
    await 读停表版本(u, 时(d, "10:00"));
    const 条数 = async () => (await 读停表版本(u, 时(d, "10:01"))).length;
    const a = await 条数();
    const b = await 条数();
    expect(b).toBe(a);
  });
});
