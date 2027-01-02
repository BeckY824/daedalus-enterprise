/**
 * 「普通单取消了、等财务确认」的唯一判定（T-1056）。财务待办、退款卡、确认取消动作和两个服务方脚本都走这里。
 * 丢单（T-1396）同一套，只差一条：要有任一笔回款（没确认也算）才核；签过合同但没收过钱的不核。
 *
 * 纯 JS、不带依赖：finance-inflight-count.mjs 直接用 node 跑。
 *
 * 算数要全中：
 * - 项目转了纠纷取消 / 作废（类别 id 同 lib/project/db.ts 默认异常类别id），不是平台单，财务没核过；
 * - 签过合同或有过钱：任一份合同（含作废的）、合同金额大于 0、任一笔回款（没确认也算）、任一张发票；
 * - 财务板块打开之后取消的：「变成取消类别」的时刻不早于启用时间。时刻 = 进度记录里这一段连续取消（中间没离开异常状态、没换成别的类别）的第一条；
 *   项目停滞改成纠纷取消时 closedAt 沿用旧的，所以记录优先。没有这种记录才看 closedAt，再看最后一条转异常的记录。都没有、或没记过启用时间 = 不算。
 */

// 语句查的是底座表，放在 lib/pack-read/finance-sql.mjs；这里原样带出给脚本用
export { 签过或有钱SQL, 待核取消SQL } from "../../../../lib/pack-read/finance-sql.mjs";

/** 库里的时间：Prisma 读回来是 Date，直接读 SQLite 是毫秒整数或文字 */
const 毫秒 = (/** @type {unknown} */ v) => (v === null || v === undefined ? NaN : typeof v === "string" ? Date.parse(v) : Number(v));

/**
 * @template {{ cancelledAt: unknown, closedAt: unknown, loggedAt: unknown }} T
 * @param {T[]} 行们 待核取消SQL 查出来的
 * @param {unknown} 启用 启用时间（Date、毫秒或 ISO 文字）；没记过传 null
 * @returns {T[]}
 */
export function 挑待核取消(行们, 启用) {
  const 起 = 毫秒(启用);
  // NaN 比什么都是 false：没启用时间、没取消时刻的自然不算
  return 行们.filter((r) => 毫秒(r.cancelledAt ?? r.closedAt ?? r.loggedAt) >= 起);
}
