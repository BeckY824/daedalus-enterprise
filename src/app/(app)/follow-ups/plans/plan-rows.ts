"use server";

import { prisma } from "@/lib/prisma";
import { 计划页收窄 } from "./plan-scope";
import { 别线计划们 } from "@/lib/biz-core/pool-line-ai";
import { 别线内容不显示 } from "@/lib/biz-core/pool-line-view";
import { requireUser } from "@/lib/auth";
import { 取详情 } from "@/lib/biz-core/plans-page";
import { 带回访去处 } from "@/lib/biz-core/after-sale-plan-link";
import { 有规矩 } from "@/lib/house-rules";
import { 取项目行 } from "./project-rows";
import { 带项目字 } from "@/lib/enterprise/todo-project";
import { 名字打过码 } from "@/lib/biz-core/name-mask";

/**
 * 跟进计划页分批时，页面上要摆、手里却没有详情的那几条（2026-10-24）：
 * 「再看 50 条」刚翻完还没刷新、浏览器和服务器时区不同分组差了几条、刚新建的那条。
 * 和整页一样走同一个按团队范围收窄的 prisma，只取还没做完的。
 * 不叫 actions.ts：几个页面测试把 actions 整个换成桩，这里得照常跑。
 */
async function 补计划详情未打码(keys: string[]) {
  const me = await requireUser();
  if (!Array.isArray(keys) || keys.length > 500 || !keys.every((k) => typeof k === "string" && /^(plan|task|project):[\w-]+$/.test(k))) {
    return { plans: [], tasks: [] };
  }
  const r = await 取详情(prisma, keys, undefined, await 计划页收窄(me));
  // 回访计划的去处同整页（E-283 第 3 条）
  const 别线计划 = await 别线计划们(me, r.plans); // 同整页（T-0803）
  // 项目下一步点「再看」缺的行（T-1071）
  const 项目ids = 有规矩("跟进") ? keys.filter((k) => k.startsWith("project:")).map((k) => k.slice("project:".length)) : [];
  return { tasks: await 带项目字(me, r.tasks), plans: (await 带回访去处(me, await 带项目字(me, r.plans))).map((p) => (别线计划.has(p.id) ? { ...p, subject: 别线内容不显示 } : p)), ...(项目ids.length ? { 项目下一步: await 取项目行(me, 项目ids) } : {}) };
}

export async function 补计划详情(...a: Parameters<typeof 补计划详情未打码>): ReturnType<typeof 补计划详情未打码> {
  return 名字打过码(await 补计划详情未打码(...a));
}
