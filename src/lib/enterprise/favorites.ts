import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { prisma } from "@/lib/prisma";
import { getSetting, 设置原值们 } from "@/lib/settings";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/biz-core/permissions";
import { 回避豁免, 我回避的公海项目 } from "@/lib/biz-core/pool-owner";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 项目链接们 } from "@/lib/project/customer-detail-direct"; import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 星的来处, 这几位里点亮的, 老收藏键, 已搬键 } from "@/lib/biz-core/favorites-read";

/** 客户星标、项目收藏怎么存、怎么读（项目收藏在左栏；改动在 app/(app)/favorites.ts）。读的这一半不放在 "use server" 文件里：那里导出的每个函数都能被浏览器直接调，一个收 userId 的读函数放过去，就成了「传别人的 id 读别人的收藏」。 */
export const 项目收藏键 = (userId: string) => `favorites-project:${userId}`;

export type 收藏项 = { id: string; name: string };
/** 左栏收藏的项目一行：去 = 点了去哪（项目页会跳去的客户页地址，同 项目链接们；拿不准的是 /projects/<id>，项目页自己判） */
export type 项目收藏项 = 收藏项 & { 去: string };

/** 点星之前先把老收藏搬进来（不然点灭的那位表里还没有行，搬的时候又亮回来）。false = 没搬成，这一下别写 */
export async function 备好星标(userId: string): Promise<boolean> {
  return (await 星的来处(userId)) === null;
}

/** 亮着 = 调用处读客户那一句顺带读到的星标行：设置缓存里看得出没有老收藏要搬（老键应用里只读不写、「已搬」只增不删）就直接用它，不另查 */
export async function 收藏了吗(userId: string, customerId: string, 亮着?: boolean): Promise<boolean> {
  if (亮着 !== undefined) {
    const 记号 = await 设置原值们([老收藏键(userId), 已搬键(userId)]);
    if (!记号.has(老收藏键(userId)) || 记号.has(已搬键(userId))) return 亮着;
  }
  // 平常一句（同列表那一路）；老收藏还没搬的才走 星的来处。不过限定层：调用方传的是已经看得到的客户
  const 亮 = await 这几位里点亮的(userId, [customerId]);
  if (亮) return 亮.has(customerId);
  const 老 = await 星的来处(userId);
  if (老) return 老.includes(customerId);
  return !!(await 这几位里点亮的(userId, [customerId]))?.has(customerId);
}

/**
 * 这几个项目里，这个人现在点得开的（顺序照传进来的）。删了的、不归他看了的、进了公海而他是要回避的原负责人的都不算：
 * 这些点开是 404，左栏不能留。范围层在「按组织看客户」关着时不筛项目，所以和详情页一样再按业务角色过一遍。
 */
export async function 点得开的项目(me: 谁, ids: string[]): Promise<收藏项[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.project.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, customerId: true, customer: { select: { pool: { select: { customerId: true } } } }, ...权限项目选 },
  });
  const org = await 权限组织();
  const 回避 = new Set((await 回避豁免(me)) ? [] : await 我回避的公海项目(prisma, me.id));
  // 市场角色：已分给圈外的人的那条点开也是 404（详情页 市场进不了详情），左栏同样不留（11-04 P-看-06）
  const 市场挡 = 有规矩("首页和外壳") ? await 市场进不了详情的(me.id, rows.map((p) => p.id)) : new Set<string>();
  const 痕 = await 读离职交接批(org, me.id, rows); // T-0643：离职交接走的不留在左栏
  const 能开 = rows.filter((p) => !回避.has(p.id) && !市场挡.has(p.id) && (!有规矩("首页和外壳") || 能看项目(me, 带交接痕(带已加入(p), 痕), org)));
  const 打 = await 名字打码器(me.id); // T-1099
  const 按id = new Map(能开.map((p): [string, 收藏项] => [p.id, { id: p.id, name: 打.名(公海名打码(p.name, !!p.customer.pool), p.customerId) }]));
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
