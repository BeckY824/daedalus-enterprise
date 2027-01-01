/**
 * 回避名单根因（E-417 包 1，迁移 20261203220000）：给「现在在公海里」的项目和客户回填 poolPrevOwnerId（最近一次放进公海时的原负责人），
 * 以及上 c2 回填后用的对拍（旧算法的回避集合 vs 按列算的集合，必须完全相同）。脚本在 scripts/pool-prev-owner-backfill.ts、
 * scripts/pool-prev-owner-compare.ts，这里是可测的逻辑。
 *
 * 认法（同现在的读法，一律只认最近一次）：
 *   - 项目：最近一条 pool-release 的 fromOwnerId（空 = 导入时就没负责人，列留空）；在公海里（pooledAt 非空）的都算，含回收站里的（恢复后列是对的）
 *   - 客户：在公海里（有 CustomerPool 行）。负责人挂占位账号的：最近一条 pool-release（toOwnerId = 占位）的 fromOwnerId，
 *     合并客户挪来的不认，导入写的不算（去掉导入写的）。负责人还是真人的（不挂占位）走同一个去掉导入写的：
 *     导入建的、之后没有员工放回留痕的不写（导入账号领得回）；有员工放回的写那位；都没有留痕、也不是导入建的，才写当前负责人
 * 只写 poolPrevOwnerId 这一列（updatedAt 原样写回，不刷）。逐行「读到的旧值和 updatedAt 没变才写」（compare-and-set）：跑的时候别人刚放进公海写了新值，就不覆盖。
 * 可以重复跑：值已经相同的跳过。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 去掉合并挪来的 } from "@/lib/biz-core/merge-moved-logs";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 分片 } from "@/lib/sql-chunk";

const 批 = 400;

/** 导入批次窗口的容差：留痕时刻落在 [批次开始 - 60 秒, 批次结束 + 60 秒] 里，且这个实体就是该批导入创建的，认作导入写的（E-462） */
export const 导入窗口容差毫秒 = 60_000;

/**
 * 去掉导入写的（E-462）：导入时顺手写下的 pool-release 留痕不是员工放回，不能当「放回人」。
 * 认法：EntImportRow（entity = customer / opportunity、kind = create 或 update）记了每个实体被哪个导入批次创建或更新过，
 * 留痕时刻落在这个批次 [createdAt - 60 秒, (finishedAt ?? createdAt) + 60 秒] 里、且留痕操作人就是该批次的导入人（batch.userId）的，剔掉。
 * 同一窗口内别人（另一位员工、管理员）手动放回的，操作人对不上，照补（userId 为 null = 没有操作人可核，合成的建档时刻行，只按窗口；批次没记导入人同）。
 * 窗口外的（包括同一个实体导入之后员工、管理员的放回、管理员代操作）都留着；不看操作人角色，非销售账号也不在这里排。
 */
export async function 去掉导入写的<T extends { at: Date; userId: string | null }>(
  db: Pick<PrismaClient, "entImportRow">,
  实体: "customer" | "opportunity",
  行们: T[],
  实体id: (r: T) => string,
): Promise<T[]> {
  if (!行们.length) return 行们;
  const 窗口 = new Map<string, { 起: number; 止: number; 人: string | null }[]>();
  const ids = [...new Set(行们.map(实体id))];
  for (const 段 of 分片(ids, 批)) {
    const 导入行 = await db.entImportRow.findMany({
      where: { entity: 实体, kind: { in: ["create", "update"] }, targetId: { in: 段 } },
      select: { targetId: true, batch: { select: { createdAt: true, finishedAt: true, userId: true } } },
    });
    for (const r of 导入行) {
      const 起 = r.batch.createdAt.getTime() - 导入窗口容差毫秒;
      const 止 = (r.batch.finishedAt ?? r.batch.createdAt).getTime() + 导入窗口容差毫秒;
      窗口.set(r.targetId, [...(窗口.get(r.targetId) ?? []), { 起, 止, 人: r.batch.userId }]);
    }
  }
  if (!窗口.size) return 行们;
  return 行们.filter((r) => {
    const ws = 窗口.get(实体id(r));
    if (!ws) return true;
    const t = r.at.getTime();
    return !ws.some((w) => t >= w.起 && t <= w.止 && (w.人 === null || r.userId === null || r.userId === w.人));
  });
}

/** 不挂占位的公海客户该写谁。和挂占位分支用同一个去掉导入写的，不另起一套认法 */
export async function 不挂占位应写(
  db: Pick<PrismaClient, "customerOwnerLog" | "entCustomerMerge" | "entImportRow">,
  客户们: { id: string; salesOwnerId: string; createdAt: Date }[],
): Promise<Map<string, { 应写: string | null; 来源: string }>> {
  const 出 = new Map<string, { 应写: string | null; 来源: string }>();
  if (!客户们.length) return 出;
  const 最近 = new Map<string, string | null>();
  const 合并后还有 = new Set<string>();
  for (const 段 of 分片(客户们, 批)) {
    const 原始: { id: string; customerId: string; fromOwnerId: string | null; at: Date; userId: string }[] = [];
    for (const 块 of 分片(段.map((c) => c.id), 批)) {
      原始.push(...(await db.customerOwnerLog.findMany({
        where: { customerId: { in: 块 }, kind: "pool-release" },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        select: { id: true, customerId: true, fromOwnerId: true, at: true, userId: true },
      })));
    }
    const 合并后 = await 去掉合并挪来的(db, 原始);
    for (const r of 合并后) 合并后还有.add(r.customerId);
    for (const r of await 去掉导入写的(db, "customer", 合并后, (x) => x.customerId)) {
      if (!最近.has(r.customerId)) 最近.set(r.customerId, r.fromOwnerId || null);
    }
  }
  // 一条自己的留痕都没有：用建档时刻过同一套窗口，落在导入批次里的就是导入建的
  const 要合成 = 客户们.filter((c) => !最近.has(c.id) && !合并后还有.has(c.id));
  const 不是导入 = new Set((await 去掉导入写的(db, "customer", 要合成.map((c) => ({ customerId: c.id, at: c.createdAt, userId: null })), (x) => x.customerId)).map((x) => x.customerId));
  for (const c of 客户们) {
    if (最近.has(c.id)) 出.set(c.id, { 应写: 最近.get(c.id) ?? null, 来源: "不挂占位，去掉导入写的之后的最近退回" });
    else if (合并后还有.has(c.id) || !不是导入.has(c.id)) 出.set(c.id, { 应写: null, 来源: "导入批次建的，没有员工退回留痕" });
    else 出.set(c.id, { 应写: c.salesOwnerId || null, 来源: "老数据，负责人还没改挂占位账号，取当前负责人" });
  }
  return 出;
}

export type 回填行 = {
  id: string;
  /** 库里现在的值 */
  现值: string | null;
  /** 应写的值；null = 没有原负责人可写（无留痕 / 留痕没记人） */
  应写: string | null;
  /** 读到这一行时的 updatedAt：写的时候原样写回（不刷成现在）并带进条件（这一行中间被别处改了就不覆盖） */
  更新于: Date;
  /** 放进公海的时刻（项目 pooledAt、客户 CustomerPool.at），做按日期的表 */
  进公海于: Date | null;
  /** 值从哪来，逐行日志用 */
  来源: string;
};
/**
 * 口径核对（只出数，不影响写）：在公海、挂占位账号的客户里，最近一条 toOwnerId = 占位（旧算法的取法，不限 kind）的 kind 不是 pool-release 的，按 kind 数。
 * 回填只认 pool-release；这个数是 0 两种口径一致，不是 0 对拍前就知道不一致是这几位
 */
export type 回填计划 = { 项目: 回填行[]; 客户: 回填行[]; 占位: string | null; 数于: Date; 占位非放回: { 位数: number; 按种类: Record<string, number> } };
export type 回填结果 = { 写了: number; 已相同跳过: number; 无可写: number; 并发跳过: number };

/** 算计划，不写库 */
export async function 算回填计划(db: PrismaClient): Promise<回填计划> {
  const 数于 = new Date();
  const 占位 = (await db.user.findUnique({ where: { email: 无负责人占位邮箱 }, select: { id: true } }))?.id ?? null;

  const 项目们 = await db.project.findMany({ where: { pooledAt: { not: null } }, select: { id: true, pooledAt: true, poolPrevOwnerId: true, updatedAt: true }, orderBy: { id: "asc" } });
  const 项目行: 回填行[] = [];
  for (const 段 of 分片(项目们, 批)) {
    const 留痕: { projectId: string; fromOwnerId: string | null; at: Date; userId: string }[] = [];
    for (const 块 of 分片(段.map((p) => p.id), 批)) {
      留痕.push(...(await db.projectNodeLog.findMany({
        where: { projectId: { in: 块 }, kind: "pool-release" },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        select: { projectId: true, fromOwnerId: true, at: true, userId: true },
      })));
    }
    const 最近 = new Map<string, string | null>();
    for (const l of await 去掉导入写的(db, "opportunity", 留痕, (x) => x.projectId)) if (!最近.has(l.projectId)) 最近.set(l.projectId, l.fromOwnerId || null);
    for (const p of 段) {
      项目行.push({ id: p.id, 更新于: p.updatedAt, 现值: p.poolPrevOwnerId, 应写: 最近.get(p.id) ?? null, 进公海于: p.pooledAt, 来源: 最近.has(p.id) ? "最近一条 pool-release 的 from" : "没有 pool-release 留痕" });
    }
  }

  const 客户们 = await db.customer.findMany({ where: { pool: { isNot: null } }, select: { id: true, salesOwnerId: true, createdAt: true, deletedAt: true, poolPrevOwnerId: true, updatedAt: true, pool: { select: { at: true } } }, orderBy: { id: "asc" } });
  const 客户行: 回填行[] = [];
  const 占位非放回 = { 位数: 0, 按种类: {} as Record<string, number> };
  for (const 段 of 分片(客户们, 批)) {
    const 挂占位 = 段.filter((c) => 占位 && c.salesOwnerId === 占位);
    const 最近 = new Map<string, string | null>();
    if (挂占位.length && 占位) {
      const 原始: { id: string; customerId: string; fromOwnerId: string | null; at: Date; userId: string }[] = [];
      for (const 块 of 分片(挂占位.map((c) => c.id), 批)) {
        原始.push(...(await db.customerOwnerLog.findMany({
          where: { customerId: { in: 块 }, toOwnerId: 占位, kind: "pool-release" },
          orderBy: [{ at: "desc" }, { id: "desc" }],
          select: { id: true, customerId: true, fromOwnerId: true, at: true, userId: true },
        })));
      }
      const 记录 = await 去掉合并挪来的(db, 原始);
      for (const r of await 去掉导入写的(db, "customer", 记录, (x) => x.customerId)) if (!最近.has(r.customerId)) 最近.set(r.customerId, r.fromOwnerId || null);
      // 口径核对：旧算法不限 kind，取最近一条 toOwnerId = 占位
      // 回收站里的客户不算（对拍和旧算法的候选都带 deletedAt: null）
      const 原始全: { id: string; customerId: string; kind: string }[] = [];
      for (const 块 of 分片(挂占位.filter((c) => !c.deletedAt).map((c) => c.id), 批)) {
        原始全.push(...(await db.customerOwnerLog.findMany({
          where: { customerId: { in: 块 }, toOwnerId: 占位 },
          orderBy: [{ at: "desc" }, { id: "desc" }],
          select: { id: true, customerId: true, kind: true },
        })));
      }
      const 全种类 = await 去掉合并挪来的(db, 原始全);
      const 看过 = new Set<string>();
      for (const r of 全种类) {
        if (看过.has(r.customerId)) continue;
        看过.add(r.customerId);
        if (r.kind !== "pool-release") { 占位非放回.位数++; 占位非放回.按种类[r.kind] = (占位非放回.按种类[r.kind] ?? 0) + 1; }
      }
    }
    const 不挂 = 段.filter((c) => !(占位 && c.salesOwnerId === 占位));
    const 判 = await 不挂占位应写(db, 不挂);
    for (const c of 段) {
      const 挂的占位 = !!占位 && c.salesOwnerId === 占位;
      const 另 = 挂的占位 ? null : 判.get(c.id);
      const 应写 = 挂的占位 ? 最近.get(c.id) ?? null : (另?.应写 ?? null);
      const 来源 = 挂的占位
        ? (最近.has(c.id) ? "挂占位，最近一条 pool-release（去掉导入写的）的 from" : "挂占位，没有员工退回留痕")
        : (另?.来源 ?? "老数据，负责人还没改挂占位账号，取当前负责人");
      客户行.push({ id: c.id, 更新于: c.updatedAt, 现值: c.poolPrevOwnerId, 应写, 进公海于: c.pool?.at ?? null, 来源 });
    }
  }
  return { 项目: 项目行, 客户: 客户行, 占位, 数于, 占位非放回 };
}

/** 这一行要不要写 */
export function 动作of(r: 回填行): "写" | "已相同" | "无可写" {
  if (r.应写 === null) return "无可写";
  return r.现值 === r.应写 ? "已相同" : "写";
}

/**
 * 真写。一行一笔小事务：条件带上读到的旧值（compare-and-set），别人这时写了新值就不覆盖。
 * 日志每行回调一次（逐行日志：实体、id、旧值、新值、动作；不写名字）
 */
export async function 写回填(db: PrismaClient, 计划: 回填计划, 日志: (行: string) => void): Promise<{ 项目: 回填结果; 客户: 回填结果 }> {
  const 做 = async (实体: "项目" | "客户", 行们: 回填行[]): Promise<回填结果> => {
    const 结 = { 写了: 0, 已相同跳过: 0, 无可写: 0, 并发跳过: 0 };
    for (const r of 行们) {
      const 动 = 动作of(r);
      if (动 === "已相同") { 结.已相同跳过++; 日志(`${实体}\t${r.id}\t已相同跳过\t${r.现值}`); continue; }
      if (动 === "无可写") { 结.无可写++; 日志(`${实体}\t${r.id}\t无可写\t现值 ${r.现值 ?? "空"}\t${r.来源}`); continue; }
      // 条件带上读到的旧值和 updatedAt（别处中间改过这一行就不覆盖，重跑一遍即可），updatedAt 原样写回：Prisma 不会把 @updatedAt 刷成现在，「最近更新」排序和提醒不动
      const where = { id: r.id, poolPrevOwnerId: r.现值, updatedAt: r.更新于 };
      const 改 = 实体 === "项目"
        ? (await db.project.updateMany({ where, data: { poolPrevOwnerId: r.应写, updatedAt: r.更新于 } })).count
        : (await db.customer.updateMany({ where, data: { poolPrevOwnerId: r.应写, updatedAt: r.更新于 } })).count;
      if (改 > 0) { 结.写了++; 日志(`${实体}\t${r.id}\t写\t${r.现值 ?? "空"} -> ${r.应写}\t${r.来源}`); }
      else { 结.并发跳过++; 日志(`${实体}\t${r.id}\t并发跳过\t读到 ${r.现值 ?? "空"}，写前已被改\t${r.来源}`); }
    }
    return 结;
  };
  return { 项目: await 做("项目", 计划.项目), 客户: await 做("客户", 计划.客户) };
}

const 北京格式 = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
export const 北京时刻 = (d: Date): string => 北京格式.format(d);
export const 北京日 = (d: Date): string => 北京格式.format(d).slice(0, 10);

/** 三张表（总行数 / 按人前 20 + 其余合计 / 按放进公海的北京日期）+ 数于北京时刻，纯文本。dry 只打印这个 */
export function 汇总表(计划: 回填计划): string {
  const 行: string[] = [`数于（北京时刻）${北京时刻(计划.数于)}`];
  for (const [名, 行们] of [["项目", 计划.项目], ["客户", 计划.客户]] as const) {
    const 将写 = 行们.filter((r) => 动作of(r) === "写").length;
    const 相同 = 行们.filter((r) => 动作of(r) === "已相同").length;
    const 无 = 行们.length - 将写 - 相同;
    行.push("", `## ${名}：表 1 总行数`, `在公海里 ${行们.length} 行；将写 ${将写}；已相同 ${相同}；无可写（没有原负责人）${无}`);

    const 按人 = new Map<string, number>();
    for (const r of 行们) 按人.set(r.应写 ?? "（无原负责人）", (按人.get(r.应写 ?? "（无原负责人）") ?? 0) + 1);
    const 排 = [...按人].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    行.push("", `## ${名}：表 2 按人（原负责人 id，前 20 + 其余合计）`);
    for (const [人, n] of 排.slice(0, 20)) 行.push(`${人}\t${n}`);
    if (排.length > 20) 行.push(`其余 ${排.length - 20} 人合计\t${排.slice(20).reduce((s, x) => s + x[1], 0)}`);

    const 按日 = new Map<string, number>();
    for (const r of 行们) { const k = r.进公海于 ? 北京日(r.进公海于) : "（没有时刻）"; 按日.set(k, (按日.get(k) ?? 0) + 1); }
    行.push("", `## ${名}：表 3 按放进公海的北京日期`);
    for (const [日, n] of [...按日].sort((a, b) => a[0].localeCompare(b[0]))) 行.push(`${日}\t${n}`);

    const 按来源 = new Map<string, { 写: number; 同: number; 无: number }>();
    for (const r of 行们) {
      const x = 按来源.get(r.来源) ?? { 写: 0, 同: 0, 无: 0 };
      const 动 = 动作of(r);
      if (动 === "写") x.写++;
      else if (动 === "已相同") x.同++;
      else x.无++;
      按来源.set(r.来源, x);
    }
    行.push("", `## ${名}：表 4 按来源（待写 / 已相同 / 无可写）`);
    for (const [k, n] of [...按来源.entries()].sort((a, b) => a[0].localeCompare(b[0], "zh"))) 行.push(`${k}\t${n.写}\t${n.同}\t${n.无}`);
  }
  const { 位数, 按种类 } = 计划.占位非放回;
  行.push("", "## 口径核对：在公海、挂占位的客户里，最近一条 to = 占位但 kind 不是 pool-release 的（0 = 回填口径和旧算法一致）", `${位数} 位${位数 ? "；按 kind：" + Object.entries(按种类).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("、") : ""}`);
  return 行.join("\n");
}
