/**
 * 手填原因的校验（T-1041，E-1603 第 4 条）：前端边写边提示和服务端存前核对用同一份，纯函数，不碰库、不读时钟。
 *   - 中文够 10 个字或英文够 5 个词就行，上限 200 字；只查字数，不判「凑字」「敷衍」。
 *   - 数法和首条有效沟通同一把尺（tri-state-quota.ts）：标点、数字、符号、链接不算字。
 *   - 门槛读首条设置；首条没启用时固定 10 / 5（那边的 门槛of 会退到 4 / 2，这里不跟着退）。服务端读设置在 reason-text-db.ts。
 *   - 存之前去掉正文里的「回收原因：」「无效原因：」：拆退回原因（unified-pool.ts）等处按这几个字切，留着会把句子截断。
 */
import { 中文字数, 英文单词数, 首条默认字数, 首条默认词数, type 首条门槛 } from "./tri-state-quota";
import { 保留回收原因话, 已撤回收原因, 已撤回收原因话, 是保留回收原因 } from "./dict-kinds";

/** 哪一类操作的原因；库里 EntReasonClass.source 存的也是它 */
export const 原因来源们 = ["删除", "判无效", "终止或丢单", "客户退公海", "项目退公海", "转让", "豁免", "凭证退回", "发票作废", "改发票金额", "撤销回款", "作废合同"] as const;
export type 原因来源 = (typeof 原因来源们)[number];

export type 原因门槛 = { 字: number; 词: number };
export const 原因上限 = 200;
export const 原因门槛of = (首条?: Pick<首条门槛, "字" | "词"> | null): 原因门槛 => (首条 ? { 字: 首条.字, 词: 首条.词 } : { 字: 首条默认字数, 词: 首条默认词数 });

const 切字的 = /(?:回收原因|无效原因)\s*[：:]\s*/gu;
/** 存进库的样子：去掉会被当成分隔的那几个字（拼出来的也去，去到没有为止），换行并成空格，去首尾空白 */
export function 规整手填原因(写: string): string {
  let 文 = 写.replace(/\s*[\r\n]+\s*/g, " ");
  for (let 前 = ""; 前 !== 文; ) {
    前 = 文;
    文 = 文.replace(切字的, "");
  }
  return 文.trim();
}

/** 还不能交的那句话；null = 能交。按规整后的字数算，和存下来的是同一句 */
export function 手填原因缺话(写: string, 门槛: 原因门槛, 来源: 原因来源): string | null {
  const 文 = 规整手填原因(写);
  if (来源 === "客户退公海" || 来源 === "项目退公海") {
    if (是保留回收原因(文)) return 保留回收原因话;
    if (文.startsWith(已撤回收原因)) return 已撤回收原因话;
  }
  if ([...文].length > 原因上限) return `最多 ${原因上限} 字，现在 ${[...文].length} 字`;
  const 字 = 中文字数(文);
  const 词 = 英文单词数(文);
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
