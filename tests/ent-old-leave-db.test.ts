/** 请假不单独登记（E-1412 第 20）：库里留着的旧请假段不挡分配、日历不标、新的设置版本不带它。日子现扫，不写死。 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 北京日, 是工作日, 刷新公司自定日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 设停表开关, 存停表设置, 停表不接收原因, 停表不接收名单, 读停表上下文 } from "@/lib/enterprise/stop-clock-settings";
import { 读月历 } from "@/lib/enterprise/receive-calendar";

const 日 = 24 * 3600 * 1000;
const 今天零点 = () => 北京时刻(北京日期(0)).getTime();
async function 找日(休息: boolean): Promise<string> {
  await 刷新公司自定日();
  for (let i = 1; i < 800; i++) {
    const d = new Date(今天零点() + i * 日);
    if (是工作日(北京日(d)) !== 休息) return 北京日(d);
  }
  throw new Error("日历里找不到这种日子");
}
const 中午 = (d: string) => 北京时刻(`${d} 12:00`);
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

it("旧请假段不挡分配：付费日历开着也照分，月历照常接收，之后存的设置版本不带请假", async () => {
  await 付费(true);
  const u = await 建人("旧请假");
  const d = await 找日(false);
  await prisma.entReceiveLeave.create({ data: { userId: u, startDay: d, endDay: d } });
  expect(await 停表不接收原因(u, 中午(d))).toBeNull();
  expect(await 停表不接收名单(中午(d))).not.toContain(u);
  expect((await 读月历(u, d.slice(0, 7), 中午(d)))!.天们.find((x) => x.日 === d)).toMatchObject({ 接收: true });
  await 存停表设置(u, { 夜间: true }, 中午(d));
  expect((await 读停表上下文(u)).请假).toEqual([]);
  for (const v of await prisma.entReceiveVersion.findMany({ where: { userId: u } })) expect(JSON.parse(v.snapshot).请假).toEqual([]);
});
