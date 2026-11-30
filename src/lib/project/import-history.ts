/**
 * 导入线索的「历史沟通待补」与「待认领（导入他建）」（客户 E-577，11-30）。只有常量和 where、不碰 prisma，界面、单测都能引。
 *
 * 「导入的」= 对照表 EntExternalRef（entity = opportunity）的 targetId ∪ 导入记录 EntImportRow（entity = opportunity、kind = create）的 targetId，
 * 落库时（导入代码）或老数据由启动回填（import-history-db.ts 导入标记回填一次）写进 Project.importedAt；只标外贸线的负责人名下的（Even 定的范围），
 * 同时按「导入时创建人是不是负责人」把 Project.importTodo 定成两类，之后静态不变：
 *   - 「历史待补」：创建人 = 负责人。只是标记，不转走、不进待认领、不改归属、不进超时计时、不算持有的以外的任何限制；负责人在这位客户名下记了有效沟通就自动没了
 *   - 「待认领」：创建人 ≠ 负责人。并进 pending-claim.ts 的 待认领条件，和 11-17 补建那类同一个小标、同一套口径（不算持有，单列看得见）
 * 两类现在还算不算待办（现算）：线索阶段、没结局、不在公海、不在回收站，且客户名下没有一条有效沟通（没删、类型不是任务 / 提醒、不是同号留痕）。
 * 11-17 补建批次的、创建人是系统补建（认不出原创建人）的、没负责人的不标。
 */
import type { Prisma } from "@/generated/prisma";
import { 同号标题 } from "@/lib/enterprise/same-number-mark";
import { 仅记录用的 } from "./system-created";

export const 历史待补叫法 = "历史沟通待补";
export const 历史待补提示 = "这是导入的线索，你还没有记过沟通：请补一条有效沟通、把最近跟进补上，补上后这个标记自动消失";
/** 项目详情顶部的一句（历史待补才给；待认领那类有自己的说明） */
export const 历史待补详情提示 = "这是导入的线索，历史沟通待补：请补一条有效沟通、把最近跟进补上，补上后这句提示自动消失";
/** 地址栏 histTodo=1：只看历史沟通待补 */
export const 历史待补筛参数 = "histTodo";
export const 历史待补列表链接 = `/projects?${历史待补筛参数}=1`;

/** Project.importTodo 的两个取值 */
export const 导入待办类们 = { 历史待补: "历史待补", 待认领: "待认领" } as const;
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

/** 定类：创建人认不出（空 / 系统补建）或没负责人的不分类；其余创建人 = 负责人 → 历史待补，否则待认领。落库、回填共用 */
export function 定导入待办类(p: { creatorId: string | null; ownerId: string | null }, 系统创建人: readonly string[]): 导入线索类 | null {
  if (!p.creatorId || !p.ownerId || 系统创建人.includes(p.creatorId)) return null;
  return p.creatorId === p.ownerId ? 导入待办类们.历史待补 : 导入待办类们.待认领;
}

/** 客户名下没有有效沟通：没删、类型不是任务 / 提醒、标题不是同号留痕（同 待认领 的「新增沟通」，只是不限起点） */
export const 客户没有有效沟通 = {
  followUps: { none: { deletedAt: null, type: { notIn: ["TASK", "REMIND"] }, NOT: { title: { startsWith: 同号标题 } } } },
} satisfies Prisma.CustomerWhereInput;

/**
 * 一类导入待办现在还算不算（Prisma where）。importTodo 写成 not null + equals：放进 NOT 里也安全（空的算出 FALSE 而不是 NULL，同 待认领条件）。
 * phase / result / pooledAt / deletedAt 都写在里面：放进 NOT 的持有口径里，商机阶段、公海、有结局的不会被误当成待认领
 */
export function 导入待办条件(类: 导入线索类): Prisma.ProjectWhereInput {
  return {
    importTodo: { not: null, equals: 类 },
    phase: "线索",
    result: null,
    pooledAt: null,
    deletedAt: null,
    awaitAssignAt: null,
    NOT: 仅记录用的,
    customer: 客户没有有效沟通,
  };
}
export const 历史待补条件 = 导入待办条件(导入待办类们.历史待补);
/** 并进 待认领条件 的那一支 */
export const 导入待认领条件 = 导入待办条件(导入待办类们.待认领);
