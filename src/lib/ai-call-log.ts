/**
 * AI 调用明细（1214A-09）：每次真的调了模型记一行——谁、哪个功能、哪个模型、输入 / 输出 token、是实数还是估的。
 * 只记录：不扣点、不拦、不进任何员工能看到的界面；记失败只写日志，不影响回答，也不拖慢回答（不 await）。
 *
 * 放在操作日志表（AuditLog，action=ai_call）里，不加迁移。不用 ai_use：那个是「一次入口一条」，设置页数次数、限次都认它，
 * 这里是「每次调模型一条」（多步问答每步一条），两个口径不能混。
 * 不存问题和回答原文，不存客户名、号码：detail 只有功能、模型和数字。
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

/** 请求发了多少字符（回包没 usage 时估输入用），按 Response 对象挂着，并发调用互不串 */
const 输入字符表 = new WeakMap<object, number>();
export function 记输入字符(res: object, 字符数: number): void {
  try {
    输入字符表.set(res, 字符数);
  } catch {
    /* 记不上只是少一个估算依据 */
  }
}

export type 调用记录 = {
  功能: string;
  入口?: string;
  模型: string;
  输入: number;
  输出: number;
  估: boolean;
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

/**
 * 一次模型调用读完回包以后调。同步部分只取当前上下文和算数，写库放到后面（不 await）；任何一步出错只写日志。
 * @param 功能兜底 没有入口上下文时用（llm.ts 的 opts.feature）
 */
export function 记调用(res: object | undefined, usage: unknown, 输出字符: number, 模型: string, 功能兜底?: string, 输入字符覆盖?: number): void {
  try {
    if (process.env.MULTI_TENANT === "1") return; // 托管版的账在网关那边（tenant/ai-cost），这里不记
    const ctx = 存.getStore();
    const 输入字符 = 输入字符覆盖 ?? (res ? 输入字符表.get(res) ?? 0 : 0);
    const 数 = 算用量(usage, 输入字符, 输出字符);
    const 记录: 调用记录 = { 功能: ctx?.功能 ?? 功能兜底 ?? "other", ...(ctx?.功能 && 功能兜底 && 功能兜底 !== ctx.功能 ? { 入口: 功能兜底 } : {}), 模型: String(模型 || "").slice(0, 80), ...数 };
    const p: Promise<void> = 写(记录, ctx?.谁)
      .catch((e) => console.warn("[ai-call-log] 这一次没记上：", e instanceof Error ? e.message : e))
      .finally(() => 在途.delete(p));
    在途.add(p);
  } catch (e) {
    console.warn("[ai-call-log] 这一次没记上：", e instanceof Error ? e.message : e);
  }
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
    detail: { 模型: r.模型, 输入: r.输入, 输出: r.输出, 估: r.估, ...(r.入口 ? { 入口: r.入口 } : {}) },
  });
}
