/** 导入线索「历史沟通待补」「待认领（导入他建）」的读库、落标记部分（口径见 import-history.ts）：列表逐行、各人数、通知、导入落库、老数据回填 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "../team-scope";
import { 企业版 } from "../enterprise/switch";
import { notify } from "../enterprise/notify";
import { getSetting, setSetting } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 补建批次, 补建创建人, 历史分析留痕人 } from "./system-created";
import { 历史待补候选条件, 历史待补通知, 导入待办业务线, 定导入待办类 } from "./import-history";
import { 是有效沟通, 不是沟通的类型 } from "../enterprise/reply-notice";
import { 读占位词 } from "../enterprise/tri-state-db";
import { 同号标题 } from "../enterprise/same-number-mark";

type 库 = Pick<Prisma.TransactionClient, "project" | "followUp">;

const 块 = 400;
const 分块 = <T,>(a: readonly T[]): T[][] => Array.from({ length: Math.ceil(a.length / 块) }, (_, i) => a.slice(i * 块, i * 块 + 块));
const 系统创建人 = [补建创建人, 历史分析留痕人, "system"];

/**
 * 历史待补现在还算的项目（id + 负责人）：候选（import-history.ts 历史待补候选条件，可再限定在 ids / ownerIds 里）里，
 * 剔掉「负责人本人在这位客户名下记过有效沟通」的（E-577：算他本人客户、补上就撤标；记录人 = 项目负责人、过 是有效沟通，同 reply-overdue.ts 负责人跟过的，
 * 任何时候、挂哪条项目都算）。Prisma where 引用不了记录人 = 项目负责人，所以先取候选、再分段查沟通、在内存里判；IN 一段不超过 块 个（两个 IN 合起来 < 999）
 */
async function 历史待补集合(限: { ids?: readonly string[]; ownerIds?: readonly string[] }, db: 库 = prisma): Promise<{ id: string; ownerId: string }[]> {
  const 候选: { id: string; ownerId: string; customerId: string }[] = [];
  const 查候选 = (额外: Prisma.ProjectWhereInput) => 看全部(() => db.project.findMany({ where: { ...历史待补候选条件, ...额外 }, select: { id: true, ownerId: true, customerId: true } }));
  if (限.ids) for (const 组 of 分块(限.ids)) 候选.push(...(await 查候选({ id: { in: 组 } })));
  else if (限.ownerIds) for (const 组 of 分块(限.ownerIds)) 候选.push(...(await 查候选({ ownerId: { in: 组 } })));
  else 候选.push(...(await 查候选({})));
  const 有 = 候选.filter((p) => p.ownerId);
  if (!有.length) return [];
  const 词 = await 读占位词();
  const 跟过 = new Set<string>();
  for (const 组 of 分块(有)) {
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: {
        customerId: { in: [...new Set(组.map((p) => p.customerId))] }, ownerId: { in: [...new Set(组.map((p) => p.ownerId))] },
        deletedAt: null, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } },
      },
      select: { customerId: true, ownerId: true, type: true, title: true, content: true, projectNode: { select: { node: true } } },
    }));
    for (const f of 沟通们) if (是有效沟通(f, f.projectNode?.node, 词)) 跟过.add(`${f.customerId}|${f.ownerId}`);
  }
  return 有.filter((p) => !跟过.has(`${p.customerId}|${p.ownerId}`)).map((p) => ({ id: p.id, ownerId: p.ownerId }));
}

/** 全部「历史沟通待补」的项目号（列表 histTodo=1 筛、各人数用；老数据回填前是空的） */
export async function 全部历史待补的ids(db: 库 = prisma): Promise<string[]> {
  return (await 历史待补集合({}, db)).map((p) => p.id);
}

/** 列表 histTodo 筛一句 where 里 id 参数的上限（SQLite 一句 999 个参数，留足别的条件的余量） */
export const 列表筛参数上限 = 900;

/**
 * 列表 histTodo=1 的 where：现算的集合 ≤ 上限 → 直接 id in；超了不拼大 OR，改成「静态候选条件 + 排除掉候选里已不算的」（id notIn 排除集），
 * 在库里筛、分页照旧正确。两边取小的一边写（集合小用 in，排除集小用 notIn）；排除集也超上限（候选 > 2 倍上限，现实里几乎不会）才分段并 AND
 */
export async function 历史待补列表条件(db: 库 = prisma): Promise<Prisma.ProjectWhereInput> {
  const 集 = new Set(await 全部历史待补的ids(db));
  if (!集.size) return { id: "" };
  const 分段 = (a: string[]) => Array.from({ length: Math.ceil(a.length / 500) }, (_, i) => a.slice(i * 500, i * 500 + 500));
  if (集.size <= 列表筛参数上限) return { OR: 分段([...集]).map((组) => ({ id: { in: 组 } })) };
  const 候选 = await 看全部(() => db.project.findMany({ where: 历史待补候选条件, select: { id: true } }));
  const 排除 = 候选.map((p) => p.id).filter((id) => !集.has(id));
  return { AND: [历史待补候选条件, ...(排除.length ? 分段(排除).map((组) => ({ id: { notIn: 组 } })) : [])] };
}

/** 这批项目里哪些是「历史沟通待补」（只对 importTodo 标了的才查库）。传进来的行要带 id、importTodo */
export async function 历史待补的ids(rows: readonly { id: string; importTodo?: string | null }[], db: 库 = prisma): Promise<Set<string>> {
  const ids = rows.filter((r) => r.importTodo === "历史待补").map((r) => r.id);
  if (!ids.length) return new Set();
  return new Set((await 历史待补集合({ ids }, db)).map((x) => x.id));
}

/** 每人「历史沟通待补」几个（不给 ownerIds = 全部有负责人的） */
export async function 各人历史待补数(ownerIds?: readonly string[], db: 库 = prisma): Promise<Record<string, number>> {
  const 数: Record<string, number> = {};
  for (const g of await 历史待补集合(ownerIds ? { ownerIds } : {}, db)) 数[g.ownerId] = (数[g.ownerId] ?? 0) + 1;
  return 数;
}

/**
 * 上线后给每位负责人发一条汇总通知（一次性脚本或首次扫描调用）。防重发：通知去重键（历史待补通知.键）+ 收件人唯一，同一人同一轮只会记一次，
 * 重跑安全；发过之后他又补完或新增，不会再发（要再发一轮把版本号 +1）。停用的账号不发。返回新发了几条
 */
export async function 发历史待补通知(db: 库 = prisma): Promise<number> {
  if (!企业版()) return 0;
  const 数 = await 各人历史待补数(undefined, db);
  const 人们 = await prisma.user.findMany({ where: { id: { in: Object.keys(数) }, active: true }, select: { id: true } });
  let 发 = 0;
  for (const u of 人们) {
    发 += await notify([u.id], { kind: 历史待补通知.kind, title: 历史待补通知.标题(数[u.id]), body: 历史待补通知.正文(数[u.id]), link: 历史待补通知.链接, key: 历史待补通知.键 });
  }
  return 发;
}

/** 外贸线的销售负责人们（EntMember.line = 外贸、业务角色含 sales；line 空 = 两边都做的不算；负责人不带销售角色的不进待办，同 e577/q3.mjs isSales） */
async function 外贸负责人们(db: Pick<Prisma.TransactionClient, "entMember">, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (const 组 of 分块([...new Set(ids.filter(Boolean))])) {
    for (const m of await db.entMember.findMany({ where: { userId: { in: 组 }, line: 导入待办业务线 }, select: { userId: true, bizRole: true } })) if (m.bizRole.split(",").map((x) => x.trim()).includes("sales")) 出.add(m.userId);
  }
  return 出;
}

/**
 * 老数据一次性回填。「导入的」（照 e577/q3.mjs 的判定）= 项目在对照表 EntExternalRef（entity = opportunity）或导入记录 EntImportRow（opportunity、create）里，
 * 或项目挂的客户在对照表里（entity = customer，销帮帮全量导入的客户，上面的线索项目是补建 / 自建的），或项目自己带 importBatch。
 * 补建批次（补建批次）的、「公海领取」（负责人自己从公海领的）、「别人分配」（换人留痕 / 线索分配记录里别人把它给了现负责人）的不定类，只写 importedAt。
 * 把还没标过（importedAt 空）的项目写上 importedAt（取项目建档时间）；外贸线负责人名下的再按 创建人 vs 负责人 定 importTodo。dryRun 只数不写。
 * 返回各类条数（非外贸 = 导入的、负责人不在外贸线的，报给总控）。只在启动回填一次里调；之后项目不再自动补标（销售自建的项目不是导入的）
 */
export async function 导入标记回填(opts: { dryRun?: boolean } = {}, db: Pick<Prisma.TransactionClient, "project" | "entMember" | "entExternalRef" | "entImportRow" | "projectNodeLog" | "entLeadAssign"> = prisma): Promise<{ 导入的: number; 待标: number; 历史待补: number; 待认领: number; 非外贸: number }> {
  const 项目号 = new Set<string>();
  for (const r of await 看全部(() => db.entExternalRef.findMany({ where: { entity: "opportunity" }, select: { targetId: true } }))) 项目号.add(r.targetId);
  for (const r of await 看全部(() => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create" }, select: { targetId: true } }))) 项目号.add(r.targetId);
  const 客户号 = new Set((await 看全部(() => db.entExternalRef.findMany({ where: { entity: "customer" }, select: { targetId: true } }))).map((r) => r.targetId));
  const 全 = await 看全部(() => db.project.findMany({ where: { importedAt: null }, select: { id: true, ownerId: true, creatorId: true, customerId: true, createdAt: true, importBatch: true } }));
  const 导入们 = 全.filter((r) => 项目号.has(r.id) || 客户号.has(r.customerId) || !!r.importBatch);
  const 出 = { 导入的: 导入们.length, 待标: 导入们.length, 历史待补: 0, 待认领: 0, 非外贸: 0 };
  for (const 组 of 分块(导入们)) {
    const 外贸 = await 外贸负责人们(db, 组.map((r) => r.ownerId));
    const ids = 组.map((r) => r.id);
    const 痕 = await 看全部(() => db.projectNodeLog.findMany({ where: { projectId: { in: ids }, kind: { in: ["transfer", "pool-claim"] } }, select: { projectId: true, kind: true, userId: true, toOwnerId: true } }));
    const 分配 = await 看全部(() => db.entLeadAssign.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, toUserId: true, byUserId: true } }));
    const 被换手 = new Set<string>();
    for (const 项 of 组) {
      const o = 项.ownerId;
      if (痕.some((l) => l.projectId === 项.id && l.toOwnerId === o && (l.kind === "pool-claim" ? true : l.userId !== o))) 被换手.add(项.id); // 公海领取 / 别人转给他
      else if (分配.some((a) => a.projectId === 项.id && a.toUserId === o && a.byUserId !== o && a.byUserId !== "system")) 被换手.add(项.id);
    }
    const 分: Record<string, string[]> = { 历史待补: [], 待认领: [], 无: [] };
    for (const r of 组) {
      if (!外贸.has(r.ownerId)) 出.非外贸++; // 含外贸线但不带销售角色的
      const 类 = r.importBatch !== 补建批次 && 外贸.has(r.ownerId) && !被换手.has(r.id) ? 定导入待办类(r, 系统创建人) : null;
      分[类 ?? "无"].push(r.id);
    }
    出.历史待补 += 分.历史待补.length;
    出.待认领 += 分.待认领.length;
    if (opts.dryRun) continue;
    // importedAt 取项目建档时间：逐行不同，按行写；一次性，最多几万条
    const 建于 = new Map(组.map((r) => [r.id, r.createdAt]));
    for (const [类, 号们] of Object.entries(分)) {
      for (const id of 号们) await 看全部(() => db.project.updateMany({ where: { id, importedAt: null }, data: { importedAt: 建于.get(id)!, ...(类 === "无" ? {} : { importTodo: 类 }) } }));
    }
  }
  return 出;
}

/** 回填做过了的记号（Setting）：只做一次，之后销售自建的项目不会被当成导入的补标 */
export const 回填记号key = "enterprise.import_history.backfilled";
/** 回填真正写了行时留一条操作日志（E-577：凡脚本动正式库，日志要能落到人）；条数 = 写完后从库里按 importTodo 数的总数（不是这一轮算的），0 行不写 */
async function 写回填日志(): Promise<boolean> {
  const 组 = await prisma.project.groupBy({ by: ["importTodo"], where: { importTodo: { not: null } }, _count: { _all: true } });
  const 数 = (类: string) => 组.find((g) => g.importTodo === 类)?._count._all ?? 0;
  const 历史待补 = 数("历史待补"), 待认领 = 数("待认领");
  if (历史待补 + 待认领 === 0) return false;
  const 执行人 = "Becky（服务方）";
  const 已有 = () => prisma.auditLog.count({ where: { entity: "Setting", entityId: 回填记号key, userName: 执行人 } });
  if (await 已有()) return false; // 上一轮日志写进去了、只是记号没写成：不重复插
  await recordAudit({
    user: { id: "system", name: 执行人 },
    action: "update",
    entity: "Setting",
    entityId: 回填记号key,
    summary: `导入标记回填：历史待补 ${历史待补}、待认领 ${待认领}（${执行人}执行，冯巍耀批准，E-577 第四条）`,
    detail: {
      执行人,
      批准人: "冯巍耀（客户方系统管理员）",
      依据指令: "E-577 第四条：577 个留给本人标历史沟通待补、276 个归待认领",
      改前: "无标记",
      改后: { 历史待补, 待认领 },
      备份: "上线部署前 c2 自动备份",
    },
  });
  // recordAudit 自己吞错（日志是旁路）；这里要求「真写进去」：读回确认，没有就抛出 → 不写记号，下次启动重试（客户 E-577 要求每次脚本动正式库都有日志）
  if (!(await 已有())) throw new Error("导入标记回填日志没写进去");
  return true;
}

/** 服务启动时排着跑（instrumentation.ts）；库里有记号就不再跑，同一进程只跑一次，出错下次启动再试。只企业版 */
const g = globalThis as unknown as { __entImportMarkFill?: Promise<number> };
export function 导入标记回填一次(): Promise<number> {
  g.__entImportMarkFill ??= (async () => {
    if (!企业版() || (await getSetting<string>(回填记号key))) return 0;
    const r = await 导入标记回填();
    // 先写日志再写记号：日志没真写进去（recordAudit 吞错，所以读回确认）→ 整段抛出、记号没写、下次启动重试。
    // 重试时回填已补完（r.待标 = 0），但库里有标记而日志缺，照样补写；已有日志就不重复插
    const 补写 = await 写回填日志();
    if (r.待标 > 0 || 补写) {
      // 一次性提醒：每位负责人一条汇总，靠通知去重键防重发（人数按「本人没记过有效沟通」口径）
      await 发历史待补通知().catch((e) => console.error("[导入标记] 历史待补通知没发出去，不影响回填", e));
    }
    await setSetting(回填记号key, new Date().toISOString());
    return r.待标;
  })()
    .catch((e) => {
      g.__entImportMarkFill = undefined;
      console.error("[导入标记] 回填出错，下次再试", e);
      return 0;
    });
  return g.__entImportMarkFill;
}
