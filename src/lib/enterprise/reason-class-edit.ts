/**
 * 改手填原因的类别、确认「重复线索」（T-1041）。
 * 谁能：写原因那位的直属上级、系统管理员。写的人不能动自己的，系统管理员除外；管理员、销售教练、只看某人的都只能看。
 * 类别行的指纹要和原处现在的原文对得上，也要和点的人看到的是同一句。人定过的 AI 不再覆盖。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 指纹 } from "@/lib/biz-core/ai-judge";
import { 客户状态自动, 跟着项目重算, 重复线索id, 重复线索名们 } from "@/lib/biz-core/cust-status-auto-db";
import { 离职直属上级, 直属上级of, type 组织 } from "@/lib/project-core/org-core";
import { 只看的人, 只读角色, 是系统管理员, type 谁 } from "@/lib/biz-core/permissions";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 公海标号, 来源登记, 类别名单, type 类别项 } from "./reason-class";
import { 类别状态 } from "@/lib/biz-core/reason-enroll";
import { 留痕号, 留痕原文, 丢单原文 } from "@/lib/biz-core/reason-class-read";
import { 拆退回原因 } from "@/lib/biz-core/release-reason";
import { 原因来源们, type 原因来源 } from "@/lib/biz-core/reason-text";

/** 这一类算不算「重复线索」：固定那一项的 id，或名字在 重复线索名们 里（和客户状态同一种认法） */
export const 是重复线索 = (项: { 名: string | null; id: string | null }, 名们: readonly string[]): boolean => 项.id === 重复线索id || (!!项.名 && 名们.includes(项.名));

const 上级of = (org: 组织, 写的人: string): string | null => 直属上级of(org, 写的人) ?? 离职直属上级(org, 写的人);
/** 待确认通知发给谁：直属上级确认得了（能定类别）才发给 TA；停用、只读角色、没有上级 = 发系统管理员 */
export function 归类上级(org: 组织, 写的人: string | null): string[] {
  const 上 = 写的人 ? 上级of(org, 写的人) : null;
  return 上 && 能定类别(org, { id: 上 }, 写的人) ? [上] : 系统管理员们(org);
}
export function 能定类别(org: 组织 | null, me: 谁, 写的人: string | null): boolean {
  if (!org) return false;
  if (是系统管理员(me, org)) return true;
  if (!写的人 || 写的人 === me.id || !org.成员.has(me.id) || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  return 上级of(org, 写的人) === me.id;
}

export const 类别话 = {
  没权限: "只有写原因那位的直属上级和系统管理员能改类别",
  没有: "没找到这条原因的类别，刷新后再看",
  改过: "这条原因刚被改过，刷新后再看",
  不在名单: "没有这个类别，刷新后重选",
  不用确认: "这条已经处理过了，刷新后再看",
} as const;
export type 类别入参 = { 来源: 原因来源; sourceId: string; hash: string };
type 回 = { ok: true; 实体: string; id: string; 从: string; 到: string; 链接: string } | { ok: false; error: string };

/** 类别 = 改成哪一类；不给 = 确认是「重复线索」（只收待确认的） */
export function 定类别(me: 谁, org: 组织 | null, 入: 类别入参, 类别: string | null, 现在: Date): Promise<回> {
  return 看全部(async (): Promise<回> => {
    const 不行 = (error: string): 回 => ({ ok: false, error });
    const 来源 = 原因来源们.find((x) => x === 入?.来源);
    const 读法 = 来源 && 来源登记[来源];
    if (!来源 || !读法 || typeof 入.sourceId !== "string" || typeof 入.hash !== "string") return 不行(类别话.没有);
    const 键 = { source_sourceId: { source: 来源, sourceId: 入.sourceId } };
    const 先 = await prisma.entReasonClass.findUnique({ where: 键, select: { authorId: true } });
    if (!先) return 不行(类别话.没有);
    if (!能定类别(org, me, 先.authorId)) return 不行(类别话.没权限);
    const 名单 = await 类别名单(来源);
    const 选 = 类别 === null ? null : 名单.find((x) => x.名 === 类别);
    if (选 === undefined) return 不行(类别话.不在名单);
    const 自动 = await 客户状态自动();
    return prisma.$transaction(async (tx): Promise<回> => {
      const 行 = await tx.entReasonClass.findUnique({ where: 键 });
      const 原 = (await 读法.读(tx, [入.sourceId])).get(入.sourceId);
      if (!行 || 行.authorId !== 先.authorId || 行.hash !== 入.hash || !原?.原文 || 指纹(原.原文) !== 行.hash) return 不行(类别话.改过);
      if (!选 && 行.status !== 类别状态.确认) return 不行(类别话.不用确认);
      const AI名 = 行.aiCategory ?? "重复线索";
      const 定: 类别项 = 选 ?? { 名: AI名, id: 名单.find((x) => x.名 === AI名)?.id ?? 重复线索id };
      const 改 = await tx.entReasonClass.updateMany({
        where: { id: 行.id, hash: 行.hash, ...(选 ? {} : { status: 类别状态.确认 }) },
        data: { status: 类别状态.归, category: 定.名, categoryId: 定.id, by: "人", editedById: me.id, editedAt: 现在 },
      });
      if (!改.count) return 不行(类别话.改过);
      // 重复线索不参与客户状态：进出这一类时同一笔重算
      const 名们 = await 重复线索名们(tx);
      const 原重复 = 行.status === 类别状态.归 && 是重复线索({ 名: 行.category, id: 行.categoryId }, 名们);
      if (原重复 !== 是重复线索(定, 名们)) await 跟着项目重算(tx, 自动, [原.客户]);
      return { ok: true, 实体: 读法.对象(入.sourceId).实体, id: 读法.对象(入.sourceId).id, 从: 行.category ?? 行.status, 到: 定.名, 链接: 读法.链接(入.sourceId) };
    });
  });
}

/** 给 ReasonClass 组件的一条 */
export type 类别现状 = 类别入参 & { 状态: string; 类别: string | null; 能改: boolean; 名单: string[] };
/** 页面用：这几条现在的类别（指纹对不上的不出）。名单只给能改的人 */
export function 读类别现状(me: 谁, org: 组织 | null, 来源: 原因来源, ids: readonly string[]): Promise<Map<string, 类别现状>> {
  return 看全部(async () => {
    const 读法 = 来源登记[来源];
    const 出 = new Map<string, 类别现状>();
    if (!读法 || !ids.length) return 出;
    const 行们 = await 分段查(ids, (段) => prisma.entReasonClass.findMany({ where: { source: 来源, sourceId: { in: 段 } } }));
    const 原 = new Map(await 分段查(行们.map((r) => r.sourceId), async (段) => [...(await 读法.读(prisma, 段))]));
    const 名单 = 行们.some((r) => 能定类别(org, me, r.authorId)) ? (await 类别名单(来源)).map((x) => x.名) : [];
    for (const r of 行们) {
      if (指纹(原.get(r.sourceId)?.原文) !== r.hash) continue;
      const 能改 = 能定类别(org, me, r.authorId);
      出.set(r.sourceId, { 来源, sourceId: r.sourceId, hash: r.hash, 状态: r.status, 类别: r.category, 能改, 名单: 能改 ? 名单 : [] });
    }
    return 出;
  });
}

/** 客户页用：公海标无效那句的类别。只看 = 切换视角看别人：都不能改 */
export async function 读公海类别(me: 谁, org: 组织 | null, customerId: string, 只看: boolean): Promise<类别现状 | undefined> {
  const 号 = 公海标号(customerId);
  const x = (await 读类别现状(me, org, "判无效", [号])).get(号);
  return x && 只看 ? { ...x, 能改: false, 名单: [] } : x;
}

/**
 * 项目详情用（T-1086）：这个项目挂着的手写原因类别，键 = 项目编号（线索验证的无效原因）或「项目编号:留痕行」。
 * 一句取完类别行；原文用页面已经读到手的，不回库。没有可对的原文、没有类别行 = 不给，页面什么都不多摆。
 * 只看 = 切换视角看别人：都不能改
 */
export function 读项目类别现状(me: 谁, org: 组织 | null, projectId: string, 手里: { 验原因?: string | null; 留痕: readonly { id: string; reason: string | null }[] }, 只看: boolean): Promise<Record<string, 类别现状> | undefined> {
  const 原文 = new Map<string, Partial<Record<原因来源, string | null>>>();
  if (手里.验原因) 原文.set(projectId, { 判无效: 手里.验原因 });
  for (const l of 手里.留痕) {
    if (!l.reason) continue;
    const 结束 = 留痕原文(l.reason);
    原文.set(留痕号(projectId, l.id), { 判无效: 结束, 终止或丢单: 丢单原文(l.reason), 项目退公海: 拆退回原因(l.reason) });
  }
  if (!原文.size) return Promise.resolve(undefined);
  return 看全部(async () => {
    const 行们 = (await 分段查([...原文.keys()], (段) => prisma.entReasonClass.findMany({ where: { sourceId: { in: 段 } } })))
      .filter((r) => { const 文 = 原文.get(r.sourceId)?.[r.source as 原因来源]; return !!文 && 指纹(文) === r.hash; });
    if (!行们.length) return undefined;
    const 可改 = (写的人: string | null): boolean => !只看 && 能定类别(org, me, 写的人);
    const 名单们 = new Map(await Promise.all([...new Set(行们.filter((r) => 可改(r.authorId)).map((r) => r.source as 原因来源))]
      .map(async (来源) => [来源, (await 类别名单(来源, true)).map((x) => x.名)] as const)));
    return Object.fromEntries(行们.map((r) => {
      const 来源 = r.source as 原因来源, 能改 = 可改(r.authorId);
      return [r.sourceId, { 来源, sourceId: r.sourceId, hash: r.hash, 状态: r.status, 类别: r.category, 能改, 名单: 能改 ? 名单们.get(来源)! : [] }];
    }));
  });
}
