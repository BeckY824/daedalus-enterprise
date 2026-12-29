/** 批准退回公海后的结果话：一条没批成时不写「已放进公海」 */
export function 批准结果话(批了: number, 没成: readonly { 原因: string }[]): string {
  return `已批准 ${批了} 条${批了 ? "，已放进公海" : ""}${没成.length ? `；${没成.length} 条没退成：${没成[0].原因}` : ""}`;
}
