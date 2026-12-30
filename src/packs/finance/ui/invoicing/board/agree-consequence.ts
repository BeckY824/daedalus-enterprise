/** 待办列表点「同意」合同变更：先取这一条改完要跟着办什么，写进确认框（T-1715）。只提醒不拦，取不到也照样让人确认 */
import type { 后果条 } from "@/components/ConsequenceDialog";
import { 读待办详情Action } from "@/packs/finance/ui/invoicing/board/todo-detail-actions";

const 一条 = (话: string): 后果条 => ({ 标: "提醒", 级: "警", 话 });
const 没算出 = [一条("没算出来，点开详情看")];

export async function 同意后果(id: string, 最多等毫秒 = 4000): Promise<后果条[]> {
  let 表: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      读待办详情Action("合同", id).then((r) => (r?.ok ? (r.提示 ?? []).map(一条) : 没算出)),
      new Promise<后果条[]>((好) => { 表 = setTimeout(() => 好(没算出), 最多等毫秒); }),
    ]);
  } catch { return 没算出; } finally { clearTimeout(表); }
}
