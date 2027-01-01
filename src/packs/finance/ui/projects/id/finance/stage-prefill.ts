/** 合同识别 → 付款阶段卡的带初值通道。卡是懒加载的，点的时候可能还没挂上：先记下，挂上那一刻再给 */
import type { 带来的段 } from "@/packs/finance/ui/projects/id/finance/StageCard";

type 接 = (行们: 带来的段[]) => void;
const 接口们 = new Map<string, 接>();
const 在等 = new Map<string, (接口: 接) => void>();
/** 要等两段：存完合同页面把新数刷回来（第一份合同存上以前，这一单没有这张卡）、卡的代码下载完 */
export const 等卡毫秒 = 10_000;

/** 付款阶段卡挂上时登记；回撤销 */
export function 登记付款阶段卡(projectId: string, 接口: 接): () => void {
  接口们.set(projectId, 接口);
  在等.get(projectId)?.(接口);
  return () => { 接口们.delete(projectId); };
}

/** 完(false) = 等超时了也没有这张卡。没挂上时分不出是数据还在路上还是真没有，一律先等。返回的函数 = 不等了 */
export function 带初值打开付款阶段(projectId: string, 行们: 带来的段[], 完: (开了: boolean) => void): () => void {
  const 现有 = 接口们.get(projectId);
  if (现有) {
    现有(行们);
    完(true);
    return () => {};
  }
  const 撤 = () => { clearTimeout(表); 在等.delete(projectId); };
  const 表 = setTimeout(() => { 撤(); 完(false); }, 等卡毫秒);
  在等.set(projectId, (接口) => { 撤(); 接口(行们); 完(true); });
  return 撤;
}
