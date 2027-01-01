/**
 * 手填原因的校验（T-1041，E-1603 第 4 条）：前端边写边提示和服务端存前核对用同一份，纯函数，不碰库、不读时钟。
 *   - 中文够 10 个字或英文够 5 个词就行，上限 200 字；只查字数，不判「凑字」「敷衍」。
 *   - 数法和首条有效沟通同一把尺（tri-state-quota.ts）：标点、数字、符号、链接不算字。
 *   - 门槛读首条设置；首条没启用时固定 10 / 5（那边的 门槛of 会退到 4 / 2，这里不跟着退）。服务端读设置在 reason-text-db.ts。
 *   - 正文原样存。开头的「回收原因：」「无效原因：」「其他原因：」（最后一个是财务待办退回凭证时系统拼的）不算字数；切分只认系统写的那一段（unified-pool.ts 拆退回原因、reason-class-read.ts 留痕原文）。
 */
import { 中文字数, 英文单词数, 首条默认字数, 首条默认词数, type 首条门槛 } from "@/lib/biz-core/tri-state-quota";
import { 保留回收原因, 保留回收原因话, 已撤回收原因, 已撤回收原因话 } from "@/lib/biz-core/dict-kinds";

/** 哪一类操作的原因；库里 EntReasonClass.source 存的也是它 */
export const 原因来源们 = ["删除", "判无效", "终止或丢单", "客户退公海", "项目退公海", "转让", "豁免", "凭证退回", "发票作废", "改发票金额", "撤销回款", "作废合同"] as const;
export type 原因来源 = (typeof 原因来源们)[number];

export type 原因门槛 = { 字: number; 词: number };
export const 原因上限 = 200;
export const 原因门槛of = (首条?: Pick<首条门槛, "字" | "词"> | null): 原因门槛 => (首条 ? { 字: 首条.字, 词: 首条.词 } : { 字: 首条默认字数, 词: 首条默认词数 });

/** 存进库的样子：人写的一个字不删、换行保留，只去首尾空白、换行统一成 \n。U+2063（看不见）是节点变更里原句的收尾记号（reason-class-read.ts），不让正文带 */
export const 规整手填原因 = (写: string): string => 写.replace(/\r\n?/g, "\n").replace(/\u2063/g, "").trim();

/** 还不能交的那句话；null = 能交。按规整后的字数算，和存下来的是同一句 */
export function 手填原因缺话(写: string, 门槛: 原因门槛, 来源: 原因来源): string | null {
  const 文 = 规整手填原因(写);
  if (来源 === "客户退公海" || 来源 === "项目退公海") {
    // 去掉空格标点再认，插一个空格、顿号绕不过去。保留原因只拒「整句就是它」（句子里提到的照收）；客户主动终止整句里带着就拒（按更严）
    const 紧 = 文.replace(/[\s\p{P}\p{S}]/gu, "");
    if (紧.replace(/^(?:回收原因|无效原因)+/, "") === 保留回收原因) return 保留回收原因话;
    if (紧.includes(已撤回收原因)) return 已撤回收原因话;
  }
  if ([...文].length > 原因上限) return `最多 ${原因上限} 字，现在 ${[...文].length} 字`;
  const 算字的 = 文.replace(/^(?:\s*(?:回收原因|无效原因|其他原因)\s*[：:])+/u, "");
  const 字 = 中文字数(算字的);
  const 词 = 英文单词数(算字的);
  if (字 >= 门槛.字 || 词 >= 门槛.词) return null;
  if (!字 && !词) return `请写明原因，至少 ${门槛.字} 个中文字或 ${门槛.词} 个英文词`;
  return 字 || !词 ? `还差 ${门槛.字 - 字} 个字` : `还差 ${门槛.词 - 词} 个英文词`;
}

/** 服务端存前核：过了回规整好的那句，存它；没过回原因 */
export function 核手填原因(写: unknown, 门槛: 原因门槛, 来源: 原因来源): { ok: true; 值: string } | { ok: false; error: string } {
  const 原 = typeof 写 === "string" ? 写 : "";
  const 缺 = 手填原因缺话(原, 门槛, 来源);
  return 缺 ? { ok: false, error: 缺 } : { ok: true, 值: 规整手填原因(原) };
}
