/**
 * 识别出来的文字块 → 成行的通用件（发票、合同、本机识别共用）。纯函数，不碰库、不碰文件，浏览器 / 服务端都能引。
 */

/** 一块文字和它的位置（y 向下为正；OCR 的框、PDF 文字层的块都先转成这个） */
export type 文字块 = { text: string; x: number; y: number; h: number; /** 框宽；只有 OCR 的框给，PDF 文字层不给 */ w?: number };

/** 文字块 → 一行一行的文字：y 相近的算一行，行内按 x 排，块之间隔一个空格 */
export function 成行(块们: 文字块[]): string[] {
  return 分行(块们).map((r) => r.map((b) => b.text.trim()).join(" "));
}

/** 同 成行，但留着每行里的块（认购方要用块的位置） */
export function 分行(块们: 文字块[]): 文字块[][] {
  const 好 = 块们.filter((b) => typeof b.text === "string" && b.text.trim() && Number.isFinite(b.x) && Number.isFinite(b.y));
  if (!好.length) return [];
  const 中高 = [...好.map((b) => (Number.isFinite(b.h) && b.h > 0 ? b.h : 10))].sort((a, b) => a - b)[Math.floor(好.length / 2)];
  const 排 = [...好].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const 行们: { cy: number; 块: 文字块[] }[] = [];
  for (const b of 排) {
    const cy = b.y + (b.h || 中高) / 2;
    const 末 = 行们.at(-1);
    if (末 && Math.abs(cy - 末.cy) <= 中高 * 0.6) {
      末.块.push(b);
      末.cy = (末.cy * (末.块.length - 1) + cy) / 末.块.length;
    } else 行们.push({ cy, 块: [b] });
  }
  return 行们.map((r) => r.块.sort((a, b) => a.x - b.x));
}

/** OCR 框（四个角点）→ 文字块。点可以是 [x,y] 或 {x,y}；认不出形状的丢掉 */
export function 框转块(项们: { poly?: unknown; text?: unknown }[]): 文字块[] {
  const 出: 文字块[] = [];
  for (const it of 项们) {
    if (typeof it.text !== "string" || !Array.isArray(it.poly)) continue;
    const 点们 = it.poly.map((p: unknown) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : { x: Number((p as { x?: unknown })?.x), y: Number((p as { y?: unknown })?.y) }));
    if (!点们.length || 点们.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    const xs = 点们.map((p) => p.x);
    const ys = 点们.map((p) => p.y);
    出.push({ text: it.text, x: Math.min(...xs), y: Math.min(...ys), h: Math.max(...ys) - Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) });
  }
  return 出;
}
