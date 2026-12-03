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

/** chatRaw 在有计量上下文时记下「这次请求发了多少字符」，按 Response 对象挂着，调用方读完回包再认领（并发调用互不串） */
const 输入字符表 = new WeakMap<object, number>();
export function 记请求字符(res: object, 字符数: number): void {
  if (当前计量()) 输入字符表.set(res, 字符数);
}

/**
 * 一次模型调用读完回包以后调：回包 usage 有就用 total_tokens（没有就 prompt + completion），
 * 没有 usage 就按字符估（请求字符 + 输出字符）。没有计量上下文就什么都不做。
 */
export function 记模型用量(res: object | undefined, usage: unknown, 输出字符: number): void {
  const ctx = 当前计量();
  if (!ctx) return;
  ctx.次数 += 1;
  const u = usage && typeof usage === "object" ? (usage as Record<string, unknown>) : null;
  const total = u && Number.isFinite(Number(u.total_tokens)) && Number(u.total_tokens) > 0 ? Number(u.total_tokens) : null;
  const 拆 = u ? (Number(u.prompt_tokens) || 0) + (Number(u.completion_tokens) || 0) : 0;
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
