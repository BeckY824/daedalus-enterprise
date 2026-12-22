/** 功能使用情况页（T-0741）：能选的周数和回给浏览器的形状。单独一个小文件，浏览器组件引它不会带进服务端代码 */
export const 周数选项 = [4, 8, 12] as const;
export type 周数 = (typeof 周数选项)[number];
export const 默认周数: 周数 = 4;
export const 状态们 = ["没人用", "没打开", "在用"] as const;
export type 使用状态 = (typeof 状态们)[number];
/** 一个功能一行；周 和 周们 一一对应（最近一周在前）。只到功能这一层：没有人、没有键名 */
export type 功能使用行 = { 名: string; 状态: 使用状态; 周: { 人: number; 次: number }[] };
export type 功能使用结果 = { /** 每周的周一，北京日 YYYY-MM-DD，最近一周在前 */ 周们: string[]; 行们: 功能使用行[] };
