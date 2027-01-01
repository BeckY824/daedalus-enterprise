/**
 * 联系人表单存号码（T-0918）：挑出这次新出现的号，事务里写之前再查一遍重。
 * 原来只在事务外查，两个人同时存同一个号会都过；先写联系人那一行拿到写锁，再查就看得到先存的那位
 */
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 联系人查重, 联系人回收站撞, type 撞到的联系人 } from "./contact-dedupe";
import { 清过遮字 } from "@/lib/biz-core/contact-format";
import type { 验好的行 } from "./customer-v2-db";

export type 号行 = { kind: string; value: string; numberKey: string; 清过?: true; 留原样?: true };

/** 撞的是从带空格老号收拾出来的微信号（T-1042）：操作的人可能看不到完整号，不把号码带回去 */
export const 遮清过的 = (撞了: 撞到的联系人[], 行们: readonly 号行[]): 撞到的联系人[] =>
  撞了.map((x) => (行们.some((h) => h.清过 && h.kind === x.kind && h.value === x.value) ? { ...x, value: 清过遮字 } : x));

/** 回收站里撞了的同一口径：号遮掉（遮了就没有「从回收站捞回」键，表单认这几个字） */
export const 遮清过的回收站 = <T extends { 值: string }>(撞: T, 行们: readonly 号行[]): T =>
  行们.some((h) => h.清过 && h.value === 撞.值) ? { ...撞, 值: 清过遮字 } : 撞;

/**
 * 人没改过的老微信号，收拾干净后撞了在用的或回收站里的号：退回原来那样，不挡存别的格（总控 12-24 定），表单在那一格旁边提示。
 * 人这次改过的不在此列，照拦
 */
export async function 老号撞了留原样(行们: readonly 验好的行[], 除了: string | undefined, 客户: string | undefined): Promise<验好的行[]> {
  const 出: 验好的行[] = [];
  for (const { 原样, ...行 } of 行们) {
    const 撞 = !!原样 && ((await 联系人查重(defaultClient, [行], null, 除了, 客户)).length > 0 || !!(await 联系人回收站撞(prisma, [行])));
    出.push(撞 ? { kind: 行.kind, region: 行.region, ...原样, 留原样: true } : 行);
  }
  return 出;
}

/** 这位联系人原来就有的（子表 + 老三格）不算新的：老数据本来就撞着的也能改别的格 */
export function 新出现的号(
  行们: readonly 号行[],
  原: { phone: string | null; email: string | null; wechat: string | null; contactMethods?: { kind: string; numberKey: string | null }[] } | null | undefined,
  老键: (kind: string, v: string | null | undefined) => string,
): 号行[] {
  const 原有 = new Set((原?.contactMethods ?? []).map((x) => `${x.kind}|${x.numberKey}`));
  if (原) for (const kind of ["phone", "email", "wechat"] as const) {
    const 键 = 老键(kind, 原[kind]);
    if (键) 原有.add(`${kind}|${键}`);
  }
  return 行们.filter((x) => !x.留原样 && (x.清过 || !原有.has(`${x.kind}|${x.numberKey}`)));
}

/** 抛出来整笔回滚，调用方照查重撞了的样子回 */
export class 联系人事务里撞了 extends Error {
  constructor(readonly 撞了: 撞到的联系人[]) { super("联系人撞号"); }
}

/** 要在事务里写过联系人那一行之后调 */
export async function 事务里再查(tx: Prisma.TransactionClient, 新的: readonly 号行[], 读我: Parameters<typeof 联系人查重>[2], contactId: string, 客户: string) {
  if (!新的.length) return;
  const 撞了 = 遮清过的(await 联系人查重(tx, 新的, 读我, contactId, 客户), 新的);
  if (撞了.length) throw new 联系人事务里撞了(撞了);
}
