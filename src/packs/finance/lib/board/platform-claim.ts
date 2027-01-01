/**
 * 财务在批次页办平台单（T-1282）：批次页把全部平台单列给财务，看不看得到项目都要办得完。
 * 页面传来的项目号不直接信，先在库里认过才放进 按单办多。服务端专用
 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部, 照限定 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 取新老单时刻 } from "@/packs/finance/lib/board/order-age-db";
import { 批次页列得出 } from "@/packs/finance/lib/board/order-age";
import { 按单办多, 不能办话, 公海话, 看不到项目话 } from "@/packs/finance/lib/board/write";

const prisma = 包库("财务");

/**
 * 本人看得到的项目照旧放行（能不能办由里面的规矩判）。看不到的要同时满足：平台单、没删、不在公海、
 * 批次页本来就列着（进过批次，或是还没进批次、批次页列得出 的单）
 */
async function 认单(项目们: readonly string[]) {
  const 要 = [...new Set(项目们)];
  const 看得到 = new Set((await 分段查(要, (s) => 照限定(() => 读项目("财务").project.findMany({ where: { id: { in: s }, deletedAt: null }, select: { id: true } })))).map((p) => p.id));
  const 余 = 要.filter((id) => !看得到.has(id));
  if (!余.length) return;
  const 单们 = await 分段查(余, (s) => 看全部(() => prisma.entProjectFinance.findMany({ where: { projectId: { in: s }, platformOrder: true, project: { deletedAt: null } }, select: { projectId: true, platformAt: true, project: { select: { pooledAt: true } } } })));
  if (单们.length !== 余.length) throw new Error(看不到项目话);
  if (单们.some((f) => f.project.pooledAt)) throw new Error(公海话);
  const 进过 = new Set((await 分段查(余, (s) => 看全部(() => prisma.entPlatformSettleItem.findMany({ where: { projectId: { in: s } }, select: { projectId: true } })))).map((x) => x.projectId));
  const 没进 = 余.filter((id) => !进过.has(id));
  if (!没进.length) return;
  const 时刻 = await 取新老单时刻(没进);
  if (单们.some((f) => 没进.includes(f.projectId) && !批次页列得出(时刻.get(f.projectId)!, f.platformAt))) throw new Error(看不到项目话);
}

/** 段里读项目不受本人可见范围限（看全部），写仍只限认过的这几个项目 */
export async function 办批次的单<T>(me: 谁, org: 组织 | null, 项目们: readonly string[], fn: () => Promise<T>): Promise<T> {
  if (!能办("财务", me, org)) throw new Error(不能办话);
  await 认单(项目们);
  return 按单办多(me, org, 项目们, () => 看全部(fn));
}
