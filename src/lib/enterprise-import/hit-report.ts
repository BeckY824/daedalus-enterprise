/**
 * 设置 → 导入撞上老客户（T-1554）：试跑时在报告里写清撞的是哪位、归谁；手动上传的 Excel 导完，给负责人发一条（和客户列表导入同一套，见 tell-owner）。
 * 提醒只挂在「人点确认导入」那条路上（正式导入一段）：定时和立即同步直接写库，不经过这里；拉全量的批次没有上传的表，试跑时不记「撞上」，也不发。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import type { 本地索引 } from "./clean";
import { 读导入查重索引 } from "./dedup";
import { 发给负责人们, 撞的哪几位, type 撞上 } from "./tell-owner";
import type { 待写, 问题 } from "./types";

/** 一行最多写几位 */
const 写几位 = 3;
/** 通知里备注最多用 300 字，存进报告的也只留这么长 */
const 备注字数 = 300;

const 文字 = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, 备注字数) : undefined);

/** 按客户合并：同一位被几行撞到，来源和备注用头一行的 */
function 记一位(客户们: Map<string, 撞上>, ids: readonly string[], 行: 撞上): void {
  for (const id of ids) {
    const 有 = 客户们.get(id);
    if (有) 有.行号.push(...行.行号);
    else 客户们.set(id, { ...行, 行号: [...行.行号] });
  }
}

/**
 * 给「和已有客户撞了」的问题补上撞的是哪位、归谁，附客户页链接；清洗留的临时字段在这里去掉。
 * 带回要提醒的（按客户合并）。系统 ID 对得上的是自家导出的表导回来，只写是哪位，不算进要提醒的
 */
export async function 写清撞的是谁(问题们: 问题[], 索引: 本地索引, 写: boolean): Promise<[string, 撞上][]> {
  const 客户们 = new Map<string, 撞上>();
  const 中的: { p: 问题; ids: string[] }[] = [];
  for (const p of 问题们) {
    const 撞 = p.撞;
    if (!撞) continue;
    delete p.撞;
    if (!写) continue;
    if (索引.本库客户?.has(p.外部ID)) {
      中的.push({ p, ids: [p.外部ID] });
      continue;
    }
    const 中 = 撞的哪几位(索引, 撞.名, 撞.号们);
    if (!中) continue;
    中的.push({ p, ids: 中.ids });
    记一位(客户们, 中.ids, { 依据: 中.依据, 来源: 文字(撞.来源), 备注: 文字(撞.备注), 行号: [p.行号 ?? 0] });
  }
  if (!中的.length) return [];
  const 档 = await 分段查([...new Set(中的.flatMap((x) => x.ids.slice(0, 写几位)))], (段) => 看全部(async () => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { ...显名列, pool: true, salesOwner: { select: { name: true } } } })));
  const 档of = new Map(档.map((c) => [c.id, c]));
  for (const { p, ids } of 中的) {
    const 列 = ids.slice(0, 写几位).flatMap((id) => 档of.get(id) ?? []);
    if (!列.length) continue;
    // 名字是一串号码的一律打码
    const 位 = 列.map((c) => ({ 名: 公海名打码(全称或显名(c), true), 客户Id: c.id, 归: c.pool ? "在客户公海" : `负责人${c.salesOwner.name}` }));
    p.说明 += `（${位.map((x) => `客户「${x.名}」，${x.归}`).join("；")}${ids.length > 写几位 ? `；一共 ${ids.length} 位` : ""}）`;
    p.链接 = 位.map(({ 名, 客户Id }) => ({ 名, 客户Id }));
  }
  return [...客户们];
}

/** 试跑之后、写之前才冒出来的同号客户：计划里有、最后没写进去、号码又和这批以外的客户一样 */
async function 补写时撞上的(客户们: Map<string, 撞上>, 批次Id: string, source: string, plan: string | null): Promise<void> {
  const 计划 = (JSON.parse(plan || "[]") as 待写[]).filter((w) => w.实体 === "customer");
  const 有对照 = new Set(
    (await 分段查(计划.map((w) => w.外部ID), (段) => prisma.entExternalRef.findMany({ where: { source, entity: "customer", externalId: { in: 段 } }, select: { externalId: true } }))).map((x) => x.externalId),
  );
  const 没写 = 计划.filter((w) => !有对照.has(w.外部ID));
  if (!没写.length) return;
  const 本批 = new Set((await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: "customer" }, select: { targetId: true } })).map((x) => x.targetId));
  const 查重 = await 读导入查重索引(本批);
  for (const w of 没写) {
    const 中 = 撞的哪几位({ ...查重, 客户名: new Map() }, "", [String(w.值.phone ?? ""), ...(w.另号 ?? [])]);
    if (中) 记一位(客户们, 中.ids, { 依据: 中.依据, 来源: 文字(w.值.source), 备注: 文字(w.值.remark), 行号: [0] });
  }
}

/** 写之前先问一句：这次写完要不要提醒。已经导完、撤回过的批次再点不算，分段导入只有写完的那一段才走到发 */
export async function 等着写的(批次Id: string): Promise<boolean> {
  return !!(await prisma.entImportBatch.count({ where: { id: 批次Id, kind: "full", status: { in: ["preview", "applying"] } } }));
}

/** 整批写完后发一回。要在删空批次之前调：整份都撞上时批次会被删。出什么错都不影响导入 */
export async function 提醒设置页撞上的(批次Id: string, 操作人: string): Promise<void> {
  try {
    const 批 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id }, select: { source: true, report: true, plan: true } });
    const 撞上们 = 批 && (JSON.parse(批.report || "{}") as { 撞上?: [string, 撞上][] }).撞上;
    if (!批 || !撞上们) return; // 没记「撞上」= 不是手动上传的表
    const 客户们 = new Map(撞上们);
    await 补写时撞上的(客户们, 批次Id, 批.source, 批.plan);
    await 发给负责人们(客户们, 操作人, true);
  } catch (e) {
    console.warn("[设置页导入提醒负责人] 没发成：", e instanceof Error ? e.message : e);
  }
}
