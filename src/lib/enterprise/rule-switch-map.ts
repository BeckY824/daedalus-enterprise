/**
 * 组织规则（rules-table.ts 的规则名）↔ 开关总览的开关键。
 * 设置页「开关现状」（settings/switch-actions.ts，"use server" 文件，只能导出 async 函数）和首页 AI 的 读开关值们（agent/usage-tool.ts）共用这一份，
 * 不各抄一份。普通模块，不带 "use server"。
 */
import type { 规则名 } from "@/lib/biz-core/rules-table";
import type { 开关键 } from "./switch-table";

export const 规则开关: Record<规则名, 开关键> = {
  按组织看客户: "org_scope", 字段权限: "field_perm", 线索分配: "lead_assign", 市场复核: "market_review", 超时自动转: "reply_overdue", 主动放弃: "lead_giveup", 无意义沟通拦: "block_meaningless", 短句AI看意思: "short_judge", WhatsApp要手机号: "wa_need_phone", 免打扰: "quiet_hours", 周末白天计时: "weekend_clock", 共享确认: "share_confirm", 退回前判断: "return_judge", 没联系上顺延: "no_reach",
};
