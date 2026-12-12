/**
 * 项目详情上「AI 复盘」「战前速览」两个入口的纯判断和话术（1213A）。没有任何服务端依赖，客户端、服务端都能引。
 *
 * 入口能看见 = 服务端动作会放行：load.ts 用 算AI卡入口 一次算好传给页面，开关关着、没权限的不出入口。
 * 动作本身仍会再判一遍（review-card-actions.ts / prebrief-actions.ts），这里只是不摆一个点了必被拒的按钮。
 */

export type AI卡种 = "复盘" | "速览";
export type AI卡入口 = { 复盘: boolean; 速览: boolean };

/** 服务端回「资料不够」的两句原话（review-card.ts / prebrief.ts 也引这里，改一处两边一起变） */
export const 资料不够话: Record<AI卡种, string> = {
  复盘: "这个项目还没有节点变更、沟通或卡点记录，没有可复盘的内容",
  速览: "还没有沟通记录和项目，暂时没有可速览的内容",
};

export const AI卡说明 = "AI 生成，仅供参考；点「生成」才会调用 AI，每次生成都会计入用量。";
export const 默认失败话 = "AI 这次没有生成成功，请稍后重试";

/**
 * 两个入口摆不摆：
 *  - 复盘卡：项目已结束（成交 / 丢单等有结局的），能看沟通（露沟通判，与动作同口径），非创建人只读；
 *  - 战前速览：项目进行中，客户内容看得到；
 *  - 都要求企业版、对应功能开关显式开着、不在「切换视图」预览里（动作会拒）。
 */
export function 算AI卡入口(a: { 企业: boolean; 复盘开: boolean; 速览开: boolean; 创建只读: boolean; 露: boolean; 露沟通: boolean; 已结束: boolean; 切换视图中: boolean }): AI卡入口 {
  const 基 = a.企业 && !a.创建只读 && !a.切换视图中;
  return {
    复盘: 基 && a.复盘开 && a.已结束 && a.露沟通,
    速览: 基 && a.速览开 && !a.已结束 && a.露,
  };
}

export function 是资料不够(种: AI卡种, error: string | null | undefined): boolean {
  return typeof error === "string" && error.trim() === 资料不够话[种];
}

/** 失败话给人看：中文原句照用；没有中文（英文报错、内部码）或空的，换成统一一句，不把内部码摆到界面 */
export function 友好错误话(error: string | null | undefined): string {
  const s = typeof error === "string" ? error.trim() : "";
  return /[一-鿿]/.test(s) ? s : 默认失败话;
}
