/**
 * 计量上下文（P2-L1e）：只有 AsyncLocalStorage 和用量累计，不碰数据库、不引 credit.ts，
 * 所以 lib/llm.ts 可以放心 import（桌面端 / 开源版也走 llm.ts，不能因此多拉进账本和 prisma）。
 *
 * 外面（credit-meter.ts 的 计量调用）确认「这次要计量」才 run 一个上下文；llm.ts 里读到上下文就累计用量，
 * 读不到（c2 现在的所有调用）什么都不做、不多一次 IO。
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type 计量上下文 = {
  /** 这次入口里模型总共耗了多少 token（有 usage 用 usage，没有按字符估，见 记模型用量） */
  token: number;
  /** 模型调用了几次（含一次没拿到 usage、按字符估的） */
  次数: number;
  /** 其中按字符估的次数（评估估算偏差用） */
  估算次数: number;
  /** 模型回包 usage 里真实读到的 token（T-0208）：只累计带 usage 的调用，没带的不估算；见 取实测用量 */
  实测输入?: number;
  实测输出?: number;
  实测合计?: number;
  /** 这次入口里用过的模型名（去重、按首次出现顺序） */
  模型?: string[];
  /** 有请求因输入超长被截掉了最早的历史消息（只在计量模式下发生，见 截断超长输入） */
  已截断?: boolean;
};

const 存 = new AsyncLocalStorage<计量上下文>();

export function 当前计量(): 计量上下文 | undefined {
  return 存.getStore();
}

export function 在计量里<T>(ctx: 计量上下文, fn: () => Promise<T>): Promise<T> {
  return 存.run(ctx, fn);
}

/**
 * 字符 → token 的兜底估算：1 token ≈ 2 个字符（取整向上）。
 * 依据：DeepSeek / GPT 一类对中文约 1 个汉字 0.6–1 token（≈1–1.7 字/token），对英文约 4 字符/token；
 * 业务正文以中文为主，英文夹杂，取 2 字符/token，宁可略多估一点（只在回包没带 usage 时才用）。
 */
export const 每token字符 = 2;
export function 估token(字符数: number): number {
  return Math.max(0, Math.ceil(字符数 / 每token字符));
}

/**
 * AI 调用超时（E-771 第 2 条：「AI 超时那次不扣点」）。llm.ts 把超时改写成人话再抛时，名字会丢（变成普通 Error），
 * 所以改写的地方用 标超时 打个记号；计量外壳用 是超时错 认：原样的 TimeoutError 和打了记号的都算。
 */
export function 标超时<E extends Error>(e: E): E {
  return Object.assign(e, { 超时: true as const });
}
export function 是超时错(e: unknown): boolean {
  return e instanceof Error && (e.name === "TimeoutError" || (e as { 超时?: unknown }).超时 === true);
}

/** chatRaw 在有计量上下文时记下「这次请求发了多少字符」，按 Response 对象挂着，调用方读完回包再认领（并发调用互不串） */
const 输入字符表 = new WeakMap<object, number>();
export function 记请求字符(res: object, 字符数: number): void {
  if (当前计量()) 输入字符表.set(res, 字符数);
}

/**
 * 一次模型调用读完回包以后调：回包 usage 有就用 total_tokens（没有就 prompt + completion），
 * 没有 usage 就按字符估（请求字符 + 输出字符）。没有计量上下文就什么都不做。
 */
export function 记模型用量(res: object | undefined, usage: unknown, 输出字符: number, 模型名?: string): void {
  const ctx = 当前计量();
  if (!ctx) return;
  ctx.次数 += 1;
  if (模型名 && !(ctx.模型 ?? []).includes(模型名)) ctx.模型 = [...(ctx.模型 ?? []), 模型名];
  const u = usage && typeof usage === "object" ? (usage as Record<string, unknown>) : null;
  const total = u && Number.isFinite(Number(u.total_tokens)) && Number(u.total_tokens) > 0 ? Number(u.total_tokens) : null;
  // Infinity / NaN / 负数一律当没给（不进累加，避免扣点算出 Infinity）；小数、超大值照累加，落库前由 取实测用量 校验
  const 正 = (x: unknown) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0);
  const 拆 = u ? 正(u.prompt_tokens) + 正(u.completion_tokens) : 0;
  if (u && (正(u.prompt_tokens) > 0 || 正(u.completion_tokens) > 0)) {
    ctx.实测输入 = (ctx.实测输入 ?? 0) + 正(u.prompt_tokens);
    ctx.实测输出 = (ctx.实测输出 ?? 0) + 正(u.completion_tokens);
  }
  if (total !== null || 拆 > 0) ctx.实测合计 = (ctx.实测合计 ?? 0) + (total ?? 拆);
  if (total !== null) ctx.token += total;
  else if (拆 > 0) ctx.token += 拆;
  else {
    ctx.估算次数 += 1;
    ctx.token += 估token((res ? 输入字符表.get(res) ?? 0 : 0) + 输出字符);
  }
}

/** 一条消息的 content 折成字符数：字符串直接数；数组形式（多段文本 / 图片）只数文本段；null 当 0 */
export function 内容字符数(content: unknown): number {
  if (typeof content === "string") return content.length;
  if (!Array.isArray(content)) return 0;
  let n = 0;
  for (const p of content) {
    if (typeof p === "string") n += p.length;
    else if (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string") n += (p as { text: string }).text.length;
  }
  return n;
}

/** 计量模式下单次请求输入字符数上限（占位，12-05 定价后随点数口径一起定） */
export const 输入字符上限 = 60_000;

type 可截消息 = { role: string; content?: unknown; tool_calls?: unknown };

/**
 * 超长输入截断（只给计量模式用，调用方先判 当前计量()）：总字符（消息文本 + toolsChars）超过上限时，
 * 从最早的非 system 消息起整条丢掉，直到不超或只剩「system + 最后一条用户消息及其后的消息」。
 * 丢 assistant 的 tool_calls 时连带它后面的 tool 结果一起丢，不留孤儿 tool 消息。system 和最后一条 user 永不丢。
 * 没超或丢不动返回原数组（同一个引用）；丢过东西返回新数组并把上下文标 已截断。
 */
/** 一条消息的字符数：文本 + assistant 的 tool_calls（函数名 + 参数，参数常是大段 JSON，一样算输入） */
function 消息字符数(m: 可截消息): number {
  let n = 内容字符数(m.content);
  if (Array.isArray(m.tool_calls)) {
    for (const t of m.tool_calls as { function?: { name?: unknown; arguments?: unknown } }[]) {
      const a = t?.function?.arguments;
      n += (typeof t?.function?.name === "string" ? t.function.name.length : 0) + (typeof a === "string" ? a.length : a == null ? 0 : JSON.stringify(a).length);
    }
  }
  return n;
}

export function 截断超长输入<M extends 可截消息>(messages: M[], toolsChars = 0, 上限 = 输入字符上限): M[] {
  const 总 = (ms: M[]) => ms.reduce((n, m) => n + 消息字符数(m), 0) + toolsChars;
  if (总(messages) <= 上限) return messages;
  let 末用户 = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      末用户 = i;
      break;
    }
  }
  if (末用户 < 0) return messages;
  const 丢 = new Set<number>();
  let 余 = 总(messages);
  for (let i = 0; i < 末用户 && 余 > 上限; i++) {
    if (messages[i].role === "system" || 丢.has(i)) continue;
    丢.add(i);
    余 -= 消息字符数(messages[i]);
    if (messages[i].role === "assistant" && messages[i].tool_calls) {
      for (let j = i + 1; j < 末用户 && messages[j].role === "tool"; j++) {
        丢.add(j);
        余 -= 消息字符数(messages[j]);
      }
    }
  }
  if (丢.size === 0) return messages;
  const ctx = 当前计量();
  if (ctx) ctx.已截断 = true;
  return messages.filter((_, i) => !丢.has(i));
}

/**
 * 写进结算行的用量（T-0208）：只认回包 usage 里真实读到的数，不估算。
 * 这次有任何一次模型调用没带 usage（按字符估过）= 合计不完整，token 三列一律留空，只记模型名；没调过模型也留空。
 */
export type 结算用量 = { 输入token: number | null; 输出token: number | null; token: number | null; 模型: string | null };
const INT32_MAX = 2147483647;
/** 落库前校验：必须是 0..2^31-1 的安全整数，否则当作取不到（null）；Prisma Int 列收到小数 / Infinity / 负数 / 超大会抛错 */
function 合法Int(x: number | null | undefined): number | null {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= INT32_MAX ? x : null;
}
/**
 * 三列各自独立校验，不合法的那列置 null；扣点本身不受 usage 异常影响。
 * 合计规则：合计列自己合法就用它；否则输入、输出都合法时用两者之和（和也须合法）；否则 null。
 * 拆分（输入 / 输出）只在合计也合法且两者相加等于合计时保留。
 */
export function 取实测用量(ctx: 计量上下文): 结算用量 {
  const 完整 = ctx.估算次数 === 0 && (ctx.实测合计 ?? 0) > 0;
  const 输入 = 合法Int(ctx.实测输入);
  const 输出 = 合法Int(ctx.实测输出);
  let 合计 = 完整 ? 合法Int(ctx.实测合计) : null;
  if (完整 && 合计 === null && 输入 !== null && 输出 !== null) 合计 = 合法Int(输入 + 输出);
  // 输入 + 输出 对不上合计（有的调用只回了 total）时，拆分不可信，只留合计
  const 拆得上 = 合计 !== null && 输入 !== null && 输出 !== null && 输入 + 输出 === 合计;
  return {
    输入token: 拆得上 ? 输入 : null,
    输出token: 拆得上 ? 输出 : null,
    token: 合计,
    模型: ctx.模型 && ctx.模型.length ? ctx.模型.join(",").slice(0, 200) : null,
  };
}
