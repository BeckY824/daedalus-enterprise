/** 比「返回里不带某个金额」前先去掉随机编号：编号中间固定有一段 0000，前一位碰巧是 7 或 9 就会被认成 70000、90000。 */
export const 去编号 = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v)).replace(/c[a-z0-9]{24}(?![a-z0-9])/g, "");
