/** 记录页里各栏自己滚的位置：记和放（从 list-return.ts 抽出） */
/** 记录页在电脑上一屏高、各栏自己滚：[第几个容器, 滚到多少] */
export type 内滚 = readonly [number, number];
export const 内滚容器 = ".rec-page > .rec, .rec-rail, .rec-col, .rec-right, .rec-zone, .cd-zb, .cd-mid, .cd-side, .proj-2col, .proj-main, .proj-side, #project-follow-body";
export const 内滚位 = (): 内滚[] => [...document.querySelectorAll(内滚容器)].map((e, i) => [i, Math.round(e.scrollTop)] as const).filter(([, t]) => t > 0);
/** 都放到位了才回 true；内容还没撑够高的下一帧再放 */
export function 放内滚(们: readonly 内滚[]): boolean {
  const 有 = document.querySelectorAll(内滚容器);
  let 全到 = true;
  for (const [i, t] of 们) {
    const e = 有[i];
    if (e) e.scrollTop = t;
    if (!e || Math.abs(e.scrollTop - t) > 2) 全到 = false;
  }
  return 全到;
}
