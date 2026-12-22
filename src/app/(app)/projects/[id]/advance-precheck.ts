import { 动作出错话 } from "@/lib/stale-deploy";
import type { 位置 } from "@/lib/project/nodes";
import { 看板推进预检 } from "../actions";

/**
 * 弹「回不了上一阶段」/「交付结清」确认框之前先问一次服务端（T-0755；看板拖动早就是先预检再确认）：
 * 财务项、必填没齐就把原因说在就地小条上、刷新页面，返回 false = 不弹框。只是预演，真推时 改项目节点 照旧再判一遍
 */
export async function 推前预检(projectId: string, 到: 位置, 入口: "完成节点" | "改进程", 做: { 忙: (v: boolean) => void; 报: (话: string) => void; 刷新: () => void }): Promise<boolean> {
  做.忙(true);
  try {
    const r = await 看板推进预检(projectId, 到, 入口);
    const 因 = !r.ok ? r.error : r.还差.length ? `还差必填：${r.还差.join("、")}；补齐再推` : null;
    if (!因) return true;
    做.报(因);
    做.刷新();
  } catch (e) {
    做.报(动作出错话(e, "没推成，请稍后再试"));
  } finally {
    做.忙(false);
  }
  return false;
}
