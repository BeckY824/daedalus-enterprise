/**
 * 历史气泡里的裸 JSON（T-0271）：存下来的回答整段是 JSON（外面可能套 ** 粗体或代码块），或正文里夹着 **{…}** 一段，
 * 翻历史时原样画出来就是一串花括号。这里只在读历史时转成「键：值」几行（先认 text / answer / reply 等字段当正文）；
 * 认不出的 JSON（被截断、括号不配）给一句说明，不画花括号；不像 JSON 的文字原样返回。库里的原文不改。
 */
const 正文键 = ["text", "answer", "reply", "message", "content", "回答", "答复", "回复"];
export const 认不出的说明 = "（这条回答存下来的格式没能还原成文字，可以重新问一次）";

function 值文(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(值文).join("、");
  return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k} ${值文(x)}`).join("，");
}
function 摊开(j: unknown, 行: boolean): string | null {
  if (j === null || typeof j !== "object") return null;
  if (Array.isArray(j)) return j.length ? j.map((x) => (行 ? "- " : "") + 值文(x)).join(行 ? "\n" : "；") : null;
  const o = j as Record<string, unknown>;
  const 键 = 正文键.find((k) => typeof o[k] === "string" && (o[k] as string).trim());
  if (键 && 行) return o[键] as string;
  const 项 = Object.entries(o);
  if (!项.length) return null;
  return 项.map(([k, v]) => (行 ? `- ${k}：${值文(v)}` : `${k}：${值文(v)}`)).join(行 ? "\n" : "；");
}
/** 开头像 JSON 的对象 / 数组（键是带引号的字符串、或数组里是对象 / 字符串） */
const 像JSON开头 = /^(\{\s*"|\[\s*[{"])/;

/** 从 s[i]（是 {）起找配平的 }，认字符串里的引号和转义；找不到返回 -1 */
function 配平结束(s: string, i: number): number {
  let 深 = 0;
  let 串 = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (串) {
      if (c === "\\") k++;
      else if (c === '"') 串 = false;
    } else if (c === '"') 串 = true;
    else if (c === "{") 深++;
    else if (c === "}" && --深 === 0) return k;
  }
  return -1;
}

export function 去裸JSON(text: string): string {
  const t = text.trim();
  if (!t) return text;
  const 去壳 = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").replace(/^(\*\*|__)([\s\S]*)\1$/, "$2").trim();
  if (/^[{[]/.test(去壳)) {
    try {
      const 整 = 摊开(JSON.parse(去壳), true);
      if (整) return 整;
    } catch {
      if (像JSON开头.test(去壳) && !/\*\*|__/.test(去壳)) return 认不出的说明;
    }
  }
  // 正文里夹的 **{…}** / __{…}__：按括号配平找一段（支持里面再套对象）
  let 出 = "";
  let 从 = 0;
  const 头 = /(\*\*|__)\{/g;
  for (let m = 头.exec(text); m; m = 头.exec(text)) {
    if (m.index < 从) continue;
    const 开 = m.index + m[1].length;
    const 尾 = 配平结束(text, 开);
    if (尾 < 0 || !text.startsWith(m[1], 尾 + 1)) continue;
    const 段 = text.slice(开, 尾 + 1);
    let 换: string | null = null;
    try {
      换 = 摊开(JSON.parse(段), false);
    } catch {
      换 = 像JSON开头.test(段) ? 认不出的说明 : null;
    }
    if (换 == null) continue;
    出 += text.slice(从, m.index) + 换;
    从 = 尾 + 1 + m[1].length;
    头.lastIndex = 从;
  }
  return 从 === 0 ? text : 出 + text.slice(从);
}
