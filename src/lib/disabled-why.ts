/**
 * 灰按钮说明的句子（T-0456）：只放几处共用、或要按条件挑的；每句都对着让按钮变灰的那个条件。
 * 纯函数，不连库。浮层长相见 components/SchemeC 的 WhyOff。
 */
import { hasVisibleText } from "@/lib/form-validation";

export const AI用完话 = "AI 次数已用完，可刷新余额或在设置填自己的模型 Key";
export const 金额重填话 = "金额认不出，请重填";
/** 设置类页面：「保存」「放弃修改」要改过才能点 */
export const 没改话 = "还没改动，改了才能保存";
export const 没改放弃话 = "还没改动，没有要放弃的";
/** 和服务端拒绝同一句（projects/handover/actions.ts、offboard-handover.ts） */
export const 选接手人话 = "先选接手人";

/** 转让框（客户列表批量、客户详情）确认键为什么灰；null = 能点，或只是在等预览 */
export function 转让缺话(x: { 要选人: boolean; 混线话?: string | null; 等预览: boolean; 原因缺?: string | null; 要说明: boolean; 说明: string }): string | null {
  if (x.混线话) return x.混线话;
  if (x.要选人) return 选接手人话;
  if (x.等预览) return null;
  if (x.要说明 && !hasVisibleText(x.说明)) return "先写转让原因，写了才能转";
  return x.原因缺 ?? null;
}

/** 客户列表批量「删除」全删不了（和 permissions-delete 能删除 同口径：负责人本人删自己的；公海里没有负责人，只有系统管理员能删） */
export const 批量删灰话 = (都在公海: boolean): string =>
  都在公海 ? "勾的都在公海里，只有系统管理员能删；换勾你负责的客户再删" : "勾的都不是你负责的，删不了；换勾你负责的客户再删";
