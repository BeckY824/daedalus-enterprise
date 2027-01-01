/** 从 lib/project/follow-needs-project 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 不是同号留痕SQL } from "@/lib/project-core/same-number-mark";
import { 本套名, 字典of } from "@/lib/project-core/nodes";
import { 在推项目条件 } from "@/lib/project-core/active";

/** 排最近在跟只读沟通，客户端或事务里的都行（事务里调要传 tx，同 售后客户） */
type 读沟通的库 = Pick<Prisma.TransactionClient, "$queryRawUnsafe">;

/**
 * 最近在跟们 那一句（tests/perf-85k-indexes.test.ts 钉着计划）：从挂接表按项目进、沟通按主键取；deletedAt、type、occurredAt 前的一元加号不让它们挑索引，
 * 免得没统计信息的 SQLite 改走这几列打头的索引扫全部沟通（同 lib/project/db.ts 回收认跟进SQL）
 */
export const 最近在跟SQL = (n: number): string =>
  `SELECT fp."projectId" AS pid, MAX(f."occurredAt") AS at FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId" ` +
  `WHERE fp."projectId" IN (${Array.from({ length: n }, () => "?").join(", ")}) AND +f."deletedAt" IS NULL AND +f."type" NOT IN ('TASK', 'REMIND') AND +f."occurredAt" <= ? AND ${不是同号留痕SQL("f")} ` +
  `GROUP BY fp."projectId"`;

/**
 * 每个项目「最近在跟」的时间（毫秒）：该项目上最近一条沟通的发生时间。一句 SQL 按项目取 MAX（候选再多也只查一次）。
 * 不算沟通的：待办 / 提醒、已删、同号再次录入的系统留痕、发生时间在「现在」之后的（还没发生）；项目上没有这样的沟通就不在结果里（排序时退回项目更新时间）
 */
export export async function 最近在跟们(项目ids: string[], 现在: Date, db: 读沟通的库 = prisma): Promise<Map<string, number>> {
  const 出 = new Map<string, number>();
  if (!项目ids.length) return 出;
  const 行们 = await 看全部(() => db.$queryRawUnsafe<{ pid: string; at: unknown }[]>(
    最近在跟SQL(项目ids.length),
    ...项目ids, 现在.getTime(),
  ));
  for (const r of 行们) {
    // 时间在 SQLite 里是毫秒整数。个别老行存成字符串的到不了这里：SQLite 里文本恒大于数字，过不了上面「<= 现在」那个条件，不算数
    const t = typeof r.at === "number" || typeof r.at === "bigint" ? Number(r.at) : Date.parse(String(r.at));
    if (!Number.isNaN(t)) 出.set(r.pid, t);
  }
  return 出;
}

/**
 * 候选项目「最近在跟」排第一（T-0668 包 1）：键 = 最近一条沟通的发生时间，项目上没有沟通的用项目更新时间；
 * 键相同再按项目更新时间、最后按 id（后建的在前，和更新时间同向：同一毫秒建的两个也不换序），顺序稳定。记沟通选项目认这一个顺序的几处：可记沟通项目们（飞书卡按钮、飞书待挑页等读它）、
 * 客户页记沟通框（customer-follow-feed.ts 带记序）、X³ 记沟通 / 加卡点卡的候选（agent/project-tools.ts 排候选）
 */
export export function 按最近在跟排<T extends { id: string; updatedAt: Date }>(项目们: T[], 最近: Map<string, number>): T[] {
  const 键 = (p: T) => 最近.get(p.id) ?? p.updatedAt.getTime();
  return [...项目们].sort((a, b) => 键(b) - 键(a) || b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
}

/**
 * 系统写入的沟通挂哪个项目（T-0668 包 3，E-1473 第五节第 3 点「系统写入模式」）：没有人在场选项目的写入（上级代选「我还在跟」、重复咨询留痕）用它，
 * 和 定沟通挂哪个项目 同一个「在推」口径（没结局、不在公海、没删，另加不在待分配）和同一个「最近在跟」排序，只是不核「谁能记」——写的是系统留痕，不是这个人在记。
 *   1 个 → 挂它；几个 → 挂最近在跟的那个，在推数 > 1 由调用方写进留痕说明；0 个 → projectId = null，调用方按例外记在客户上
 * 事务里调要传 tx（外面的 prisma 在 CRM_READ_POOL=0 时排在主连接上，主连接被这笔事务占着就卡死）。
 * 优先负责人（上级代选传客户负责人）：只在「负责人 = 它」的在推项目里挑；一个都没有就回 null、记在客户上，**不退到同事负责的项目**
 * （挂到同事的项目上会清掉同事那条「待回复客户」提醒，reply-notice.ts）。不传 = 不限负责人；传 null = 客户没有负责人，一律记在客户上。
 * 重复咨询不传：收通知的人看不到那个项目也照挂（E-1513 第 9 条：一个在推项目都没有的才留在客户上），看不看得到只管通知和回话写不写项目名
 * 调用方（上级代选、重复咨询）都只在企业版里跑，节点名按企业版字典写
 */
export async function 系统写沟通挂哪个项目(
  customerId: string, 现在: Date = new Date(), tx?: Prisma.TransactionClient, 优先负责人?: string | null,
): Promise<{ projectId: string | null; node: string | null; 在推数: number; name: string | null }> {
  if (优先负责人 === null) return { projectId: null, node: null, 在推数: 0, name: null };
  const db: Pick<Prisma.TransactionClient, "project" | "$queryRawUnsafe"> = tx ?? prisma;
  const 们 = await 看全部(() => db.project.findMany({
    where: { customerId, ...在推项目条件, awaitAssignAt: null, deletedAt: null, ...(优先负责人 ? { ownerId: 优先负责人 } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: { id: true, name: true, node: true, updatedAt: true },
  }));
  if (!们.length) return { projectId: null, node: null, 在推数: 0, name: null };
  const 排好 = 们.length > 1 ? 按最近在跟排(们, await 最近在跟们(们.map((p) => p.id), 现在, db)) : 们;
  return { projectId: 排好[0].id, node: 本套名(排好[0].node, 字典of(true)), 在推数: 们.length, name: 排好[0].name };
}
