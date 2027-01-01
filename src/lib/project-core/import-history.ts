/**
 * 导入线索的「历史沟通待补」与「待认领（导入他建）」（客户 E-577，11-30）。只有常量和 where、不碰 prisma，界面、单测都能引。
 *
 * 「导入的」= 对照表 EntExternalRef（entity = opportunity）的 targetId ∪ 导入记录 EntImportRow（entity = opportunity、kind = create）的 targetId，
 * 落库时（导入代码）或老数据由启动回填（import-history-db.ts 导入标记回填一次）写进 Project.importedAt；只标外贸线的负责人名下的（Even 定的范围），
 * 同时按「导入时创建人是不是负责人」把 Project.importTodo 定成两类，之后静态不变：
 *   - 「历史待补」：创建人 = 负责人。只是标记，不转走、不进待认领、不改归属、不进历史起算的超时计时（别人转让 / 分配照常计）、不算持有的以外的任何限制；
 *     只认负责人本人记的、过 是有效沟通（reply-notice.ts）的沟通才撤标（E-577「补上就撤标」+ 11-20 有效沟通口径），所以这一类的判定在 import-history-db.ts（要查记录人，Prisma where 写不出）
 *   - 「待认领」：创建人 ≠ 负责人。并进 pending-claim.ts 的 待认领条件，和 11-17 补建那类同一个小标、同一套口径（不算持有，单列看得见）：谁补了沟通都撤、推进过节点也撤
 * 两类现在还算不算待办（现算）：线索阶段、没结局、不在公海、不在回收站，且客户名下没有一条有效沟通（没删、类型不是任务 / 提醒、不是同号留痕；历史待补再加「记录人是负责人本人」）。
 * 11-17 补建批次的、创建人是系统补建（认不出原创建人）的、没负责人的不标。
 */
import type { Prisma } from "@/generated/prisma";
import { 同号标题 } from "@/lib/project-core/same-number-mark";
import { 仅记录用的, 补建创建人, 历史分析留痕人 } from "@/lib/project-core/system-created";
import { 取卡着起点 } from "@/lib/project-core/pending-claim-start";

export const 历史待补叫法 = "历史沟通待补";
/** 列表、看板卡片上的小标短名（全称放悬停提示 title） */
export const 历史待补短叫法 = "待补沟通";
export const 历史待补提示 = "这是导入的线索，你还没有记过沟通：请补一条有效沟通、把最近跟进补上，补上后这个标记自动消失";
/** 项目详情顶部的一句（历史待补才给；待认领那类有自己的说明） */
export const 历史待补详情提示 = "这是导入的线索，历史沟通待补：请补一条有效沟通、把最近跟进补上，补上后这句提示自动消失";
/** 地址栏 histTodo=1：只看历史沟通待补 */
export const 历史待补筛参数 = "histTodo";
export const 历史待补列表链接 = `/projects?${历史待补筛参数}=1`;

/** Project.importTodo 的两个取值 */
export const 导入待办类们 = { 历史待补: "历史待补", 待认领: "待认领", 卡着待认领: "卡着待认领" } as const;
export type 导入线索类 = (typeof 导入待办类们)[keyof typeof 导入待办类们];

/** 只标这条业务线负责人名下的（E-577：577 / 276 是外贸那批；别的线先不动） */
export const 导入待办业务线 = "外贸";

/** 逐个提醒的通知（先做成每位负责人一条汇总，Even 若要每条一发，只改这里和 发历史待补通知 的循环）：文案、点进去的链接、去重键 */
export const 历史待补通知 = {
  kind: "历史沟通待补",
  标题: (n: number) => `你有 ${n} 个导入的线索项目历史沟通待补`,
  正文: (n: number) => `请逐个补一条有效沟通、把最近跟进补上（共 ${n} 个，项目名旁有「${历史待补叫法}」标）；补上后标记自动撤掉`,
  链接: 历史待补列表链接,
  /** 同一人同一键只发一次：一轮 = 一个版本号。以后要再发新一轮把版本号 +1 */
  键: "import-history-todo:v1",
} as const;

/** 业务角色串（逗号分隔，含兼任）里有没有这个角色 */
export const 角色串含 = (bizRole: string | null | undefined, 角色: string): boolean => (bizRole ?? "").split(",").some((x) => x.trim() === 角色);
/** 带销售角色（sales，含兼任）：负责人认这个（E-581 四.4：负责人不带销售角色的导入线索也归待认领） */
export const 带销售角色 = (bizRole: string | null | undefined): boolean => 角色串含(bizRole, "sales");
/** 销售或销售管理（sales / sales_mgr，含兼任）：原创建人认这个（E-581 四.3：创建人当前是销售 / 销售管理的，导入他建的不自动归待认领） */
export const 带销售类角色 = (bizRole: string | null | undefined): boolean => 角色串含(bizRole, "sales") || 角色串含(bizRole, "sales_mgr");

/**
 * 定类：创建人认不出（空 / 系统补建）或没负责人的不分类；其余创建人 = 负责人 → 历史待补，否则待认领。落库、回填共用。
 * 创建人当前带销售 / 销售管理角色（创建人带销售类角色 = true，E-581 四.3）的导入他建不归待认领、不分类（留原样）；历史待补（创建人 = 负责人）不受影响
 */
export function 定导入待办类(p: { creatorId: string | null; ownerId: string | null }, 系统创建人: readonly string[], 创建人带销售类角色 = false): 导入线索类 | null {
  if (!p.creatorId || !p.ownerId || 系统创建人.includes(p.creatorId)) return null;
  if (p.creatorId === p.ownerId) return 导入待办类们.历史待补;
  return 创建人带销售类角色 ? null : 导入待办类们.待认领;
}

/** 客户名下没有有效沟通：没删、类型不是任务 / 提醒、不是同号留痕（标题以 同号标题 开头，或挂项目的节点是 同号节点 —— 二者同一个字符串，同 q3 判法）。谁记的都算（待认领那支用） */
export const 客户没有有效沟通 = {
  followUps: {
    none: {
      deletedAt: null,
      type: { notIn: ["TASK", "REMIND"] },
      AND: [{ NOT: { title: { startsWith: 同号标题 } } }, { NOT: { projectNode: { is: { node: 同号标题 } } } }],
    },
  },
} satisfies Prisma.CustomerWhereInput;

/** 销售自己没推进过节点（同 待认领 补建那支的第二条）：没有「非建档、kind = node、留痕人不是系统」的记录 */
export const 没推进过节点 = {
  logs: { none: { kind: "node", fromPhase: { not: null }, userId: { notIn: [补建创建人, 历史分析留痕人] } } },
} satisfies Prisma.ProjectWhereInput;

/**
 * 一类导入待办还在不在「这个范围」（Prisma where，不含客户名下沟通那一条）。importTodo 写成 not null + equals：放进 NOT 里也安全（空的算出 FALSE 而不是 NULL，同 待认领条件）。
 * phase / result / pooledAt / deletedAt 都写在里面：放进 NOT 的持有口径里，商机阶段、公海、有结局的不会被误当成待认领
 */
function 导入待办范围(类: 导入线索类): Prisma.ProjectWhereInput {
  return {
    importTodo: { not: null, equals: 类 },
    phase: "线索",
    result: null,
    pooledAt: null,
    deletedAt: null,
    awaitAssignAt: null,
    NOT: 仅记录用的,
  };
}
/** 历史待补的候选：范围内、标了历史待补。真不真待补还要看负责人本人有没有记过有效沟通（import-history-db.ts 历史待补集合），不能直接当「是」用 */
export const 历史待补候选条件 = 导入待办范围(导入待办类们.历史待补);
/**
 * 「卡着」的待认领（E-581 六）：负责人不带销售角色、只有建档那一条沟通、之后没人再记的线索（e577-stuck-list.mjs 口径）。
 * 这类客户名下本来就有建档首条，客户没有有效沟通 这条用不了；改成「回填判定时刻之后没有新的有效沟通」：沟通起点 = 判定当天，之后任何人记了有效沟通就撤
 * （建档首条都在这之前；判定当天以后才建、首条在起点之后的，当作已有新沟通，不进这一类）。11-30 17:30（北京）= 09:30Z
 */
/**
 * 12-05 起这个起点不写死在代码里：存 Setting enterprise.pending_claim_stuck_since（迁移补入原值），进程里的取法见 pending-claim-start.ts。
 * 上线（回填二真正跑）必须晚于这个时刻，否则之后才发生的沟通会被当成「起点前」而漏撤标。读不到起点时「卡着」这一支不启用（取不到任何项目；期间卡着项目不算待认领，计入持有 / 在跟，可能有人超持有上限、计入回复超时起算）
 */
function 卡着客户没有新沟通(起点: Date): Prisma.CustomerWhereInput {
  return {
    followUps: {
      none: {
        deletedAt: null,
        createdAt: { gte: 起点 },
        type: { notIn: ["TASK", "REMIND"] },
        AND: [{ NOT: { title: { startsWith: 同号标题 } } }, { NOT: { projectNode: { is: { node: 同号标题 } } } }],
      },
    },
  };
}
/**
 * 并进 待认领条件 的那一支（两种）：
 *   一、范围内（importTodo = 待认领）、客户名下没有有效沟通（谁记的都算）、没推进过节点（同补建那支，记一条沟通或推进节点就不再是待认领）；
 *   二、范围内（importTodo = 卡着待认领）、判定时刻之后没有新沟通、没推进过节点。
 */
export function 导入待认领条件(): Prisma.ProjectWhereInput {
  const 起点 = 取卡着起点();
  return {
    OR: [
      { ...导入待办范围(导入待办类们.待认领), customer: 客户没有有效沟通, ...没推进过节点 },
      // 读不到起点：卡着这一支取不到任何项目（id in [] 恒假），不放宽；影响面：期间卡着项目不算待认领、计入持有 / 在跟，可能有人超持有上限、计入回复超时起算
      起点 ? { ...导入待办范围(导入待办类们.卡着待认领), customer: 卡着客户没有新沟通(起点), ...没推进过节点 } : { id: { in: [] } },
    ],
  };
}
