/**
 * 首页粘贴聊天四个开关（外加飞书入站总入口一项）（E-1084）的清单和读法，设置页（开关总览）和写入口共用。纯数据 + 纯函数，不碰库。
 * 读法必须和业务代码一致（tests/paste-switches.test.ts 守着）：
 *   - 直写 home-paste-direct-write：没设 = 关（lib/agent/direct-write.ts，新功能开着）
 *   - 写前确认 home-paste-confirm-first：没设 = 关，显式 true 才算开（同文件）
 *   - 自动填入 home-paste-autofill、自动推进 home-paste-autoadvance：没设 = 开，显式 false 才关（lib/agent/paste-autofill.ts）
 */
import { 结算底价名 } from "@/lib/project-core/settle-names";

export type 粘贴开关键 = "paste_direct_write" | "paste_confirm_first" | "paste_autofill" | "paste_autoadvance" | "feishu_inbound" | "feishu_notice_card" | "script_library" | "recording_star" | "finance_mgmt" | "multi_contract" | "invoice_ocr" | "payment_fx" | "settle_pick" | "settle_base_off" | "finance_board" | "receipt_ocr" | "contract_ocr" | "attach_usage" | "onboarding_guide" | "dedup_trace_card" | "receive_calendar" | "prebrief_push" | "auto_assign" | "bulk_transfer" | "lead_quota";

export const 粘贴开关们: readonly { k: 粘贴开关键; 键: string; 名: string; 默认: boolean }[] = [
  { k: "paste_direct_write", 键: "home-paste-direct-write", 名: "粘贴聊天自动写跟进", 默认: false },
  { k: "paste_confirm_first", 键: "home-paste-confirm-first", 名: "写入前确认", 默认: false },
  { k: "paste_autofill", 键: "home-paste-autofill", 名: "自动填入字段（付费）", 默认: true },
  { k: "paste_autoadvance", 键: "home-paste-autoadvance", 名: "自动推进（付费）", 默认: true },
  // 飞书入站总入口（现状放行新增白名单，P-全局-18）：没设 = 关，显式 true 才开（packs/feishu/lib/feishu-events.ts 飞书直写开着）
  { k: "feishu_inbound", 键: "feishu-inbound", 名: "飞书消息直写（总入口）", 默认: false },
  { k: "feishu_notice_card", 键: "feishu-notice-card", 名: "飞书提醒带按钮", 默认: false },
  // 话术库（6.3，12-11）：库里是能力开关键 enterprise.cap.script-library，没设 = 关，显式 true 才开（新功能开着）
  { k: "script_library", 键: "script-library", 名: "话术库", 默认: false },
  // 录音加精（6.3 第三块）：能力开关键 enterprise.cap.recording-star，没设 = 关；话术库也开着才生效
  { k: "recording_star", 键: "recording-star", 名: "录音加精", 默认: false },
  // 财务管理（1212A-67A 金额第一刀）：库里是能力开关键 enterprise.cap.finance-mgmt，没设 = 关，显式 true 才开（新功能开着）
  { k: "finance_mgmt", 键: "finance-mgmt", 名: "财务管理", 默认: false },
  // 多合同（金额第二刀 A 单）：库里是能力开关键 enterprise.cap.multi-contract，没设 = 关；财务管理也开着才生效
  { k: "multi_contract", 键: "multi-contract", 名: "多合同", 默认: false },
  // 发票自动识别（1216）：库里是能力开关键 enterprise.cap.invoice-ocr，没设 = 关；财务管理也开着才生效
  { k: "invoice_ocr", 键: "invoice-ocr", 名: "发票自动识别", 默认: false },
  // 回款汇率（金额第二刀 C 单，1218A T-0508 ③ 补设置页拨块）：库里是能力开关键 enterprise.cap.payment-fx，没设 = 关；财务管理也开着才生效（lib/project-core/payment-fx-switch.ts）
  { k: "payment_fx", 键: "payment-fx", 名: "回款汇率", 默认: false },
  // 每人选结算口径（T-0497）：库里是能力开关键 enterprise.cap.settle-pick，没设 = 关；财务管理也开着才生效；隐藏结算底价是它的子项（settle-base-off），父没开不生效（lib/project-core/settle-pick-switch.ts）
  { k: "settle_pick", 键: "settle-pick", 名: "每人选结算口径", 默认: false },
  { k: "settle_base_off", 键: "settle-base-off", 名: `隐藏${结算底价名}`, 默认: false },
  // 财务板块（T-1056）：库里是能力开关键 enterprise.cap.finance-board，没设 = 关；财务管理也开着才生效（lib/project-core/finance-board/switch.ts）
  { k: "finance_board", 键: "finance-board", 名: "财务板块", 默认: false },
  // 到账截图识别（T-1182）：库里是能力开关键 enterprise.cap.receipt-ocr，没设 = 关；财务板块也开着才生效（lib/project/receipt-ocr-switch.ts）
  { k: "receipt_ocr", 键: "receipt-ocr", 名: "到账截图识别", 默认: false },
  // 合同自动识别：库里是能力开关键 enterprise.cap.contract-ocr，没设 = 关；财务板块也开着才生效（lib/project/contract-ocr-switch.ts）
  { k: "contract_ocr", 键: "contract-ocr", 名: "合同自动识别", 默认: false },
  // 三个原先没有界面入口的开关（1216A-UI）：库里都是能力开关键 enterprise.cap.<键>，没设 = 关，显式 true 才开（新功能开着）
  { k: "attach_usage", 键: "attach-usage", 名: "附件占比", 默认: false },
  { k: "onboarding_guide", 键: "onboarding-guide", 名: "新人场景引导", 默认: false },
  { k: "dedup_trace_card", 键: "dedup-trace-card", 名: "查重留痕卡", 默认: false },
  // 接收日历（T-0423，E-1414 / E-1416 选 A）：库里是能力开关键 enterprise.cap.receive-calendar，没设 = 关，显式 true 才开（新功能开着；要过授权）
  { k: "receive_calendar", 键: "receive-calendar", 名: "接收日历（付费）", 默认: false },
  // 见客户前 1 小时提醒（T-0738）：库里是能力开关键 enterprise.cap.prebrief-push，没设 = 关，显式 true 才开（新功能开着；要过授权）
  { k: "prebrief_push", 键: "prebrief-push", 名: "见面提醒（付费）", 默认: false },
  // 自动分配（T-0577，E-1412 第 4 条）：库里是能力开关键 enterprise.cap.auto-assign，二阶段前已有：没设 = 开，显式 false 才关（auto-assign-on.ts；要过授权）
  { k: "auto_assign", 键: "auto-assign", 名: "自动分配（付费）", 默认: true },
  // 批量转让、每人每月限额（T-0813，E-1412）：同自动分配，没设 = 开，显式 false 才关（paid-assign.ts；要过授权）
  { k: "bulk_transfer", 键: "bulk-transfer", 名: "批量转让（付费）", 默认: true },
  { k: "lead_quota", 键: "lead-quota", 名: "每人每月限额（付费）", 默认: true },
];

/** 库里的值（能力开关表：键 → 布尔，没设就没有这一项）→ 总览上显示的开 / 关 */
export function 粘贴开关值of(k: 粘贴开关键, 库值: ReadonlyMap<string, boolean>): boolean {
  const 项 = 粘贴开关们.find((x) => x.k === k)!;
  const v = 库值.get(项.键);
  return 项.默认 ? v !== false : v === true;
}
