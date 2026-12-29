/** 包挂到底座上的插口（解耦，T-1704）：底座这边只写类型，不引任何包。谁挂在哪个插口上写在 src/packs/assembly.ts、guards.ts */

import type { Prisma } from "@/generated/prisma";

export type 包名 = "财务" | "教练" | "飞书" | "渠道" | "看板";

/** 夜间任务插在钟上那一遍的哪个位置（先后就是这里写的次序，位置在 project/nightly.ts 里） */
export type 夜间位置 = "回收站清理前" | "到期提醒后" | "一遍末尾";

export type 夜间任务 = {
  /** 运行记录里的任务名 */
  名: string;
  包: 包名;
  位置: 夜间位置;
  跑: (现在: Date) => Promise<unknown>;
  /** 出错时日志打的那句 */
  出错话: string;
};

export type 消息现况 = { 态: "要办" | "已办" | "只看"; 话?: string };
export type 现况条 = { id: string; 读: boolean; 件: string; 二: string; 建: Date; 题: string; 文: string; 键: string };
export type 状态行 = { t: string; id: string; s: string | null; by: string | null; x: string | null };
export type 段 = { t: string; ids: string[]; id: string; s: string; by?: string; x?: string; from: string; 尾?: { sql: string; 参: string[]; 先参?: boolean } };
export type 项目行 = { id: string; ownerId: string; result: string | null; exceptionCategoryId: string | null; pooledAt: Date | null; deletedAt: Date | null; nextStepAt: Date | null; awaitAssignAt: Date | null; replyStartAt: Date | null; replyEndAt: Date | null; commissionOfflinePendingAt: Date | null; commissionOfflineSettledAt: Date | null };

/** 同一件事只有最新那条要办（只在手上这批行里比） */
export function 只留最新(条们: readonly 现况条[], 键of: (x: 现况条) => string): (x: 现况条) => boolean {
  const m = new Map<string, 现况条>();
  for (const x of 条们) { const 前 = m.get(键of(x)); if (!前 || x.建 >= 前.建) m.set(键of(x), x); }
  return (x) => m.get(键of(x)) === x;
}

type 取料 = {
  条们: (...事们: string[]) => 现况条[];
  件们: (...事们: string[]) => string[];
  /** 编号那段是一批 id 的 */
  批们: (事: string) => string[];
  组: ReadonlyMap<string, 现况条[]>;
};
export type 判料 = 取料 & {
  me: { id: string; role: string };
  现在: Date;
  状: (t: string, id: string) => 状态行[];
  一: (t: string, id: string) => 状态行 | undefined;
  项目们: ReadonlyMap<string, 项目行>;
  出: Record<string, 消息现况>;
  判: (事: string, f: (x: 现况条) => 消息现况) => void;
};

/** 包里的「这条通知还要不要办」：认得哪些键 / 种类，怎么判 */
export type 通知判 = {
  包: 包名;
  /** 键 → [事, 编号, 第二段] */
  键式: readonly (readonly [string, RegExp])[];
  /** 键认不出、按种类归这个包的 */
  种类?: readonly string[];
  /** 这个包没装时，它的旧通知按什么算 */
  没装时: 消息现况;
  /** 并进那一句批量查的料 */
  段?: (件们: 取料["件们"]) => 段[];
  /** 要跟着一起查的项目 */
  项目?: (料: 取料 & { 一: 判料["一"] }) => string[];
  判: (料: 判料) => Promise<void>;
  /** 全部判完以后再过一遍 */
  收尾?: (底: readonly { id: string; dedupeKey: string; kind: string }[], 出: Record<string, 消息现况>) => void;
};

/** 合并、撤回、重导前拦检查插在哪一处，和那一处递给检查的料（先后是调用处的次序） */
export type 拦料 = {
  删前财务记录: Record<string, never>;
  删前已开票: { invoiced?: boolean | null; invoicedAmount?: number | null };
  改结局: { status: unknown };
  /** p = 整个项目行；话 = 有账时回的那句 */
  节点退回: { p: object; 话: string };
  导入过备货: { 原: { phase: string; node: string }; 到: { phase: string; node: string }; 点交付: boolean };
};
export type 拦位置 = keyof 拦料;

/** 回拦的那句话；不拦回 null */
export type 拦检查<位 extends 拦位置 = 拦位置> = {
  包: 包名;
  查: (tx: Prisma.TransactionClient, 项目id: string, 料: 拦料[位]) => Promise<string | null>;
};

export type 钱库 = Pick<Prisma.TransactionClient, "entProjectPayment" | "entCommission" | "entCommissionSplit" | "entProjectContract" | "entProjectInvoice" | "entProjectFeeValue" | "project">;

/** 合并前数项目上挂的钱（条数，不是话） */
export type 合并数钱项 = {
  包: 包名;
  数: (db: 钱库, 项目id: string) => Promise<{ 回款: number; 提成: number; 合同?: number; 发票?: number; 费用?: number; 财务?: number }>;
};

/** 汇总推送合成的那一条消息 */
export type 汇总消息 = { 标题: string; 正文: string; 链接: string | null };

/** 站内通知往外推的一条路（飞书）。两个推都从不抛，结果写回通知行自己。挂在哪写在 src/packs/push.ts */
export type 外推 = {
  包: 包名;
  开着: () => Promise<boolean>;
  推几条: (ids: readonly string[]) => Promise<void>;
  推汇总: (userId: string, ids: readonly string[], m: 汇总消息, 种类?: string) => Promise<void>;
};

/** 节点 / 结局写入里插步的位置（先后就是这里写的次序，位置在 project/node-write.ts 里） */
export type 节点位置 = "写节点后" | "改回" | "记变更后";

type 节点落点 = { phase: string; node: string; result: string | null };

export type 节点走动料 = {
  tx: Prisma.TransactionClient;
  项目id: string;
  从: 节点落点;
  到: 节点落点;
  操作人: { id: string };
  留痕: { userId: string; reason?: string | null; at?: Date };
  /** 各入口传给 改项目节点 的开关，含义见那边的入参 */
  入: { 不登记汇率?: boolean; 补底价不发本人?: boolean; 导入不固定?: boolean; 不建发货单?: boolean; 点出来的?: boolean };
  /** 这一下之前是不是已经取消了的（写项目之前读的） */
  原已取消: boolean;
  /** 前面的步带给后面的步；底座不认里面是什么 */
  带: Map<string, unknown>;
};

export type 节点步 = {
  /** 分段计时、报错归属用的名字 */
  名: string;
  包: 包名;
  /** 不给 = 每次都跑 */
  当?: (料: 节点走动料) => boolean;
  做: (料: 节点走动料) => Promise<unknown>;
};
