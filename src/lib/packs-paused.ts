/**
 * 停付费的包（T-1813）：功能用不了、原来的数据照样看得到。这里定「哪些表不能写、拦住时说什么」，拦在 lib/prisma.ts。
 * 只管这个包「自己的」表（pack-tables.ts）；别处的表（客户、项目、沟通……）照常写。看板包没有自己的表，停用对它不起作用。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { 包名 } from "@/lib/pack-slots";
import { 包表 } from "@/lib/pack-tables";
import { 停着的 } from "@/lib/packs-off";

export const 停用表 = (包: 包名): readonly string[] => 包表[包].自己的;

export const 停用话 = (包: 包名): string => `『${包}』已停用，以前的数据还能看；续费后接着用`;

const 写操作 = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);

const 归属段 = new AsyncLocalStorage<true>();
const 段里放行 = new Set(["update", "updateMany"]);

/**
 * 底座的事（转负责人、进公海、离职移交）顺带改停用包的归属：段里只放行 update / updateMany，新建和删除照拦。
 * 只给「客户、项目转手」这类用，包自己的功能不许套。查询是调 then 才发出的，所以在段里等它跑完
 */
export const 搬归属 = <T>(fn: () => PromiseLike<T>): Promise<T> => 归属段.run(true, async () => await fn());

/** 这一下写的是停用包自己的表：回要报的话；读、别的表、没有包停用都回 undefined。model 是 Prisma 模型名（首字母大写） */
export function 停用挡(model: string, operation: string): string | undefined {
  const 停着 = 停着的();
  if (!停着.size || !写操作.has(operation)) return;
  if (归属段.getStore() && 段里放行.has(operation)) return;
  const 表 = model[0].toLowerCase() + model.slice(1);
  for (const 包 of 停着) if (停用表(包).includes(表)) return 停用话(包);
}
