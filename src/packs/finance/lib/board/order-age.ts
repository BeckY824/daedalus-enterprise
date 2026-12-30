/**
 * 新老单（T-1056）：打开财务板块那刻已签约、或已在订单阶段 = 老单，之后不再变；「历史补录」标记不参与，所以这里不收它。
 *   - 首次签约：最早一份合同的录入时刻（含后来作废的，作废重签仍是老单）；首次进订单：最早一次进订单阶段的时刻
 *   - 没记过启用时间（settings.ts 启用时间 回 null）一律当老单
 */
export function 是老单(x: { 启用时间: Date | null; 首次签约: Date | null; 首次进订单: Date | null }): boolean {
  const { 启用时间: 开 } = x;
  return !开 || [x.首次签约, x.首次进订单].some((t) => !!t && t.getTime() <= 开.getTime());
}

/** 批次页列不列这张平台单（T-1686）：新单列；老单只有打开板块之后才标成平台单的列，打开前就标好的照旧不列 */
export function 批次页列得出(x: Parameters<typeof 是老单>[0], 标于: Date | null): boolean {
  return !是老单(x) || (!!x.启用时间 && !!标于 && 标于.getTime() > x.启用时间.getTime());
}
