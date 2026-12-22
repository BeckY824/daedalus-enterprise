/**
 * 把存下来的「分配方式」（撤回 / 恢复 / 撤销时照旧写回的那一份）写库前归一（T-0710）：空 → 清空；五值（原名、现名、曾用名）→ 原样，
 * 旧三值 → 对应五值；都不是 → ok: false，调用方别写、留现值并告诉人。归一规则在 assign-five.ts 归一分配方式，这里只负责把名字读齐
 */
import type { Prisma } from "@/generated/prisma";
import { 五种分配方式, 归一分配方式, 是五值 } from "./assign-five";
import { 旧分配方式转五值 } from "./dict-kinds";
import { 分配方式五值名 } from "./dict";

export async function 归一分配落库(v: string | null | undefined, db: Pick<Prisma.TransactionClient, "entDictItem">): Promise<{ ok: true; 值: string | null } | { ok: false }> {
  const t = (v ?? "").trim();
  if (!t) return { ok: true, 值: null };
  if (是五值(t)) return { ok: true, 值: t }; // 默认叫法不读字典
  const 值 = 归一分配方式(t, 旧分配方式转五值, [...(await 分配方式五值名(db)).全部, ...五种分配方式]);
  return 值 ? { ok: true, 值 } : { ok: false };
}
