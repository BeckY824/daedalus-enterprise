/**
 * 历史导入项目默认隐藏（客户 E-679，迁移 20261203000000）：清标记的公共帮手。
 *
 * Project.historyHideAt 由服务方的写入脚本批量写；公海页把「全项目都满足 pooledAt <= historyHideAt 且
 * 客户 lastFollowAt 空或 <= historyHideAt」的客户藏起来。领走（pooledAt 清空）、再进公海（pooledAt 变大）、
 * 补一条更晚的跟进（lastFollowAt 变大）三种都自动失效；剩下一种——补填旧日期的跟进（lastFollowAt 不变大，
 * 仍 <= historyHideAt）和删 / 撤销 / 合并后重算——靠这里显式清。
 *
 * 规矩（tests/history-hide-guard.test.ts 用 grep 钉死）：凡是写 Customer.lastFollowAt 的地方，同一个文件里必须调 清历史隐藏标记。
 * lib/sync/local.ts（团队同步回放）不在此列：企业版不同步。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";

type 能改项目 = Pick<Prisma.TransactionClient, "project">;

/**
 * 清掉这些客户名下全部项目的历史隐藏标记；返回清掉的项目数。没有标记的客户零开销（带 historyHideAt 非空，不写不动的行）。
 * 包 看全部：标记在公海里的项目上，清它不看这位写沟通的人的项目可见范围；只改 historyHideAt 一列，不碰负责人 / 阶段
 */
export async function 清历史隐藏标记(tx: 能改项目, customerIds: readonly (string | null | undefined)[] | string | null | undefined): Promise<number> {
  const 号们 = [...new Set((Array.isArray(customerIds) ? customerIds : [customerIds]).filter((x): x is string => typeof x === "string" && x !== ""))];
  let 清掉 = 0;
  // 分段：SQLite 变量上限，Prisma 过 999 个参数的 IN 会拆不了
  for (let i = 0; i < 号们.length; i += 500) {
    清掉 += (await 看全部(() => tx.project.updateMany({ where: { customerId: { in: 号们.slice(i, i + 500) }, historyHideAt: { not: null } }, data: { historyHideAt: null } }))).count;
  }
  return 清掉;
}
