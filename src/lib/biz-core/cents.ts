/** 金额换成分。单拎一份：节点必填的纯规则界面也引（required.ts → gate-rules.ts），不把整份 money.ts 带进首屏（T-1056） */

/** 四舍五入到整数，正负对称；先收到 6 位小数，抹掉 1.005 × 100 = 100.49999 这类尾巴 */
export const 整 = (n: number): number => { const v = Math.round(Number(Math.abs(n).toFixed(6))); return n < 0 && v ? -v : v; };
export const 分 = (元数: number): number => 整(元数 * 100);
