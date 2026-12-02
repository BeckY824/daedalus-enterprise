// 建档 / 领取后提示里「请在 X 前记录一条有效沟通」那句（起链话）是告知，不是警告。
// 提示按「；」拼接：只有每一段都是限时句时才算纯告知；夹着别的话（如「没放进公海：…」）仍按警告显示。
const 限时段 = /^(\d+ 个线索项目)?请在 .+ 前(各)?记录一条有效沟通$/;

export function 只是限时句(提示: string): boolean {
  const 段 = 提示.split("；").map((s) => s.trim()).filter(Boolean);
  return 段.length > 0 && 段.every((s) => 限时段.test(s));
}
