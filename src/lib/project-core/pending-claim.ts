/**
 * 「待认领」（客户 E-564 第 3、4 条定的口径，11-30）：11-17 补建批次里没人真接手的项目。
 * 同时满足两条才算：
 *   一、11-17 00:00（北京）之后客户名下没有新增沟通：沟通只算没删、类型不是 TASK / REMIND、标题不是同号留痕的，按 createdAt 算；
 *   二、销售自己没推进过节点：ProjectNodeLog 里没有「非建档（fromPhase 有值）、kind = node、留痕人不是 system / history-analysis」的记录。
 * 待认领不算持有（持有数、到上限人数、限额都不数它），但列表、设置页、统计页都看得见、单列「待认领 N」。
 * 判定一律现算、不存标记：有人记了新沟通或推了节点，下一次查就自动掉出来。（11-30 并进了导入他建那一支，见 待认领条件 的注释）
 * 只是常量和 where，不碰 prisma，界面、单测都能引（逐行查要用 待认领的ids，在 pending-claim-db.ts）。
 */
import type { Prisma } from "@/generated/prisma";
import { 补建批次, 仅记录用的 } from "@/lib/project-core/system-created";
import { 同号标题 } from "@/lib/project-core/same-number-mark";
import { 导入待认领条件, 没推进过节点 } from "@/lib/project-core/import-history";
import { 取补建起点 } from "@/lib/project-core/pending-claim-start";

/**
 * 待认领沟通起点 = 11-17 00:00 北京时间（11-16 16:00 UTC）。12-05 起不写死在代码里：存 Setting enterprise.pending_claim_since（迁移补入原值），
 * 进程里的取法见 pending-claim-start.ts；下面几个条件因此都是函数（每次现取起点）。起点读不到时补建那支不启用
 */

/** 「新增沟通」要排掉的类型：任务、提醒不是沟通 */
const 不算沟通的类型 = ["TASK", "REMIND"];

/**
 * 待认领条件（Prisma where）。放进 NOT 里也安全：importBatch 可空，写成 not null + equals，空的那几行算出 FALSE 而不是 NULL（同 补建的）。
 * 凡是要「排掉待认领」的地方写 NOT: 待认领条件（和别的 NOT 并成数组），要「只看待认领」的地方直接展开
 */
export function 补建待认领条件(): Prisma.ProjectWhereInput {
  const 起点 = 取补建起点();
  // 读不到起点：这一支取不到任何项目（id in [] 恒假，放进 NOT 里恒真），不会放宽成「全算待认领」。
  // 影响面：期间这些项目不算待认领、计入持有 / 在跟，可能有人超持有上限、卡着项目计入回复超时起算
  if (!起点) return { id: { in: [] } };
  return {
    importBatch: { not: null, equals: 补建批次 },
    customer: {
      followUps: {
        none: {
          deletedAt: null,
          createdAt: { gte: 起点 },
          type: { notIn: 不算沟通的类型 },
          NOT: { title: { startsWith: 同号标题 } },
        },
      },
    },
    ...没推进过节点,
  };
}

/**
 * 待认领 = 两支并起来（E-577，11-30）：一、11-17 补建批次那类（上面）；二、导入的外贸线索、导入时创建人 ≠ 负责人、客户名下没有有效沟通（import-history.ts，静态标记 Project.importTodo）。
 * 两支各自带「还在走」的限定的只有第二支（线索阶段、没结局、不在公海、不在回收站）；第一支沿用原样，调用方自己加 还在走。
 * 展开（...待认领条件）时顶层只有一个 OR 键：和别的 OR 并用要放进 AND
 */
export function 待认领条件(): Prisma.ProjectWhereInput {
  return { OR: [补建待认领条件(), 导入待认领条件()] };
}

/** 把 NOT 并上待认领：给已有 where 排掉待认领用（NOT 是数组、对象都认） */
export function 排待认领(w: Prisma.ProjectWhereInput = {}): Prisma.ProjectWhereInput {
  const 原 = w.NOT === undefined ? [] : Array.isArray(w.NOT) ? w.NOT : [w.NOT];
  return { ...w, NOT: [...原, 待认领条件()] };
}

/** 数据页「按人」要不要把待认领整个排掉（含阶段分布）：客户还没定，先按 false = 只剔持有、阶段分布照算。以后要切到「全不算」改这一个常量 */
export const 数据页按人排待认领 = false;

/** 设置页成员表「项目数」（弹层按线索 / 商机 / 订单三阶段）：没结局、不在公海，减仅记录用的和待认领。不能用 算持有（它排掉订单阶段、待分配，弹层订单恒为 0，和数据页按人对不上） */
export function 成员表项目数条件(): Prisma.ProjectWhereInput {
  return { result: null, pooledAt: null, NOT: [仅记录用的, 待认领条件()] };
}
