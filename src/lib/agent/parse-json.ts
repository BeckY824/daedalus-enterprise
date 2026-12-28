/** 模型把对象交成字串时解开，从 query.ts 搬出 */

export function 解JSON(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!/^[[{]/.test(t)) return v;
  try { return JSON.parse(t); } catch { return v; }
}
