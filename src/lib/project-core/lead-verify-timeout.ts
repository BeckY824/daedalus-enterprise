/** 从 lib/project/lead-verify-timeout 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */

/** 本钟的生效时刻存在这一行（Setting，ISO 时刻；坏了不覆盖，这一遍按现在算） */
export export const 验证时限生效key = "enterprise.lead_verify_timeout.since";

/**
 * E-1006 两个独立生效记录（照 超时转生效key 写法：第一次运行时写入当时时刻，不写日历日期；坏值不覆盖、按现在算）：
 *   初判计时 = 销售初判这一步开始计时（起钟早于它的老线索不进初判计时）；
 *   90 拍代判 = 30/60/90 新节拍和 90 拍代判（起钟早于它的在途行仍按原 60 分钟提醒、再 30 分钟再提醒，不进 90 拍）。
 * 上线那一刻起，只有之后新进入这一步的才走新规矩，不会一部署就群发。
 */
export export const 初判计时生效key = "enterprise.lead_verify_timeout.initial_since";

export export const 九十拍生效key = "enterprise.lead_verify_timeout.nudge90_since";
