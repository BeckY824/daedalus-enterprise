"use server";

import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 改客户挡 } from "@/lib/enterprise/follow-perm";
import { 公海里的 } from "@/lib/biz-core/wa-need-phone-text";
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 可选项 } from "@/lib/biz-core/dict";
import type { 一条方式 } from "@/lib/follow-habit";
import { 常用沟通方式of } from "@/lib/biz-core/follow-habit-db";
import { 读沟通判定须知, type 沟通判定须知 as 判定须知 } from "@/lib/enterprise/meaningless-follow";

/** 企业版沟通方式的启用项（10-31，字典 followMethod）：记沟通的几张表单打开时取；别的版本给 null，表单照旧用类型下拉 */
export async function 沟通方式选项(): Promise<string[] | null> {
  await requireUser();
  if (!有规矩("跟进")) return null;
  const 们 = await 可选项("followMethod");
  return 们.length ? 们 : null;
}

/** 企业版发起主体的启用项（11-01，字典 followInitiator）：记沟通的表单打开时取；别的版本给 null，表单不摆这一格 */
export async function 发起主体选项(): Promise<string[] | null> {
  await requireUser();
  if (!有规矩("跟进")) return null;
  const 们 = await 可选项("followInitiator");
  return 们.length ? 们 : null;
}

/**
 * 记一条沟通默认选哪种沟通方式（11-17 客户答复「建议记录个人使用习惯」，lib/follow-habit.ts）：
 * 这个人自己记的最近 20 条沟通（哪个客户、哪个项目都算；任务、提醒、回收站里的不算），用得最多的那种。
 * 企业版只认现在字典里还启用着的方式；一条都没有回 null，表单照原来的默认走。只读，不另存任何东西
 */
export async function 我常用的沟通方式(): Promise<一条方式 | null> {
  const me = await requireUser();
  return 常用沟通方式of(me.id);
}

/**
 * 无意义沟通的判定须知（F-052）：组织开关「无意义沟通不能保存」开没开、占位词表。记沟通的框打开时取一次（一页共用），
 * 内容框下面那一行提示和服务端 沟通无意义挡 用同一把尺。不是企业版回 null（不提示）
 */
export async function 沟通判定须知(): Promise<判定须知 | null> {
  await requireUser();
  if (!有规矩("跟进")) return null;
  return 读沟通判定须知();
}

/** 「去补手机号」去哪：只有这位客户的负责人（和系统管理员）给客户页地址，只负责项目的人、组员给 null（界面写「请负责人补」）；客户在公海给「公海」。不带出号码、客户名 */
export async function 去补手机号(a: { customerId?: string | null; projectId?: string | null }): Promise<string | null> {
  const me = await requireUser();
  if (!有规矩("跟进")) return null;
  const 要 = (v: unknown) => (typeof v === "string" && v ? v : null);
  const 项 = 要(a?.projectId);
  const 客 = (项 ? (await 看全部(() => prisma.project.findUnique({ where: { id: 项 }, select: { customerId: true } })))?.customerId : null) ?? 要(a?.customerId);
  // 看不到这位客户的人一律 null，不说在不在公海
  const c = 客 ? await prisma.customer.findUnique({ where: { id: 客 }, select: { id: true, pool: { select: { customerId: true } } } }) : null;
  if (!c) return null;
  if (c.pool) return 公海里的;
  return (await 改客户挡(me, c.id)) ? null : `/customers/${encodeURIComponent(c.id)}?补手机号=1`;
}
