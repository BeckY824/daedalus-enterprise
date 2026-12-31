/**
 * 外币折人民币汇率（官方人民币汇率中间价，外汇交易中心公开接口）。
 * Even 口径：回款按款到当天自动取、可人工覆盖；合同与结算按赢单那天取一次；取不到不许提交、不进合计、不许悄悄按 1:1。
 * 本文件只管「取」，不接界面、不写库；请求里只带日期和币种，没有任何客户、项目、公司信息。
 * 失败一律返回 {ok:false, reason}，绝不返回 1、不抛异常。
 */
import { beijingDay } from "@/lib/business-clock";
import { 是国家放假日 } from "@/lib/enterprise/cn-workday";
import { fxCacheKey, type FxCache } from "./cache";
import { 合理上限, 合理下限, 换算人民币, 查报价 } from "./pairs";

export const FX_SOURCE = "chinamoney-ccpr";
const URL_BASE = "https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew";
export const 最多往前天数 = 10;

export type FxFailReason =
  | "bad_input" // 币种或日期写法不对
  | "unsupported_currency" // 源里没有这个币种
  | "not_yet" // 将来的日子，或今天的中间价还没公布
  | "no_quote_in_window" // 往前 10 天都没有报价
  | "timeout"
  | "network"
  | "bad_format" // 接口格式变了
  | "out_of_range"; // 数值离谱

export type FxResult =
  | { ok: true; rate: number; rateDate: string; source: string; fallback: boolean; noConversion: false }
  | { ok: true; rate: 1; rateDate: string; source: "none"; fallback: false; noConversion: true }
  | { ok: false; reason: FxFailReason };

export type FxDeps = {
  /** 注入时钟：返回「现在」。 */
  now: () => Date;
  fetchImpl?: typeof fetch;
  cache?: FxCache;
  timeoutMs?: number; // 默认 4000
  attempts?: number; // 超时 / 网络 / 5xx 的总尝试次数，默认 2
};

const fail = (reason: FxFailReason): FxResult => ({ ok: false, reason });
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDay(day: string): number | null {
  if (!DAY_RE.test(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  const back = new Date(t);
  return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? t : null;
}
const fmt = (t: number): string => new Date(t).toISOString().slice(0, 10);
const addDays = (day: string, n: number): string => fmt((parseDay(day) as number) + n * 86400000);
const isWeekend = (day: string): boolean => [0, 6].includes(new Date(parseDay(day) as number).getUTCDay());
/** 这天本来就不公布中间价：周末（含调休上班的周末）、国家法定放假 */
const isNoQuoteDay = (day: string): boolean => isWeekend(day) || 是国家放假日(day);

type Rec = { date: string; raw: number };
type Fetched = { ok: true; recs: Rec[] } | { ok: false; reason: FxFailReason };

/** 解析接口返回；格式不符一律 bad_format。导出供录样本的用例直接喂。 */
export function parseCcpr(body: unknown, pair: string): Fetched {
  const b = body as { head?: { rep_code?: unknown }; data?: { searchlist?: unknown } | null; records?: unknown } | null;
  if (!b || typeof b !== "object" || !b.head || String(b.head.rep_code) !== "200") return { ok: false, reason: "bad_format" };
  const sl = b.data?.searchlist;
  if (!Array.isArray(sl) || sl.length !== 1 || sl[0] !== pair) return { ok: false, reason: "bad_format" };
  if (!Array.isArray(b.records)) return { ok: false, reason: "bad_format" };
  const recs: Rec[] = [];
  for (const r of b.records as Array<{ date?: unknown; values?: unknown }>) {
    if (!r || typeof r.date !== "string" || !DAY_RE.test(r.date) || !Array.isArray(r.values) || r.values.length !== 1) {
      return { ok: false, reason: "bad_format" };
    }
    const raw = Number(r.values[0]);
    if (!Number.isFinite(raw)) return { ok: false, reason: "bad_format" };
    recs.push({ date: r.date, raw });
  }
  return { ok: true, recs };
}

async function fetchWindow(pair: string, start: string, end: string, deps: FxDeps): Promise<Fetched> {
  const f = deps.fetchImpl ?? fetch;
  const attempts = Math.max(1, deps.attempts ?? 2);
  const timeoutMs = deps.timeoutMs ?? 4000;
  // 只带日期和币种
  const url = `${URL_BASE}?startDate=${start}&endDate=${end}&currency=${encodeURIComponent(pair)}&pageNum=1&pageSize=30`;
  let last: FxFailReason = "network";
  for (let i = 0; i < attempts; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await f(url, { method: "POST", signal: ac.signal, headers: { "User-Agent": "Mozilla/5.0" } });
      if (res.status >= 500) {
        last = "network";
        continue;
      }
      if (!res.ok) return { ok: false, reason: "network" };
      let json: unknown;
      try {
        json = await res.json();
      } catch {
        return { ok: false, reason: "bad_format" };
      }
      return parseCcpr(json, pair);
    } catch (e) {
      last = ac.signal.aborted || (e as { name?: string })?.name === "AbortError" ? "timeout" : "network";
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, reason: last };
}

/**
 * 取「某北京日」某币种折人民币的汇率（1 单位外币 = rate 人民币）。
 * - CNY 直接 1，noConversion=true（不用折）。
 * - 当天没报价（周末 / 国家法定放假）往前找最近有报价的一天，最多 10 天，rateDate 写明取的是哪天，fallback=true。
 * - 将来的日子、今天（工作日）中间价还没公布：not_yet，不拿别的日子冒充。今天是周末或法定放假则往前回退。
 */
export async function getFxRate(input: { currency: string; day: string }, deps: FxDeps): Promise<FxResult> {
  const currency = typeof input.currency === "string" ? input.currency.trim().toUpperCase() : "";
  const day = input.day;
  if (!/^[A-Z]{3}$/.test(currency) || typeof day !== "string" || parseDay(day) === null) return fail("bad_input");
  if (currency === "CNY") return { ok: true, rate: 1, rateDate: day, source: "none", fallback: false, noConversion: true };
  const q = 查报价(currency);
  if (!q) return fail("unsupported_currency");
  const today = beijingDay(deps.now());
  if (day > today) return fail("not_yet");
  const isPast = day < today;

  const key = fxCacheKey(currency, day);
  if (isPast && deps.cache) {
    const hit = await deps.cache.get(key);
    if (hit) return { ok: true, rate: hit.rate, rateDate: hit.rateDate, source: hit.source, fallback: hit.rateDate !== day, noConversion: false };
  }

  const got = await fetchWindow(q.pair, addDays(day, -最多往前天数), day, deps);
  if (!got.ok) return fail(got.reason);
  const inWin = got.recs.filter((r) => r.date <= day && r.date >= addDays(day, -最多往前天数)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const pick = inWin[0];
  if (!pick) return fail(!isPast && !isNoQuoteDay(day) ? "not_yet" : "no_quote_in_window");
  // 今天（工作日）的中间价还没出：不能拿前一天冒充
  if (!isPast && pick.date !== day && !isNoQuoteDay(day)) return fail("not_yet");
  const rate = 换算人民币(pick.raw, q.kind);
  if (rate === null || rate < 合理下限 || rate > 合理上限) return fail("out_of_range");
  if (isPast && deps.cache) await deps.cache.set(key, { rate, rateDate: pick.date, source: FX_SOURCE });
  return { ok: true, rate, rateDate: pick.date, source: FX_SOURCE, fallback: pick.date !== day, noConversion: false };
}
