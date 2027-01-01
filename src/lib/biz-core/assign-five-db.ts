/**
 * 把存下来的「分配方式」（撤回 / 恢复 / 撤销时照旧写回的那一份）写库前归一（T-0710）：空 → 清空；五值（原名、现名、曾用名）→ 原样，
 * 旧三值 → 对应五值；都不是 → ok: false，调用方别写、留现值并告诉人。归一规则在 assign-five.ts 归一分配方式，这里只负责把名字读齐
 */
import type { Prisma } from "@/generated/prisma";
import { 五种分配方式, 分配方式曾用类, 归一分配方式, 是五值, 曾用名归哪项 } from "@/lib/biz-core/assign-five";
import { 旧分配方式转五值 } from "@/lib/biz-core/dict-kinds";
import { 分配方式五值名 } from "@/lib/biz-core/dict";

export async function 归一分配落库(v: string | null | undefined, db: Pick<Prisma.TransactionClient, "entDictItem">): Promise<{ ok: true; 值: string | null } | { ok: false }> {
  const t = (v ?? "").trim();
  if (!t) return { ok: true, 值: null };
  if (是五值(t)) return { ok: true, 值: t }; // 默认叫法不读字典
  const 值 = 归一分配方式(t, 旧分配方式转五值, [...(await 分配方式五值名(db)).全部, ...五种分配方式]);
  return 值 ? { ok: true, 值 } : { ok: false };
}

/**
 * 认库里存着的值是不是这几项（序号）用的名字：现名 + 原名 + 曾用名（改名不回写旧数据）；名字现在被别的项用着的不算（同 assign-derive.ts 锁定名表认法）。
 * 认「暂不分配」「系统推的线」「分出方式」这些读处共用；写进库的仍用 dict.ts 分配方式叫法（只取现名）。一句查询，调用方已在企业版分支里
 */
export async function 分配方式认名(序号们: readonly number[], db: Pick<Prisma.TransactionClient, "entDictItem">): Promise<string[]> {
  const 行们 = await db.entDictItem.findMany({ where: { OR: [{ kind: "assign" }, { kind: 分配方式曾用类 }] }, select: { id: true, name: true } });
  const 出 = new Set<string>();
  for (const i of 序号们) {
    const id = `dict-assign-${i}`;
    const 被占 = (名: string) => 行们.some((r) => r.id !== id && 曾用名归哪项(r.id) === null && r.name === 名);
    const 现 = 行们.find((r) => r.id === id)?.name;
    if (现) 出.add(现);
    for (const 名 of [五种分配方式[i], ...行们.filter((r) => 曾用名归哪项(r.id) === i).map((r) => r.name)]) if (!被占(名)) 出.add(名);
  }
  return [...出];
}
