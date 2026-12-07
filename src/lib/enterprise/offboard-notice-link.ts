/**
 * 「已停用同事名下……」这类系统通知点进去去哪（E-945 二）：项目页「离职交接」看板，带 ?focus=<停用同事 id> 滚到并高亮那张卡。
 * 新通知发的时候就带链接；已经发出去、没有链接的老通知（不改库）在读通知时按标题兜底换成看板地址（认不出是哪位，不带 focus）。
 */
export const 离职交接看板 = "/projects/handover";

/** 看板地址；给了停用同事 id 就带上定位参数 */
export const 离职交接链接 = (停用id?: string | null): string => (停用id ? `${离职交接看板}?focus=${encodeURIComponent(停用id)}` : 离职交接看板);

const 老标题们: readonly RegExp[] = [/已停用同事名下/, /停用账号名下/];

/**
 * 读通知时的兜底：没有链接、或只链到 /projects 列表的老通知，标题是「已停用同事名下 / 停用账号名下……」的，换成看板地址。
 * 已经带了别的链接（看板、客户、公海……）的原样不动
 */
export function 通知兜底链接<T extends string | null | undefined>(r: { kind: string; title: string; link: T }): T | string {
  const 没链 = !r.link || r.link === "/projects";
  if (!没链) return r.link;
  return 老标题们.some((x) => x.test(r.title)) ? 离职交接看板 : r.link;
}
