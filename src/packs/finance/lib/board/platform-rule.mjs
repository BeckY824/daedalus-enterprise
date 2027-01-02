/** 平台单等财务办的两样（T-1441 / T-1442）：待办和两个开关 / 存量脚本同一把尺，只在这里写条件 */

// 语句查的是底座表，放在 lib/pack-read/finance-sql.mjs；这里原样带出给脚本和测试用
export { 平台待核取消SQL, 平台待确认退货SQL } from "../../../../lib/pack-read/finance-sql.mjs";
