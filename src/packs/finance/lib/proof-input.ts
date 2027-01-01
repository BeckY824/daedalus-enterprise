/** 发票表单交上来的几格怎么认（从 proof-db.ts 搬出，守行数）：没带、认不出的都当没有 */
export const 核对标记of = (x: unknown): unknown => (x as { crossChecked?: unknown } | null | undefined)?.crossChecked;
export const 照记过 = (x: unknown) => (x as { redChecked?: unknown } | null)?.redChecked === true;
export const 规整开票日 = (x: unknown): Date | null => { const d = (x as { invoiceDate?: unknown } | null)?.invoiceDate; const t = typeof d === "string" && d ? new Date(d) : null; return t && !Number.isNaN(t.getTime()) ? t : null; };
