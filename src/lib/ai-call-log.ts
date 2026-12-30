/**
 * AI 调用明细（1214A-09）：每次真的调了模型记一行——谁、哪个功能、哪个模型、输入 / 输出 token、是实数还是估的。
 * 只记录：不扣点、不拦、不进任何员工能看到的界面；记失败只写日志，不影响回答，也不拖慢回答（不 await）。
 *
 * 放在操作日志表（AuditLog，action=ai_call）里，不加迁移。不用 ai_use：那个是「一次入口一条」，设置页数次数、限次都认它，
 * 这里是「每次调模型一条」（多步问答每步一条），两个口径不能混。
 * 不存问题和回答原文，不存客户名、号码：detail 只有功能、模型和数字。
 *
 * 结果标记（T-0651）：每行还带 结果（成功 / 截断 / 超时 / 上游5xx / 429 / 上游4xx / 连不上 / 中断 / 本地出错）、finish_reason、耗时ms；
 * 失败的调用（没拿到回包）也记一行，token 记 0。runAgent 整轮抛错再补一行「本地出错」（整轮: true，带错误类型，不带栈和内容），
 * 统计「调用数」时整轮行不算调用。老行没有 结果，按成功算。人点停（AbortError）不算失败：没写出字不记，已写出字的记「人停」（汇总不算失败）。
 *
 * 实数还是估：回包 usage 里有 prompt / completion token 就是实数；没有（流式没要 usage、中转站不回）就按字符估（1 token ≈ 2 字符，
 * 同点数计量的兜底口径）并标「估」。不开计量授权，也不为了拿 usage 去改请求体。
 * 只依赖 AsyncLocalStorage，prisma / audit 到真写那一刻才动态引：llm.ts 的引入链不变。
 */
import type { AsyncLocalStorage } from "node:async_hooks";
import { 全进程上下文 } from "./process-als";
import { 估token } from "./enterprise/credit-meter-ctx";

type 谁 = string | { id: string; name: string } | (() => Promise<string | { id: string; name: string }>);
export type 用量上下文 = {
  /** 哪个入口发起的（ai-ask、ai-parse…，或名片整理 card） */
  功能: string;
  谁?: 谁;
};

const 存: AsyncLocalStorage<用量上下文> = 全进程上下文<用量上下文>("ai-call-log");

/** 在这个入口里的模型调用都记到这个功能、这个人名下；已经在别的入口里（嵌套）就沿用外层的 */
export function 在用量里<T>(ctx: 用量上下文, fn: () => Promise<T>): Promise<T> {
  if (存.getStore()) return fn();
  return 存.run(ctx, fn);
}

/** 请求发了多少字符（回包没 usage 时估输入用）、请求从哪一刻起算（算耗时用），按 Response 对象挂着，并发调用互不串 */
const 输入字符表 = new WeakMap<object, number>();
const 起点表 = new WeakMap<object, number>();
/** 这个回包实际用的模型（备用模型换过的以这里为准）、finish_reason、流读断的结局：都按 Response 挂着，记调用读 */
const 模型表 = new WeakMap<object, string>();
const 结束原因表 = new WeakMap<object, string>();
const 流状态表 = new WeakMap<object, { finishReason?: string }>();
const 结局表 = new WeakMap<object, "超时" | "中断" | "人停">();
/** 调用层已经记过这次失败的错误对象（llm.ts 改抛成不带 status 的「连不上 / 中断」时标上），整轮失败也记 认它，不再补一行 */
const 已记表 = new WeakSet<object>();
export function 标已记<E>(e: E): E {
  try { if (e && typeof e === "object") 已记表.add(e); } catch { /* 标不上只是可能多记一行整轮 */ }
  return e;
}
export function 记输入字符(res: object, 字符数: number, 起ms?: number, 模型?: string): void {
  try {
    输入字符表.set(res, 字符数);
    if (起ms !== undefined) 起点表.set(res, 起ms);
    if (模型) 模型表.set(res, 模型);
  } catch {
    /* 记不上只是少一个估算依据 */
  }
}

export type 结果 = "成功" | "截断" | "超时" | "上游5xx" | "429" | "上游4xx" | "连不上" | "中断" | "人停" | "本地出错";

export type 调用记录 = {
  功能: string;
  入口?: string;
  模型: string;
  输入: number;
  输出: number;
  估: boolean;
  结果?: 结果;
  finish_reason?: string;
  耗时ms?: number;
  /** 上游 HTTP 状态码（上游 4xx / 5xx / 429） */
  状态?: number;
  /** 本地出错时的错误类型名（只有类型，不带栈和内容） */
  错误类型?: string;
  /** 这一行是 runAgent 整轮失败补的，不是一次模型调用 */
  整轮?: boolean;
  /** 解析不出谁时用的兜底名 */
  谁?: { id: string; name: string };
};

const 在途 = new Set<Promise<void>>();
/** 测试用：等所有还没写完的记录落下（正式代码不调） */
export async function 等记完(): Promise<void> {
  while (在途.size) await Promise.allSettled([...在途]);
}

const 正 = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : 0);

/** 回包 usage + 字符数 → 输入 / 输出 token 和是不是估的（纯函数，测试直接用） */
export function 算用量(usage: unknown, 输入字符: number, 输出字符: number): { 输入: number; 输出: number; 估: boolean } {
  const u = usage && typeof usage === "object" ? (usage as Record<string, unknown>) : null;
  const 入 = u ? 正(u.prompt_tokens) : 0;
  const 出 = u ? 正(u.completion_tokens) : 0;
  if (入 > 0 || 出 > 0) return { 输入: 入, 输出: 出, 估: false };
  const 合 = u ? 正(u.total_tokens) : 0;
  const 估出 = 估token(输出字符);
  // 只给了合计：拆不开，输出按字符估、输入取余数，标估
  if (合 > 0) return { 输入: Math.max(0, 合 - 估出), 输出: Math.min(合, 估出), 估: true };
  return { 输入: 估token(输入字符), 输出: 估出, 估: true };
}

/** 非流式回包解析成功后挂上 finish_reason（llm.ts 的 读回JSON 调）；取不到不挂 */
export function 记结束原因(res: object, 回包: unknown): void {
  try {
    const f = (回包 as { choices?: { finish_reason?: unknown }[] } | null)?.choices?.[0]?.finish_reason;
    if (typeof f === "string" && f) 结束原因表.set(res, f);
  } catch { /* 少一个字段而已 */ }
}
/** 流式：挂上读流的状态对象（CompletionStream），读完 / 读断时从里面取最后一个 finish_reason */
export function 记流状态(res: object, state: { finishReason?: string }): void {
  流状态表.set(res, state);
}
/**
 * 流没读完（超时、被截断、传输中断）时 llm.ts 调：先挂上结局，再决定这一行谁来记。
 * 人点停（AbortError）不算失败；已经写出字的，非超时的由 llm.ts 原来那行「按已写出的字记一笔」去记（带上这里挂的结局），其余这里直接记（字符按已写出的估）。
 */
export function 记流中断(res: object, e: unknown, 已写字符: number, 功能兜底?: string): void {
  try {
    const 停 = e instanceof Error && e.name === "AbortError";
    const 超 = e instanceof Error && e.name === "TimeoutError";
    const 截 = 流状态表.get(res)?.finishReason === "length";
    结局表.set(res, 超 ? "超时" : 停 ? "人停" : "中断"); // 人点停不是失败：单记「人停」，汇总不算失败
    if (截 && !超) 结束原因表.set(res, "length");
    if (停 && 已写字符 === 0) return;
    if (!超 && 已写字符 > 0) return; // llm.ts 原来的那行会记
    记调用(res, undefined, 已写字符, "", 功能兜底);
  } catch { /* 记不上不影响原来的抛错 */ }
}

/**
 * 一次模型调用读完回包以后调。同步部分只取当前上下文和算数，写库放到后面（不 await）；任何一步出错只写日志。
 * @param 功能兜底 没有入口上下文时用（llm.ts 的 opts.feature）
 * @param 结束原因 回包里的 finish_reason（length = 截断）；不传就取挂在 res 上的（读回JSON / 流状态挂的）
 */
export function 记调用(res: object | undefined, usage: unknown, 输出字符: number, 模型: string, 功能兜底?: string, 输入字符覆盖?: number, 结束原因?: string | null): void {
  try {
    模型 = (res && 模型表.get(res)) || 模型;
    结束原因 = 结束原因 ?? (res ? 结束原因表.get(res) ?? 流状态表.get(res)?.finishReason : undefined);
    if (process.env.MULTI_TENANT === "1") return; // 托管版的账在网关那边（tenant/ai-cost），这里不记
    const ctx = 存.getStore();
    const 输入字符 = 输入字符覆盖 ?? (res ? 输入字符表.get(res) ?? 0 : 0);
    const 数 = 算用量(usage, 输入字符, 输出字符);
    const 断 = (res && 结局表.get(res)) || null;
    const 起 = res ? 起点表.get(res) : undefined;
    入账({ 功能: ctx?.功能 ?? 功能兜底 ?? "other", ...(ctx?.功能 && 功能兜底 && 功能兜底 !== ctx.功能 ? { 入口: 功能兜底 } : {}), 模型: String(模型 || "").slice(0, 80), ...数,
      结果: 断 === "超时" ? "超时" : 结束原因 === "length" ? "截断" : 断 ?? "成功",
      ...(结束原因 ? { finish_reason: 结束原因.slice(0, 40) } : {}),
      ...(起 !== undefined ? { 耗时ms: Math.max(0, Date.now() - 起) } : {}) }, ctx?.谁);
  } catch (e) {
    console.warn("[ai-call-log] 这一次没记上：", e instanceof Error ? e.message : e);
  }
}

/** 一次模型调用没拿到回包（超时、连不上、上游 4xx / 5xx / 429）：记一行，token 记 0。人点停不记。原因只认 name 和 status，不读 message */
export function 记调用失败(原因: unknown, 模型: string, 功能兜底?: string, 起ms?: number): void {
  try {
    if (process.env.MULTI_TENANT === "1") return;
    const e = (原因 && typeof 原因 === "object" ? 原因 : {}) as { name?: unknown; status?: unknown };
    if (e.name === "AbortError") return;
    const 码 = typeof e.status === "number" ? e.status : undefined;
    const 果: 结果 = e.name === "TimeoutError" ? "超时" : 码 === undefined ? "连不上" : 码 === 429 ? "429" : 码 >= 500 ? "上游5xx" : "上游4xx";
    const ctx = 存.getStore();
    入账({ 功能: ctx?.功能 ?? 功能兜底 ?? "other", ...(ctx?.功能 && 功能兜底 && 功能兜底 !== ctx.功能 ? { 入口: 功能兜底 } : {}), 模型: String(模型 || "").slice(0, 80), 输入: 0, 输出: 0, 估: false, 结果: 果,
      ...(码 !== undefined ? { 状态: 码 } : {}), ...(起ms !== undefined ? { 耗时ms: Math.max(0, Date.now() - 起ms) } : {}) }, ctx?.谁);
  } catch (e) {
    console.warn("[ai-call-log] 这一次没记上：", e instanceof Error ? e.message : e);
  }
}

/** 本地抛错的错误类型名：只留字母数字，不带 message / 栈（里面可能有客户内容） */
function 错误类型名(e: unknown): string {
  const n = e instanceof Error ? e.constructor?.name && e.constructor.name !== "Error" ? e.constructor.name : e.name : typeof e;
  return String(n || "Error").replace(/[^\w]/g, "").slice(0, 40) || "Error";
}

/**
 * 给「整轮」入口（runAgent）套一层：整轮抛错时补记一条「本地出错」（整轮: true）。原样重抛，不改行为。
 * 不补记：人点停（signal 已中止 / AbortError）；已经由模型调用层记过的错（带上游 HTTP 状态码的、超时）。
 */
export function 整轮失败也记<F extends (input: any, ...rest: any[]) => Promise<any>>(fn: F, 功能兜底 = "agent"): F { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (async (input: { user?: { id: string; name: string } }, ...rest: unknown[]) => {
    const 起 = Date.now();
    try {
      return await fn(input, ...rest);
    } catch (e) {
      try {
        const 已记 = e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError" || (e as { 超时?: unknown }).超时 === true || 已记表.has(e) || typeof (e as { status?: unknown }).status === "number");
        const 停了 = (rest[0] as { signal?: AbortSignal } | undefined)?.signal?.aborted === true;
        if (!已记 && !停了 && process.env.MULTI_TENANT !== "1") {
          const ctx = 存.getStore();
          入账({ 功能: ctx?.功能 ?? 功能兜底, 模型: "", 输入: 0, 输出: 0, 估: false, 结果: "本地出错", 错误类型: 错误类型名(e), 耗时ms: Date.now() - 起, 整轮: true }, ctx?.谁 ?? input?.user);
        }
      } catch {
        /* 记不上不改变原来的抛错 */
      }
      throw e;
    }
  }) as F;
}

function 入账(记录: 调用记录, 谁: 谁 | undefined): void {
  const p: Promise<void> = 写(记录, 谁)
    .catch((e) => console.warn("[ai-call-log] 这一次没记上：", e instanceof Error ? e.message : e))
    .finally(() => 在途.delete(p));
  在途.add(p);
}

async function 解析谁(谁: 谁 | undefined): Promise<{ id: string; name: string }> {
  const 兜底 = { id: "system", name: "系统" };
  if (!谁) return 兜底;
  let v: Awaited<ReturnType<Extract<谁, () => unknown>>> | string | { id: string; name: string };
  try {
    v = typeof 谁 === "function" ? await 谁() : 谁;
  } catch {
    return 兜底;
  }
  if (typeof v !== "string") return v;
  const { prisma } = await import("./prisma");
  const u = await prisma.user.findUnique({ where: { id: v }, select: { name: true } }).catch(() => null);
  return { id: v, name: u?.name ?? "（账号已不在）" };
}

async function 写(r: 调用记录, 谁: 谁 | undefined): Promise<void> {
  const user = await 解析谁(谁);
  const { recordAudit } = await import("./audit");
  await recordAudit({
    user,
    action: "ai_call",
    entity: "Ai",
    entityId: r.功能,
    summary: "AI 调用明细",
    detail: {
      模型: r.模型, 输入: r.输入, 输出: r.输出, 估: r.估, ...(r.入口 ? { 入口: r.入口 } : {}),
      ...(r.结果 ? { 结果: r.结果 } : {}), ...(r.finish_reason ? { finish_reason: r.finish_reason } : {}), ...(r.耗时ms !== undefined ? { 耗时ms: r.耗时ms } : {}),
      ...(r.状态 !== undefined ? { 状态: r.状态 } : {}), ...(r.错误类型 ? { 错误类型: r.错误类型 } : {}), ...(r.整轮 ? { 整轮: true } : {}),
    },
  });
}

/** 读非流式回包的正文。超时、人点了停原样抛（调用方按 name 认）；其余是收到一半断了，不把英文原话给人看 */
export async function 读正文(res: Response): Promise<string> {
  return res.text().catch((e) => {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) throw e;
    throw new Error("AI 服务回到一半断开了（网络不稳），再试一次");
  });
}
