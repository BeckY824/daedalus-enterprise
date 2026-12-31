/**
 * 项目详情上「AI 复盘」「战前速览」两个入口的纯判断和话术（1213A）。没有任何服务端依赖，客户端、服务端都能引。
 *
 * 入口能看见 = 服务端动作会放行：load.ts 用 算AI卡入口 一次算好传给页面，开关关着、没权限的不出入口。
 * 动作本身仍会再判一遍（review-card-actions.ts / prebrief-actions.ts），这里只是不摆一个点了必被拒的按钮。
 */

import { 网络断了话, 超时话 } from "./action-error";
import { AI页签名 } from "@/lib/ai-tab-name";

export type AI卡种 = "复盘" | "速览";
export type AI卡入口 = { 复盘: boolean; 速览: boolean };

/** 服务端回「资料不够」的两句原话（review-card.ts / prebrief.ts 也引这里，改一处两边一起变） */
export const 资料不够话: Record<AI卡种, string> = {
  复盘: "这个项目还没有节点变更、沟通或卡点记录，没有可复盘的内容",
  速览: "还没有沟通记录和项目，暂时没有可速览的内容",
};

export const AI卡说明 = "AI 生成，仅供参考；点「生成」才会调用 AI，每次生成都会计入用量。";
/** AI 没配置（没填接口地址 / Key）：服务端在占次数之前就拒，不扣每日次数。连不上网络、模型报错是配了之后的失败，请求已发出去，照扣一次 */
export const AI没配置话 = `AI 功能未启用：请管理员到「设置 → ${AI页签名}」填写接口地址与 API Key`;
export const 默认失败话 = "AI 这次没有生成成功，请稍后重试";
/** 每人每天（北京自然日）两个动作合计最多生成几次：复盘卡和战前速览共用这一处常量，计量模式、非计量模式都生效 */
export const 每人每日次数 = 20;
export const 次数用完话 = "今天的次数用完了，明天再试";
/** 同一个人对同一个项目同一种卡还在生成中（服务端在途去重回的话；两个动作各一句，都带「正在生成中」） */
export const 在生成中话: Record<AI卡种, string> = { 复盘: "这个项目的复盘正在生成中，请稍候", 速览: "战前速览正在生成中，请稍候" };
export function 是生成中(error: string | null | undefined): boolean {
  return typeof error === "string" && /正在生成中/.test(error);
}
/** 模型 / 供应商的名字不摆到界面上（失败话来自底层报错，可能夹着模型名） */
const 模型名正则 = /deepseek|gpt[-\w.]*|claude|qwen|glm|gemini|llama|moonshot|kimi|ernie|doubao|mistral|sonnet|opus|haiku|openai|anthropic/i;

/**
 * 两个入口摆不摆：
 *  - 复盘卡：项目已结束（成交 / 丢单等有结局的），能看沟通（露沟通判，与动作同口径），非创建人只读；
 *  - 战前速览：项目进行中，客户真看得到（客户在我看得到的名单里，不是「只负责项目」靠项目露出来的）且客户资料露出来（非别线公海客户）——动作取数用限定过的 prisma 查客户，看不到客户就拒，入口要和它一致；
 *  - 都要求企业版、对应功能开关显式开着、不在「切换视图」预览里（动作会拒）。
 */
export function 算AI卡入口(a: { 企业: boolean; 复盘开: boolean; 速览开: boolean; 创建只读: boolean; 速览可看: boolean; 露沟通: boolean; 已结束: boolean; 切换视图中: boolean }): AI卡入口 {
  const 基 = a.企业 && !a.创建只读 && !a.切换视图中;
  return {
    复盘: 基 && a.复盘开 && a.已结束 && a.露沟通,
    速览: 基 && a.速览开 && !a.已结束 && a.速览可看,
  };
}

export function 是资料不够(种: AI卡种, error: string | null | undefined): boolean {
  return typeof error === "string" && error.trim() === 资料不够话[种];
}

/**
 * 失败话给人看：中文原句照用；没有中文（英文报错、内部码）或空的，换成统一一句，不把内部码摆到界面。
 * 底层 LLM 报错会长成「接口返回 500：{"error":…}」——开头有中文、后面是原始体，不能只看有没有中文：
 * 带「接口返回 NNN」、花括号 / 引号包的 JSON、三个以上连着的英文词的，一律不露，换成统一句（原因在服务端 llm.ts 已记日志）。
 * 断连、超时沿用 action-error 那两句现成说法。
 */
const 夹原始体 = /接口返回\s*\d{3}|[{}]|"error"|[A-Za-z]{2,}(?:\s+[A-Za-z]{2,}){2,}/;
const 断连正则 = /Failed to fetch|NetworkError|^Load failed$|fetch failed|Network request failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|socket hang up/i;
const 超时正则 = /\btimed? ?out\b|ETIMEDOUT|TimeoutError/i;
export function 友好错误话(error: string | null | undefined): string {
  const s = typeof error === "string" ? error.trim() : "";
  if (断连正则.test(s)) return 网络断了话;
  if (超时正则.test(s)) return 超时话;
  return /[一-鿿]/.test(s) && !模型名正则.test(s) && !夹原始体.test(s) ? s : 默认失败话;
}
