/**
 * 停用或改名的选项（T-1504）：老记录还存着原来的字，筛选下拉在启用的选项后面补上，不然选不到。
 * 只给筛选用；新建、编辑的下拉不补。纯函数，服务端和界面共用
 */
export const 停用字上限 = 20;
export type 停用筛选 = { custStatus: string[]; customerType: string[] };

/** 用着的字里、启用选项里已经没有的：去掉空的，最多 停用字上限 个（多了留排在前面的，调用方把用得多的排前面），再定序 */
export function 补停用字(用着的: readonly (string | null)[], 启用: readonly string[]): string[] {
  const 有 = new Set(启用);
  return [...new Set(用着的.filter((x): x is string => !!x?.trim() && !有.has(x)))].slice(0, 停用字上限).sort((a, b) => a.localeCompare(b, "zh-CN"));
}

export const 停用选项 = (s: string) => ({ value: s, label: `${s}（已停用）` });
