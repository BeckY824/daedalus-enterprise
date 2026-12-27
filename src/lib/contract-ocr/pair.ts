/**
 * 合同识别里「金额 + 币种」这一对（T-1131）。纯函数：核对单和表单看的、服务端收的都是它，别处不许单独改币种。
 * 只有四个动作能改值：选候选（两样一起换、确认作废）、确认（两样一起）、员工手改任一样（这一对归员工，之后系统不再动）、
 * 换或去掉文件（识别带来的整对退回空，币种也不退默认币；手填的原样留着）。「填进去」只决定表单显不显示，不改值。
 * 没有这一对（null）= 没认过也没手改过，表单照草稿走。
 */
import { 币种名, 金额 as 金额字 } from "@/lib/currency";
import type { 合同认到 } from "./fields";

export type 一对 = { 金额: number | null; 币: string | null; 来源: "识别" | "手填"; 确认过: boolean; /** 属于哪份文件（第几轮识别）；手填的不属于任何文件 */ 份: number | null; 已填: boolean; /** 人在表单里亲手点选过币种（点回默认币也算） */ 币点过: boolean };
export type 动作 =
  | { 做: "选候选"; 金额: number | null; 币: string | null; 份: number }
  | { 做: "确认"; 份: number }
  | { 做: "手改"; 金额: number | null; 币: string | null; 选了币?: boolean }
  | { 做: "换文件" }
  | { 做: "填进去" };

export function 动(对: 一对 | null, a: 动作): 一对 | null {
  if (a.做 === "手改") return { 金额: a.金额, 币: a.币, 来源: "手填", 确认过: true, 份: null, 已填: true, 币点过: !!a.选了币 || !!对?.币点过 };
  if (对?.来源 === "手填") return 对;
  if (a.做 === "选候选") return { 金额: a.金额, 币: a.币, 来源: "识别", 确认过: false, 份: a.份, 已填: false, 币点过: false };
  if (!对) return 对;
  if (a.做 === "换文件") return { 金额: null, 币: null, 来源: "识别", 确认过: false, 份: null, 已填: false, 币点过: false };
  if (a.做 === "确认") return 对.份 === a.份 && 对.金额 != null && 对.金额 > 0 && 对.币 ? { ...对, 确认过: true } : 对;
  return 对.确认过 ? { ...对, 已填: true } : 对;
}

/** 表单里金额、币种两格显示什么（保存交的也是它）。识别的：确认过又点了「填进去」才有，否则两格空着；币空 = 要人选 */
export function 两格(对: 一对 | null, 草稿: { 数: number | null; 币: string }): { 数: number | null; 币: string } {
  if (!对) return { 数: 草稿.数, 币: 草稿.币 };
  if (对.来源 === "识别" && !(对.确认过 && 对.已填)) return { 数: null, 币: "" };
  return { 数: 对.金额, 币: 对.币 ?? "" };
}

/** 合同里这个金额带的是什么币：候选自己带的优先，再是全文认出的 */
export const 认出的币 = (果: 合同认到, 数: number | null): string | null => 果.总金额.候选.find((c) => c.值 === 数)?.币 ?? 果.币种.值;

/**
 * 保存为什么拦。总规则：选了合同文件、币种没人亲手选过（点选过，或在核对单连币种确认过）时，只有「认出的币就是选中的、把握高、
 * 文件里没出现别的币种」才放行，否则要点一下币种。正在认、忙、超时、断网、太大、打不开、没认出都拦。没选文件只拦币种空着。
 * 文件：选着的那份认到哪了；null = 没选文件。有识别结果就一定选着文件。
 */
export function 拦币话(对: 一对 | null, 果: 合同认到 | null, 草稿: { 数: number | null; 币: string }, 文件: { 认中: boolean } | null = 果 ? { 认中: false } : null): string | null {
  const { 币 } = 两格(对, 草稿);
  const 空话 = 币 ? null : "请先选一下币种";
  if (!文件 || 对?.币点过 || (对?.来源 === "识别" && 对.确认过)) return 空话;
  if (文件.认中) return "还在看合同上的币种，请点一下选对币种，或等认完";
  const 没看出 = "没看出合同币种，请点一下确认";
  if (!果) return 没看出;
  if (空话) return 空话;
  const { 值: 认, 把握 } = 果.币种;
  if (!认) return 没看出;
  return 认 === 币 && 把握 === "高" && !果.另有币 ? null : "请点一下确认币种";
}

/** 手填的一对和合同里认出的不一样时，旁边说一声（只提示，不改） */
export function 不一样话(对: 一对 | null, 果: 合同认到): string[] {
  if (对?.来源 !== "手填") return [];
  const 出: string[] = [];
  const 候 = 果.总金额.候选;
  if (候.length && !Number.isNaN(对.金额) && !候.some((c) => c.值 === 对.金额)) {
    const 认 = 候.map((c) => { const 币 = c.币 ?? 果.币种.值; return 币 ? 金额字(c.值, 币) : String(c.值); }).join(" / ");
    出.push(`认出的合同金额是 ${认}，${对.金额 == null ? "没有填进去" : "和您填的不一样"}`);
  }
  const 币 = 认出的币(果, 对.金额);
  if (对.币 && 币 && 币 !== 对.币) 出.push(`认出的币种是 ${币}，和您填的不一样`);
  if (对.币 && !币) 出.push(`合同里没认出币种，请核对您填的${币种名(对.币)}`);
  return 出;
}
