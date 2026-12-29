/** 电话、座机的拨号链接（T-1539）。分机写成停顿后自动拨（,801）；打了码、一格好几个号、夹着别的字的给 null */
export function telHref(value: string): string | null {
  const m = /^(.*?)(?:\s*(?:转|分机|ext\.?|#)\s*(\d{1,6}))?$/i.exec(value.trim());
  const 主 = (m?.[1] ?? "").replace(/＋/g, "+");
  if (!/^\+?[\d\s\-()（）－—–.]+$/.test(主)) return null;
  // 国际写法里括号内的 0 是国内长途前缀，拨 + 号时不带
  const 号 = (主.startsWith("+") ? 主.replace(/[(（]0[)）]/, "") : 主).replace(/[^\d+]/g, "");
  if (号.replace("+", "").length < 5 || 号.replace("+", "").length > 15) return null;
  return `tel:${号}${m?.[2] ? `,${m[2]}` : ""}`;
}
