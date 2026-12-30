import type { 待分配数 } from "@/lib/enterprise/await-assign-core";
import { 待分配筛名 } from "@/lib/enterprise/await-assign-core";
import type { 待回复主题数 } from "@/lib/enterprise/coach-todo-type";
import type { 待回复客户数 } from "@/lib/enterprise/reply-notice";

/**
 * 首页顶部待办汇总的各段话（UI-1208e C 去重聚合）：待分配新线索 / 待回复主题 / 待回复客户各一段；
 * 「待回复主题」和「待回复客户」最早那条落在同一个项目上时，合成一段「待回复 主题 N 条 · 客户 M 条（同一项目）」，
 * 不再同一件事摆两颗胶囊。纯函数，只看传进来的数据。
 */
export function 待办话们(待分配: 待分配数 | null | undefined, 主题: 待回复主题数 | null | undefined, 客户: 待回复客户数 | null | undefined): string[] {
  const 话们: string[] = [];
  if (待分配?.条数) 话们.push(`${待分配筛名} ${待分配.条数} 条`);
  const 有主题 = !!(主题?.条数 && 主题.最早);
  const 有客户 = !!(客户?.条数 && 客户.最早);
  if (有主题 && 有客户 && 主题!.最早!.projectId === 客户!.最早!.projectId) 话们.push(`待回复 主题 ${主题!.条数} 条 · 客户 ${客户!.条数} 条（同一项目）`);
  else {
    if (有主题) 话们.push(`待回复主题 ${主题!.条数} 条`);
    if (有客户) 话们.push(`待回复客户 ${客户!.条数} 条`);
  }
  return 话们;
}

/** 汇总条要不要摆：原来是「≥ 2 种待办」；同一项目合并后只剩 1 段话，但底下仍是两条白条，照样收进汇总里 */
export function 要汇总(待分配: 待分配数 | null | undefined, 主题: 待回复主题数 | null | undefined, 客户: 待回复客户数 | null | undefined): boolean {
  const 种 = (待分配?.条数 ? 1 : 0) + (主题?.条数 && 主题.最早 ? 1 : 0) + (客户?.条数 && 客户.最早 ? 1 : 0);
  return 种 >= 2;
}

/** 首页提醒摘要条的各段话（T-1092）：和各提醒行「没数据不画」同一批数，全用首页本来就读好的，不另查 */
export function 提醒话们(x: { 删除: number; 划转: number; 共享: number; 放弃: number; 待分配: 待分配数 | null | undefined; 主题: 待回复主题数 | null | undefined; 客户: 待回复客户数 | null | undefined; 复核: number; 超上限: number; 待补?: number }): string[] {
  const 段 = (n: number, 话: string) => (n > 0 ? [话] : []);
  return [
    ...段(x.删除, `删除申请 ${x.删除} 条`),
    ...段(x.划转, `历史留存划转 ${x.划转} 条`),
    ...段(x.共享, `待你确认的项目 ${x.共享} 个`),
    ...段(x.放弃, `新分到你可豁免 ${x.放弃} 条`),
    ...待办话们(x.待分配, x.主题, x.客户),
    ...段(x.复核, `待复核的线索 ${x.复核} 条`),
    ...段(x.超上限, `名下 ${x.超上限} 人超持有上限`),
    ...段(x.待补 ?? 0, `客户名称待补 ${x.待补} 位`),
  ];
}
