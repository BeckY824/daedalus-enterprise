import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 客户排序, 按排好的ids取行, 金额排序ids, 转入排序ids } from "@/lib/enterprise/customer-list-query";
import { 客户节点排序ids } from "@/lib/project/customer-node-sort";
import { 我能看的项目们 } from "@/lib/project/customer-list-projects";
import { 分段查 } from "@/lib/sql-chunk";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 星的条件, type 星条件键 } from "@/lib/biz-core/customer-star-filter";
import { 这几位里点亮的 } from "@/lib/biz-core/favorites-read";

/** 改下一步时间的权限判定要有角色 */
type 谁 = { id: string; role: string };

/** 客户列表「点亮的排前」和每行下一步时间（T-0553）。列表页 page.tsx 和详情页上下位 adjacent.ts 共用 */

/** 已经全范围排好的 id：starTop 时点亮的提前，两段内部次序不动 */
export async function 星靠前(sp: 星条件键, ids: string[]): Promise<string[]> {
  if (sp.starTop !== "1" || !ids.length) return ids;
  const 亮 = new Set((await prisma.customer.findMany({ where: await 星的条件(), select: { id: true } })).map((x) => x.id));
  return [...ids.filter((id) => 亮.has(id)), ...ids.filter((id) => !亮.has(id))];
}

/**
 * 点亮的排前时的一页。金额 / 转入 / 当前节点本来就先排出全部 id，分一下段即可；
 * Prisma 能排的几种分两段取（先点亮的、再其余的），不把全表 id 读进内存。页码越界钳到末页
 */
export async function 星前分页(where: Prisma.CustomerWhereInput, sort: string | undefined, currency: string, me: 谁, 页: number, pageSize: number): Promise<{ ids: string[]; total: number; page: number }> {
  const 序 = 客户排序(sort);
  const 节点 = sort === "node-asc" || sort === "node-desc" ? sort : null;
  const 全 = 节点 ? await 客户节点排序ids(me, where, 节点) : "金额" in 序 ? await 金额排序ids(where, 序.金额, currency) : "转入" in 序 ? await 转入排序ids(where, 序.转入) : null;
  const total = 全 ? 全.length : await prisma.customer.count({ where });
  const page = Math.min(页, Math.max(1, Math.ceil(total / pageSize)));
  const skip = (page - 1) * pageSize;
  if (全) return { ids: (await 星靠前({ starTop: "1" }, 全)).slice(skip, skip + pageSize), total, page };
  const 亮 = await 星的条件();
  const orderBy = 序 as Prisma.CustomerOrderByWithRelationInput[];
  const 取 = async (w: Prisma.CustomerWhereInput, 从: number, 几: number) =>
    (await prisma.customer.findMany({ where: { AND: [where, w] }, orderBy, skip: 从, take: 几, select: { id: true } })).map((r) => r.id);
  const 亮数 = await prisma.customer.count({ where: { AND: [where, 亮] } });
  const 前 = skip < 亮数 ? await 取(亮, skip, pageSize) : [];
  const 后 = 前.length < pageSize ? await 取({ NOT: 亮 }, Math.max(0, skip - 亮数), pageSize - 前.length) : [];
  return { ids: [...前, ...后], total, page };
}

/** 列表页 starTop 时这一页的行 */
export async function 星前行(where: Prisma.CustomerWhereInput, sort: string | undefined, currency: string, me: 谁, page: number, pageSize: number) {
  const { ids } = await 星前分页(where, sort, currency, me, page, pageSize);
  return ids.length ? 按排好的ids取行(where, ids) : [];
}

/**
 * 只看星标、按项目看、地址上没选排序、也没开星标排前：缺下一步时间的排最前（T-1495）。
 * sp 要地址上原样的那份：看不到金额的人点了金额排序也算选了
 */
export const 缺时间要排前 = (按项目: boolean, sp: { star?: string; starTop?: string; sort?: string }) => 按项目 && sp.star === "1" && sp.starTop !== "1" && !sp.sort;

/**
 * 默认次序的全部 id，分两段、段内次序不动：我能看的进行中项目（口径同 带下一步）写了下一步、且都没填时间的客户在前。
 * 列表页和详情页上下位共用
 */
export async function 缺时间靠前ids(me: 谁, where: Prisma.CustomerWhereInput): Promise<string[]> {
  const ids = (await prisma.customer.findMany({ where, orderBy: 客户排序(undefined) as Prisma.CustomerOrderByWithRelationInput[], select: { id: true } })).map((r) => r.id);
  const 们 = await 分段查(ids, (段) => 我能看的项目们(me, { customerId: { in: 段 }, result: null, deletedAt: null }));
  const 详 = new Map(
    (await 分段查(们.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, nextStepAt: true, nextStepText: true } })))
      .map((p) => [p.id, p]),
  );
  const 写了 = new Set<string>(), 有时间 = new Set<string>();
  for (const p of 们) {
    const x = 详.get(p.id);
    if (x?.nextStepAt) 有时间.add(p.customerId);
    else if (x?.nextStepText?.trim()) 写了.add(p.customerId);
  }
  const 前 = (id: string) => 写了.has(id) && !有时间.has(id);
  return [...ids.filter(前), ...ids.filter((id) => !前(id))];
}

/** 列表页这种看法这一页的行 */
export async function 缺时间前行(where: Prisma.CustomerWhereInput, me: 谁, page: number, pageSize: number) {
  const ids = (await 缺时间靠前ids(me, where)).slice((page - 1) * pageSize, page * pageSize);
  return ids.length ? 按排好的ids取行(where, ids) : [];
}

/** projectId = 要改下一步时间的那个项目；at null = 有进行中项目但都没填时间；有话 = 写了下一步、只是没填时间 */
export type 下一步 = { projectId: string; at: string | null; 墙钟: string | null; 能改: boolean; 有话?: true };

/** 这一页每行本人点没点亮 */
export async function 带星<T extends { id: string }>(userId: string, rows: T[]): Promise<(T & { 星: boolean })[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  let 亮 = await 这几位里点亮的(userId, ids);
  if (!亮) {
    const w = await 星的条件(userId);
    亮 = new Set((await 分段查(ids, (段) => prisma.customer.findMany({ where: { AND: [{ id: { in: 段 } }, w] }, select: { id: true } }))).map((x) => x.id));
  }
  return rows.map((r) => ({ ...r, 星: 亮!.has(r.id) }));
}

/**
 * star=1 时给每行补「下一步时间」：我能看的、进行中（不在公海、没删、没结局）的项目里最早一条；
 * 都没填给 at null（先记在写了下一步的那个项目上，都没写就记最近有动静的）；没有进行中项目给 null（不标）。开 = false 原样返回，一句不查
 */
export async function 带下一步<T extends { id: string }>(开: boolean, me: 谁, rows: T[]): Promise<(T & { 下一步?: 下一步 | null })[]> {
  if (!开 || !rows.length) return rows;
  const 们 = await 分段查(rows.map((r) => r.id), (段) => 我能看的项目们(me, { customerId: { in: 段 }, result: null, deletedAt: null }));
  const 详 = new Map(
    (await 分段查(们.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, nextStepAt: true, nextStepText: true, ownerId: true, pooledAt: true } })))
      .map((p) => [p.id, p]),
  );
  const [跳过, org] = await Promise.all([视图中跳过(), 权限组织()]);
  const 出 = new Map<string, 下一步>();
  // 们 按最近改过的在前
  for (const p of 们) {
    const x = 详.get(p.id);
    const at = x?.nextStepAt?.toISOString() ?? null;
    const 现 = 出.get(p.customerId);
    const 有话 = !at && !!x?.nextStepText?.trim();
    if (!现 || (at && (!现.at || at < 现.at)) || (有话 && !现.at && !现.有话)) 出.set(p.customerId, { projectId: p.id, at, ...(有话 ? { 有话: true as const } : {}), 墙钟: 下一步墙钟(x?.nextStepAt), 能改: !跳过 && !!x && 能改项目下一步时间(me, { ownerId: x.ownerId, pooledAt: x.pooledAt, result: null }, org) });
  }
  return rows.map((r) => ({ ...r, 下一步: 出.get(r.id) ?? null }));
}
