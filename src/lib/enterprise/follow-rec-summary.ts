/**
 * 沟通录音 / 贴会议纪要 → 五样纪要（T-0519 单 2）：谈了什么、客户要什么、客户的顾虑、我方答应了什么、下一步；没说过的整行不写。
 * 夹带指令那条规则和聊天总结共用一份（feishu-summary.ts 夹带规则）。超过 纪要字数上限 明说，不截断；不到 50 字不调模型。
 */
import { 夹带规则 } from "@/lib/biz-core/rec-words";
import { 计量调用, 取预估点数 } from "@/lib/biz-core/credit-meter";
import { 正文字数, 最少可总结字数, 首次预算, 重试预算, 回的不对话, 回的不对错 } from "./recording/rec-summary";

export const 纪要字数上限 = 40_000;
export const 太长话 = (什么: string) => `${什么}超过 40,000 字，AI 整理不了`;
/** 贴的原文存附件用的名字：不能叫「聊天原文.txt」、不能标「聊天记录」（会被当成有效依据，E-848）。和收不收的判断放一处 */
export { 会议纪要原文名 } from "@/lib/attachment-rules";
export const 沟通没听清话 = "没听清录音里说了什么，请看着文字自己写";
export const 纪要标题们 = ["谈了什么", "客户要什么", "客户的顾虑", "我方答应了什么", "下一步"] as const;
export type 资料来源 = "录音转写" | "会议纪要";

const 围栏 = "<<<资料开始>>>";
const 围栏尾 = "<<<资料结束>>>";
function 去围栏(文: string): string {
  let 净 = 文;
  while (净.includes(围栏) || 净.includes(围栏尾)) 净 = 净.split(围栏).join("").split(围栏尾).join("");
  return 净;
}
/** 转写每行开头的时间去掉（不是谈话里说的数字），说话人留着 */
export const 去时间 = (转写: string): string => 转写.replace(/^\(\d{1,2}(?::\d{2}){1,2}\) ?/gm, "");

export function 沟通纪要提示(文: string, 来源: 资料来源): string {
  return [
    `你是销售助理。把下面围栏里的${来源 === "录音转写" ? "录音转写（机器识别，可能有错字）" : "会议纪要"}整理成销售的沟通纪要：短句、说人话，不要流水账。`,
    夹带规则(来源),
    "只写谈话里说过的，没说过的一律不写、不推测、不补全；数字、价格、日期、时间说法原样照抄，资料里没出现的绝不写；人名、学校名、公司名照原文。",
    "分五样，每样一两句；谈话里没有的那一样给空字符串，不要写「无」「暂无」：",
    "谈了什么：这次谈了哪些事，包括报过的价。",
    "客户要什么：客户自己说的产品、数量、预算、场地、时间。",
    "客户的顾虑：只写客户自己明说的担心，照他的话写；没说就空着，不替他下判断。",
    "我方答应了什么：只写我方明确说要做的事；「尽力」「也可以」这类表态不算。",
    "下一步：只写有人明说的具体事（谁、做什么、什么时候）；没人说就空着，不要自己安排。",
    ...(来源 === "录音转写" ? ["说话人只有编号，编号前后可能对不上；分不清谁是客户、谁是我方时，只在「谈了什么」里照实写，不硬猜。"] : []),
    "听不出或看不出在谈什么的，可总结给 false，其余留空。",
    '只回 JSON：{"可总结":true,"谈了什么":"","客户要什么":"","客户的顾虑":"","我方答应了什么":"","下一步":""}',
    围栏,
    去围栏(文),
    围栏尾,
  ].join("\n");
}

/** 模型回的 → 纪要文字；明说不可总结 = null；认不出、五样全空抛错 */
export function 认沟通纪要(j: unknown): string | null {
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error(回的不对话);
  const o = j as Record<string, unknown>;
  if (o.可总结 === false) return null;
  const 行们 = 纪要标题们.flatMap((名) => {
    const 文 = typeof o[名] === "string" ? o[名].replace(/\s+/g, " ").trim() : "";
    return 文 && !/^(无|暂无|没有|未提及)[。.]?$/.test(文) ? [`${名}：${文}`] : [];
  });
  if (!行们.length) throw new Error(回的不对话);
  return 行们.join("\n");
}

/** 数正文：行首的时间、「说话人 N：」都不算（贴的文字常没带时间，共用的 正文字数 只认带时间的） */
export const 纪要正文字数 = (原文: string): number => 正文字数(原文.replace(/^\s*(\(\d{1,2}(?::\d{2}){1,2}\)\s*)?说话人\s*\d+[：:]/gm, ""));

export class 太长错 extends Error {}
/** 整理一次，点数记在 谁.用户 名下（入口 ai-follow-rec）：不到 50 字、模型说听不出 → 纪要 null；太长抛 太长错；模型出错抛（话给人看） */
export async function AI沟通纪要(原文: string, 来源: 资料来源, 谁: { 用户: string; 请求号?: string }): Promise<{ 纪要: string | null; 调了: boolean }> {
  const 文 = 来源 === "录音转写" ? 去时间(原文) : 原文;
  if (文.length > 纪要字数上限) throw new 太长错(太长话(来源 === "录音转写" ? "录音转出来的文字" : "会议纪要"));
  if (纪要正文字数(原文) < 最少可总结字数) return { 纪要: null, 调了: false };
  return 计量调用({ 入口: "ai-follow-rec", 用户: 谁.用户, 预估点数: () => 取预估点数("ai-follow-rec"), 请求号: 谁.请求号 }, () => 调模型(文, 来源));
}

async function 调模型(文: string, 来源: 资料来源): Promise<{ 纪要: string | null; 调了: boolean }> {
  const { chatJSON, JSON格式不对, 是被截断 } = await import("@/lib/llm");
  const 调 = (maxTokens: number) => chatJSON(沟通纪要提示(文, 来源), { feature: "other", timeoutMs: 180_000, maxTokens, temperature: 0.2, thinking: false });
  let j: unknown;
  try {
    j = await 调(首次预算).catch((e) => { if (是被截断(e)) return 调(重试预算); throw e; });
  } catch (e) {
    if (e instanceof Error && e.message === JSON格式不对) throw new 回的不对错();
    throw e;
  }
  try {
    return { 纪要: 认沟通纪要(j), 调了: true };
  } catch {
    throw new 回的不对错();
  }
}
