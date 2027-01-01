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
import { prisma } from "@/lib/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 缓存分组数 } from "@/lib/pool-count-cache";

type 能改项目 = Pick<Prisma.TransactionClient, "project">;

/**
 * 清掉这些客户名下全部项目的历史隐藏标记；返回清掉的项目数。没有标记的客户零开销（带 historyHideAt 非空，不写不动的行）。
 * 包 看全部：标记在公海里的项目上，清它不看这位写沟通的人的项目可见范围；只改 historyHideAt 一列，不碰负责人 / 阶段
 */
export async function 清历史隐藏标记(tx: 能改项目, customerIds: readonly (string | null | undefined)[] | string | null | undefined): Promise<number> {
  const 号们 = [...new Set((Array.isArray(customerIds) ? customerIds : [customerIds]).filter((x): x is string => typeof x === "string" && x !== ""))];
  let 清掉 = 0;
  // 分段：SQLite 变量上限，Prisma 过 999 个参数的 IN 会拆不了
  for (const 段 of 分片(号们, 500)) {
    清掉 += (await 看全部(() => tx.project.updateMany({ where: { customerId: { in: 段 }, historyHideAt: { not: null } }, data: { historyHideAt: null } }))).count;
  }
  return 清掉;
}

/**
 * 库里有没有任何带历史隐藏标记（未进回收站）的项目；走 3 秒短缓存（写库作废），
 * 没标记时公海默认查询不拼 NOT 被隐藏SQL、也不多跑 groupBy（E-696）。
 */
export function 库里有历史隐藏标记(): Promise<boolean> {
  return 缓存分组数("history-hide:has-any", [], async () => {
    const 有一条 = await 看全部(() => prisma.project.findFirst({ where: { historyHideAt: { not: null }, deletedAt: null }, select: { id: true } }));
    return 有一条 !== null;
  }, undefined, ["Project"]);
}

/**
 * 「已排除历史导入 N 个项目」的 N（E-822）：固定数这一批「写入时打标记的项目总数」（含新结束的、也含已有结局只打标记的），
 * 不随补跟进清标记而变小。优先读写入脚本（scripts/ent-62k-hide-write.ts）留的 AuditLog 批次汇总行：
 * detail.批次 以 e62k- 开头、detail.类 = 「写入」的汇总行，按批次去重（同批次取最新）、各批次 detail.计划（总条数字段；--dry 不写汇总行）相加；
 * 已有完成撤回记录（detail.类 = 「撤回」、撤的批次 = 该批次、完成 = true）的批次不计入（全撤完 N = 0）。
 * 没有汇总行（别的库 / 没跑过脚本）才回退数现在带标记、没进回收站的项目。0 不显示；3 秒短缓存。文字见 system-created.ts 已排除历史导入字
 */
// 汇总行和撤回行都是 entity='Project'、entityId 空（脚本这么写的）：下面两句带上这两个条件走 (entity, entityId) 索引。
// 不带就整表扫 AuditLog（几十万行、几百 MB），磁盘缓存冷时复盘页要等几十秒（T-1307）。+at 是不让它改走 at 索引逐行回表
const 批次汇总前缀 = "e62k-";
export async function 数已排除历史导入(): Promise<number> {
  return 缓存分组数("history-hide:count", [], async () => {
    const 汇总 = await prisma.$queryRaw<{ detail: string }[]>`SELECT detail FROM AuditLog WHERE entity = 'Project' AND entityId IS NULL AND json_valid(detail) AND json_extract(detail, '$.类') = '写入' AND substr(json_extract(detail, '$.批次'), 1, 5) = ${批次汇总前缀} ORDER BY +at DESC, rowid DESC`;
    // 按批次去重（同一批次多条取最新，已按 at 倒序，第一条即最新），各批次的计划相加
    const 各批 = new Map<string, number>();
    for (const 行 of 汇总) {
      let d: { 批次?: string; 计划?: unknown };
      try { d = JSON.parse(String(行.detail)); } catch { continue; }
      const 总 = Number(d.计划);
      if (typeof d.批次 !== "string" || 各批.has(d.批次) || !Number.isFinite(总) || 总 < 0) continue;
      各批.set(d.批次, 总);
    }
    if (各批.size) {
      // 已有完成撤回记录的批次，标记已全撤，不再计入
      const 撤 = await prisma.$queryRaw<{ b: string }[]>`SELECT DISTINCT json_extract(detail, '$.撤的批次') AS b FROM AuditLog WHERE entity = 'Project' AND entityId IS NULL AND json_valid(detail) AND json_extract(detail, '$.类') = '撤回' AND json_extract(detail, '$.完成') = 1`;
      for (const { b } of 撤) 各批.delete(String(b));
      let 合 = 0;
      for (const n of 各批.values()) 合 += n;
      return 合;
    }
    if (!(await 库里有历史隐藏标记())) return 0;
    return await 看全部(() => prisma.project.count({ where: { historyHideAt: { not: null }, deletedAt: null } }));
  }, undefined, ["AuditLog", "Project"]);
}

/**
 * 首页 AI 查公海时的「被隐藏的历史导入客户」条件（E-679 阶段 4）：口径同公海页（unified-pool-sql.ts 被隐藏SQL）——
 * 名下没删的项目至少一个带标记、没有一个不满足「在公海且 pooledAt <= 标记」，且客户 lastFollowAt 空或 <= 标记。
 * Prisma 比不了「客户列 <= 项目列」，所以按库里现有的标记时刻（服务方每批一个，通常只有一个）逐个写成常量；
 * 一位客户的项目分属不同批次时按「不隐藏」算（多列出来，不少列）。库里一条标记都没有 = null（不加条件、零开销）
 */
export async function 隐藏历史客户条件(): Promise<Prisma.CustomerWhereInput | null> {
  if (!(await 库里有历史隐藏标记())) return null;
  const 批们 = await 看全部(() => prisma.project.groupBy({ by: ["historyHideAt"], where: { historyHideAt: { not: null }, deletedAt: null } }));
  const 时们 = 批们.map((b) => b.historyHideAt).filter((t): t is Date => t instanceof Date).slice(0, 5);
  if (!时们.length) return null;
  return {
    OR: 时们.map((H) => ({
      AND: [
        { projects: { some: { deletedAt: null, historyHideAt: H } } },
        { projects: { none: { deletedAt: null, OR: [{ historyHideAt: null }, { historyHideAt: { not: H } }, { pooledAt: null }, { pooledAt: { gt: H } }] } } },
        { OR: [{ lastFollowAt: null }, { lastFollowAt: { lte: H } }] },
      ],
    })),
  };
}
