/**
 * 功能使用情况页（T-0741）：scripts/sql/use-count-all.sql 里每个功能键的中文名。
 * 计数表的名字取登记表（use-count-registry.ts），AI 用量取 AI_FEATURES（lib/ai-usage.ts），这里只写操作日志那一份；
 * SQL 里加了功能没起名，tests/ent-feature-usage.test.ts 会红。没起名的一律不把英文键名露出去。
 */
import { AI_FEATURES, 简报名, type AiFeature } from "@/lib/ai-usage";
import { 使用功能表 } from "./use-count-registry";

const 操作日志名: Record<string, string> = {
  "audit-create-customer": "新建客户", "audit-update-customer": "修改客户", "audit-assign-customer": "分配客户", "audit-pool-customer": "客户退回公海",
  "audit-line-fix": "报分错业务线、确认", "audit-claim-customer": "领取公海客户", "audit-pool-restore-customer": "从公海恢复客户", "audit-pool-invalid-customer": "客户判无效进公海", "audit-delete-customer": "删除客户", "audit-delete-request": "删除申请",
  "audit-merge-customer": "合并客户", "audit-merge-undo-customer": "撤回客户合并", "audit-merge-request-customer": "申请合并客户", "audit-handover-customer": "转让客户 / 项目",
  "audit-create-project": "新建项目", "audit-update-project": "修改项目", "audit-delete-project": "删除项目", "audit-assign-project": "分配项目", "audit-pool-project": "项目退回公海",
  "audit-pool-assign-project": "从公海分配项目", "audit-merge-project": "合并项目", "audit-merge-request-project": "申请合并项目", "audit-merge-undo-project": "撤回项目合并",
  "audit-project-member": "项目组员增改", "audit-project-move-customer": "项目改挂客户",
  "audit-merge-approve": "同意合并申请", "audit-merge-reject": "驳回 / 撤回合并申请", "audit-merge-objection": "合并异议处理", "audit-not-dupe": "标记不是重复客户",
  "audit-share-confirm": "共享确认", "audit-restore-request": "申请恢复客户", "audit-release-cap": "退回超上限审批",
  "audit-create-contact": "新建联系人", "audit-update-contact": "修改联系人", "audit-merge-contact": "合并联系人",
  "audit-create-followup": "写跟进记录", "audit-update-followup": "修改跟进记录", "audit-create-projectnote": "记项目进程", "audit-update-projectnote": "修改项目进程", "audit-create-followplan": "新建跟进计划", "audit-update-followplan": "修改跟进计划",
  "audit-create-task": "新建待办", "audit-update-task": "修改待办", "audit-create-attachment": "上传 / 修改附件",
  "audit-create-channel": "新建渠道", "audit-update-channel": "修改渠道", "audit-channel-main": "主渠道维护",
  "audit-create-lead": "新建线索", "audit-update-lead": "修改线索", "audit-delete-lead": "删除线索", "audit-convert-lead": "线索转客户", "audit-giveup-lead": "放弃线索",
  "audit-lead-verify": "线索核实", "audit-lead-assign-quota": "线索分配与限额设置",
  "audit-create-entblocker": "登记卡点", "audit-update-entblocker": "修改 / 删除卡点",
  "audit-payment": "登记回款", "audit-settle": "结算处理", "audit-settle-migrate": "结算数据搬迁", "audit-contract": "合同增改", "audit-contract-seed": "合同数据补录",
  "audit-contract-ocr": "按识别结果录合同", "audit-acceptance-date": "改验收日期",
  "audit-invoice": "开票处理", "audit-commission-offline": "提成线下发放标记", "audit-amount-pending": "金额待定标记", "audit-update-entcommission": "修改提成",
  "audit-credit-zero": "点数清零", "audit-recording-upload": "上传录音", "audit-recording-attach": "挂上录音", "audit-recording-delete": "删除录音", "audit-update-entcoachrecording": "修改录音点评",
  "audit-create-recording-star": "录音加精", "audit-update-entrecordingstar": "修改录音加精", "audit-coach-topic": "教练主题", "audit-skill-score": "能力打分",
  "audit-create-entscript": "新建话术", "audit-update-entscript": "修改话术", "audit-delete-entscript": "删除话术", "audit-script-scene": "话术场景维护",
  "audit-import-customer": "导入客户", "audit-import-undo": "撤销导入", "audit-export": "导出数据", "audit-trash": "回收站恢复 / 彻底删除", "audit-delete-other": "删除其他记录",
  "audit-dept": "部门维护", "audit-member": "成员角色与组织同步", "audit-user-manage": "账号管理", "audit-handover-user": "成员离职交接", "audit-device-revoke": "踢下已登录的机器",
  "audit-view-as-user": "切换成员视图", "audit-view-as-other": "退出成员视图 / 切换被拦", "audit-update-setting": "修改设置", "audit-scene-pack": "应用 / 撤回场景包", "audit-dict-config": "选项字典维护",
  "audit-feishu-card": "飞书收件处理", "audit-ai-profile-dismiss": "忽略 AI 画像建议", "audit-ai_apply-ai": "采用 AI 建议", "audit-ai_undo-ai": "撤回 AI 建议", "audit-ai_call": "AI 调用与有用反馈",
  "audit-other": "其他操作（没归类）",
};
const 计数名 = new Map(使用功能表.map((f) => [f.键, f.名]));
const AI前缀 = "audit-ai_use-";

export function 功能中文名(键: string): string {
  if (键.startsWith(AI前缀)) {
    const k = 键.slice(AI前缀.length);
    return `AI：${k === "brief" ? 简报名() : Object.hasOwn(AI_FEATURES, k) ? AI_FEATURES[k as AiFeature] : "其他"}`;
  }
  return 计数名.get(键) ?? (Object.hasOwn(操作日志名, 键) ? 操作日志名[键] : "没起名的功能");
}
