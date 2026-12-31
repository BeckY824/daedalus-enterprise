/**
 * 法定放假（周一到周五）取汇率和周末一样：当天不公布中间价，往前取最近一个报价日。
 * 日子全部从节假日表里取，时钟和接口都是注入的假的。公司自定放假不算。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getFxRate, memoryFxCache, type FxDeps } from "@/lib/fx";
import { 节假日表, 下一天, 前一天, 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 北京时刻 } from "./helpers/beijing-date";

const 星期 = (d: string): number => new Date(`${d}T00:00:00Z`).getUTCDay();
const 周末 = (d: string): boolean => [0, 6].includes(星期(d));
const 年们 = Object.keys(节假日表).map(Number).sort();
const 末年 = 年们[年们.length - 1];
const 放假段 = 节假日表[末年].放假;
const 在放假 = (d: string): boolean => 放假段.some(([起, 止]) => d >= 起 && d <= 止);
/** 春节：周一到周五放假天数最多的一段 */
const [起, 止] = 放假段.find(([, , 名]) => 名 === "春节")!;
const 假日们: string[] = [];
for (let d = 起; d <= 止; d = 下一天(d)) if (!周末(d)) 假日们.push(d);
const 首假 = 假日们[0];
const 末假 = 假日们[假日们.length - 1];
let 节前 = 前一天(起);
while (周末(节前) || 在放假(节前)) 节前 = 前一天(节前);

function server(...日们: string[]) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const s = u.searchParams.get("startDate")!;
    const e = u.searchParams.get("endDate")!;
    const records = 日们.filter((d) => d >= s && d <= e).map((date) => ({ date, values: ["7.0000"] }));
    return new Response(JSON.stringify({ head: { rep_code: "200" }, data: { searchlist: ["USD/CNY"] }, records }), { status: 200 });
  });
}
const 取 = (day: string, 现在日: string, f: ReturnType<typeof server>, extra: Partial<FxDeps> = {}) =>
  getFxRate({ currency: "USD", day }, { now: () => 北京时刻(`${现在日} 12:00`), fetchImpl: f as unknown as typeof fetch, ...extra });

afterEach(() => 设公司自定日([]));

describe("getFxRate 法定放假日", () => {
  it("今天放假（周一到周五，含长假最后一天）：用节前最近的报价日", async () => {
    expect(假日们.length).toBeGreaterThan(1);
    for (const day of [首假, 末假]) {
      expect(await 取(day, day, server(节前))).toMatchObject({ ok: true, rate: 7, rateDate: 节前, fallback: true });
    }
  });
  it("今天放假但窗口里一个报价都没有：no_quote_in_window，不说还没公布", async () => {
    expect(await 取(首假, 首假, server())).toEqual({ ok: false, reason: "no_quote_in_window" });
  });
  it("调休上班的周末：没有当天的往前取，取得到当天就用当天", async () => {
    const day = 节假日表[末年].上班[0];
    expect(周末(day)).toBe(true);
    const 前报 = 前一天(前一天(day));
    expect(await 取(day, day, server(前报))).toMatchObject({ ok: true, rateDate: 前报, fallback: true });
    expect(await 取(day, day, server(前报, day))).toMatchObject({ ok: true, rateDate: day, fallback: false });
  });
  it("普通工作日还没公布：照旧 not_yet", async () => {
    expect(await 取(节前, 节前, server(前一天(节前)))).toEqual({ ok: false, reason: "not_yet" });
  });
  it("公司自己加的放假日不算：照旧 not_yet", async () => {
    设公司自定日([{ 日: 节前, 类型: "放假", 说明: "" }]);
    expect(await 取(节前, 节前, server(前一天(节前)))).toEqual({ ok: false, reason: "not_yet" });
  });
  it("放假表里没录的年份：按旧规则（周一到周五 not_yet），不报错", async () => {
    let day = `${末年 + 1}${首假.slice(4)}`;
    while (周末(day)) day = 下一天(day);
    expect(await 取(day, day, server(前一天(day)))).toEqual({ ok: false, reason: "not_yet" });
  });
  it("将来的放假日：不给，不发请求", async () => {
    const f = server(节前);
    expect(await 取(首假, 节前, f)).toEqual({ ok: false, reason: "not_yet" });
    expect(f).not.toHaveBeenCalled();
  });
  it("放假那天取过、之后回头再取：还是节前那个报价日，缓存不串", async () => {
    const cache = memoryFxCache();
    const f = server(节前);
    const 之后 = 下一天(止);
    for (const 现在日 of [首假, 之后, 之后]) {
      expect(await 取(首假, 现在日, f, { cache })).toMatchObject({ ok: true, rateDate: 节前, fallback: true });
    }
    expect(await 取(节前, 之后, f, { cache })).toMatchObject({ ok: true, rateDate: 节前, fallback: false });
  });
});
