/**
 * 一次调用实际发出的 max_tokens 最多多少，和上游嫌大时降到多少再试一次（T-0904）。
 * 只有给了 封顶 的调用才走；不给的，请求体和报错都和原来一样。
 */
export type 输出封顶 = { 最多: number; 被拒退回: number };

const 名 = String.raw`max_(?:completion_)?tokens`;
/** 明说 max_tokens 过大的几种写法。「不支持这个参数」「必须大于 0」「上下文太长」都不算 */
const 嫌大 = new RegExp(`${名}.{0,60}?(?:too (?:large|big|high)|exceed|valid range|less than or equal|at most|<=|≤|\\d+ ?> ?\\d|超过|超出|过大|太大|不能大于|不得大于|有效范围)`, "is");

/** 400 且明说 max_tokens 过大：把请求体改小，回 true（该再发一次）；已经降过或是别的错，回 false */
export function 降输出上限(body: Record<string, unknown>, 状态: number, 原文: string, 封顶?: 输出封顶): boolean {
  if (!封顶 || 状态 !== 400 || !嫌大.test(原文)) return false;
  const 键 = "max_completion_tokens" in body ? "max_completion_tokens" : "max_tokens";
  if (Number(body[键]) <= 封顶.被拒退回) return false;
  console.warn(`[llm] 上游嫌 ${键} ${body[键]} 过大，降到 ${封顶.被拒退回} 再试一次`);
  body[键] = 封顶.被拒退回;
  return true;
}
