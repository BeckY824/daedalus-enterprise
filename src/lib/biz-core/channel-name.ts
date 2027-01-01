/** 渠道归属和渠道全称的纯写法（解耦，T-1706）：底座也要用，不算渠道包里的。不引任何东西 */

/**
 * 项目算哪个渠道的（2026-10-29 定稿：客户来源记第一次的渠道、不再改，每个项目各记各的）：
 * - 项目自己填了来源（Project.channelId）→ 就算这个渠道，哪怕和客户来源不一样；
 * - 没填（P6 之前建的老项目，或建的时候客户也没来源）→ 退回去用客户来源；
 * - 两个都空 → null，不进任何渠道的统计。
 * 关联项目数、累计成交（成交数和金额）都按它分渠道。
 */
export function 项目算哪个渠道(项目来源: string | null | undefined, 客户来源: string | null | undefined): string | null {
  return 项目来源 || 客户来源 || null;
}

/** 渠道全称上限，和 name 原来的长度一样不设库约束，表单和导入都按这个挡 */
export const 全称上限 = 80;
export const 全称分隔 = "|";

/** 渠道全称 =「渠道名称|来源」；来源和渠道名称一样时只写渠道名称 */
export function 拼全称(渠道名称: string | null | undefined, 来源: string | null | undefined): string {
  const a = (渠道名称 ?? "").trim();
  const b = (来源 ?? "").trim();
  if (!a) return b;
  if (!b || a === b) return a;
  return `${a}${全称分隔}${b}`;
}

/** 反过来：从全称里拆出来源（编辑老渠道时回填表单）。渠道名称对不上前缀就整段当来源 */
export function 拆来源(全称: string, 渠道名称: string | null | undefined): string {
  const a = (渠道名称 ?? "").trim();
  if (!a) return 全称;
  if (全称 === a) return a;
  const 前缀 = `${a}${全称分隔}`;
  return 全称.startsWith(前缀) ? 全称.slice(前缀.length) : 全称;
}
