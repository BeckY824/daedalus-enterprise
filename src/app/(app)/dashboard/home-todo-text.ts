import type { 待分配数 } from "@/lib/enterprise/await-assign-core";
import { 待分配筛名, 待分配链接 } from "@/lib/enterprise/await-assign-core";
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

export type 提醒数们 = Parameters<typeof 提醒话们>[0] & { 错线?: number; 待补去?: string };
/** 有页面的给 去；只在首页摘要条上能办的给 滚（那一行的选择器） */
export type 今天项 = { key: string; 名: string; 数: number; 去?: string; 滚?: string };

/** 抽屉「今天」的两组（T-1690）：件数只在这里算。本人待办不在这里（抽屉里自己列、自己数）；超持有上限不计数 */
export function 今天两组(x: 提醒数们 | undefined): { 定: 今天项[]; 办: 今天项[] } {
  if (!x) return { 定: [], 办: [] };
  const 有 = (们: 今天项[]) => 们.filter((y) => y.数 > 0);
  return {
    定: 有([
      { key: "line-fix", 名: "分错业务线", 数: x.错线 ?? 0, 去: "/line-fixes" },
      { key: "delete", 名: "删除申请", 数: x.删除, 去: "/delete-requests" },
      { key: "transfer", 名: "历史留存划转", 数: x.划转, 去: "/pool/approvals" },
      { key: "share", 名: "待你确认的项目", 数: x.共享, 滚: "[data-testid=home-share-confirm]" },
      { key: "giveup", 名: "新分到你可豁免", 数: x.放弃, 滚: "[data-testid=home-giveup]" },
      { key: "verify", 名: "待复核的线索", 数: x.复核, 滚: "#verify-inbox" },
    ]),
    办: 有([
      { key: "await", 名: 待分配筛名, 数: x.待分配?.条数 ?? 0, 去: 待分配链接 },
      { key: "coach", 名: "待回复主题", 数: (x.主题?.最早 && x.主题.条数) || 0, 滚: "[data-testid=home-coach-topics]" },
      { key: "reply", 名: "待回复客户", 数: (x.客户?.最早 && x.客户.条数) || 0, 滚: "[data-testid=home-reply-due]" },
      { key: "name", 名: "客户名称待补", 数: x.待补 ?? 0, 去: x.待补去 },
    ]),
  };
}
