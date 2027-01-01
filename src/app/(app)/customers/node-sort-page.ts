import type { Prisma } from "@/generated/prisma";
import { 客户节点分页ids, type 节点排序 } from "@/lib/project/customer-node-sort";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 按排好的ids取行 } from "@/lib/enterprise/customer-list-query";

/** 客户列表按「当前节点」排：全范围排好再取页（同 客户转入分页；排序在 lib/project/customer-node-sort.ts） */
export async function 客户节点分页(me: 谁, where: Prisma.CustomerWhereInput, order: 节点排序, page: number, pageSize: number) {
  const ids = await 客户节点分页ids(me, where, order, page, pageSize);
  return ids.length ? 按排好的ids取行(where, ids) : [];
}
