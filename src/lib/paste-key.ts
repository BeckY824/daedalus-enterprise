/** 粘贴的话比对用的两个小判断（首页直写、飞书直写、同名提示都用，T-1798 从 agent/direct-write 搬来） */

/** 规整键：全角转半角（NFKC）、去掉全部空白（含全角空格、NBSP、零宽）、转小写。名字、客户名两边都过这一把再比 */
export function 规整键(s: string): string {
  return (s ?? "").normalize("NFKC").replace(/[\s\u00a0\u3000\u200b-\u200d\ufeff]+/g, "").toLowerCase();
}

/** 原话像不像一段粘进来的聊天（和 Composer 的「三行以上、六十字以上」同一个形状）：只用来决定「认不出时要不要补一句没写入」 */
export function 像粘贴的聊天(原话: string): boolean {
  const 行 = 原话.split(/\r?\n/).filter((l) => l.trim()).length;
  return 行 >= 3 && [...原话].length >= 60;
}
