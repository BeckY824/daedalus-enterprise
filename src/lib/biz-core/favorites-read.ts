/** 客户星标怎么读（从 enterprise/favorites 拆出，T-1798）：星现在在哪、这几位里点亮的哪几位、老收藏搬进星标表。 */
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 系统写 } from "@/lib/team-scope";
import { 正在切换视图 } from "@/lib/biz-core/view-as";

export const 老收藏键 = (userId: string) => `favorites:${userId}`;

export const 已搬键 = (userId: string) => `favorites-moved:${userId}`;

/**
 * 这个人的星现在在哪。null = 在星标表里（没有老收藏、搬过了、或这一下刚搬完）；
 * 数组 = 还没搬：切换视图看别人（只读，不替他写库），或这一下没搬成（库忙等，下次再搬），直接按老键里的编号显示。
 * 老收藏不在迁移里搬（迁移只建表）：本人第一次读或点星时搬。老键不删
 */
export async function 星的来处(userId: string): Promise<string[] | null> {
  // 不走 getSetting 的缓存：另一个窗口刚搬完要立刻认得
  const 行 = await prisma.setting.findMany({ where: { key: { in: [老收藏键(userId), 已搬键(userId)] } } });
  if (行.some((r) => r.key === 已搬键(userId))) return null;
  const 老 = 行.find((r) => r.key === 老收藏键(userId));
  if (!老) return null;
  // 收藏是本人的偏好，只读角色也照搬（同点星，见 actions/favorite-actions.ts 存）
  if (await 试搬(userId)) return null;
  try {
    const ids: unknown = JSON.parse(老.value);
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * 这几位客户里这个人点亮了哪几位（列表每行的星）：搬没搬和点亮的编号一句取回。null = 老收藏还没搬，走 星的来处 那条路。
 * 不过限定层：传进来的是页面上已经看得到的行
 */
export async function 这几位里点亮的(userId: string, customerIds: string[]): Promise<Set<string> | null> {
  const 行 = await prisma.$queryRawUnsafe<{ 记号: string | null; id: string | null }[]>(
    `SELECT "key" AS "记号", NULL AS "id" FROM "Setting" WHERE "key" IN (?, ?)
     UNION ALL SELECT NULL, "customerId" FROM "CustomerStar" WHERE "userId" = ? AND "openMark" = 1 AND "customerId" IN (SELECT value FROM json_each(?))`,
    老收藏键(userId), 已搬键(userId), userId, JSON.stringify(customerIds),
  );
  const 记号 = new Set(行.map((r) => r.记号));
  if (记号.has(老收藏键(userId)) && !记号.has(已搬键(userId))) return null;
  return new Set(行.flatMap((r) => (r.id ? [r.id] : [])));
}

/** 切换视图里不搬（看别人时不写库）；一次请求只试搬一回：锁库时每回要等满超时，试几回页面就慢几倍 */
const 试搬 = cache(async (userId: string) => ((await 正在切换视图()) ? false : 系统写(() => 搬老收藏(userId))));

/**
 * 同一事务里先占「已搬」标记、再插星：两个窗口同时进来，后到的那个撞主键整个回滚（不重）；插失败标记一起回滚（不丢）。
 * 没有时刻的留空不编；这人对这位客户已经有过任何一行（含点灭的）就不插。
 * 回 false = 没搬成（库忙等）：只记日志不往外抛，客户页照常打开
 */
async function 搬老收藏(userId: string): Promise<boolean> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.setting.create({ data: { key: 已搬键(userId), value: "true" } });
      await tx.$executeRaw`INSERT OR IGNORE INTO "CustomerStar" ("userId", "customerId", "oldRank")
        SELECT ${userId}, j.value, j.key FROM "Setting" s, json_each(CASE WHEN json_valid(s."value") THEN s."value" ELSE '[]' END) j
        WHERE s."key" = ${老收藏键(userId)} AND j.type = 'text'
          AND EXISTS (SELECT 1 FROM "Customer" c WHERE c."id" = j.value)
          AND NOT EXISTS (SELECT 1 FROM "CustomerStar" x WHERE x."userId" = ${userId} AND x."customerId" = j.value)`;
    });
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== "P2002") {
      console.error("[客户星标] 老收藏没搬成，下次再搬", e instanceof Error ? e.message : e);
      return false;
    }
  }
  return true;
}
