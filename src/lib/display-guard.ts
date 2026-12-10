/**
 * 展示层兜底（UI-1208e C，总控定的取舍）：裸 CUID、原始 JSON 不该出现在界面上。
 * 只在显示时过滤——匹配到就换成「—」或隐藏那一段，库里存的原样不动。
 */
const 裸CUID = /^c[0-9a-z]{24}$/;

/** 整串就是一个裸 CUID，或是能解析的 JSON 对象 / 数组 */
export function 是裸ID或JSON(s: string | null | undefined): boolean {
  const t = (s ?? "").trim();
  if (!t) return false;
  if (裸CUID.test(t)) return true;
  if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
    try { JSON.parse(t); return true; } catch { return false; }
  }
  return false;
}

/** 展示用：空、裸 CUID、原始 JSON 一律换成 空（默认「—」；传 "" 表示调用处隐藏那一段） */
export function 展示兜底(s: string | null | undefined, 空 = "—"): string {
  const t = (s ?? "").trim();
  return !t || 是裸ID或JSON(t) ? 空 : (s as string);
}
