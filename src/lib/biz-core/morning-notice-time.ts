/**
 * 早间提醒时刻（T-0672，E-1475）：钟上「每天早上起发一遍」的几类提醒共用的北京发出时刻，全站只在这里定。
 * = 免打扰的结束时刻（T-0469 起，quiet-hours.ts；默认 08:30，整点算可发）。免打扰开关关着也按设的结束时刻发（和以前一样不提前）。
 * 调用方先 await 刷新公司自定日()，把改过的时段从库里读到位。
 *   - 每日汇总（含冷项目行、交接挂起兜底）：tri-state-notice.ts 的 三态提醒时刻
 *   - 扫库发上级：scan-notice.ts 的 扫库发时刻
 *   - 转让异议两类（待裁定 / 待手工退回）：objection-remind.ts
 *   - 待认领提醒：pending-claim-remind-core.ts 的 提醒时刻
 *   - 特殊裁定月通知（每月 1 日）：objection-judge.ts（T-0673 起）
 * 这几类都是纯通知：天数按北京日算，没有挂在发出时刻上的截止或自动动作，所以推迟不改任何计时结果。
 * 不含：到期提醒（due-notice.ts，09:00）。
 * 纯函数、不引别的业务模块（避免和 tri-state-notice / pending-claim-remind-core 循环引用）。
 */
import { beijingWallIso } from "@/lib/business-clock";
import { 默认免打扰, 读免打扰, 钟点话 } from "@/lib/biz-core/quiet-hours";

/** 没改过免打扰时的时刻（默认值）；判断到没到点一律用 过了早间提醒时刻 */
export const 早间提醒时刻 = { 时: Math.floor(默认免打扰.止), 分: (默认免打扰.止 % 1) * 60 } as const;
/** HH:MM 定长字符串，可直接和 beijingWallIso 切出的钟点比大小 */
export const 早间提醒钟点 = `${String(早间提醒时刻.时).padStart(2, "0")}:${String(早间提醒时刻.分).padStart(2, "0")}`;

/** 现在设的早间提醒钟点（HH:MM）= 免打扰结束 */
export const 早间提醒钟点of = (): string => 钟点话(读免打扰().止);

/** 北京时间过了早间提醒时刻没（整点算过） */
export function 过了早间提醒时刻(现在: Date): boolean {
  return beijingWallIso(现在).slice(11, 16) >= 早间提醒钟点of();
}
