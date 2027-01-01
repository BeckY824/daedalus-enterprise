/**
 * 跟着项目走的附属行改所属客户（T-0767）：项目换客户、撤销换客户、撤回导入改过的所属客户、撤回客户合并（T-0775）都调这一处，几边挪的表不会各漏各的。
 *
 * 按项目 id 重扫「现在还挂着什么」，不照当时记下的 id：换完以后新记的（含别人记的）也一起跟项目走。
 * 只动客户还等于「从」的行；只挂客户、没挂项目的不碰。必须在调用方改 Project.customerId 的同一笔事务里调。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段写 } from "@/lib/sql-chunk";
import { 搬归属 } from "@/lib/packs-paused";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 异议可提, 异议待裁定, 异议待手工退回 } from "@/lib/biz-core/objection-core";
import { 撞键来访 } from "./merge-visit-clash";

type Tx = Prisma.TransactionClient;

/** 还没了结的转让 / 合并异议：跟项目走；已了结的（维持、已退回、已撤销……）留在当时的客户 */
const 异议没了结 = [异议可提, 异议待裁定, 异议待手工退回];

/** 这次改了所属客户的行（换客户日志照它记；待办、异议撤销时要认） */
export type 附属行 = { 沟通们: string[]; 卡点们: string[]; 凭证们: string[]; 计划们: string[]; 任务们: string[]; 待办们: string[]; 异议们: string[] };

/**
 * 表里既有项目列又有客户列的，都要在这里登记「跟着挪」或「有意不挪 + 理由」；漏登记 tests/ent-project-move-attached.test.ts 会红。
 * 沟通（FollowUp）的项目挂在 FollowUpProject 上，表里没有项目列，不在这张表里，下面照样挪
 */
export const 项目附属登记: Record<string, "跟着挪" | { 不挪: string }> = {
  EntBlocker: "跟着挪",
  EntInvalidProof: "跟着挪",
  FollowPlan: "跟着挪",
  Task: "跟着挪",
  EntRepeatTodo: "跟着挪",
  EntTransferObjection: "跟着挪",
  EntChannelVisit: "跟着挪",
  ProjectCustomer: { 不挪: "项目的关联客户，跟项目 id 走；目标客户那行由换客户自己删、撤销时建回" },
  EntRequiredBlock: { 不挪: "必填拦截记录，记的是当时的客户" },
  InboundCommunicationIngest: { 不挪: "入站消息的收件记录，留在当时的客户" },
  EntShareConfirm: { 不挪: "待确认的项目是软删态，换不了客户" },
  EntLegacyTransfer: { 不挪: "历史留存划转申请，记的是申请时的客户，只留痕；审核时按项目现在的客户判" },
  EntLineFix: { 不挪: "分错业务线申请记提交时的客户；项目挪走后，同意和每分钟的复核会判「客户名下的项目变了」作废" },
  EntProjectMergeRequest: { 不挪: "跨负责人合并申请记发起时的客户；两个项目不在同一位客户名下时，确认会判失效" },
};

/**
 * 撤销时另带：
 *   沟通们 = 当时挪过去、之后从项目上摘下来没挂别处的，也带回；
 *   待办们 / 异议们 = 当时挪过去、之后已了结的，也带回；起 = 换客户 / 合并那一刻，之后新建又了结的也带回
 */
export type 撤销另带 = { 沟通们?: string[]; 待办们?: string[]; 异议们?: string[]; 起: Date };

export async function 项目附属改客户(tx: Tx, projectId: string, 从: string, 到: string, 撤销?: 撤销另带): Promise<附属行> {
  return 看已删(() =>
    看全部(async () => {
      const 列 = { select: { id: true } } as const;
      const ids = (行: { id: string }[]) => 行.map((x) => x.id);
      const 原在 = { projectId, customerId: 从 };
      const data = { customerId: 到 };

      const 沟通们 = ids(await tx.followUp.findMany({ where: { customerId: 从, projectNode: { projectId } }, ...列 }));
      const 卡点们 = ids(await tx.entBlocker.findMany({ where: 原在, ...列 }));
      const 凭证们 = ids(await tx.entInvalidProof.findMany({ where: 原在, ...列 }));
      const 计划们 = ids(await tx.followPlan.findMany({ where: { customerId: 从, OR: [{ projectId }, { afterSaleProjectId: projectId }, { tagProjectId: projectId, projectId: null, afterSaleProjectId: null }] }, ...列 })); // 系统给别的项目排的，人又选了这个项目：跟排它的那个走
      // 选了这个项目的待办（T-1360）：做没做完都跟着走
      const 任务们 = ids(await tx.task.findMany({ where: { customerId: 从, tagProjectId: projectId }, ...列 }));
      // 一个项目上的待办、异议就几条：整个读出来在内存里挑，不拼一长串 id 条件
      const 待办们 = (await tx.entRepeatTodo.findMany({ where: 原在, select: { id: true, status: true, createdAt: true } }))
        .filter((t) => t.status === "待选" || (撤销 && (撤销.待办们?.includes(t.id) || t.createdAt >= 撤销.起))).map((t) => t.id);
      const 异议们 = (await tx.entTransferObjection.findMany({ where: 原在, select: { id: true, status: true, createdAt: true } }))
        .filter((o) => 异议没了结.includes(o.status) || (撤销 && (撤销.异议们?.includes(o.id) || o.createdAt >= 撤销.起))).map((o) => o.id);

      // 渠道来访（T-1629）：撞唯一键的留在原客户，同客户合并；撤销按项目重扫，不用记进换客户日志
      const 撞的 = new Set(await 撞键来访(tx, 到, 从));
      const 来访们 = ids(await tx.entChannelVisit.findMany({ where: 原在, ...列 })).filter((id) => !撞的.has(id));

      await 分段写(沟通们, (段) => tx.followUp.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      if (撤销?.沟通们?.length) await 分段写(撤销.沟通们, (段) => tx.followUp.updateMany({ where: { id: { in: 段 }, customerId: 从, projectNode: { is: null } }, data }));
      await 分段写(卡点们, (段) => tx.entBlocker.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(凭证们, (段) => tx.entInvalidProof.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(计划们, (段) => tx.followPlan.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(任务们, (段) => tx.task.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(待办们, (段) => tx.entRepeatTodo.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(异议们, (段) => tx.entTransferObjection.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data }));
      await 分段写(来访们, (段) => 搬归属(() => tx.entChannelVisit.updateMany({ where: { id: { in: 段 }, customerId: 从 }, data })));
      return { 沟通们, 卡点们, 凭证们, 计划们, 任务们, 待办们, 异议们 };
    }),
  );
}
