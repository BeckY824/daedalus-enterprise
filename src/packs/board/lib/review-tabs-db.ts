import type { Prisma } from "@/generated/prisma";
import { 统计起算条件, 统计起算沟通条件 } from "@/lib/enterprise/stats-start";
import { 包库 } from "@/lib/pack-db";
import { 读沟通原文, 读附件 } from "@/lib/pack-read";
import { 跟进方式名 } from "@/lib/follow-method";
import { dayjs } from "@/lib/utils";
import { 有规矩 } from "@/lib/house-rules";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 沟通给看档, 收起话 } from "@/lib/enterprise/pool-line-scope";
import type { 谁 as 看的人 } from "@/lib/enterprise/permissions";
import { 只算无效 } from "@/lib/enterprise/meaningless-dup";
import { 看全部 } from "@/lib/team-scope";
import {
  沟通条件, 沟通条件拆, 夹页, 复盘列表每页,
  type 沟通段, type 沟通方式, type 复盘沟通,
} from "@/packs/board/lib/review-tabs";
import type { 日期段 } from "@/lib/custom-date-range";
import { beijingDay } from "@/lib/business-clock";
import { 算点阵, 点阵起日, type 点阵 } from "@/lib/project-core/follow-dots";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";

const prisma = 包库("看板");
/**
 * 复盘页「沟通」页签取数（P7 U-复盘-01；「卡点」11-01 起是三栏看板，取数在 lib/project/blocker.ts 卡点看板）。条件在 review-tabs.ts，这里只查库、排好、切一页。
 * 谁 = 看板的人 给的那一圈（只看了某个人 = [他]；总管理、管理员 = undefined）。
 */

const 名 = (u: { name: string | null; email: string } | null | undefined) => (u ? u.name || u.email : "—");

/**
 * 沟通：这一圈负责的项目上的沟通（谁记的都算，11-03 C6-2），时间倒序。
 * 企业版按项目认、不按客户认：谁 就是他看得到的那一圈负责人（看板的人），公海里的不算，所以绕开客户那层限定——
 * 项目换了人、客户还在前任名下时，接手人和他的上级照样看得到这个项目上的沟通；圈外的人照旧看不到。不是企业版照旧走带限定的 prisma
 */
export async function 复盘沟通of(
  谁: readonly string[] | undefined,
  q: { 段: 沟通段; 区间?: 日期段; 方式?: 沟通方式 | ""; 页?: number; 每页?: number; now?: ReturnType<typeof dayjs>; 我?: 看的人 },
): Promise<复盘沟通> {
  return 按圈取(() => 取沟通(谁, q));
}

/** 企业版按项目认、不按客户认：绕开客户那层限定（见上）；不是企业版照旧走带限定的 prisma */
const 按圈取 = <T>(取: () => Promise<T>): Promise<T> => (有规矩("看板") ? 看全部(取) : 取());

/**
 * 跟进活跃点阵（T-1093，首页和「沟通」页签）：最近 28 天这一圈负责的项目上每天几条。
 * 条件和上面列表的计数同一份（沟通条件拆 + 数据核算起始时间），只多取了时刻来按天归。
 */
export async function 复盘点阵of(谁: readonly string[] | undefined, now = dayjs()): Promise<点阵> {
  return 按圈取(async () => {
    const 起算 = await 统计起算条件();
    const 拆 = 沟通条件拆(谁, "custom", now, "", { from: 点阵起日(now.toDate()), to: beijingDay(now.toDate()) });
    const 们 = await 读沟通原文("看板").followUpProject.findMany({
      where: { project: 起算 ? { AND: [拆.项目, 起算] } : 拆.项目, followUp: 拆.沟通 },
      select: { followUp: { select: { occurredAt: true } } },
    });
    return 算点阵(们.map((x) => x.followUp.occurredAt), now);
  });
}

async function 取沟通(
  谁: readonly string[] | undefined,
  q: { 段: 沟通段; 区间?: 日期段; 方式?: 沟通方式 | ""; 页?: number; 每页?: number; now?: ReturnType<typeof dayjs>; 我?: 看的人 },
): Promise<复盘沟通> {
  const 每页 = q.每页 ?? 复盘列表每页;
  // 数据核算起始时间（228）：沟通挂在项目上，按项目建档日截（列表和计数同一份）；没设 = 条件对象逐字不变
  const 起算 = await 统计起算条件();
  const 原where = 沟通条件(谁, q.段, q.now ?? dayjs(), q.方式 ?? "", q.区间);
  const 沟通起算 = await 统计起算沟通条件(); // 264-3：没挂项目的沟通按客户建档日
  const where: Prisma.FollowUpWhereInput = 沟通起算 ? { AND: [原where, 沟通起算] } : 原where;
  // 计数从 FollowUpProject 起手（见 沟通条件拆）：条件和上面 where 是同一份，只是换了个起点；软删由限定层对两头照加
  const 拆 = 沟通条件拆(谁, q.段, q.now ?? dayjs(), q.方式 ?? "", q.区间);
  const 项目: Prisma.ProjectWhereInput = 起算 ? { AND: [拆.项目, 起算] } : 拆.项目;
  const 沟通 = 拆.沟通;
  const [总数, 无效数] = await Promise.all([
    读沟通原文("看板").followUpProject.count({ where: { project: 项目, followUp: 沟通 } }),
    读沟通原文("看板").followUpProject.count({ where: { project: 项目, followUp: { AND: [沟通, 只算无效] } } }),
  ]);
  const 页 = 夹页(q.页 ?? 1, 总数, 每页);
  if (!总数) return { 总数, 页, 行: [] };
  const 们 = await 读沟通原文("看板").followUp.findMany({
    where,
    orderBy: [{ occurredAt: "desc" }, { id: "asc" }],
    skip: (页 - 1) * 每页,
    take: 每页,
    select: {
      id: true, customerId: true, occurredAt: true, type: true, method: true, initiator: true, title: true, content: true,
      ownerId: true, customer: { select: 显名列 },
      entMeta: { select: { code: true } },
      owner: { select: { name: true, email: true } },
      projectNode: { select: { node: true, project: { select: { id: true, name: true } } } },
    },
  });
  // 附件按沟通挂（Attachment.followUpId 没外键，只有索引），这一页的一次数
  // 公海客户的沟通标题、内容里写的号码也打公海码（E-628 三 可改 ④）
  const 公海们 = 有规矩("看板") ? await 在公海的客户们(们.map((f) => f.customerId).filter((x): x is string => !!x)) : new Set<string>();
  // 别线公海、90 天回避的正文给不给，全站同一张判定表（pool-line-scope.ts，T-0759 / T-0771）；行和条数不变
  const 档 = await 沟通给看档(q.我, 们, (q.now ?? dayjs()).toDate());
  const 遮 = (f: { id: string }) => { const 话 = 收起话(档.get(f.id)); return 话 ? { 标题: "", 内容: 话, 附件: 0 } : {}; };
  const 码 = (f: { id: string; customerId: string | null }) => (!!f.customerId && 公海们.has(f.customerId)) || !!档.get(f.id)?.打码;
  const 附件数 = new Map(
    (await 读附件("看板").attachment.groupBy({ by: ["followUpId"], where: { followUpId: { in: 们.map((f) => f.id) } }, _count: { _all: true } }))
      .map((g) => [g.followUpId, g._count._all] as const),
  );
  return {
    总数,
    ...(无效数 ? { 无效数 } : {}),
    页,
    行: 们.flatMap((f) =>
      f.projectNode
        ? [{
            id: f.id, 时间: f.occurredAt.toISOString(), projectId: f.projectNode.project.id,
            项目: 公海名打码(f.projectNode.project.name, !!f.customerId && 公海们.has(f.customerId)),
            节点: f.projectNode.node, 客户: f.customer ? 公海名打码(客户显名(f.customer), !!f.customerId && 公海们.has(f.customerId)) : "—", 方式: 跟进方式名(f), 标题: 公海文字打码(f.title, 码(f)), 内容: 公海文字打码(f.content, 码(f)), 负责人: 名(f.owner),
            发起: f.initiator || null, 编号: f.entMeta?.code ?? null, 附件: 附件数.get(f.id) ?? 0, ...遮(f),
          }]
        : [],
    ),
  };
}
