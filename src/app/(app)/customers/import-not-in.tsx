/** 导完以后「没进来」的行逐行写原因（T-0950）。从 import-steps.tsx 分出来 */

import type { 撞已有 } from "./import-actions";
import { CheckBar, 第几行 } from "./import-steps";

/**
 * 一次导入的几个数。回收站里：号码撞上回收站、没新建的（企业版）。撞已有：撞上已有客户跳过的行和撞的号或名（企业版 M-导入-29，最多 20 条）。
 * 没进：没进来的行和原因。名称待核：照常导进来、名字像人名或称呼的行（企业版 T-0850）。这四样服务端每趟只报那一趟的，抽屉逐趟加起来
 */
export type 合计 = { 新建: number; 补空: number; 跳过: number; 进不了: number; 回收站里?: number; 撞已有?: 撞已有[]; 没进?: 撞已有[]; 名称待核?: 撞已有[] };

/** 撞上已有客户的行里，负责人真收到提醒的那几行写一句（T-1433） */
export const 标已提醒 = (撞?: 撞已有[], 行号?: number[]) => 撞?.map((x) => (行号?.includes(x.行号) ? { ...x, 原因: `${x.原因}，已提醒负责人` } : x));

/** 没进来的行先列 200 行，其余只写总数 */
const 没进先列 = 200;
export function 没进明细({ 行, 粘贴 = false }: { 行: 撞已有[]; 粘贴?: boolean }) {
  return (
    <div className="import-not-in-list">
      {行.slice(0, 没进先列).map((x) => <div key={x.行号}>{第几行(x.行号, 粘贴)}：{x.原因}</div>)}
      {行.length > 没进先列 && <div>{`只列前 ${没进先列} 行，还有 ${行.length - 没进先列} 行没列出来`}</div>}
    </div>
  );
}

/** 逐行写第几行、什么原因，长了在框里滚。「没进来」和完成那句「M 条没进来」同一口径，回收站里的（算在跳过里）另写一个数 */
export function 没进清单({ 行, 回收站里 = 0, 粘贴 = false }: { 行?: 撞已有[]; 回收站里?: number; 粘贴?: boolean }) {
  if (!行?.length) return null;
  const 没进 = 行.length - 回收站里, 回收 = `有 ${回收站里} 行号码在回收站、没有新建`;
  const 标题 = 没进 <= 0 ? 回收 : `有 ${没进} 行没进来${回收站里 ? `，另${回收}` : ""}`;
  return <CheckBar kind="warn" label="没进来" testid="import-not-in" 项={[{ key: "没进来", 标题, 详情: <没进明细 行={行} 粘贴={粘贴} /> }]} />;
}

/** 照常导进来、但客户名称要看一眼的行（企业版 T-0850）：只提醒，不算没进来 */
export function 名称待核清单({ 行, 粘贴 = false }: { 行?: 撞已有[]; 粘贴?: boolean }) {
  if (!行?.length) return null;
  return <CheckBar kind="warn" label="名称待核" testid="import-name-check" 项={[{ key: "名称待核", 标题: `有 ${行.length} 行客户名称要核对，已照常导入`, 详情: <没进明细 行={行} 粘贴={粘贴} /> }]} />;
}
