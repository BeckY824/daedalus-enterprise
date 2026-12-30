/**
 * 一格样例打码：号码只留头 3 尾 2，邮箱只留域名，长文本截到 24 个字。
 *
 * 号码按「一段数字连着 + - 空格 括号」认：138-1234-5678、138 1234 5678、+86 138 1234 5678、(010) 8888-6666
 * 去掉分隔符后数位 ≥6 就打码。只放过 2026-10-24（可带一个钟点）这种日期：AI 认日期列要看得出它是日期
 */
export function 打码(v: string): string {
  let s = v.trim().replace(/\s+/g, " ");
  s = s.replace(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "***@$1");
  s = s.replace(/\+?\(?\d[\d\s()-]*\d\)?/g, (段) => {
    if (/^\d{4}-\d{1,2}-\d{1,2}( \d{1,2})?$/.test(段)) return 段;
    const d = 段.replace(/\D/g, "");
    if (d.length < 6) return 段;
    return `${段.startsWith("+") ? "+" : ""}${d.slice(0, 3)}${"*".repeat(d.length - 5)}${d.slice(-2)}`;
  });
  return s.length > 24 ? `${s.slice(0, 24)}…` : s;
}
