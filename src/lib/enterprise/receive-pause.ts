/**
 * 1215A-06（Even E-1136 第 10 条「暂停也拦全部增加路径」、E-1137 第三节，12-11 口径）：管理员那一侧的「暂停」——
 *   手动暂停 / 禁止（组织架构「线索分配」里系统管理员手拨的参与状态，规则「线索分配」开着才看，和 指定问题 同一口径）
 *   回收满自动暂停（本月被系统收回的次数到了上限，E-926）
 * 对「自己新建」和「归档导入落到 TA 名下」也拦。本人自己关接收是另一侧（receive-self.ts），由 receive-create.ts 合在一起判。
 * 只读设置现算，不存状态：管理员刚暂停、本人正提交，以服务端提交那一刻读到的为准。不写任何日期，「现在」注入。
 */
import { 回收暂停们 } from "./recycle-cap";
import { 手拨参与状态表 } from "./assign-eta";
import { 规则开着 } from "./rules";
import { 本人不接收原因 } from "./receive-self";
import { 接收现在 } from "./receive-clock";

export const 手动暂停自建话 = (态: "暂停" | "禁止") =>
  `你被系统管理员设为「${态}」，暂不接收新的客户 / 项目 / 线索，不能新建负责人是自己的；请找系统管理员在「设置 → 组织架构 → 线索分配」改回「允许」后再建`;
export const 回收满自建话 = "你本月被系统收回的次数已满，已暂停接收，不能新建负责人是自己的；请找你的直属上级确认恢复（没有直属上级的找系统管理员）";
/** 归档导入预览里标在行上的话（负责人是别人，所以用第三人称） */
export const 导入落暂停话 = (种: "暂停" | "禁止" | "回收满" | "关了") =>
  种 === "回收满" ? "该成员本月回收次数已满，暂停接收" : 种 === "关了" ? "该成员自己关了接收" : `该成员被设为「${种}」，暂停接收`;

export type 导入不接收种 = "暂停" | "禁止" | "回收满" | "关了";
export type 管理员暂停种 = "暂停" | "禁止" | "回收满";

/** 这个人此刻有没有被管理员暂停（手动暂停 / 禁止、回收满）；回收满优先；null = 没有 */
export async function 管理员暂停种of(userId: string, 现在: Date): Promise<管理员暂停种 | null> {
  if ((await 回收暂停们(现在)).has(userId)) return "回收满";
  if (!(await 规则开着("线索分配"))) return null;
  const 态 = (await 手拨参与状态表())[userId];
  return 态 === "暂停" || 态 === "禁止" ? 态 : null;
}

/** 本人自己新建（负责人是自己）时，管理员暂停的那一句；null = 没暂停 */
export async function 管理员暂停自建问题(userId: string, 现在: Date): Promise<string | null> {
  const 种 = await 管理员暂停种of(userId, 现在);
  return 种 === null ? null : 种 === "回收满" ? 回收满自建话 : 手动暂停自建话(种);
}

/**
 * 1215A-06：这些候选负责人里此刻不接收的（手动暂停 / 禁止、回收满、本人关了接收）→ id → 种。休息日不算（导入是运维动作，同管理员交接）。
 * 读的是写之前那一刻的设置，试跑和正式导入各读一次，以正式导入那一刻为准
 */
export async function 不接收的负责人们(候选: readonly (string | null | undefined)[], 现在: Date = 接收现在()): Promise<Map<string, 导入不接收种>> {
  const 出 = new Map<string, 导入不接收种>();
  for (const id of new Set(候选.filter((x): x is string => !!x))) {
    const 种 = (await 管理员暂停种of(id, 现在)) ?? ((await 本人不接收原因(id, 现在, "管理员交接")) === "关了" ? ("关了" as const) : null);
    if (种) 出.set(id, 种);
  }
  return 出;
}
