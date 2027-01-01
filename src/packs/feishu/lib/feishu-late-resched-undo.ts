/**
 * 「改成这个日子」的撤回（T-1461）：点改时记改前、改后；撤销这条沟通时，下一步还是改后那个日子、事没变，才退回改前
 * （跟进里跟着挪的下次时间一起退）。中间被人改过、项目已不归我改：不动，只提醒。退回不受「不能早于今天」限制。
 */
import { 查一条操作 } from "@/lib/pack-write/notice";
import { 读项目 as 读项目表, 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 指纹, 退一笔 } from "@/lib/enterprise/follow-next-step";
import { 权限组织 } from "@/lib/enterprise/org";
import { recordAudit } from "@/lib/audit";
import { 空值符 } from "@/lib/empty-value";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

const prisma = 包库("飞书");

/** 事指纹：卡片态里不存事情原文（里面可能有金额） */
export type 改日记 = { 项目: string; 事指纹: string; 改前: string; 改后: string; 沟通?: string; 日志?: string };
export const 没退回话 = "下一步日子没退回，请看一眼";

const 读项目 = (id: string) => 看全部(() => 读项目表("飞书").project.findUnique({ where: { id }, select: { nextStepAt: true } }));

/** 写之前读：现在的日子、会跟着一起挪的那条沟通（同 写项目下一步 的挑法） */
export async function 读改前(项目id: string): Promise<{ at: Date; 沟通?: string } | null> {
  const at = (await 读项目(项目id))?.nextStepAt;
  if (!at) return null;
  const 沟通 = await 看全部(() => 读沟通原文("飞书").entFollowUpMeta.findFirst({ where: { projectId: 项目id, nextAt: at, followUp: { deletedAt: null } }, orderBy: { followUp: { createdAt: "desc" } }, select: { followUpId: true } }));
  return { at, ...(沟通 ? { 沟通: 沟通.followUpId } : {}) };
}

/** 写成之后记一笔；日子没变不记 */
export async function 记改日(项目id: string, 前: { at: Date; 沟通?: string }): Promise<改日记 | null> {
  const 后 = await 看全部(() => 读项目表("飞书").project.findUnique({ where: { id: 项目id }, select: { nextStepAt: true, nextStepText: true } }));
  if (!后?.nextStepAt || 后.nextStepAt.getTime() === 前.at.getTime()) return null;
  // 那次写入的操作日志：撤销日志指着它，两条相抵
  const 行 = await 查一条操作("飞书", prisma, { where: { entity: "Project", entityId: 项目id, action: "update", detail: { contains: `"下一步时间":${JSON.stringify({ 原: 前.at.toISOString(), 新: 后.nextStepAt.toISOString() })}` } }, orderBy: { at: "desc" }, select: { id: true } });
  return { 项目: 项目id, 事指纹: 指纹(后.nextStepText), 改前: 前.at.toISOString(), 改后: 后.nextStepAt.toISOString(), ...(前.沟通 ? { 沟通: 前.沟通 } : {}), ...(行 ? { 日志: 行.id } : {}) };
}

/** 从后往前退；有一笔没退回就回 false */
export async function 退改日(me: { id: string; name: string; role: string }, 记们: readonly 改日记[]): Promise<boolean> {
  const org = await 权限组织();
  let 全退了 = true;
  for (const 记 of [...记们].reverse()) {
    const r = await 退一笔(me, org, 记).catch(() => null);
    const 退了 = !!r?.ok;
    if (r?.ok) await recordAudit({
      user: me, action: "update", entity: "Project", entityId: 记.项目,
      summary: `编辑项目「${r.名}」：下一步时间 ${时刻转北京墙钟(new Date(记.改后))} → ${r.退到 ? 时刻转北京墙钟(new Date(r.退到)) : 空值符}（撤销飞书沟通时退回）`,
      detail: { 下一步时间: { 原: 记.改后, 新: r.退到 }, 来源: "撤销飞书沟通", ...(记.日志 ? { 撤的日志id: 记.日志 } : {}) },
    }).catch((e) => console.warn("[退改日] 操作日志没记上：", e));
    全退了 &&= 退了;
  }
  return 全退了;
}
