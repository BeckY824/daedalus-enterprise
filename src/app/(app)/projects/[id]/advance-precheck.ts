import { 动作出错话 } from "@/lib/stale-deploy";
import type { 位置 } from "@/lib/project-core/nodes";
import { 看板推进预检 } from "@/actions/project-actions";

/**
 * 弹「回不了上一阶段」/「交付结清」确认框之前先问一次服务端（T-0755；看板拖动早就是先预检再确认）：
 * 财务项、必填没齐就把原因说在就地小条上、刷新页面，返回 false = 不弹框。只是预演，真推时 改项目节点 照旧再判一遍
 */
export async function 推前预检(projectId: string, 到: 位置, 入口: "完成节点" | "改进程", 做: { 忙: (v: boolean) => void; 报: (话: string) => void; 刷新: () => void; 提醒?: (话: string) => void }): Promise<false | { 清取消金额?: true; 要签约日期?: true }> {
  做.忙(true);
  try {
    const r = await 看板推进预检(projectId, 到, 入口);
    const 因 = !r.ok ? r.error : r.话;
    if (!因) {
      if (!r.ok) return {};
      if (r.提醒) 做.提醒?.(r.提醒);
      return { 清取消金额: r.清取消金额, 要签约日期: r.要签约日期 };
    }
    做.报(因);
    做.刷新();
  } catch (e) {
    做.报(动作出错话(e, "没推成，请稍后再试"));
  } finally {
    做.忙(false);
  }
  return false;
}

/**
 * 「完成节点」补填框打开时只差财务项（框里没有「确认推进」，T-0770）：照样问一次服务端——提醒财务、记被拦都在 看板推进预检 里，原来靠点确认推进才走到。
 * 原因框里已经写着，不另报；页面是旧的、财务其实处理完了也刷新，按钮就回来
 */
export function 静默问财务(projectId: string, 到: 位置, 刷新: () => void): void {
  void 推前预检(projectId, 到, "完成节点", { 忙: () => {}, 报: () => {}, 刷新 }).then((过) => { if (过) 刷新(); });
}
