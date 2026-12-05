/**
 * 导入带来的旧备注里「公海状态：…」（原系统的列，如「公海状态：未退回公海」）是导入那一刻原系统里写的，不是客户现在的实时状态
 * （E-797 第 2 条，Even 按建议：详情里标明「导入时原备注」）。只在显示上提一句，不改备注本身的字（备注可编辑，不能把标签写进去）。
 * 备注里没有这样一行就返回 null
 */
export const 导入原备注提示 = "其中「公海状态：…」是导入时原备注，不是实时状态；现在在不在公海看客户页签";

export function 导入原备注提示of(remark: string | null | undefined): string | null {
  if (!remark) return null;
  return /(^|[\n；;，,、\s])公海状态[：:]/.test(remark) ? 导入原备注提示 : null;
}
