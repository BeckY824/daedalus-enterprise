/** T-1457：项目名跟着客户名走。跟没跟只看两格现值（空着、或等于客户名截到上限 = 在跟），草稿不用多存标记 */
import { 项目名上限 } from "@/lib/project-core/wizard";
import { 待补名 } from "@/lib/enterprise/customer-name-rule";
import { 向导客户地址值, type 向导客户地址 } from "./WizardCustomerAddress";
import type { 稿 } from "@/lib/enterprise/wizard-draft-type";

export const 跟着客户名 = (o: 稿) => !o.项目.name.trim() || o.项目.name === o.客户.name.slice(0, 项目名上限);

/** 客户名变了、这一步没另外动项目名、原来在跟：项目名换成新客户名 */
export function 跟名(旧: 稿, 新: 稿): 稿 {
  if (新.客户.name === 旧.客户.name || 新.项目.name !== 旧.项目.name || !跟着客户名(旧)) return 新;
  return { ...新, 项目: { ...新.项目, name: 新.客户.name.slice(0, 项目名上限) } };
}

/** 从搜索里挑了老客户：跟着打的字带出来的项目名清掉（照原来留空），人改过的不动 */
export const 撤跟名 = (o: 稿): 稿 => (跟着客户名(o) ? { ...o, 项目: { ...o.项目, name: "" } } : o);

/** 「暂时不知道」填的占位名：有省市就带上（名称待补 广东广州） */
export function 待补全名(地址: Partial<向导客户地址> | null | undefined): string {
  const a = 向导客户地址值(地址);
  const 简 = (v: string | null | undefined) => (v ?? "").trim().replace(/(壮族|回族|维吾尔)?自治区$|特别行政区$|省$|市$/, "");
  const 省 = 简(a?.addrProvince), 市 = 简(a?.addrCity), 地 = 省 === 市 ? 省 : 省 + 市;
  return 地 ? `${待补名} ${地}` : 待补名;
}

/** 客户名还是按原地址写出来的占位名（人没改过）：省市一变跟着补 */
export function 跟待补(旧: 稿, 新: 稿): 稿 {
  if (新.客户.name !== 旧.客户.name || 旧.客户.name !== 待补全名(旧.客户.地址)) return 新;
  const name = 待补全名(新.客户.地址);
  return name === 新.客户.name ? 新 : { ...新, 客户: { ...新.客户, name } };
}

/** 退掉认出的老客户后：项目名清空了而客户名还在，重新跟上 */
export const 重跟 = (o: 稿): 稿 => (o.项目.name.trim() ? o : { ...o, 项目: { ...o.项目, name: o.客户.name.slice(0, 项目名上限) } });

/** 一步改稿之后该跟的都跟上。改稿处要在存草稿之前调，不然草稿里的项目名、占位名总慢一步（再套一次不变）。只在企业版跟 */
export const 跟全 = (旧: 稿, 新: 稿, 企业版: boolean): 稿 => (企业版 ? 跟名(旧, 跟待补(旧, 新)) : 新);

export const 跟名写稿 = (置: (f: (o: 稿) => 稿) => void, 企业版: boolean) => (u: 稿 | ((o: 稿) => 稿)) => 置((o) => 跟全(o, typeof u === "function" ? u(o) : u, 企业版));
