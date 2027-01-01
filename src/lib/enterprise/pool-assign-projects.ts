import type { Prisma } from "@/generated/prisma";
import { 重算客户分配 } from "@/lib/biz-core/assign-write";
import { 客户冷却问题, 项目冷却问题, 读冷却设置, 读项目冷却底 } from "@/lib/biz-core/return-cooldown-db";
import type { 冷却设置 } from "@/lib/biz-core/return-cooldown";
import { 有规矩 } from "@/lib/house-rules";
import type { 组织 } from "@/lib/biz-core/org";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 单项目客户跟着领, 客户整包出公海, type 整包出公海 } from "@/lib/enterprise/pool-link";
import { 历史负责人 } from "@/lib/project-core/pool-owner";
import { 写项目公海捞取 } from "@/lib/biz-core/pool-way";
import { 换负责人待办, 待办痕, 接上待办痕, 并重开 } from "@/lib/biz-core/carry-tasks";
import { 线索公海分配痕 } from "@/lib/project-core/transfer-log-text";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 公海项目市场转, 转客户给销售, 原负责人在市场手里 } from "@/lib/enterprise/market-transfer";
import type { 带走的 } from "@/lib/enterprise/carry-over-db";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 项目口 } from "@/packs/project-steps";
import { 验证中不能改派 } from "@/lib/project-core/lead-verify-guard";
import type { 出公海原值 } from "@/lib/biz-core/customer-assign-way";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 恢复过要计数, 记恢复分配 } from "@/lib/enterprise/restore-count";
import { 客户跨线问题, 项目跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 读客户状态, 项目的客户们, 原状态记到出公海痕 } from "@/lib/biz-core/cust-status-undo";

/**
 * 分配时客户在客户公海里、整包出公海的那几位（P-公海-10）：撤销条原样带回 撤销公海项目，整包退回。
 * 形状同客户公海分配的撤销条（原 = 客户 id + 出公海前的负责人、带过来、公海项目），撤销时照 撤销公海 认，前端传的不信
 */
export type 整包撤销 = { 原: 出公海原值[]; 带过来: 带走的; 公海项目: string[] };

/** 分公海项目事务外先备好的：组织（市场转客户要认角色）、分配方式叫法、带不带待办（C-06） */
export type 分项目上下文 = { org: 组织 | null; way: string; 带: boolean | undefined; /** 恢复过的客户整包出公海要不要查满额（不设配额没开 = true，事务外读好；E-666 七） */ 查额?: boolean; /** 冷却设置（调用方事务前读好；没传在事务里用 tx 读那一行，不走全局缓存） */ 冷却?: 冷却设置; /** 同一笔里客户行那一半用到的最后一个分配时刻（毫秒）：项目行从它往后排，不和客户行重 */ 上一刻?: number; /** 操作人要回避、不能分的项目：id → 原因（T-1063，pool-assign-avoid.ts） */ 挡?: Map<string, string> };

export type 分项目们结果 = {
  分到: string[];
  没分到: { id: string; 原因: string }[];
  /** 整包出公海时一起带出来的别的公海项目个数、整包出公海的客户几位（分配通知用） */
  跟来: number;
  连客户: number;
  整包: 整包撤销;
  /** 随客户换了负责人的同事待分配项目：事务提交后再发通知（P-转-19） */
  随客户: 同事待分配条[];
};

/**
 * 在调用方的事务里把线索公海里的几个项目分给 给（10-30 P0 #6，11-11 从 pool/actions 分配公海项目 挪进库层：公海页同时勾了客户行和项目行，
 * 要和分客户放进同一个事务，持有上限合起来整批核，M-公海-18）。不核上限，调用方整批写完再 整批核上限。
 * 规矩同 领取公海项目：标了无效的客户的项目分不了、已结束的项目分不了（X-70）、验证中的不能改派（X-77）；记一行 pool-claim（操作人 = 我，到 = 给的那位），撤销认的就是这一行；
 * 客户不在客户公海里：分到的只换项目负责人，客户负责人不变；客户在客户公海里：客户和名下别的公海项目整包出公海给这位（P-公海-10）；
 * 客户还在市场手里、分给销售 = 市场第一次分给销售，客户整体给他，记「分配」（P-公海-11）。分不了的说原因、不拦别的。
 * 老签约调用方在事务外先钉住；事务里只用 tx
 */
export async function 在事务里分公海项目们(
  tx: Prisma.TransactionClient, 操作人: string, 给: string, ids: string[], 上下文: 分项目上下文,
): Promise<分项目们结果> {
  const { org, way, 带 } = 上下文;
  const 出: 分项目们结果 = { 分到: [], 没分到: [], 跟来: 0, 连客户: 0, 整包: { 原: [], 带过来: { 计划: [], 待办: [], 商机: [], 项目: [] }, 公海项目: [] }, 随客户: [] };
  const 出了的客户 = new Set<string>();
  const 转了的客户 = new Set<string>();
  // 动手前记下这几位客户存的客户状态，分完记到这一下的 pool-claim / 整包出公海的领取行上，撤销时原样还回（cust-status-undo.ts）
  const 动手时 = new Date();
  const 原状态 = await 读客户状态(tx, await 项目的客户们(tx, ids));
  // E-926 二：冷却设置和这批项目、所在客户的收回事件循环前各读一次（设置走事务自己的连接；事务里不走全局缓存读）
  const 冷设置 = ids.length ? (上下文.冷却 ?? (await 读冷却设置(tx))) : undefined;
  const 冷却底 = 冷设置 ? await 读项目冷却底(tx, ids) : undefined;
  let 上一刻 = 上下文.上一刻 ?? 0;
  for (const id of ids) {
    let 包: 整包出公海 | null = null;
    let 同事待分配: 同事待分配条[] = [];
    const 原因 = 上下文.挡?.get(id) ?? await (async () => {
      const p = await tx.project.findUnique({ where: { id }, select: { id: true, name: true, phase: true, node: true, result: true, ownerId: true, pooledAt: true, customerId: true, assignMode: true } });
      if (!p) return "这个项目已经不在了";
      if (!p.pooledAt) return "已经被人领走了";
      // 已结束的项目不能单独分（X-70、P-公海-02，同 领取公海项目）：老数据里已在公海又有结局的，要分走客户整包
      if (有规矩("公海") && p.result) return `这个项目已经结束（${p.result}），不能单独分配`;
      // 验证中不能改派（X-77）：进公海时验证已清（老数据可能还挂着），挂着的先撤回验证
      const 验 = await 验证中不能改派(tx, id);
      if (验) return 验;
      const c = await tx.customer.findUnique({ where: { id: p.customerId }, select: { poolInvalidAt: true, pool: { select: { customerId: true } } } });
      if (c?.pool && c.poolInvalidAt) return "客户标了无效，要系统管理员先恢复";
      const 出整包 = 有规矩("公海") && !!c?.pool;
      // E-926 二：公海转回冷却（先回收暂停——调用方已查——再冷却；分配是上级操作，经上级 = true）。整包出公海时客户一并按客户名单挡
      const 冷却满 = (await 项目冷却问题([id], 给, 操作人, undefined, true, tx, 冷设置, 冷却底)) ?? (出整包 ? await 客户冷却问题([p.customerId], 给, 操作人, undefined, true, tx, 冷设置) : null);
      if (冷却满) return 冷却满;
      // 客户还在市场手里、分给销售 = 市场第一次分给销售，客户整体给他，记「分配」（P-公海-11；不看客户创建人），同事待分配的随客户进手
      const 转 = 出整包 || !org ? null : await 公海项目市场转(tx, org, p, 给, false);
      // 1212A-70f：判线和写入在同一事务里（组织事务外已读好）；项目自己要同线；客户跟着换负责人（整包出公海、市场转客户）的，客户也要同线，否则这一条不分、写原因
      if (org) {
        const 项目跨线 = await 项目跨线问题(给, [id], tx, org);
        if (项目跨线) return 项目跨线;
        if (出整包 || 转) {
          const 客跨线 = await 客户跨线问题(给, [p.customerId], tx, org);
          if (客跨线) return `${客跨线}（这个项目的客户会跟着换负责人，所以这一个没分）`;
        }
      }
      // 恢复也是分配（E-666 七）：恢复过的客户整包出公海，计接手人本月已分、满额不分（和整包指定分配同一把尺）；要在动手和客户公海那一行删掉之前判，记在这个项目上
      // 一批里每位至少差 1 毫秒（同 公海客户出手）：撤销按它认是哪一次分配
      const 时刻 = new Date((上一刻 = Math.max(Date.now(), 上一刻 + 1)));
      if (出整包 && (await 恢复过要计数(tx, p.customerId))) {
        const 满 = await 记恢复分配(tx, { 给, 操作人, 原: (await 历史负责人(tx, id)) ?? (p.ownerId || null), projectId: id, way, 查额: 上下文.查额 ?? false, 时刻 });
        if (满) return 满;
      }
      await tx.project.update({ where: { id }, data: { ...换负责人(给), pooledAt: null, nextStepAt: null, nextStepText: null } });
      await 项目口.分到人补底价提醒(tx, [id]); // E-797
      // 公海里的项目 ownerId 是空的（企业版进公海清负责人）：从谁 记留痕里的历史负责人
      const 原 = (await 历史负责人(tx, id)) ?? (p.ownerId || null);
      // 市场转客户的待办计划还归市场（P-转-10），勾不算数——客户层（单项目客户跟着领、整包出公海）照此不带
      const 这带 = 转 ? undefined : 带;
      // 项目层按原项目负责人判（12-03，和项目页头转让同一原则「转让带计划」）：原负责人是销售、只是客户在市场手里，他在这个项目上没做完的
      // 待办、计划照搬；原负责人是任一市场角色（不只是被转出的转.原，P-转-10；兼任按销售算）就不搬。客户层搬的是客户负责人（市场成员）名下的，和这里原负责人不同人，不重复
      const 项目带 = 转 && (原 === 转.原 || (!!org && 原负责人在市场手里(org, 原))) ? undefined : 带;
      const 几条 = await 换负责人待办(tx, p, 原, 给, 项目带, undefined, undefined, 操作人);
      // 留痕原因以「从线索公海分配」开头（超时未跟进自动转算分给他；客户跟着市场转的那行是 market-assign，不能靠它认）
      await 记转让(tx, p, 操作人, 原, 给, "pool-claim", 接上待办痕(线索公海分配痕, 待办痕(项目带, 几条)));
      if (出整包) 包 = await 客户整包出公海(tx, p.customerId, 给, 操作人, 带, "pool-assign", 时刻);
      if (出整包) await 写项目公海捞取(tx, [id], 操作人, "分配", { [id]: p.assignMode ?? null }); // 1215A-07c：被点的这个项目（原来也在公海）也记公海捞取
      else await 单项目客户跟着领(tx, p.customerId, 给, 操作人, 这带);
      // 推节点 false：公海分配不推进线索验证（审核 11-18；这条路的撤销也不带 带过来）
      if (转) 同事待分配 = (await 转客户给销售(tx, p.customerId, 转.原, 给, 操作人, way, false, true)).同事待分配;
      转了的客户.add(p.customerId);
      出了的客户.add(p.customerId);
      return null;
    })();
    if (原因) {
      出.没分到.push({ id, 原因 });
      continue;
    }
    出.分到.push(id);
    出.随客户.push(...同事待分配);
    const 带来 = 包 as 整包出公海 | null;
    if (带来) {
      出.连客户 += 1;
      出.跟来 += 带来.公海项目.length;
      出.整包.原.push({ id: 带来.customerId, 值: 带来.旧, ...(带来.分 !== undefined ? { 分: 带来.分 } : {}) });
      出.整包.公海项目.push(...带来.公海项目);
      for (const k of ["计划", "待办", "商机", "项目"] as const) 出.整包.带过来[k]!.push(...(带来.带过来[k] ?? []));
      出.整包.带过来.重开 = 并重开(出.整包.带过来.重开, 带来.带过来.重开);
    }
  }
  // 分出了公海 = 又在推：整批分完攒齐客户一次重算（cust-status-auto-db.ts 进出公海重算），不逐个项目算
  await 进出公海重算(tx, 出了的客户);
  if (转了的客户.size) await 重算客户分配(tx, [...转了的客户]); // 1213A-B4：整批一次重算，不逐位
  await 原状态记到出公海痕(tx, 原状态, 动手时);
  return 出;
}
