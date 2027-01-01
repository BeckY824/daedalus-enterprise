/** 发票表单交上来的几格怎么认（从 proof-db.ts 搬出，守行数）：没带、认不出的都当没有 */
export const 核对标记of = (x: unknown): unknown => (x as { crossChecked?: unknown } | null | undefined)?.crossChecked;
export const 照记过 = (x: unknown) => (x as { redChecked?: unknown } | null)?.redChecked === true;
