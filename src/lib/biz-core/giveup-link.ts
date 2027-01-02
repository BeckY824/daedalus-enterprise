/* ───────────────── 从通知直达放弃框（32H 续，用户 11-21「通知里面直接加上这个按钮」） ─────────────────
 * 分到我的线索（自动 / 指定分配、超时转来、同事放弃转来）和超时提醒：发通知那一刻对收件人能放弃（放弃资格 可 = true），
 * 通知链接带 ?giveup=1。飞书消息里多一个「放弃（豁免）」链接（feishu-push.ts 消息体），铃铛里同一条多一颗「放弃（豁免）」（NoticeBell）；
 * 「打开 CRM 查看」、点铃铛那一条照旧去不带参数的地址。
 * 项目页（含客户详情项目区）带着参数打开：此刻还能放弃 → 自动弹放弃框；不能 → 弹一句为什么；弹过把参数从地址里去掉（GiveUpBanner）
 */

/** 地址里的参数名（值固定 1） */
export const 放弃参数 = "giveup";
const 放弃参数段 = `${放弃参数}=1`;

const 分井号 = (link: string): [string, string] => {
  const i = link.indexOf("#");
  return i < 0 ? [link, ""] : [link.slice(0, i), link.slice(i)];
};

/** 链接里带没带 ?giveup=1 */
export function 有放弃参数(link: string | null | undefined): boolean {
  if (!link) return false;
  const [主] = 分井号(link);
  const i = 主.indexOf("?");
  return i >= 0 && 主.slice(i + 1).split("&").includes(放弃参数段);
}

/** 加上 giveup=1（已有不重复加；# 之前） */
export function 带放弃参数(link: string): string {
  if (有放弃参数(link)) return link;
  const [主, 井] = 分井号(link);
  return `${主}${主.includes("?") ? "&" : "?"}${放弃参数段}${井}`;
}

/** 去掉 giveup=1，别的参数、# 原样留着 */
export function 去放弃参数(link: string): string {
  const [主, 井] = 分井号(link);
  const i = 主.indexOf("?");
  if (i < 0) return link;
  const 余 = 主.slice(i + 1).split("&").filter((x) => x && x !== 放弃参数段);
  return `${主.slice(0, i)}${余.length ? `?${余.join("&")}` : ""}${井}`;
}
