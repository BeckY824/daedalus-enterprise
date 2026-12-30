/**
 * 同一次打开里「按 id 取这一行」只查一次（T-1759）。只在传入库是默认 prisma 时记：事务里（tx）照旧直查。
 * react cache 只在一次服务端渲染里记，动作、接口里是直通的。给出去的是复制件，调用方改了不影响下一个拿的人。
 * 键里带「看已删」「看待确认」；范围不是函数自己定死的，再带上当前范围那份对象（看全部、换人、带限定各是不同的对象）。
 */
import { cache } from "react";
import { defaultClient, prisma } from "@/lib/prisma";
import { 现在的限定 } from "@/lib/team-scope";
import { 在看待确认, 在看已删 } from "@/lib/enterprise/soft-delete-core";

const 格子 = cache((_范围: unknown, _已删: boolean, _待确认: boolean, _种: string, _id: string): { 值?: Promise<unknown> } => ({}));

async function 记着取<T>(范围: unknown, 种: string, id: string, 查: () => PromiseLike<T>): Promise<T> {
  const 格 = 格子(范围, 在看已删(), 在看待确认(), 种, id);
  const 值 = (格.值 ??= (async () => await 查())()) as Promise<T>;
  值.catch(() => {
    if (格.值 === 值) 格.值 = undefined; // 失败不记（同 request-memo.ts），下一次现查
  });
  return structuredClone(await 值);
}

/** 查法自己包了 看全部（范围定死）的那种 */
export async function 全部里的一行<T>(库: unknown, 种: string, id: string, 查: () => PromiseLike<T>): Promise<T> {
  return 库 === prisma ? 记着取("全部", 种, id, 查) : await 查();
}

/** 查法随外面的范围变的那种 */
export async function 范围里的一行<T>(库: unknown, 种: string, id: string, 查: () => PromiseLike<T>): Promise<T> {
  return 库 === prisma ? 记着取(await 现在的限定(defaultClient), 种, id, 查) : await 查();
}
