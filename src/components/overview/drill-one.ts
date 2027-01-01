/** 复盘页只看一个人时，名单链接怎么带上这个人（T-1767）；服务端的 page 和客户端的 multi-drill 共用，所以不标 use client */
export const 单头 = "只:";
export const 公海不能点话 = "公海名单不分负责人，只看一个人时不能点进去";
/** 传给各页签的「带人」：多选 = 多位串；管理层只选了一个人 = 那个人；没选、业务员看自己 = 没有 */
export const 带人串 = (多位: string | undefined, 选了: boolean, 只看: string | null | undefined): string | undefined => 多位 ?? (选了 && 只看 ? 单头 + 只看 : undefined);
/** 只看一个人时的地址；null = 停掉 */
export function 单人去(去: string, id: string): string | null {
  if (/^\/pool\b/.test(去)) return null;
  if (!/^\/(projects|leads)\b|^\/overview\?tab=todo/.test(去)) return 去;
  return `${去}${去.includes("?") ? "&" : "?"}ownerId=${encodeURIComponent(id)}`;
}
