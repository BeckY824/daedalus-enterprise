/** 首页对话流之外麦麦拟的稿（T-1830）：补上卡号、记原卡，确认和忽略走卡上现成的路 */
import { 新功能开着 } from "@/lib/capability";
import { 发卡号 } from "./ai-card-once";
import { 出卡留底功能键, 记原卡 } from "./ai-card-trace";

/** 开关关着、切换视图、没记上：原样还回去，卡一字不动 */
export async function 留草稿<T extends { kind: string }>(我: { id: string; 视图由?: unknown }, 卡: T): Promise<T> {
  if (我.视图由 || !新功能开着(出卡留底功能键)) return 卡;
  const 带号: T & { 卡号: string; 留样?: true } = 发卡号(卡);
  await 记原卡(我, [带号]);
  return 带号.留样 ? 带号 : 卡;
}
