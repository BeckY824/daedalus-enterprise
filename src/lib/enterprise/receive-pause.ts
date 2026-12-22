/**
 * 1215A-06（Even E-1136 第 10 条「暂停也拦全部增加路径」、E-1137 第三节，12-11 口径）：管理员那一侧的「暂停」——
 *   手动暂停 / 禁止（组织架构「线索分配」里系统管理员手拨的参与状态，规则「线索分配」开着才看，和 指定问题 同一口径）
 *   回收满自动暂停（本月被系统收回的次数到了上限，E-926）
 * 「归档导入落到 TA 名下」两种都拦；「自己新建」只拦手动暂停（回收满不拦自建，改回原口径）。本人自己关接收是另一侧（receive-self.ts），由 receive-create.ts 合在一起判。
 * 只读设置现算，不存状态：管理员刚暂停、本人正提交，以服务端提交那一刻读到的为准。不写任何日期，「现在」注入。
 */
import { 回收暂停们 } from "./recycle-cap";
import { 手拨参与状态表, 指定满额问题 } from "./assign-eta";
import { 规则开着 } from "./rules";
import { 本人不接收原因 } from "./receive-self";
import { 接收现在 } from "./receive-clock";

/**
 * 「管全部接收」的参与状态（1215A-06c，Even 口径：禁止 = 只不参加自动分配、不能被指定，改前怎样就怎样；只有暂停管全部接收）。
 * 以后 Even 说「禁止也一起拦」只改这一行；指定问题（assign-eta.ts）自己看手拨表，不走这里。
 */
export const 管全部接收的状态: readonly ("暂停" | "禁止")[] = ["暂停"];
const 管全部接收 = (态: unknown): 态 is "暂停" | "禁止" => (管全部接收的状态 as readonly unknown[]).includes(态);
/** 谁能改：暂停系统管理员和市场管理都能拨，禁止只有系统管理员 */
const 找谁 = (态: "暂停" | "禁止") => (态 === "暂停" ? "系统管理员或市场管理" : "系统管理员");

export const 手动暂停自建话 = (态: "暂停" | "禁止") =>
  `你现在是「${态}」，暂不接收新的客户 / 项目 / 线索，不能新建负责人是自己的；请找${找谁(态)}在「设置 → 组织架构 → 线索分配」改回「允许」后再建`;
/** 归档导入预览里标在行上的话（负责人是别人，所以用第三人称） */
export const 导入落暂停话 = (种: "暂停" | "禁止" | "回收满" | "关了") =>
  种 === "回收满" ? "该成员本月回收次数已满，暂停接收" : 种 === "关了" ? "该成员的「接收新线索」是关着的" : `该成员的参与状态是「${种}」，暂停接收`;

export type 导入不接收种 = "暂停" | "禁止" | "回收满" | "关了";
export type 管理员暂停种 = "暂停" | "禁止" | "回收满";

/** 这个人此刻有没有被管理员暂停（手动暂停 / 禁止、回收满）；回收满优先；null = 没有 */
export async function 管理员暂停种of(userId: string, 现在: Date): Promise<管理员暂停种 | null> {
  if ((await 回收暂停们(现在)).has(userId)) return "回收满";
  if (!(await 规则开着("线索分配"))) return null;
  const 态 = (await 手拨参与状态表())[userId];
  return 管全部接收(态) ? 态 : null;
}

/**
 * 本人自己新建（负责人是自己）时，管理员暂停的那一句；null = 没暂停。
 * 只看手动暂停 / 禁止（E-1136 第 10 条选 B、E-1139 第 01 条；E-1127 的「收回次数满」是另一条规则，只拦自动分配、转让、公海分配，不拦自建）。
 * 同一人既回收满又手动暂停：仍拦、话用手动暂停那句（不走 管理员暂停种of 的回收满优先）。
 */
export async function 管理员暂停自建问题(userId: string, _现在?: Date): Promise<string | null> {
  const 态 = (await 手动暂停们())[userId];
  return 态 ? 手动暂停自建话(态) : null;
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

/** T-0835：导入新增的行直接指定给别人，他本月分满了 = 写不进（id → 那句话）；给导入的人自己不算指定。导入不记本月已分，写之前读一次就够 */
export async function 导入分满的人们(候选: readonly (string | null | undefined)[], 操作人: string): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  for (const id of new Set(候选.filter((x): x is string => !!x && x !== 操作人))) {
    const 话 = await 指定满额问题(id);
    if (话) 出.set(id, 话);
  }
  return 出;
}

/**
 * 1215A-06b（E-1137 第三节第 1 条、E-1139 第 01 条）：别人把客户 / 项目 / 线索给 TA、或 TA 自己去公海领，手动暂停 / 禁止的也拦。
 * 只看管理员手拨那一份（回收满另有 回收暂停问题 的话）；规则「线索分配」关着 = 不看手拨态（和 指定问题、自建同一口径）。
 */
export const 手动暂停接收话 = (名: string | null | undefined, 态: "暂停" | "禁止") =>
  `${名 ? `「${名}」` : "TA"}现在是「${态}」，暂不接收新的客户 / 项目 / 线索；请${找谁(态)}先到「设置 → 组织架构 → 线索分配」把 TA 改回「允许」`;

/** 此刻手拨成「管全部接收的状态」（现为暂停）的人们（规则关着 = 空），一次读，给下拉候选和逐个判共用 */
export async function 手动暂停们(): Promise<Record<string, "暂停" | "禁止">> {
  if (!(await 规则开着("线索分配"))) return {};
  const 出: Record<string, "暂停" | "禁止"> = {};
  for (const [id, 态] of Object.entries(await 手拨参与状态表())) if (管全部接收(态)) 出[id] = 态;
  return 出;
}

/** 接收这道闸里「手动暂停 / 禁止」那一半：null = 没暂停 */
export async function 手动暂停接收问题(userId: string): Promise<string | null> {
  const 态 = (await 手动暂停们())[userId];
  if (!态) return null;
  const { prisma } = await import("@/lib/prisma");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
  return 手动暂停接收话(u?.name, 态);
}

/** 管理员暂停（手动暂停 / 禁止 + 回收满）合并问：项目合并并到 TA 名下用，只看暂停，不看本人开关和休息日 */
export async function 管理员暂停接收问题(userId: string, 现在: Date = new Date()): Promise<string | null> {
  const 种 = await 管理员暂停种of(userId, 现在);
  if (种 === null) return null;
  const { prisma } = await import("@/lib/prisma");
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
  return 种 === "回收满" ? `${u?.name ? `「${u.name}」` : "TA"}本月回收次数已满，暂停接收；请其直属上级确认恢复后再做（没有直属上级的找系统管理员）` : 手动暂停接收话(u?.name, 种);
}

/** 此刻被管理员暂停的人们（下拉候选用）：id → 种 */
export async function 管理员暂停们(现在: Date = new Date()): Promise<Map<string, 管理员暂停种>> {
  const 出 = new Map<string, 管理员暂停种>();
  for (const id of (await 回收暂停们(现在)).keys()) 出.set(id, "回收满");
  for (const [id, 态] of Object.entries(await 手动暂停们())) if (!出.has(id)) 出.set(id, 态);
  return 出;
}
