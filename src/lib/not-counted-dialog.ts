/**
 * 「这不是一次有效的跟进记录」弹窗的状态（T-0460，取代 8 秒自己消失的 message.warning）：所有记沟通的入口保存后把「已存、但不算有效」的那几条交进来，
 * 全站挂一个弹窗（components/NotCountedDialog.tsx）显示；只有「知道了」能关。
 * 批量确认（首页 AI 卡合并清单）：批开始 / 批结束 之间交进来的先攒着，结束时一次弹出、列出是哪几条，不是每条一弹。
 */
import type { 无效沟通原因 } from "@/lib/enterprise/tri-state-quota";

export type 未计入条 = { 原因: 无效沟通原因; 名?: string };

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
