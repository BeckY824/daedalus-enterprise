/**
 * 导入对照表里「成员」下拉的选项：当前值不在可选名单里（成员已停用）时补一项「名字（已停用）」，灰着不可选，
 * 免得 antd Select 把内部 id 原样显示出来。只改显示，不替换用户存的映射。
 */
export type 成员选项项 = { value: string; label: string; disabled?: boolean };

export function 补停用成员选项(选项: 成员选项项[], 当前值: string | null | undefined, 全部成员名: Record<string, string>): 成员选项项[] {
  if (!当前值 || 选项.some((o) => o.value === 当前值)) return 选项;
  const 名 = 全部成员名[当前值];
  if (!名) return 选项;
  return [...选项, { value: 当前值, label: `${名}（已停用）`, disabled: true }];
}
