import { 读离职交接批, 带交接痕 } from "@/lib/enterprise/offboard-trace";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { 系统写 } from "@/lib/team-scope";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { getSetting } from "@/lib/settings";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import { 回避豁免, 我回避的公海项目 } from "@/lib/project/pool-owner";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 按主键取没删的 } from "@/lib/enterprise/soft-delete-core";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 分段查 } from "@/lib/sql-chunk";

/** 收藏的客户、项目怎么存、怎么读（左栏那两栏，改动在 app/(app)/favorites.ts）。读的这一半不放在 "use server" 文件里：那里导出的每个函数都能被浏览器直接调，一个收 userId 的读函数放过去，就成了「传别人的 id 读别人的收藏」。 */
/** 左栏摆最近点亮的几位（星本身不限数量） */
const 左栏位数 = 8;
export const 项目收藏键 = (userId: string) => `favorites-project:${userId}`;

export type 收藏项 = { id: string; name: string };
/** 左栏收藏的项目一行：去 = 点了去哪（项目页会跳去的客户页地址，同 项目链接们；拿不准的是 /projects/<id>，项目页自己判） */
export type 项目收藏项 = 收藏项 & { 去: string };

const 老收藏键 = (userId: string) => `favorites:${userId}`;
const 已搬键 = (userId: string) => `favorites-moved:${userId}`;

/**
 * 这个人的星现在在哪。null = 在星标表里（没有老收藏、搬过了、或这一下刚搬完）；
 * 数组 = 还没搬、又在切换视图看别人（只读，不替他写库），直接按老键里的编号显示。
 * 老收藏不在迁移里搬（迁移只建表）：本人第一次读或点星时搬。老键不删
 */
async function 星的来处(userId: string): Promise<string[] | null> {
  // 不走 getSetting 的缓存：另一个窗口刚搬完要立刻认得
  const 行 = await prisma.setting.findMany({ where: { key: { in: [老收藏键(userId), 已搬键(userId)] } } });
  if (行.some((r) => r.key === 已搬键(userId))) return null;
  const 老 = 行.find((r) => r.key === 老收藏键(userId));
  if (!老) return null;
  if (await 正在切换视图()) {
    try {
      const ids: unknown = JSON.parse(老.value);
      return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }
  // 收藏是本人的偏好，只读角色也照搬（同点星，见 app/(app)/favorites.ts 存）
  await 系统写(() => 搬老收藏(userId));
  return null;
}

/**
 * 同一事务里先占「已搬」标记、再插星：两个窗口同时进来，后到的那个撞主键整个回滚（不重）；插失败标记一起回滚（不丢）。
 * 没有时刻的留空不编；这人对这位客户已经有过任何一行（含点灭的）就不插
 */
async function 搬老收藏(userId: string): Promise<void> {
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
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return;
    throw e;
  }
}

/** 点星之前先把老收藏搬进来（不然点灭的那位表里还没有行，搬的时候又亮回来） */
export async function 备好星标(userId: string): Promise<void> {
  await 星的来处(userId);
}

export async function 读收藏(userId: string): Promise<收藏项[]> {
  // 新点的在上；老收藏没有时刻（倒序时 NULL 排最后），按原来的次序
  const ids = (await 星的来处(userId)) ?? (await prisma.customerStar.findMany({ where: { userId, openMark: 1 }, orderBy: [{ onAt: "desc" }, { oldRank: "asc" }, { id: "desc" }], select: { customerId: true } })).map((x) => x.customerId);
  if (!ids.length) return [];
  // 名字现查：改名跟着变、删了的看不到（恢复了又回来）。按主键取（第四轮 11-14），见 按主键取没删的
  const rows = await 分段查(ids, (段) => 按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, deletedAt: true, pool: { select: { customerId: true } } } })));
  // 全称选填（11-19）：左栏收藏没全称的叫显名（简称 → 客户编号）。公海里号码型名字打码。
  const 按id = new Map(rows.map((r): [string, 收藏项] => [r.id, { id: r.id, name: 公海名打码(客户显名(r), !!r.pool) }]));
  return ids.map((id) => 按id.get(id)).filter((x): x is 收藏项 => Boolean(x)).slice(0, 左栏位数);
}

export async function 收藏了吗(userId: string, customerId: string): Promise<boolean> {
  const 老 = await 星的来处(userId);
  if (老) return 老.includes(customerId);
  return !!(await prisma.customerStar.findFirst({ where: { userId, customerId, openMark: 1 }, select: { id: true } }));
}

/**
 * 这几个项目里，这个人现在点得开的（顺序照传进来的）。删了的、不归他看了的、进了公海而他是要回避的原负责人的都不算：
 * 这些点开是 404，左栏不能留。范围层在「按组织看客户」关着时不筛项目，所以和详情页一样再按业务角色过一遍。
 */
export async function 点得开的项目(me: 谁, ids: string[]): Promise<收藏项[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.project.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, customer: { select: { pool: { select: { customerId: true } } } }, ...权限项目选 },
  });
  const org = await 权限组织();
  const 回避 = new Set((await 回避豁免(me)) ? [] : await 我回避的公海项目(prisma, me.id));
  // 市场角色：已分给圈外的人的那条点开也是 404（详情页 市场进不了详情），左栏同样不留（11-04 P-看-06）
  const 市场挡 = 企业版() ? await 市场进不了详情的(me.id, rows.map((p) => p.id)) : new Set<string>();
  const 痕 = await 读离职交接批(org, me.id, rows); // T-0643：离职交接走的不留在左栏
  const 能开 = rows.filter((p) => !回避.has(p.id) && !市场挡.has(p.id) && (!企业版() || 能看项目(me, 带交接痕(带已加入(p), 痕), org)));
  const 按id = new Map(能开.map((p): [string, 收藏项] => [p.id, { id: p.id, name: 公海名打码(p.name, !!p.customer.pool) }]));
  return ids.map((id) => 按id.get(id)).filter((x): x is 收藏项 => Boolean(x));
}

/**
 * 左栏「收藏的项目」：点得开的那几个，带上点了去哪（跳转优化 PR-A 3703 实操补）。
 * 原来左栏链 /projects/<id>，点了先进项目页、再 replace 去客户页，中间正文空 ~150ms；现在直接给最终地址
 */
export async function 读项目收藏(me: 谁): Promise<项目收藏项[]> {
  const ids = (await getSetting<string[]>(项目收藏键(me.id))) ?? [];
  if (!Array.isArray(ids)) return [];
  const 们 = await 点得开的项目(me, ids.filter((x) => typeof x === "string"));
  if (!们.length) return [];
  const 链 = await 项目链接们(me, 们.map((p) => p.id));
  return 们.map((p) => ({ ...p, 去: 链.get(p.id) ?? `/projects/${encodeURIComponent(p.id)}` }));
}

export async function 项目收藏了吗(userId: string, projectId: string): Promise<boolean> {
  const ids = (await getSetting<string[]>(项目收藏键(userId))) ?? [];
  return Array.isArray(ids) && ids.includes(projectId);
}
