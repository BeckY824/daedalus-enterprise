/**
 * AI 计量包装（P2-L1e）：冻结 → 跑 → 结算 / 退回，套在每个 AI 入口的最外层。
 *
 * 硬约束：c2 现在没有授权文件，AI 行为必须零变化。
 *   只有 读授权() 是「有效」并且授权里写了点数，才冻结和结算；其余任何状态直接 return fn()，不写账、不查库。
 *   「写了点数」= 点数月额 不是 null，或 点数只记账 为 true（CGM 试验田月额不限、但要记账）。
 *   月额 null 且不记账 = 不限量不计量，同样直接放行。
 *   读授权() 要读盘验签，进程内缓存 60 秒（授权文件换了最多 60 秒生效）。
 *
 * 流程（计量模式）：
 *   1. 冻结预估点数；余额不足（只记账不会）抛 点数不足错，fn 不跑；
 *   2. 在 AsyncLocalStorage 上下文里跑 fn：llm.ts 的 chatMessagesOnce / chatTools / chatTextStream 读回包 usage 累计（没有按字符估）；
 *   3. 成功 → 结算（实耗 = 取实耗(结果) ?? 上下文累计 token 折点数）；抛错 → 退回再原样抛；
 *   4. 记账本身出错（库忙等）只 console.warn，不影响业务结果：冻结就失败的，这一次不计量直接放行（宁可漏记，不丢 AI 回答）。
 *
 * 已经在计量上下文里（嵌套入口，如简报里再调背调的某一步）直接放行，不二次冻结：外层统一结算。
 *
 * 点数换算（每功能几点、1 点多少 token）12-05 才定价，这里先占位：1 点 = 1000 token（每点token），向上取整、至少 1 点。
 */
import { 读授权, type 授权, type 授权状态 } from "@/lib/license";
import { 冻结, 结算, 退回, 单笔上限 } from "./credit";
import { 当前计量, 在计量里, type 计量上下文 } from "./credit-meter-ctx";

export { 当前计量 } from "./credit-meter-ctx";

/** 占位换算：1 点 = 1000 token。12-05 定价后只改这一处 */
export const 每点token = 1000;
export function token折点数(token: number): number {
  if (!(token > 0)) return 0;
  return Math.min(单笔上限, Math.max(1, Math.ceil(token / 每点token)));
}

/** 各入口的冻结预估点数（占位，按各入口最长输出估：粘贴整理 8000 token 一批 + 提示词；背调 6 步多轮） */
export const 预估点数 = {
  "ai-paste": 20,
  "ai-parse": 10,
  "ai-brief": 10,
  "ai-wakeup": 5,
  "ai-invite": 5,
  "ai-research": 60,
  "ai-profile-suggest": 8,
  "ai-coach-rec": 10,
} as const;

export class 点数不足错 extends Error {
  readonly 点数不足 = true;
  readonly status = 402;
  constructor(public 需要: number, public 余额: number) {
    super(`AI 点数不够了（这次最多要 ${需要} 点，还剩 ${余额} 点），请联系系统管理员兑换充值码`);
  }
}

/** 请求号已收口 / 冲突：不能放行（放行 = 免费用一次），也不是记账故障 */
export class 请求号错 extends Error {
  constructor(状态: string) {
    super(`这次 AI 请求已经处理过或请求号冲突（${状态}），请刷新后重试`);
  }
}

const 缓存毫秒 = 60_000;
let 缓存: { 时刻: number; 路径键: string; 状态: 授权状态 } | null = null;
export function 清授权缓存() {
  缓存 = null;
}

/** 读授权的进程内缓存。路径变了（测试改 ENT_LICENSE_PATH）自动失效 */
function 授权现状(现在 = Date.now()): 授权状态 {
  const 键 = `${process.env.ENT_LICENSE_PATH ?? ""}|${process.env.CRM_DATA_DIR ?? ""}|${process.env.DATABASE_URL ?? ""}`;
  if (缓存 && 缓存.路径键 === 键 && 现在 - 缓存.时刻 < 缓存毫秒 && 现在 >= 缓存.时刻) return 缓存.状态;
  const 状态 = 读授权();
  缓存 = { 时刻: 现在, 路径键: 键, 状态 };
  return 状态;
}

/** 这份授权要不要计量：有效，并且写了点数（月额 或 只记账） */
export function 计量授权(状态: 授权状态): 授权 | null {
  if (状态.状态 !== "有效") return null;
  const a = 状态.授权;
  if (a.点数月额 === null && a.点数只记账 !== true) return null;
  return a;
}

/** 当前登录用户的 id：入口里 requireUser 还没拿到时用（只在计量模式才会被调，c2 现在不会走到） */
export async function 当前用户id(): Promise<string> {
  const { requireUser } = await import("@/lib/auth");
  return (await requireUser()).id;
}

export type 计量参数 = {
  /** 入口名，写进冻结行 entry，如 "ai-paste" */
  入口: string;
  /** 用户 id；给函数就只在计量模式才去取（c2 没授权时不多一次 IO） */
  用户: string | (() => Promise<string>);
  预估点数: number;
  请求号?: string;
  /** 自带 Key 的不扣点（目前企业版没有这个区分，留口子） */
  BYOK?: boolean;
  /** 测试用：直接给授权状态，跳过读盘和缓存 */
  授权状态?: 授权状态;
};

export async function 计量调用<T>(参数: 计量参数, fn: () => Promise<T>, 取实耗?: (结果: T) => number | null): Promise<T> {
  if (参数.BYOK) return fn();
  const 授权 = 计量授权(参数.授权状态 ?? 授权现状());
  if (!授权) return fn();
  if (当前计量()) return fn(); // 嵌套：外层已经在计量

  let 冻结id: string | null = null;
  try {
    const 用户 = typeof 参数.用户 === "function" ? await 参数.用户() : 参数.用户;
    const r = await 冻结({ 入口: 参数.入口, 用户, 点数: Math.min(单笔上限, Math.max(1, Math.ceil(参数.预估点数))), 请求号: 参数.请求号, 授权 });
    if (r.状态 === "余额不足") throw new 点数不足错(r.需要, r.余额);
    if (r.状态 === "请求号已收口" || r.状态 === "请求号冲突") throw new 请求号错(r.状态);
    冻结id = r.冻结id;
  } catch (e) {
    if (e instanceof 点数不足错 || e instanceof 请求号错) throw e;
    console.warn(`[计量] ${参数.入口} 冻结没成，这一次不计量：`, e instanceof Error ? e.message : e);
    return fn();
  }

  const ctx: 计量上下文 = { token: 0, 次数: 0, 估算次数: 0 };
  let 结果: T;
  try {
    结果 = await 在计量里(ctx, fn);
  } catch (e) {
    await 退回(冻结id, "失败").catch((x) => console.warn(`[计量] ${参数.入口} 退回没成：`, x instanceof Error ? x.message : x));
    throw e;
  }
  try {
    const 实耗 = (取实耗 ? 取实耗(结果) : null) ?? token折点数(ctx.token);
    await 结算(冻结id, Math.min(单笔上限, Math.max(0, Math.round(实耗))));
  } catch (e) {
    console.warn(`[计量] ${参数.入口} 结算没成（这次冻结留给超时退回）：`, e instanceof Error ? e.message : e);
  }
  return 结果;
}
