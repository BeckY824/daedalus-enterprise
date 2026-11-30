/** 导入线索的两类判定读库部分（口径见 import-history.ts）：列表逐行、各人数、通知都走 分类导入线索们 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "../team-scope";
import { 企业版 } from "../enterprise/switch";
import { notify } from "../enterprise/notify";
import { 是有效沟通 } from "../enterprise/reply-notice";
import { 读占位词 } from "../enterprise/tri-state-db";
import { 补建批次, 历史分析来源, 是仅记录用 } from "./system-created";
import { 分类导入线索, 历史待补通知, type 导入线索类 } from "./import-history";

type 库 = Pick<Prisma.TransactionClient, "project" | "entImportRow" | "followUp">;
export type 候选行 = { id: string; ownerId: string; creatorId: string; customerId: string; phase: string; node?: string | null; result: string | null; pooledAt: Date | null; deletedAt: Date | null; importBatch?: string | null; source?: string | null };

const 块 = 800;
const 分块 = <T,>(a: readonly T[]): T[][] => Array.from({ length: Math.ceil(a.length / 块) }, (_, i) => a.slice(i * 块, i * 块 + 块));

/** 候选：线索阶段、还在走、不在回收站；补建批次（待认领 补建那一类）、历史分析、仅记录用的不在内 */
function 是候选(r: 候选行): boolean {
  return r.phase === "线索" && !r.result && !r.pooledAt && !r.deletedAt && !!r.ownerId
    && r.importBatch !== 补建批次 && r.source !== 历史分析来源 && !是仅记录用({ source: r.source ?? null, phase: r.phase, node: r.node ?? null });
}

/** 这批项目里哪些属于「导入线索、负责人没记过有效沟通」，各是哪一类。传进来的行要带 候选行 那几格 */
export async function 分类导入线索们(rows: readonly 候选行[], db: 库 = prisma): Promise<Map<string, 导入线索类>> {
  const 结果 = new Map<string, 导入线索类>();
  if (!企业版()) return 结果;
  const 要 = rows.filter((r) => 是候选(r) && 分类导入线索(r));
  if (!要.length) return 结果;
  const 导入 = new Set<string>();
  for (const 组 of 分块(要.map((r) => r.id))) {
    const 行们 = await 看全部(() => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create", targetId: { in: 组 } }, select: { targetId: true } }));
    for (const x of 行们) 导入.add(x.targetId);
  }
  const 导入们 = 要.filter((r) => 导入.has(r.id));
  if (!导入们.length) return 结果;
  const 词 = await 读占位词();
  const 记过 = new Set<string>(); // `${客户}\n${负责人}`
  for (const 组 of 分块([...new Set(导入们.map((r) => r.customerId))])) {
    const 们 = await 看全部(() => db.followUp.findMany({
      where: { customerId: { in: 组 }, deletedAt: null, ownerId: { in: [...new Set(导入们.map((r) => r.ownerId))] } },
      select: { customerId: true, ownerId: true, type: true, title: true, content: true },
    }));
    for (const f of 们) if (是有效沟通(f, null, 词)) 记过.add(`${f.customerId}\n${f.ownerId}`);
  }
  for (const r of 导入们) {
    if (记过.has(`${r.customerId}\n${r.ownerId}`)) continue;
    const 类 = 分类导入线索(r);
    if (类) 结果.set(r.id, 类);
  }
  return 结果;
}

const 选 = { id: true, ownerId: true, creatorId: true, customerId: true, phase: true, node: true, result: true, pooledAt: true, deletedAt: true, importBatch: true, source: true } as const;

/** 全部导入线索里的两类（列表筛选、各人数、通知用）：先从导入留痕取项目号，再逐块读项目判 */
export async function 全部导入线索分类(ownerIds?: readonly string[], db: 库 = prisma): Promise<{ 行: 候选行; 类: 导入线索类 }[]> {
  if (!企业版()) return [];
  const 留痕 = await 看全部(() => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create" }, select: { targetId: true } }));
  const 出: { 行: 候选行; 类: 导入线索类 }[] = [];
  for (const 组 of 分块([...new Set(留痕.map((x) => x.targetId))])) {
    const rows = await 看全部(() => db.project.findMany({
      where: { id: { in: 组 }, phase: "线索", result: null, pooledAt: null, deletedAt: null, ...(ownerIds ? { ownerId: { in: [...ownerIds] } } : {}) }, select: 选,
    }));
    const 类们 = await 分类导入线索们(rows, db);
    for (const r of rows) { const 类 = 类们.get(r.id); if (类) 出.push({ 行: r, 类 }); }
  }
  return 出;
}

/** 每人「历史沟通待补」几个 */
export async function 各人历史待补数(ownerIds?: readonly string[], db: 库 = prisma): Promise<Record<string, number>> {
  const 数: Record<string, number> = {};
  for (const { 行, 类 } of await 全部导入线索分类(ownerIds, db)) if (类 === "历史待补") 数[行.ownerId] = (数[行.ownerId] ?? 0) + 1;
  return 数;
}

/** 某人（不给 = 全部）名下历史沟通待补的项目号，列表筛选「历史沟通待补」用 */
export async function 历史待补项目ids(ownerId?: string, db: 库 = prisma): Promise<string[]> {
  return (await 全部导入线索分类(ownerId ? [ownerId] : undefined, db)).filter((x) => x.类 === "历史待补").map((x) => x.行.id);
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
