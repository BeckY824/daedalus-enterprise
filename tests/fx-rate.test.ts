/**
 * 外币汇率取数（src/lib/fx）。不连网：用录下的外汇交易中心小样本（tests/fixtures/fx），
 * 日期全部从样本里推（最后一个有报价的日子 + N 天），时钟注入，不写死日历日期。
 */
import { describe, expect, it, vi } from "vitest";
import usdRaw from "./fixtures/fx/usd.json";
import jpyRaw from "./fixtures/fx/jpy.json";
import myrRaw from "./fixtures/fx/myr.json";
import { 北京日, 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { getFxRate, memoryFxCache, parseCcpr, type FxDeps } from "@/lib/fx";

type Body = { head: { rep_code: string }; data: { searchlist: string[] }; records: { date: string; values: string[] }[] };
const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
const noonBJ = (day: string): Date => 北京时刻(`${day} 12:00`);

// 样本只存「相对最后一个周五的天数」，这里按锚点（最近一个周五）还原成日期；结构与真实今天无关
let FRI = 北京日期(-4);
while (new Date(北京时刻(FRI).getTime() + 8 * 3600000).getUTCDay() !== 5) FRI = add(FRI, -1);
type Raw = { pair: string; records: { off: number; values: string[] }[] };
const mk = (r: Raw): Body => ({
  head: { rep_code: "200" },
  data: { searchlist: [r.pair] },
  records: r.records.map((x) => ({ date: add(FRI, x.off), values: x.values })),
});
const usd = mk(usdRaw as Raw);
const jpy = mk(jpyRaw as Raw);
const myr = mk(myrRaw as Raw);
const SAT = add(FRI, 1);
const SUN = add(FRI, 2);
const MON = add(FRI, 3);
const valOf = (b: Body, day: string): number => Number(b.records.find((r) => r.date === day)!.values[0]);

/** 模拟服务端：按 URL 里的起止日过滤样本。 */
function server(b: Body) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const s = u.searchParams.get("startDate")!;
    const e = u.searchParams.get("endDate")!;
    const body = { ...b, records: b.records.filter((r) => r.date >= s && r.date <= e) };
    return new Response(JSON.stringify(body), { status: 200 });
  });
}
const deps = (nowDay: string, f: ReturnType<typeof vi.fn>, extra: Partial<FxDeps> = {}): FxDeps => ({
  now: () => noonBJ(nowDay),
  fetchImpl: f as unknown as typeof fetch,
  ...extra,
});

describe("getFxRate 三种报价换算", () => {
  it("直接报价：USD 取当天", async () => {
    const f = server(usd);
    const r = await getFxRate({ currency: "USD", day: add(FRI, -1) }, deps(MON, f));
    expect(r).toMatchObject({ ok: true, rate: valOf(usd, add(FRI, -1)), rateDate: add(FRI, -1), fallback: false, noConversion: false });
  });
  it("百单位报价：JPY 除以 100", async () => {
    const r = await getFxRate({ currency: "JPY", day: FRI }, deps(MON, server(jpy)));
    expect(r).toMatchObject({ ok: true, rate: valOf(jpy, FRI) / 100, rateDate: FRI });
    if (r.ok) expect(r.rate).toBeLessThan(0.1);
  });
  it("反向报价：MYR 取倒数", async () => {
    const r = await getFxRate({ currency: "MYR", day: FRI }, deps(MON, server(myr)));
    expect(r).toMatchObject({ ok: true, rate: 1 / valOf(myr, FRI), rateDate: FRI });
    if (r.ok) expect(r.rate).toBeGreaterThan(1); // 1 林吉特折 1 元多
  });
  it("币种大小写和空格不影响", async () => {
    const r = await getFxRate({ currency: " usd ", day: FRI }, deps(MON, server(usd)));
    expect(r.ok).toBe(true);
  });
});

describe("getFxRate 周末 / 将来 / 当天", () => {
  it("周六、周日往前找周五，写明取的哪天", async () => {
    for (const day of [SAT, SUN]) {
      const r = await getFxRate({ currency: "USD", day }, deps(MON, server(usd)));
      expect(r).toMatchObject({ ok: true, rate: valOf(usd, FRI), rateDate: FRI, fallback: true });
    }
  });
  it("往前超过 10 天都没报价：明确失败，不冒充", async () => {
    const far = add(FRI, 40);
    const r = await getFxRate({ currency: "USD", day: far }, deps(add(far, 1), server(usd)));
    expect(r).toEqual({ ok: false, reason: "no_quote_in_window" });
  });
  it("将来的日子：not_yet，且不发请求", async () => {
    const f = server(usd);
    expect(await getFxRate({ currency: "USD", day: MON }, deps(FRI, f))).toEqual({ ok: false, reason: "not_yet" });
    expect(f).not.toHaveBeenCalled();
  });
  it("今天是工作日、中间价还没公布：not_yet，不拿前一天冒充", async () => {
    const r = await getFxRate({ currency: "USD", day: MON }, deps(MON, server(usd)));
    expect(r).toEqual({ ok: false, reason: "not_yet" });
  });
  it("今天是周末：按周末往前回退", async () => {
    const r = await getFxRate({ currency: "USD", day: SAT }, deps(SAT, server(usd)));
    expect(r).toMatchObject({ ok: true, rateDate: FRI, fallback: true });
  });
  it("今天已公布：直接取", async () => {
    const r = await getFxRate({ currency: "USD", day: FRI }, deps(FRI, server(usd)));
    expect(r).toMatchObject({ ok: true, rateDate: FRI, fallback: false });
  });
});

describe("getFxRate 不用折 / 输入不对", () => {
  it("CNY 直接 1 并标不用折，不发请求", async () => {
    const f = server(usd);
    const r = await getFxRate({ currency: "CNY", day: FRI }, deps(MON, f));
    expect(r).toEqual({ ok: true, rate: 1, rateDate: FRI, source: "none", fallback: false, noConversion: true });
    expect(f).not.toHaveBeenCalled();
  });
  it("源里没有的币种", async () => {
    const f = server(usd);
    expect(await getFxRate({ currency: "XYZ", day: FRI }, deps(MON, f))).toEqual({ ok: false, reason: "unsupported_currency" });
    expect(f).not.toHaveBeenCalled();
  });
  it("币种或日期写法不对", async () => {
    const f = server(usd);
    for (const input of [{ currency: "", day: FRI }, { currency: "US", day: FRI }, { currency: "USD", day: "bad-day" }, { currency: "USD", day: add(FRI, 0).slice(0, 8) + "99" }]) {
      expect(await getFxRate(input, deps(MON, f))).toEqual({ ok: false, reason: "bad_input" });
    }
  });
});

describe("getFxRate 取不到：明确原因，绝不返回 1、不抛", () => {
  it("超时：重试有限（2 次），返回 timeout", async () => {
    const f = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("x", "AbortError")))));
    const r = await getFxRate({ currency: "USD", day: FRI }, deps(MON, f, { timeoutMs: 10 }));
    expect(r).toEqual({ ok: false, reason: "timeout" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("网络异常不抛", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await getFxRate({ currency: "USD", day: FRI }, deps(MON, f))).toEqual({ ok: false, reason: "network" });
  });
  it("5xx 重试，第二次成功就用", async () => {
    const ok = server(usd);
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 })).mockImplementation(ok);
    const r = await getFxRate({ currency: "USD", day: FRI }, deps(MON, f));
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("格式变了：不重试，bad_format", async () => {
    const bads: unknown[] = ["<html>", {}, { head: { rep_code: "500" }, data: null, records: [] }, { head: { rep_code: "200" }, data: { searchlist: ["EUR/CNY"] }, records: [] }, { head: { rep_code: "200" }, data: { searchlist: ["USD/CNY"] }, records: [{ date: "x", values: ["1"] }] }];
    for (const b of bads) {
      const f = vi.fn(async () => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: 200 }));
      expect(await getFxRate({ currency: "USD", day: FRI }, deps(MON, f))).toEqual({ ok: false, reason: "bad_format" });
      expect(f).toHaveBeenCalledTimes(1);
    }
  });
  it("数值离谱（0、负数、天文数字、非数字）", async () => {
    for (const v of ["0", "-3", "99999999"]) {
      const b = { ...usd, records: [{ date: FRI, values: [v] }] };
      expect(await getFxRate({ currency: "USD", day: FRI }, deps(MON, server(b)))).toEqual({ ok: false, reason: "out_of_range" });
    }
    const nan = { ...usd, records: [{ date: FRI, values: ["abc"] }] };
    expect(await getFxRate({ currency: "USD", day: FRI }, deps(MON, server(nan)))).toEqual({ ok: false, reason: "bad_format" });
  });
  it("失败结果里没有 rate 字段", async () => {
    const r = await getFxRate({ currency: "XYZ", day: FRI }, deps(MON, server(usd)));
    expect(r).not.toHaveProperty("rate");
  });
});

describe("缓存与请求内容", () => {
  it("过去的日子命中缓存后不再请求", async () => {
    const f = server(usd);
    const cache = memoryFxCache();
    const a = await getFxRate({ currency: "USD", day: SAT }, deps(MON, f, { cache }));
    const b = await getFxRate({ currency: "USD", day: SAT }, deps(MON, f, { cache }));
    expect(f).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
    expect(b).toMatchObject({ rateDate: FRI, fallback: true });
  });
  it("今天的不进缓存", async () => {
    const f = server(usd);
    const cache = memoryFxCache();
    await getFxRate({ currency: "USD", day: FRI }, deps(FRI, f, { cache }));
    await getFxRate({ currency: "USD", day: FRI }, deps(FRI, f, { cache }));
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("失败不进缓存", async () => {
    const cache = memoryFxCache();
    const bad = vi.fn(async () => new Response("<html>", { status: 200 }));
    await getFxRate({ currency: "USD", day: FRI }, deps(MON, bad, { cache }));
    const f = server(usd);
    const r = await getFxRate({ currency: "USD", day: FRI }, deps(MON, f, { cache }));
    expect(r.ok).toBe(true);
  });
  it("请求只带起止日和币种", async () => {
    const f = server(usd);
    await getFxRate({ currency: "USD", day: FRI }, deps(MON, f));
    const u = new URL(String(f.mock.calls[0][0]));
    expect([...u.searchParams.keys()].sort()).toEqual(["currency", "endDate", "pageNum", "pageSize", "startDate"]);
    expect(u.searchParams.get("currency")).toBe("USD/CNY");
    expect(u.searchParams.get("endDate")).toBe(FRI);
  });
  it("parseCcpr 直接喂样本", () => {
    const r = parseCcpr(usd, "USD/CNY");
    expect(r.ok && r.recs.length).toBe(usd.records.length);
  });
});
