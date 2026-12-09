/**
 * 「已停用同事名下……」这类系统通知点进去去哪（E-945 二）：项目页「离职交接」看板，带 ?focus=<停用同事 id> 滚到并高亮那张卡。
 * 新通知发的时候就带链接；已经发出去、没有链接的老通知（不改库）在读通知时按标题兜底换成看板地址（去重键认得出是哪位就带 focus，认不出不带）。
 */
export const 离职交接看板 = "/projects/handover";

/** 看板地址；给了停用同事 id 就带上定位参数 */
export const 离职交接链接 = (停用id?: string | null): string => (停用id ? `${离职交接看板}?focus=${encodeURIComponent(停用id)}` : 离职交接看板);

const B42去重键头 = "b42-stopped-owner:";
const 老标题们: readonly RegExp[] = [/已停用同事名下/, /停用账号名下/];

/**
 * 读通知时的兜底：没有链接、或只链到 /projects 列表的老通知，标题是「已停用同事名下 / 停用账号名下……」的，换成看板地址。
 * 已经带了别的链接（看板、客户、公海……）的原样不动
 */
export function 通知兜底链接<T extends string | null | undefined>(r: { kind: string; title: string; link: T; dedupeKey?: string | null }): T | string {
  const 没链 = !r.link || r.link === "/projects";
  if (!没链) return r.link;
  if (!老标题们.some((x) => x.test(r.title))) return r.link;
  // B42 一次性脚本发的老通知：去重键 b42-stopped-owner:<停用同事 id>，认得出是哪位就带定位
  const id = r.dedupeKey?.startsWith(B42去重键头) ? r.dedupeKey.slice(B42去重键头.length) : "";
  return 离职交接链接(id || null);
}

/** 待认领提醒里这位收件人只涉及一位已停用同事的代收行（没有自己的、渠运、抄送行）：返回那位的 id，否则 null；有就链到离职交接看板定位 */
export function 只代收一位停用者(s: { 自己: number; 渠运: { size: number }; 抄: { size: number }; 代收: ReadonlyMap<string, unknown> }): string | null {
  return !s.自己 && !s.渠运.size && !s.抄.size && s.代收.size === 1 ? [...s.代收.keys()][0] : null;
}
