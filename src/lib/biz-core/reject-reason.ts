/** 驳回 / 判无效必填的一句理由（T-1853）：页面和服务端共用 */
export const 理由上限 = 100;
export const 缺驳回理由话 = "请写一句驳回理由";
export const 缺无效理由话 = "请写一句判无效的理由";

export function 读理由(v: unknown, 缺话: string = 缺驳回理由话): { ok: true; 理由: string } | { ok: false; error: string } {
  const 理由 = typeof v === "string" ? v.trim() : "";
  if (!理由) return { ok: false, error: 缺话 };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 字` };
  return { ok: true, 理由 };
}

/** 通过 / 同意时可附的一句（T-1853 乙）：不写照样过；进操作记录 detail.附言 和给申请人的通知 */
export function 读附言(v: unknown): { ok: true; 附言: string } | { ok: false; error: string } {
  const 附言 = typeof v === "string" ? v.trim() : "";
  if (附言.length > 理由上限) return { ok: false, error: `附的话最多 ${理由上限} 字` };
  return { ok: true, 附言 };
}
/** 回邀请、批入组：同意读附言（可空），拒绝读理由（必填）。调用处先认过人、认过这条还在等，再判缺不缺 */
export const 读答复 = (同意: boolean, 理由: unknown, 附言: unknown) => (同意 ? 读附言(附言) : 读理由(理由));
/** 接在通知正文后面的那一句；没写 = 空。通知里要打码的由调用处先打 */
export const 附言尾 = (附言: string): string => (附言 ? ` 附言：${附言}` : "");
