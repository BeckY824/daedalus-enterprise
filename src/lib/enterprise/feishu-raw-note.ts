/**
 * 飞书单独发来的图 / 视频 / 语音 / 文件没读出文字时，写进跟进正文的占位句（1217e）。
 * 判有效沟通时这句不算内容：整句等于它 = 没有内容；同事在后面补了字，占位句那部分不计字数。
 * 旧占位句（「聊天没有读出来，原文件见附件」）不在这里：以前写进去的记录，判定结果一字不变。
 */
export const 没读出占位句 = "没读出文字，原件见附件";

/** 判有效沟通前先去掉占位句：开头的占位句、或独占一行的占位句去掉；不含占位句的原样返回（不动首尾空白） */
export function 去占位句(内容: string | null | undefined): string | null | undefined {
  if (!内容 || !内容.includes(没读出占位句)) return 内容;
  const 净 = 内容.trim();
  if (净 === 没读出占位句) return "";
  const 去头 = 净.startsWith(没读出占位句) ? 净.slice(没读出占位句.length) : 净;
  return 去头.split("\n").filter((行) => 行.trim() !== 没读出占位句).join("\n").trim();
}
