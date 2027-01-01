import { unstable_rethrow } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { 读组织 } from "@/lib/biz-core/org";
import { 客户总数 } from "@/lib/enterprise/pool-db";
import { 数待分配 } from "@/lib/project/list";
import { 拆已跳过, 全部节点, 已完成, type 引导事实, type 引导身份, type 引导节点id } from "@/lib/enterprise/guide-core";

/** 引导的开关键（能力 `onboarding-guide`，已进能力表）：默认关，没写 true 就是关；走 新功能开着，不另加企业版判断 */
export const 引导开关key = 能力表.场景引导;

/**
 * 这个账号现在要不要弹引导：开关开着 && 没有「已看过」标记。读不出来一律不弹。
 * 已看过 = 会话里带的 guideSeen（SessionUser）：为 true 时一次库都不查（老账号 / 已看过的账号零额外查询）。
 */
export async function 读引导状态(userId: string, 已看过?: boolean): Promise<{ 弹: boolean; 已跳过: Set<string> }> {
  if (已看过 === true || !新功能开着(引导开关key)) return { 弹: false, 已跳过: new Set() };
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { guideSeen: true, guideDone: true } });
    if (!u || u.guideSeen) return { 弹: false, 已跳过: new Set() };
    return { 弹: true, 已跳过: 拆已跳过(u.guideDone) };
  } catch (e) {
    unstable_rethrow(e);
    return { 弹: false, 已跳过: new Set() };
  }
}

/** 「把系统配齐」两项（只给系统管理员查）：除自己外还有没有在职成员；除自己外有没有人设过业务角色 */
async function 读配齐(selfId: string): Promise<{ 有第二成员: boolean; 已设角色: boolean }> {
  const 他们 = [...(await 读组织()).成员.entries()].filter(([id]) => id !== selfId).map(([, m]) => m);
  return { 有第二成员: 他们.length > 0, 已设角色: 他们.some((m) => m.角色们.length > 0) };
}

/**
 * 引导要看的几个数：按身份裁查询（用不到的不查），能并行的并行。
 * 不能分配的不查待分配数；只读的不查客户数 / 项目数。查不出来按「不触发」算（客户数按有客户、项目数 / 待分配数按 0）。
 * 项目数 = 本人负责、没删、阶段不是「线索」的项目。
 */
export async function 读引导事实(me: Parameters<typeof 数待分配>[0], 身: 引导身份, 有AI: boolean): Promise<引导事实> {
  const 吞 = <T,>(缺: T) => (e: unknown): T => {
    unstable_rethrow(e);
    return 缺;
  };
  const [客户数, 项目数, 待分配数, 配齐] = await Promise.all([
    身.只读 ? 1 : 客户总数().catch(吞(1)),
    身.只读 ? 0 : prisma.project.count({ where: { ownerId: me.id, deletedAt: null, phase: { not: "线索" } } }).catch(吞(0)),
    身.能分配 && !身.只读 ? 数待分配(me).then((r) => r?.条数 ?? 0).catch(吞(0)) : 0,
    身.系统管理员 ? 读配齐(me.id).catch(吞({ 有第二成员: true, 已设角色: true })) : { 有第二成员: true, 已设角色: true },
  ]);
  return { 客户数, 项目数, 待分配数, 有AI, ...配齐 };
}

/**
 * 跳过一个节点：记下来、不再出；这个人的节点都跳完 / 已完成（见 guide-core 已完成）就打「已看过」。
 * 条件更新：读到的旧串没变才写，变了（同时跳了两个）就重读再写，不丢一个。
 */
export async function 记跳过(userId: string, 节点: string, 角色节点: readonly 引导节点id[] = 全部节点, 事: 引导事实 | null = null): Promise<void> {
  if (!(全部节点 as readonly string[]).includes(节点)) return;
  for (let i = 0; i < 5; i++) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { guideDone: true } });
    if (!u) return;
    const 已 = 拆已跳过(u.guideDone);
    已.add(节点);
    const 全完 = 角色节点.every((n) => 已.has(n) || (事 !== null && 已完成(n, 事)));
    const r = await prisma.user.updateMany({
      where: { id: userId, guideDone: u.guideDone },
      data: { guideDone: [...已].join(","), ...(全完 ? { guideSeen: true } : {}) },
    });
    if (r.count > 0) return;
  }
}
