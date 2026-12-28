/**
 * 「这不是一次有效的跟进记录」弹窗的状态（T-0460，取代 8 秒自己消失的 message.warning）：所有记沟通的入口保存后把「已存、但不算有效」的那几条交进来，
 * 全站挂一个弹窗（components/NotCountedDialog.tsx）显示；只有「知道了」能关。
 * 批量确认（首页 AI 卡合并清单）：批开始 / 批结束 之间交进来的先攒着，结束时一次弹出、列出是哪几条，不是每条一弹。
 */
import type { 无效沟通原因 } from "@/lib/enterprise/not-counted-words";

export type 未计入条 = { 原因: 无效沟通原因; /** 自己的原因话（飞书转来的聊天「聊天原文不足 N 个字」）；没有 = 按原因查 无效原因话 */ 原因话?: string; 名?: string; /** 内容前 12 个字（超出加…）：批量和连存两条时分得清是哪一条 */ 内容?: string; /** 不在超时计时中（回收预警入口：服务端没带「超时短沟通」）：弹窗不说「也不会重置超时计时」 */ 不提超时?: boolean; /** 软无效（凑字 / 敷衍 / 整词重复）且 AI 已配置：保存后 AI 正在复核，结论几秒后才有，弹窗不下「不算」的结论 */ AI复核中?: boolean };
export const AI复核中话 = "已保存。这条看着像凑字 / 敷衍，AI 正在复核，几秒后刷新看结果";
export const 内容摘要字数 = 12;
/** 取内容前 12 个字（按字、不按字节；去掉换行和首尾空白），超出加「…」；没有内容 = undefined */
export function 内容摘要(内容: string | null | undefined): string | undefined {
  const 字们 = [...(内容 ?? "").replace(/\s+/g, " ").trim()];
  if (!字们.length) return undefined;
  return 字们.length > 内容摘要字数 ? `${字们.slice(0, 内容摘要字数).join("")}…` : 字们.join("");
}

let 现: readonly 未计入条[] = [];
let 攒: 未计入条[] = [];
let 批深 = 0;
const 听众 = new Set<() => void>();
const 发 = () => 听众.forEach((f) => f());

export const 订未计入 = (f: () => void) => {
  听众.add(f);
  return () => void 听众.delete(f);
};
export const 看未计入 = (): readonly 未计入条[] => 现;
export function 记未计入条(条: 未计入条) {
  if (批深 > 0) 攒.push(条);
  else {
    现 = [...现, 条];
    发();
  }
}
export const 批开始 = () => void (批深 += 1);
export function 批结束() {
  批深 = Math.max(0, 批深 - 1);
  if (批深 > 0 || !攒.length) return;
  现 = [...现, ...攒];
  攒 = [];
  发();
}
export function 知道了() {
  现 = [];
  发();
}
