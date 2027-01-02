import type { Prisma } from "@/generated/prisma";
import { requireUser } from "@/lib/auth";
import { 星的来处 } from "@/lib/biz-core/favorites-read";
import { 客户id集合 } from "@/lib/biz-core/search-keyword";

/**
 * 客户列表按星标取数的两个条件键（T-0553）：star=1 只看本人点亮的；starTop=1 点亮的排前、各自保持原来的排序。
 * 切换视图时 requireUser 是被看的人，看到的就是他的星
 */
export type 星条件键 = { star?: string; starTop?: string };

/** 这个人点亮的客户，Prisma 写法。老收藏还没搬又在切换视图时按老键里的编号（见 星的来处） */
export async function 星的条件(userId?: string): Promise<Prisma.CustomerWhereInput> {
  const me = userId ?? (await requireUser()).id;
  const 老 = await 星的来处(me);
  return 老 ? 客户id集合(老) : { stars: { some: { userId: me, openMark: 1 } } };
}

/** 客户筛选条件 用：没选 star 不读任何东西 */
export async function 星筛选(sp: 星条件键, userId?: string): Promise<Prisma.CustomerWhereInput[]> {
  return sp.star === "1" ? [await 星的条件(userId)] : [];
}

/** 关键词快路径（query.ts 关键词分页）的裸 SQL 片段。两个键都没选时全是空串，SQL 逐字不变、不多查 */
export async function 星SQL(sp: 星条件键) {
  const 出 = { 段: [] as string[], 值: [] as unknown[], 列: "", 列值: [] as unknown[], 带: "", 序: "", 出序: "" };
  if (sp.star !== "1" && sp.starTop !== "1") return 出;
  const me = (await requireUser()).id;
  const 老 = await 星的来处(me);
  const sql = 老
    ? "c.id IN (SELECT value FROM json_each(?))"
    : 'c.id IN (SELECT "customerId" FROM "CustomerStar" WHERE "userId" = ? AND "openMark" = 1)';
  const 值 = 老 ? JSON.stringify(老) : me;
  if (sp.star === "1") { 出.段.push(sql); 出.值.push(值); }
  if (sp.starTop === "1") Object.assign(出, { 列: `, (${sql}) AS s`, 列值: [值], 带: ", s", 序: "s DESC, ", 出序: "p.s DESC, " });
  return 出;
}

/** 页面回显给前端的 filters：只在选了时给，翻页、排序、导出、跨页全选都带着这份 */
export function 星回显(sp: 星条件键): 星条件键 {
  return { ...(sp.star === "1" ? { star: "1" } : {}), ...(sp.starTop === "1" ? { starTop: "1" } : {}) };
}
