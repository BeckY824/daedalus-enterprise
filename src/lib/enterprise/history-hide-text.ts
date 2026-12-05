/**
 * E-829：全站公海计数旁「不含已隐藏的 N 位」的唯一出处（纯函数，客户端 / 服务端 / AI 工具都从这里取，不各写各的）。
 * N = 这次查询条件下被「历史导入默认隐藏」藏掉的匹配数；N 为 0 或不是正整数时不出句子。
 */
export function 不含已隐藏句(n: number | null | undefined, 格式: (n: number) => string = String): string {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? `不含已隐藏的 ${格式(n)} 位` : "";
}
