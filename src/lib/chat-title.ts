/**
 * 对话标题不露数据库 ID（12-07 首页定稿）：用户把客户 id（cuid，c 开头 25 位小写字母数字）直接问进去，
 * 标题取前 18 个字就成了「cmw8nn0x…」这种串。这里把 cuid 形态的串（含被截断的前缀）换成对应客户的显示名；
 * 查得到且本人看得到才换，其余写「某位客户」。纯函数，查客户名由调用方注入（服务端按本人可见范围查）。
 */

/** cuid 形态：c 开头、8–25 位小写字母数字、至少带一个数字（避开 compare / customer 这类英文词），后面可跟被截断的省略号 */
export const CUID形态 = /(?<![a-z0-9])c(?=[a-z0-9]*\d)[a-z0-9]{7,24}(?![a-z0-9])…?/g;

export const 看不到的叫法 = "某位客户";

/** 标题里的 cuid 片段（不含省略号），去重 */
export function 标题里的id片段(title: string): string[] {
  return [...new Set((title.match(CUID形态) ?? []).map((m) => m.replace(/…$/, "")))];
}

/** 查：片段 → 客户显示名；查不到 / 本人看不到 / 片段对不上唯一一位 = null / undefined */
export type 查客户名 = (片段: string) => string | null | undefined;

export function 标题去ID(title: string, 查: 查客户名): string {
  return title.replace(CUID形态, (m) => 查(m.replace(/…$/, "")) || 看不到的叫法);
}
