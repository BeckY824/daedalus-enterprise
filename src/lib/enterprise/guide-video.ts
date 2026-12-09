import type { 引导节点id } from "./guide-core";

/**
 * 短视频抽屉的片单（二阶段 7.2）：节点 id -> 一条短视频。
 * 现在是空的（片子等 Even 给）：没片的节点不显示「看 30 秒视频」入口；片到了只往这里加一行，地址必须是本站路径（以 / 开头）。
 * 入口跟着场景引导走（能力 onboarding-guide 开着才有引导卡），本文件不另开开关、不碰库、不写日期。
 */
export type 引导视频 = { 标题: string; 地址: string };

export const 引导视频表: Partial<Record<引导节点id, 引导视频>> = {};

/** 取这个节点的视频：没有或地址不是本站路径（// 开头、带协议、含空白或反斜杠）都算没有，入口不显示 */
export function 取引导视频(节点: 引导节点id | null, 表: Partial<Record<引导节点id, 引导视频>> = 引导视频表): 引导视频 | null {
  if (!节点) return null;
  const v = 表[节点];
  if (!v || !v.标题.trim()) return null;
  if (!/^\/(?![/\\])[^\s\\]*$/.test(v.地址)) return null;
  return v;
}
