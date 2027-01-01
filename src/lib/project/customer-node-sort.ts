import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 我能看的项目们 } from "./customer-list-projects";
import { 最近有动静的 } from "@/lib/project-core/customer-list-projects";
import { 进程位of } from "./sort-extra";
import type { 谁 } from "@/lib/enterprise/permissions";

/**
 * 客户列表「当前节点」表头排序（1214A-sort2）。当前节点 = 我能看的、不在公海的项目里「最近有动静」的那个（最近有动静的，和列上显示同一份），
 * 所以每个人排出来的次序不同（可见范围随人），库里写不出一句 SQL：先取筛选结果的客户 id（只取 id），
 * 分段取我能看的项目、按列上同一规则选出显示的那一个项目，按进程先后（sort-extra.ts 进程位of，和项目页同一张表）排，没有可见项目的客户排最后，同值按客户 id。
 */
export type 节点排序 = "node-asc" | "node-desc";

export async function 客户节点排序ids(me: 谁, where: Prisma.CustomerWhereInput, order: 节点排序): Promise<string[]> {
  const ids = (await prisma.customer.findMany({ where, select: { id: true } })).map((r) => r.id);
  const 项目们 = await 分段查(ids, (段) => 我能看的项目们(me, { customerId: { in: 段 } }));
  const 按客户 = new Map<string, typeof 项目们>();
  for (const p of 项目们) { const 组 = 按客户.get(p.customerId); if (组) 组.push(p); else 按客户.set(p.customerId, [p]); }
  const 位 = new Map<string, number>();
  for (const [cid, ps] of 按客户) { const d = 最近有动静的(ps); if (d) 位.set(cid, 进程位of(d, 企业版字典)); }
  const 向 = order === "node-asc" ? 1 : -1;
  return ids.slice().sort((a, b) => {
    const x = 位.get(a), y = 位.get(b);
    if (x === undefined || y === undefined) return x === y ? (a < b ? -向 : a > b ? 向 : 0) * 1 : x === undefined ? 1 : -1;
    return (x - y) * 向 || (a < b ? -向 : a > b ? 向 : 0);
  });
}

export async function 客户节点分页ids(me: 谁, where: Prisma.CustomerWhereInput, order: 节点排序, page: number, pageSize: number): Promise<string[]> {
  return (await 客户节点排序ids(me, where, order)).slice((page - 1) * pageSize, page * pageSize);
}
