/**
 * 转客户时一批客户的活一起带走（carry-over-db.ts 拆出来的整批版：转项目的后半段 + 带走一批）。
 * 批量转 2000 位客户原来逐位各查各写，一个事务 3.8 万句、本机 12 秒、CI 36 秒，离 30 秒事务上限太近；这里一段 400 位一起读、一起写。
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部 } from "@/lib/team-scope";
import { 卡点随项目换人, 挪认领, 转让接手理由 } from "@/lib/project/blocker";
import { 重复待办随项目换人 } from "@/lib/enterprise/repeat-todo-owner";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 转让痕 } from "@/lib/project/db";
import { 将回收提醒跟着换人 } from "@/lib/project-core/db";
import { 将回收提醒头, 是将回收提醒 } from "@/lib/project-core/timeout";
import { 标接手带来, 跟着客户痕, 离职交接痕 } from "@/lib/project/carry-tasks";
import { 记换负责人, 公海前负责人们, type 换负责人种类 } from "@/lib/enterprise/owner-log-db";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 项目口 } from "@/packs/project-steps";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 交接痕种类 } from "@/lib/enterprise/offboard-creator";
import { 建留下判们 } from "@/lib/project-core/carry-stay";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 别线判, 算留别线, 带走公海项目, 不跟着转的提醒, 转项目, type 这位带走的, type 逐项选项, 跟着客户转的项目 } from "@/lib/enterprise/carry-over-db";

export const 转项目要的列 = { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true } as const;
export type 转项目行 = { id: string; name: string; customerId: string; ownerId: string; phase: string; node: string; result: string | null };

/**
 * 转项目 的后半段：项目行（已按「负责人不是新」挑好）已经在手里时直接转。批量转客户（带走一批）一次挑出一段客户的全部项目再一起转，不逐位客户各查各写。
 * 多个项目时「将回收提醒跟着换人」「卡点随项目换人」按整批做（一次查、按项目在内存里对），结果同逐个项目各做一遍；一个项目时走原来的句数
 */
export async function 转这些项目(tx: Prisma.TransactionClient, 们: 转项目行[], 新: string, 操作人: string, 卡点跟着 = true, 痕说明: string | null = null): Promise<string[]> {
  if (!们.length) return [];
  const 企 = 有规矩("移交");
  const ids = 们.map((p) => p.id);
  for (const 段 of 分片(ids, 400)) await tx.project.updateMany({ where: { id: { in: 段 } }, data: { ...换负责人(新), ...(企 ? {} : { nextStepAt: null, nextStepText: null }) } });
  await 项目口.分到人补底价提醒(tx, ids); // E-797：订单项目新分到在职的人补发一次底价提醒（每项目最多一次）
  if (们.length === 1) await 将回收提醒跟着换人(tx, 们[0], 们[0].ownerId || null, 新);
  else if (企) await 将回收提醒们跟着换人(tx, 们, 新);
  await tx.projectNodeLog.createMany({ data: 们.map((p) => ({ ...转让痕(p, 操作人, p.ownerId, 新, "transfer", 痕说明), ...(痕说明 === 离职交接痕 ? { sysKind: 交接痕种类 } : {}) })) });
  if (卡点跟着 && 企) await 卡点随项目们换人(tx, 们.filter((p) => p.ownerId).map((p) => ({ id: p.id, 原: p.ownerId })), 新, 操作人, 转让接手理由);
  // 离职「全部交给」卡点另外交接、不走上面那句：待选的重复咨询待办在这里跟过去（T-1585）
  else if (企) for (const 段 of 分片(ids, 400)) await 看全部(() => 重复待办随项目换人(tx, { in: 段 }, 新));
  return ids;
}

/**
 * 卡点随项目换人 的整批版：每个项目上一位的认领行给新负责人，结果同逐个调 卡点随项目换人。
 * 按原负责人分组、一组一段（400 个项目）一次查认领行，不再每个项目各查一次；只有一个项目时走原来那一句
 */
async function 卡点随项目们换人(tx: Prisma.TransactionClient, 们: readonly { id: string; 原: string }[], 新: string, 操作人: string, 理由: string): Promise<void> {
  if (!新) return;
  if (们.length <= 1) { for (const p of 们) await 卡点随项目换人(tx, p.id, p.原, 新, 操作人, 理由); return; }
  const 按人 = new Map<string, string[]>();
  for (const p of 们) 按人.set(p.原, [...(按人.get(p.原) ?? []), p.id]);
  for (const [原, ids] of 按人) for (const 段 of 分片(ids, 400)) await 看全部(async () => { await 重复待办随项目换人(tx, { in: 段 }, 新); await 挪认领(tx, { projectId: { in: 段 } }, 原, 新, 操作人, "takeover", 理由); });
}

/** 将回收提醒跟着换人 的整批版：这几个项目各自原负责人名下、同客户、没做完、标题以该项目将回收提醒头开头的待办一起给新负责人（结果同逐个项目各做一遍） */
async function 将回收提醒们跟着换人(tx: Prisma.TransactionClient, 们: readonly 转项目行[], 新: string): Promise<void> {
  const 要 = 们.filter((p) => p.ownerId && p.ownerId !== 新);
  if (!要.length) return;
  const 客户们 = [...new Set(要.map((p) => p.customerId))];
  const 要改: string[] = [];
  for (const 段 of 分片(客户们, 400)) {
    // 将回收提醒头 都以「项目「」开头，先在库里按这个头筛掉大多数待办，再在内存里按项目名 / 节点名精确对
    const 行 = await 看全部(() => tx.task.findMany({ where: { customerId: { in: 段 }, done: false, title: { startsWith: 将回收提醒头前缀 } }, select: { id: true, title: true, customerId: true, ownerId: true } }));
    if (!行.length) continue;
    const 项目按客户 = new Map<string, 转项目行[]>();
    for (const p of 要) (项目按客户.get(p.customerId) ?? 项目按客户.set(p.customerId, []).get(p.customerId)!).push(p);
    for (const t of 行) {
      if ((项目按客户.get(t.customerId) ?? []).some((p) => p.ownerId === t.ownerId && 同名们(p.node).some((n) => 小写ascii(t.title).startsWith(小写ascii(将回收提醒头(p.name, n)))))) 要改.push(t.id);
    }
  }
  for (const 段 of 分片(要改, 400)) await 看全部(() => tx.task.updateMany({ where: { id: { in: 段 } }, data: { ownerId: 新 } }));
}
const 将回收提醒头前缀 = "项目「";
/**
 * 和逐个项目那条（project/db.ts 的 将回收提醒跟着换人，库里 LIKE '头%'）对齐：SQLite 的 LIKE 英文不分大小写（只折叠 ASCII，中文不动，所以不用 toLowerCase——它会折叠别的文字）。
 * 那条 LIKE 里项目名的下划线、百分号会被当通配符，这里不学：那是老写法的副作用，不是想要的行为（带下划线的项目名只会多匹配，不会漏）
 */
const 小写ascii = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * 带走一位 的整批版（只给企业版转客户 kind = assign、不带逐项勾选同事项目、也不是市场转客户的那些客户，带走并记下在事务里 挑好再交进来）：
 * 每段 400 位客户一起读、一起写，结果（每位客户带走了什么）和逐位调 带走一位 一字不差。写的顺序仍是：计划 → 待办 → 标接手带来 → 原负责人的项目 → 线索公海项目 → 同事待分配项目 → 清待分配 → 换负责人记录；
 * 改一处要改三处：带走一位（carry-over-db.ts）、本函数、离职带走一批客户（offboard-move.ts）是同一套步骤的三份写法，互比用例 tests/ent-bulk-transfer-batch-vs-single.test.ts。
 * 各位客户的数据互不相干，读都先于写（和逐位时每位客户自己的先后一致）。别线项目要判留下的客户一段一起建 留下判（建留下判们）
 */
export async function 带走一批(tx: Prisma.TransactionClient, 换: { customerId: string; 旧: string }[], 新: string, 操作人: string, kind: 换负责人种类, 逐项?: 逐项选项): Promise<Map<string, 这位带走的>> {
  const 出 = new Map<string, 这位带走的>();
  const 旧们of = new Map(换.map((x) => [x.customerId, x.旧]));
  for (const 段 of 分片(换.map((x) => x.customerId), 400)) {
    const ids = 段;
    const 实际旧of = await 公海前负责人们(tx, 段.map((c) => ({ id: c, 旧: 旧们of.get(c)! })));
    const 主 = (c: string) => 实际旧of.get(c)!;
    const 旧of = 旧们of;
    const 主们 = (c: string) => [...new Set([主(c), 旧of.get(c)!])];
    // 别线项目：接手人线的另一条线上的项目留在原负责人名下（别线项目们 的整批版）
    const 判 = await 别线判(tx, 新);
    const 别线行 = 判 ? await tx.project.findMany({ where: { AND: [{ customerId: { in: 段 } }, 判] }, select: { id: true, ownerId: true, result: true, customerId: true } }) : [];
    const 别线都 = new Map<string, Set<string>>();
    const 留下数 = new Map<string, number>();
    const 认了 = new Set(逐项?.已确认的项目);
    for (const p of 别线行) {
      if (认了.has(p.id)) continue;
      (别线都.get(p.customerId) ?? 别线都.set(p.customerId, new Set()).get(p.customerId)!).add(p.id);
      if (算留别线(p, 主们(p.customerId))) 留下数.set(p.customerId, (留下数.get(p.customerId) ?? 0) + 1);
    }
    const 都 = (c: string) => 别线都.get(c) ?? new Set<string>();
    // 有别线项目的客户一段一次查项目名（原来每位各查一次），每位的判仍只看自己的项目（建留下判们）
    const 留判 = await 建留下判们(tx, new Map(ids.filter((c) => 都(c).size).map((c) => [c, 都(c)] as const)));
    // 没做完的计划、待办（原负责人名下；别线项目上的留下）
    const 计划行 = await tx.followPlan.findMany({ where: { customerId: { in: 段 }, done: false }, select: { id: true, carriedFrom: true, customerId: true, subject: true, projectId: true, afterSaleProjectId: true, ownerId: true } });
    const 待办行 = await tx.task.findMany({ where: { customerId: { in: 段 }, done: false, AND: 不跟着转的提醒(kind) }, select: { id: true, title: true, carriedFrom: true, customerId: true, ownerId: true } });
    const 计划of = new Map<string, typeof 计划行>(), 待办of = new Map<string, typeof 待办行>();
    for (const x of 计划行) if (x.ownerId === 主(x.customerId) && !留判.get(x.customerId)?.计划(x)) (计划of.get(x.customerId) ?? 计划of.set(x.customerId, []).get(x.customerId)!).push(x);
    for (const x of 待办行) if (x.ownerId === 主(x.customerId) && !留判.get(x.customerId)?.待办(x)) (待办of.get(x.customerId) ?? 待办of.set(x.customerId, []).get(x.customerId)!).push(x);
    // 待分配项目：同事负责的（随客户给接手人并清待分配）、原负责人自己占着的（跟着转后同样清）
    const 待分配行 = await tx.project.findMany({ where: { customerId: { in: 段 }, pooledAt: null, awaitAssignAt: { not: null } }, select: { id: true, awaitAssignAt: true, ownerId: true, customerId: true, result: true } });
    const 同事待分配of = new Map<string, typeof 待分配行>(), 自己待分配of = new Map<string, typeof 待分配行>();
    for (const p of 待分配行) {
      const c = p.customerId;
      if (都(c).has(p.id)) continue;
      if (!主们(c).includes(p.ownerId) && p.ownerId !== "") (同事待分配of.get(c) ?? 同事待分配of.set(c, []).get(c)!).push(p);
      if (p.result === null && 主(c) && 主(c) !== 新 && [主(c), 旧of.get(c)!].includes(p.ownerId)) (自己待分配of.get(c) ?? 自己待分配of.set(c, []).get(c)!).push(p);
    }
    // 原负责人自己的项目（线索公海的另走）
    const 项目行 = await tx.project.findMany({ where: { customerId: { in: 段 }, pooledAt: null, ownerId: { not: 新 } }, select: 转项目要的列 });
    const 项目of = new Map<string, 转项目行[]>();
    for (const p of 项目行) if (主们(p.customerId).includes(p.ownerId) && !都(p.customerId).has(p.id)) (项目of.get(p.customerId) ?? 项目of.set(p.customerId, []).get(p.customerId)!).push(p);

    // ── 写 ──
    const 计划ids = ids.flatMap((c) => (计划of.get(c) ?? []).map((x) => x.id));
    const 待办ids = ids.flatMap((c) => (待办of.get(c) ?? []).map((x) => x.id));
    for (const 片 of 分片(计划ids, 400)) await tx.followPlan.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 新 } });
    for (const 片 of 分片(待办ids, 400)) await tx.task.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 新 } });
    // 系统提醒（将回收提醒）不标「接手带来」；按原负责人分组各标一次
    const 按主 = new Map<string, { 待办: string[]; 计划: string[] }>();
    for (const c of ids) {
      if (主(c) === 新) continue;
      const g = 按主.get(主(c)) ?? 按主.set(主(c), { 待办: [], 计划: [] }).get(主(c))!;
      g.待办.push(...(待办of.get(c) ?? []).filter((t) => !是将回收提醒(t.title)).map((t) => t.id));
      g.计划.push(...(计划of.get(c) ?? []).map((x) => x.id));
    }
    for (const [人, g] of 按主) {
      for (const 片 of 分片(g.待办, 400)) await 标接手带来(tx, { 待办: 片 }, 人);
      for (const 片 of 分片(g.计划, 400)) await 标接手带来(tx, { 计划: 片 }, 人);
    }
    const 转的 = await 转这些项目(tx, ids.flatMap((c) => 项目of.get(c) ?? []), 新, 操作人, true, 跟着客户痕);
    const 项目of客户 = new Map<string, string[]>();
    const 转了 = new Set(转的);
    for (const c of ids) 项目of客户.set(c, (项目of.get(c) ?? []).filter((p) => 转了.has(p.id)).map((p) => p.id));
    const 留数 = { 留公海: 0, 必按线: true };
    const 归属 = new Map<string, string>();
    await 带走公海项目(tx, ids, 新, 操作人, undefined, 跟着客户痕, undefined, undefined, 留数, 归属);
    const 公海of = new Map<string, string[]>();
    for (const [pid, c] of 归属) (公海of.get(c) ?? 公海of.set(c, []).get(c)!).push(pid);
    const 同事待分配ids = ids.flatMap((c) => (同事待分配of.get(c) ?? []).map((p) => p.id));
    const 同事转了 = new Set<string>();
    for (const 片 of 分片(同事待分配ids, 400)) for (const id of await 转项目(tx, { id: { in: 片 } }, 新, 操作人, true, 跟着客户痕)) 同事转了.add(id);
    const 待分配全ids = 同事待分配ids;
    for (const 片 of 分片(待分配全ids, 400)) await tx.project.updateMany({ where: { id: { in: 片 } }, data: { awaitAssignAt: null } });
    await 记换负责人(tx, 段.map((c) => ({ customerId: c, from: 旧们of.get(c)!, to: 新 })), 操作人, kind, 逐项?.留痕);

    // ── 每位客户带走了什么 ──
    for (const c of ids) {
      const 计划们 = 计划of.get(c) ?? [], 待办们 = 待办of.get(c) ?? [];
      const 原标: Record<string, string | null> = {};
      for (const x of [...计划们, ...待办们]) 原标[x.id] = x.carriedFrom ?? null;
      const 项目 = 项目of客户.get(c) ?? [];
      const 同事们 = 同事待分配of.get(c) ?? [];
      const 清自己的 = (自己待分配of.get(c) ?? []).filter((p) => 项目.includes(p.id));
      const 同事项目 = 同事们.filter((p) => 同事转了.has(p.id)).map((p) => p.id);
      出.set(c, {
        计划: 计划们.map((x) => x.id), 待办: 待办们.map((x) => x.id), 原标, 商机: [],
        项目: [...项目, ...同事项目], 公海项目: 公海of.get(c) ?? [], 留公海: 0, 留别线: 留下数.get(c) ?? 0,
        清待分配: [...同事们, ...清自己的].map((p) => ({ id: p.id, at: p.awaitAssignAt!.toISOString() })),
        同事待分配: 同事们.filter((p) => p.ownerId !== 新).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId: c })),
      });
    }
    // 这一段线索公海里留下没带的项目总数（逐位时各位各记，攒进 里本来就是求和）：记在这一段第一位客户上
    const 首 = 出.get(ids[0]);
    if (首) 首.留公海 = 留数.留公海;
  }
  return 出;
}

type 换人 = { id: string; salesOwnerId: string };

/**
 * 这次真换负责人的客户、项目。换负责人之前算。项目 = 原负责人（含进公海前那位）名下不在公海、没结局的全部（别线的也算，确认了跟着走）
 * + 同事待分配的 + 勾了随客户转的。公海项目按接手人的线带，不进范围
 */
export async function 转客户范围(db: Prisma.TransactionClient, 换: readonly 换人[], 接手人: string, 随转: readonly string[]) {
  const 项目 = await 看全部(async () => {
    const 主 = await 公海前负责人们(db, 换.map((c) => ({ id: c.id, 旧: c.salesOwnerId })));
    const 原 = new Map(换.map((c) => [c.id, [c.salesOwnerId, 主.get(c.id)!]]));
    const 行 = await 分段查(换.map((c) => c.id), (段) => db.project.findMany({ where: { ...跟着客户转的项目(""), customerId: { in: 段 }, deletedAt: null, result: null, ownerId: { not: 接手人 } },
      select: { id: true, ownerId: true, customerId: true, awaitAssignAt: true },
    }));
    const 勾 = new Set(随转);
    return 行.filter((p) => 原.get(p.customerId)!.includes(p.ownerId) || (p.awaitAssignAt && p.ownerId !== "") || 勾.has(p.id)).map((p) => p.id);
  });
  return { 客户: 换.map((c) => c.id), 项目 };
}
