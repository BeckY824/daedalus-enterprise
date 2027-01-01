import { 放弃参数, 带放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { 是币种 } from "@/lib/currency";
import { 建议价落点 } from "@/lib/project/finance-board/price-words";
import { 发货卡落点 } from "@/lib/project/finance-board/states";
import { 变更卡落点 } from "@/lib/project/contract-card";
import { 到账落点, 发票卡落点, 开票申请落点, 退款卡落点, 金额总览落点, 点评落点, 沟通卡落点, 提成落点, 回款落点, 合同补充落点, 付款阶段落点, 交付落点, 项目组落点, 验证落点 } from "@/lib/biz-core/proof-card";

/**
 * 客户详情合并（11-12 第 2 批）：项目住在客户详情的项目区里，一个项目的地址 = 客户详情 + ?project=<项目 id>。
 * 看板、列表里点项目名直接生成这个地址；老的 /projects/<id> 链接由项目详情页跳过来兜底
 */
export function 客户页项目地址(customerId: string, projectId: string, hash = ""): string {
  return `/customers/${encodeURIComponent(customerId)}?project=${encodeURIComponent(projectId)}${hash}`;
}

/**
 * 列表 / 看板点项目名去哪：创建人只读行（E-846，客户页没有这条项目的详情）一律去 /projects/<id> 只读详情；
 * 企业版看得到客户的去客户页项目区；客户看不到的照旧进项目详情
 */
export function 项目行地址(
  r: { id: string; customerId?: string | null; customerName?: string | null; 进不了客户详情?: boolean; 创建人只读?: boolean },
  企业版: boolean,
): string {
  if (!r.创建人只读 && 企业版 && r.customerId && r.customerName != null && !r.进不了客户详情) return 客户页项目地址(r.customerId, r.id);
  return `/projects/${r.id}`;
}

/**
 * 默认选哪个页签（?project 没带、或带的那个看不了）：我能看的、没结束的、最近有动静的（不在公海的优先）；
 * 一个没结束的都没有就选最近结束的。列表已按 updatedAt 倒序
 */
export function 默认页签<T extends { id: string; result: string | null; pooledAt: Date | null }>(们: readonly T[]): T | null {
  return 们.find((p) => !p.result && !p.pooledAt) ?? 们.find((p) => !p.result) ?? 们[0] ?? null;
}

/** 录音「整理好了」通知链接里的 crec=<录音编号>：项目页跳客户页时跟着带过去，沟通卡草稿条认出来直接打开确认框（别的参数照丢） */
export const 录音确认参数 = "crec";
const 录音编号样 = /^[A-Za-z0-9_-]{1,64}$/;
export function 带录音确认参数(到: string, 号: string | null | undefined, 名: string = 录音确认参数): string {
  if (!号 || !录音编号样.test(号)) return 到;
  const i = 到.indexOf("#");
  const [主, 井] = i < 0 ? [到, ""] : [到.slice(0, i), 到.slice(i)];
  if (主.split(/[?&]/).slice(1).some((x) => x.startsWith(`${名}=`))) return 到;
  return `${主}${主.includes("?") ? "&" : "?"}${名}=${号}${井}`;
}

/** 财务链接带的两样：bj=缺比价汇率的币种（逗号隔开，价卡照它摆空行）、askId=开票申请编号（发票卡照它打开表单）；card=要落到哪张卡（跳转会丢锚点） */
const 认得的卡: readonly string[] = [建议价落点, 发货卡落点, 到账落点, 退款卡落点, 变更卡落点, 金额总览落点, 发票卡落点, 开票申请落点, 点评落点, 沟通卡落点, 提成落点, 回款落点, 合同补充落点, 付款阶段落点, 交付落点, 项目组落点, 验证落点];
const 币种上限 = 10;
function 只留币种(v: string): string {
  return [...new Set(v.split(",").filter(是币种))].slice(0, 币种上限).join(",");
}

function 带币种参数(到: string, 币: string): string {
  if (!币) return 到;
  const i = 到.indexOf("#");
  const [主, 井] = i < 0 ? [到, ""] : [到.slice(0, i), 到.slice(i)];
  return `${主}${主.includes("?") ? "&" : "?"}bj=${币}${井}`;
}

const 认得的定位 = /^(next|plan:[A-Za-z0-9_-]{1,64})$/;
function 带定位(到: string, 定位: string): string {
  const i = 到.indexOf("#");
  const [主, 井] = i < 0 ? [到, ""] : [到.slice(0, i), 到.slice(i)];
  return `${主}${主.includes("?") ? "&" : "?"}focus=${定位}${井}`;
}

/** 页面拿到的地址参数里，转页要跟着带的几样 */
export type 通知参数 = { [k in typeof 放弃参数 | typeof 录音确认参数 | "frec" | "bj" | "askId" | "card" | "focus"]?: string | string[] };
/** 项目页、客户页互相转的时候：只带 giveup=1、录音通知的 crec= / frec=<编号>、财务的 bj= / askId= / card= 和到期提醒的 focus=next / plan:<编号>（T-1117），别的照丢 */
export function 带通知参数(到: string, 参: 通知参数): string {
  const 号 = 参[录音确认参数], 沟通号 = 参.frec; // frec = 沟通录音整理好了（T-0519）
  const 出 = 带录音确认参数(参[放弃参数] === "1" ? 带放弃参数(到) : 到, typeof 号 === "string" ? 号 : null);
  const 带沟通 = 带录音确认参数(出, typeof 沟通号 === "string" ? 沟通号 : null, "frec");
  const 带申请 = 带录音确认参数(带沟通, typeof 参.askId === "string" ? 参.askId : null, "askId");
  const 带币 = 带币种参数(带申请, typeof 参.bj === "string" ? 只留币种(参.bj) : "");
  const 带卡 = 带录音确认参数(带币, typeof 参.card === "string" && 认得的卡.includes(参.card) ? 参.card : null, "card");
  return typeof 参.focus === "string" && 认得的定位.test(参.focus) ? 带定位(带卡, 参.focus) : 带卡;
}
