/**
 * 夜扫（lib/flows/nightly.ts 的钟）15 项任务出错 → 写一条运行记录（短板 #2）。
 * 以前这 15 处只 console.error，运行记录里没有，告警（scripts/ent-alert.mjs）看不到夜扫静默失败。
 *
 * 只记：任务名（我们自己写死的常量）、错误类名（错误名 白名单格式）、Prisma 式错误码（P+4 位数字）、耗时、连续失败次数。
 * 不记 message 原文：它可能拼了客户名、号码；这里 msg 只写固定句式「夜扫任务「X」出错」。
 * 成功把该任务的连败清零；连败后第一次真跑成、本进程第一次真跑成各写一条「夜扫任务跑成」（重启会丢连败数，告警只认这条报恢复，T-0885），平时成功不写。
 * 写记录本身出任何错都吞掉，不影响下一项任务（也不影响原来的 console.error）。
 * 告警：同一任务连败 ≥3 次，scripts/ent-alert.mjs 的 R5 规则只发我方群。
 */
import { 错误名, 认错误码, type 一行 } from "@/lib/telemetry-fields";
import { 写一条, 遥测开着 } from "./store";

export const 夜扫出错类 = "夜扫任务出错";
export const 夜扫跑成类 = "夜扫任务跑成"; // 同 scripts/ent-alert.mjs
export const 夜扫路由前缀 = "夜扫/";

/**
 * 「这一遍已经自己记过出错 / 被节流没真跑」的标记：任务内部吞了错（只 console.error 就返回）或被节流直接返回时，
 * 外层 盯夜扫任务 看到的是「成功返回」，不能据此把连败清零。标记在每次包装开始时清掉，成功返回时读到就不清零。
 */
const 标记 = ((globalThis as unknown as { __crmNightlyMark?: Map<string, "错" | "跳"> }).__crmNightlyMark ??= new Map());

const g = globalThis as unknown as { __crmNightlyFails?: Map<string, number> };
const 跑成过 = ((globalThis as unknown as { __crmNightlyOk?: Set<string> }).__crmNightlyOk ??= new Set());
const 连败们 = (g.__crmNightlyFails ??= new Map());

/** 记录行（纯函数，给测试）。任务名只收 40 字内的，防止误传带数据的串 */
export function 夜扫出错行(任务: string, e: unknown, 耗时: number, 连败: number, 现在 = Date.now()): 一行 {
  const o = (e && typeof e === "object" ? e : {}) as { name?: unknown; message?: unknown; code?: unknown };
  const 原名 = 错误名(o.name ?? (e && typeof e === "object" ? (e as object).constructor?.name : undefined));
  // 连续 5 位以上数字（像号码）的类名一律记成 Error，和脱敏规则一致
  const 类名 = /\d{5,}/.test(原名) ? "Error" : 原名;
  const 码 = 认错误码(o.code) ?? 认错误码(typeof o.message === "string" ? o.message.match(/\bP\d{4}\b/)?.[0] : undefined);
  const 名 = 任务.slice(0, 40);
  const 行: 一行 = {
    t: new Date(现在).toISOString(),
    k: "err",
    src: "server",
    type: 夜扫出错类,
    name: 类名,
    msg: `夜扫任务「${名}」出错`,
    route: `${夜扫路由前缀}${名}`,
    kind: "nightly",
    ms: Math.max(0, Math.round(耗时)),
    n: 连败,
    role: "系统",
  };
  if (码) 行.code = 码;
  return 行;
}

/** 一项任务跑完：成功清零连败；失败连败 +1 并落一条记录。永不抛 */
export function 记夜扫结果(任务: string, 出错: { e: unknown } | null, 耗时: number): void {
  try {
    if (!出错) {
      if (标记.has(任务)) return;
      const 要写 = 连败们.delete(任务) || !跑成过.has(任务);
      跑成过.add(任务);
      if (!要写 || !遥测开着()) return;
      const 名 = 任务.slice(0, 40);
      写一条({ t: new Date().toISOString(), k: "info", src: "server", type: 夜扫跑成类, msg: `夜扫任务「${名}」跑成`, route: `${夜扫路由前缀}${名}`, kind: "nightly", role: "系统" });
      return;
    }
    标记.set(任务, "错");
    const n = (连败们.get(任务) ?? 0) + 1;
    连败们.set(任务, n);
    if (!遥测开着()) return;
    写一条(夜扫出错行(任务, 出错.e, 耗时, n));
  } catch {
    /* 记录本身出错不碍事 */
  }
}

/** 任务被节流 / 没到点直接返回，没真跑：不算成功，连败数保持不变 */
export function 记夜扫没跑(任务: string): void {
  try {
    if (!标记.has(任务)) 标记.set(任务, "跳");
  } catch {
    /* 不碍事 */
  }
}

/** 这一遍这项任务内部是否已记过出错（给「先记节流时刻」的任务回滚节流用） */
export function 夜扫刚出错(任务: string): boolean {
  return 标记.get(任务) === "错";
}

/**
 * 包一项任务：成功原样回结果；出错先记一条，再把原错误继续抛（外面原有的 console.error 照旧）
 */
export async function 盯夜扫任务<T>(任务: string, 做: () => Promise<T> | T): Promise<T> {
  const 起 = Date.now();
  标记.delete(任务);
  try {
    const r = await 做();
    记夜扫结果(任务, null, Date.now() - 起);
    记一项(任务, Date.now() - 起, 标记.get(任务) === "错"); // 任务内部吞掉、自己调了 记夜扫结果 的错也认
    return r;
  } catch (e) {
    记夜扫结果(任务, { e }, Date.now() - 起);
    记一项(任务, Date.now() - 起, true);
    throw e;
  }
}

/**
 * 一遍夜扫的耗时汇总（短板 #10 前置）：钟每分钟一遍，每遍把各项 盯夜扫任务 的耗时收进来，收尾写一行 type=夜扫完成。
 * 不是每分钟都写：只在 起钟那遍 / 有项出错 / 整遍 ≥ 1 秒 / 离上次写满 10 分钟 时写（平时空转几毫秒的遍数不记，免得一天 1440 行）。
 * 满 10 分钟那行是给告警看的：没人用系统时也有记录证明还活着，「已恢复」才能及时发（T-0885）。
 * 只写运行记录文件，不进库、不推飞书；写失败吞掉。项名是我们写死的常量，不含客户数据。
 */
export const 夜扫完成类 = "夜扫完成";
export const 夜扫完成最短毫秒 = 1000;
export const 夜扫完成最久不写毫秒 = 10 * 60_000;
type 项耗时 = { 项: string; ms: number; 出错?: boolean };
const 这一遍 = globalThis as unknown as { __crmNightlyRound?: { 起: number; 项们: 项耗时[] }; __crmNightlyWroteAt?: number };

export function 夜扫完成行(起: number, 止: number, 项们: 项耗时[], 启动: boolean): 一行 {
  return {
    t: new Date(止).toISOString(),
    k: "info",
    src: "server",
    type: 夜扫完成类,
    msg: "夜扫一遍完成",
    route: `${夜扫路由前缀}完成`,
    kind: "nightly",
    role: "系统",
    start: new Date(起).toISOString(),
    end: new Date(止).toISOString(),
    ms: Math.max(0, 止 - 起),
    boot: 启动,
    items: 项们.map((x) => ({ 项: x.项.slice(0, 40), ms: Math.max(0, Math.round(x.ms)), ...(x.出错 ? { 出错: true } : {}) })),
  };
}

/** 一遍开始 */
export function 开夜扫一遍(现在 = Date.now()): void {
  try {
    这一遍.__crmNightlyRound = { 起: 现在, 项们: [] };
  } catch {
    /* 不碍事 */
  }
}

/** 一遍收尾：够格就写一行。永不抛 */
export function 收夜扫一遍(启动: boolean, 现在 = Date.now()): void {
  try {
    const r = 这一遍.__crmNightlyRound;
    这一遍.__crmNightlyRound = undefined;
    if (!r || !遥测开着()) return;
    const 总 = 现在 - r.起;
    const 久没写 = 现在 - (这一遍.__crmNightlyWroteAt ?? 现在) >= 夜扫完成最久不写毫秒;
    if (!启动 && 总 < 夜扫完成最短毫秒 && !久没写 && !r.项们.some((x) => x.出错)) return;
    这一遍.__crmNightlyWroteAt = 现在;
    写一条(夜扫完成行(r.起, 现在, r.项们, 启动));
  } catch {
    /* 记录本身出错不碍事 */
  }
}

function 记一项(项: string, ms: number, 出错: boolean) {
  try {
    这一遍.__crmNightlyRound?.项们.push({ 项, ms, ...(出错 ? { 出错: true } : {}) });
  } catch {
    /* 不碍事 */
  }
}

/** 测试用 */
export function 重置夜扫连败() {
  这一遍.__crmNightlyRound = undefined;
  这一遍.__crmNightlyWroteAt = undefined;
  连败们.clear();
  跑成过.clear();
  标记.clear();
}
