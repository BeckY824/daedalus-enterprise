/** 驳回 / 判无效必填的一句理由（T-1853）：页面和服务端共用。通过时附言以后也从这里读 */
export const 理由上限 = 100;
export const 缺驳回理由话 = "请写一句驳回理由";
export const 缺无效理由话 = "请写一句判无效的理由";

export function 读理由(v: unknown, 缺话: string = 缺驳回理由话): { ok: true; 理由: string } | { ok: false; error: string } {
  const 理由 = typeof v === "string" ? v.trim() : "";
  if (!理由) return { ok: false, error: 缺话 };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 字` };
  return { ok: true, 理由 };
}
