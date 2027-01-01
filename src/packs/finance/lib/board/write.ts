import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分片 } from "@/lib/sql-chunk";
import { 照限定, 财务板块写 } from "@/lib/team-scope";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 指定人岗位 } from "@/lib/enterprise/finance-people-core";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";

const prisma = 包库("财务");

export const 不能办话 = "你不在这份名单里，办不了这一步";
/** 公海里的单要先领取才能动钱：退款、取消、付款阶段、冲抵、多收用同一句 */
export const 公海话 = "公海里的项目不能改";
export const 看不到项目话 = "项目不在了，或者你看不到它";

/**
 * 财务、生产、发运写财务板块的新表都从这里走：先判身份，再按岗位放开（能写哪张表哪几列见 team-scope 核财务板块写段）。
 * 财务写挂项目的表要报 项目们（这里核看得到，段里只许写这几个项目的行）；生产、发运只更新已有发货单，不用报。
 * 负责人（销售）写自己的单不用包，走平时的写权限；回款、发票、合同、附件照旧走 凭证写 / 合同写。
 */
export async function 按身份写<T>(岗位: 指定人岗位, me: 谁, org: 组织 | null, fn: () => Promise<T>, 项目们: readonly string[] = []): Promise<T> {
  if (!能办(岗位, me, org)) throw new Error(不能办话);
  const 要核 = [...new Set(项目们)];
  let 看得到 = 0;
  for (const 段 of 分片(要核)) 看得到 += await 照限定(() => 读项目("财务").project.count({ where: { id: { in: 段 }, deletedAt: null } }));
  if (看得到 !== 要核.length) throw new Error(看不到项目话);
  return 财务板块写(岗位, 要核, fn);
}

/** 这个请求自己看不看得到这个项目（外面包了 看全部 也照限定数） */
export const 看不到 = async (projectId: string): Promise<boolean> => !(await 照限定(() => 读项目("财务").project.count({ where: { id: projectId, deletedAt: null } })));

/**
 * 已经交到财务手里的单（待办里列得出来的）：财务看不看得到项目都要办得完。调用方先用单号从库里认出项目，不许直接拿页面传来的项目号；
 * 写仍只限这一个项目（核财务板块写段）。段里要读这个项目的地方调用方自己包 看全部
 */
export async function 按单办<T>(me: 谁, org: 组织 | null, projectId: string, fn: () => Promise<T>): Promise<T> {
  return 按单办多(me, org, [projectId], fn);
}
/** 按单办 的多项目版（一批平台单）：同一套规矩，项目们 也得是调用方从库里认过的 */
export async function 按单办多<T>(me: 谁, org: 组织 | null, 项目们: readonly string[], fn: () => Promise<T>): Promise<T> {
  if (!能办("财务", me, org)) throw new Error(不能办话);
  return 财务板块写("财务", [...new Set(项目们)], fn);
}

const 可预期 = new Set([不能办话, 公海话, 看不到项目话]);
/** 上面几个抛出的拒绝话回给页面（server action 里抛出去，线上页面拿不到原话）；别的错照旧抛 */
export function 接拒(e: unknown): { ok: false; error: string } {
  if (e instanceof Error && 可预期.has(e.message)) return { ok: false, error: e.message };
  throw e;
}
