/**
 * 客户后来才定下的聊天（T-1461）：待办卡是不知道客户时拟的，带不上「改下一步」。客户定下后服务端只记下「原来有一条」，
 * 不认聊天里的字、不替人决定改不改：卡上的待办和这位客户唯一能写的进行中项目的下一步是同一件事、日子又不同才记。
 * 记在单独的字段上，人不点就什么都不变。
 */
import { 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { getBusiness } from "@/lib/business";
import { 认改期 } from "@/lib/agent/plan-reschedule";
import { 实词对得上 } from "@/lib/agent/plan-same-thing";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import type { Proposal } from "@/lib/agent/proposals";

import type { 原有记 } from "@/packs/feishu/lib/feishu-late-resched-words";

const prisma = 包库("飞书");

export type { 原有记 };
export const 读原有 = (卡: Proposal): 原有记 | undefined => (卡 as { 原有?: 原有记 }).原有;
export const 去原有 = (卡: Proposal): Proposal => {
  const { 原有: _, ...底 } = 卡 as Proposal & { 原有?: 原有记 };
  void _;
  return 底 as Proposal;
};
const 北京日 = (值: string) => (/^\d{4}-\d{2}-\d{2}$/.test(值) ? 值 : (时刻转北京墙钟(值)?.slice(0, 10) ?? ""));

/** 点改没写成之后问一次：这条下一步我现在还改得了吗。查不出来当还能改（钮留着再点） */
export const 改不了了 = async (我id: string, 客户id: string, 标: 原有记["标"]): Promise<boolean> =>
  认改期(我id, 客户id).then((认) => 认?.标.项目 !== 标.项目, () => false);

export async function 记原有(卡们: Proposal[], x: { 客户id: string; 我id: string }): Promise<Proposal[]> {
  // 每次按现在这位客户重新对，上一位留下的先去掉
  const 净卡 = 卡们.map(去原有);
  if (!净卡.some((c) => c.kind === "add_plan" && !c.改下一步)) return 净卡;
  try {
    if ((await getBusiness()).projectMode !== true) return 净卡;
    const 认 = await 认改期(x.我id, x.客户id);
    if (!认) return 净卡;
    const 客 = await 读客户("飞书").customer.findUnique({ where: { id: x.客户id }, select: { name: true, contacts: { select: { name: true } } } });
    const 名们 = [客?.name ?? "", ...(客?.contacts ?? []).map((c) => c.name)];
    const 原日 = 北京日(认.标.时);
    return 净卡.map((c) => {
      if (c.kind !== "add_plan" || c.改下一步 || (c.projectId && c.projectId !== 认.标.项目)) return c;
      const 日 = 北京日(c.plannedAt);
      return 日 && 日 !== 原日 && 实词对得上(认.标.事, c.subject, 名们) ? Object.assign({}, c, { 原有: { 客户: x.客户id, 标: 认.标 } }) : c;
    });
  } catch {
    console.warn("[feishu-late-resched] 查原有下一步没跑成");
    return 净卡;
  }
}
