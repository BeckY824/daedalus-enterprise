/** 大写金额 → 数（发票核对、合同识别共用）。纯函数 */
const 大写数字: Record<string, number> = {};
["零〇", "壹壱一", "贰貳弍二", "叁參叄参三", "肆四", "伍五", "陆陸六", "柒七", "捌八", "玖九"].forEach((们, n) => { for (const c of 们) 大写数字[c] = n; });
const 位 = `[${Object.keys(大写数字).filter((c) => 大写数字[c]).join("")}]`;
const 零 = "[零〇]?";
const 段规则 = new RegExp(`^(?:(${位})[仟千])?${零}(?:(${位})[佰百])?${零}(?:(${位})?[拾十])?${零}(${位})?$`);
const 角分规则 = new RegExp(`^[零〇]?(?:(${位}|[零〇])角)?[零〇]?(?:(${位}|[零〇])分)?[整正]?$`);
export const 大写字 = `[${Object.keys(大写数字).join("")}仟千佰百拾十万萬亿億圆圓元园角分整正]`;

/** 万以内的一段；「拾」前面没有数字只许在 开头（拾万圆）。读不准 null */
function 段数(s: string, 开头: boolean): number | null {
  const m = 段规则.exec(s);
  if (!s || !m || (/[拾十]/.test(s) && !m[3] && !(开头 && /^[拾十]/.test(s)))) return null;
  const n = (x: string | undefined) => (x ? 大写数字[x] : 0);
  return n(m[1]) * 1000 + n(m[2]) * 100 + (/[拾十]/.test(s) ? (m[3] ? n(m[3]) : 1) * 10 : 0) + n(m[4]);
}

/** 「贰万叁仟圆柒角捌分」→ 23000.78。整串都读得准才给数；缺字、认坏一个字、0 都给 null（不拿半截数去比） */
export function 大写成数(原: string): number | null {
  const s = 原.normalize("NFKC").replace(/\s/g, "").replace(/^人民币/, "").replace(/萬/g, "万").replace(/億/g, "亿").replace(/[圓元园]/g, "圆");
  const 圆 = s.indexOf("圆");
  const 整数 = 圆 < 0 ? "" : s.slice(0, 圆);
  const 零头 = s.slice(圆 + 1);
  if (圆 === 0 || (圆 < 0 && !/[角分]/.test(s))) return null;
  let 共 = 0;
  if (整数) {
    const m = /^(?:([^亿万]+)亿)?(?:([^亿万]+)万)?([^亿万]*)$/.exec(整数);
    if (!m) return null;
    const 段们 = [m[1], m[2], m[3] || undefined];
    const 头 = 段们.findIndex((x) => x !== undefined);
    for (const [i, x] of 段们.entries()) {
      const n = x === undefined ? 0 : 段数(x, i === 头);
      if (n === null) return null;
      共 += n * [1e8, 1e4, 1][i];
    }
  }
  const 尾 = 角分规则.exec(零头);
  if (!尾) return null;
  const 分 = Math.round(共 * 100) + (尾[1] ? 大写数字[尾[1]] : 0) * 10 + (尾[2] ? 大写数字[尾[2]] : 0);
  return 分 > 0 ? 分 / 100 : null;
}
