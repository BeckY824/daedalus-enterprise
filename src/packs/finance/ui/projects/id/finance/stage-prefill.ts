/** 合同识别 → 付款阶段卡的带初值通道。卡是懒加载的，点的时候可能还没挂上：先记下，挂上那一刻再给 */
import type { 带来的段 } from "@/packs/finance/ui/projects/id/finance/StageCard";

type 接 = (行们: 带来的段[]) => void;
const 接口们 = new Map<string, 接>();
const 应有 = new Set<string>();
const 在等 = new Map<string, (接口: 接) => void>();
export const 等卡毫秒 = 5000;

/** 财务办理里摆了这个项目的付款阶段卡（不等卡的代码下载完）；回撤销 */
export function 报有付款阶段卡(projectId: string): () => void {
  应有.add(projectId);
  return () => { 应有.delete(projectId); };
}

/** 付款阶段卡挂上时登记；回撤销 */
export function 登记付款阶段卡(projectId: string, 接口: 接): () => void {
  接口们.set(projectId, 接口);
  在等.get(projectId)?.(接口);
  return () => { 接口们.delete(projectId); };
}

/** 完(false) = 打不开：页面上本来就没有这张卡（马上回），或等超时。返回的函数 = 不等了 */
export function 带初值打开付款阶段(projectId: string, 行们: 带来的段[], 完: (开了: boolean) => void): () => void {
  const 现有 = 接口们.get(projectId);
  if (现有 || !应有.has(projectId)) {
    现有?.(行们);
    完(!!现有);
    return () => {};
  }
  const 撤 = () => { clearTimeout(表); 在等.delete(projectId); };
  const 表 = setTimeout(() => { 撤(); 完(false); }, 等卡毫秒);
  在等.set(projectId, (接口) => { 撤(); 接口(行们); 完(true); });
  return 撤;
}
