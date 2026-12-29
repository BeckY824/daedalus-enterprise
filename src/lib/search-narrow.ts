/* 带字母的词（T-1476）：索引区分大小写、直接换会漏，只拿它圈小范围——挑词里写法最少的一段三字，把 GLOB 认的每种写法（大小写、全角）OR 起来，圈出来的再用原 GLOB 核 */
const 写法上限 = 128; // 一个字母最多 5 种（大小写、全角、ſ / K 号），三个字母 125
function 字写法(c: string, groups: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const v = [...(groups.get(c) ?? [c])];
  return /^[A-Za-z]$/.test(c) ? [...v, ...v.filter((x) => /^[A-Za-z]$/.test(x)).map((x) => String.fromCharCode(x.charCodeAt(0) + 0xfee0))] : v;
}
/** 圈范围的 MATCH 串；不足三个字、带空字符（MATCH 会报错）、写法超上限返回 null（照旧整表 GLOB） */
export function 圈范围式(k: string, groups: ReadonlyMap<string, ReadonlySet<string>>): string | null {
  const 字 = [...k].map((c) => 字写法(c, groups));
  if (字.length < 3 || !k.isWellFormed() || k.includes("\0")) return null;
  let 起 = 0, 少 = Infinity;
  for (let i = 0; i + 3 <= 字.length; i++) {
    const n = 字[i].length * 字[i + 1].length * 字[i + 2].length;
    if (n < 少) { 起 = i; 少 = n; }
  }
  if (少 > 写法上限) return null;
  let 串 = [""];
  for (const v of 字.slice(起, 起 + 3)) 串 = 串.flatMap((a) => v.map((b) => a + b));
  return 串.map((x) => `"${x.replace(/"/g, '""')}"`).join(" OR ");
}

/* 几乎人人都有的词（com、ltd 这类）圈一遍再逐行核比整表扫慢：先数，超过上限走原写法。数到上限加一就停 */
let 上限 = 5000;
export function 设圈上限(n?: number) { 上限 = n ?? 5000; }
export async function 圈得少(查: (sql: string, ...v: unknown[]) => PromiseLike<unknown>, 表: "CustomerSearch" | "CustomerExtraSearch", 式: string): Promise<boolean> {
  // 数的那句出错就当圈不了、走原写法：圈只为快，不能让整次搜索跟着失败
  try {
    const r = (await 查(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM "${表}" WHERE "${表}" MATCH ? LIMIT ${上限 + 1})`, 式)) as { n: number | bigint }[];
    return Number(r[0]?.n ?? 0) <= 上限;
  } catch (e) {
    console.error("[search-narrow] 数命中出错，走原写法", e);
    return false;
  }
}
