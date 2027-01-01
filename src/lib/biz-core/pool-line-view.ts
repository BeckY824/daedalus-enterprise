/**
 * 「公海按业务线」开着时，哪些公海客户对这个人只给客户名（P-公海-21，E-881 一）：
 * 别线的公海客户，且不是自己负责的、自己不是项目组员的。本线、判不出线、系统管理员、没设业务线的不在里面。
 * 开关关着一律返回空集（与没有这条规矩之前一样）。全局搜索、首页 AI 工具共用这一份。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 公海别线的, 公海操作限线 } from "@/lib/biz-core/pool-line-guard";
import { 客户属线条件, 客户别线条件, 客户说不清线, 项目属线条件, 项目说不清线 } from "@/lib/biz-core/line-viewer";
import { 权限组织 } from "@/lib/biz-core/org";
import { 公海按线开关key } from "@/lib/pool-by-line-switch";
import { 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 看全部, 组员的客户 } from "@/lib/team-scope";

/** 别线公海客户上的事项 / 沟通正文，行要留着（条数对得上）时正文位置写这句 */
export const 别线内容不显示 = "别业务线的公海客户，内容不显示";

/** @param 公海内 候选里已知在公海的 id（给了就不再查一遍是否在公海） */
export async function 别线公海客户们(me: 谁, 候选ids: readonly string[], 公海内?: ReadonlySet<string>, db: 库 = prisma): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 候选 = [...new Set(候选ids)];
  if (!候选.length || !(await 开着于(db))) return 出;
  const 池 = 公海内 ? 候选.filter((id) => 公海内.has(id)) : [...(await 在公海的客户们(候选))];
  if (!池.length) return 出;
  const 别 = (await 公海别线的(db, me, await 组织于(db), { 客户: 池 })).客户.map((c) => c.id);
  if (!别.length) return 出;
  const 照显 = new Set(
    (await 看全部(() => 分段查(别, (段) => db.customer.findMany({ where: { id: { in: 段 }, OR: [{ salesOwnerId: me.id }, 组员的客户(me.id)] }, select: { id: true } })))).map((c) => c.id),
  );
  for (const id of 别) if (!照显.has(id)) 出.add(id);
  return 出;
}

/** 只有用户 id 的入口（AI 工具）：读一下角色再判 */
export async function 别线公海只给名(userId: string, 候选ids: readonly string[], db: 库 = prisma): Promise<Set<string>> {
  if (!候选ids.length || !(await 开着于(db))) return new Set();
  const me = (await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })) ?? { id: userId };
  // db 是事务时，候选都是调用方查出来在公海的，不再用外面的连接查一遍
  return 别线公海客户们(me, 候选ids, db === prisma ? undefined : new Set(候选ids), db);
}

type 库 = Prisma.TransactionClient | typeof prisma;
/** 事务里（db 是 tx）开关、组织都用 tx 读：事务占着连接时另开一句会卡到超时 */
export const 组织于 = async (db: 库) => 权限组织(db === prisma ? undefined : db);
async function 开着于(db: 库): Promise<boolean> {
  if (db === prisma) return 公海按线开着();
  return (await db.setting.findUnique({ where: { key: 公海按线开关key }, select: { value: true } }))?.value === "true";
}

/** 单个客户：别线公海（详情页只读、取数出口一律不给内容）。判定同上，详情页、沟通 / 历史 / 附件 / 简报取数共用 */
export async function 别线公海只读(me: 谁, customerId: string): Promise<boolean> {
  return typeof customerId === "string" && customerId.length > 0 && (await 别线公海客户们(me, [customerId])).has(customerId);
}

/**
 * 「非别线公海客户」的 Prisma 条件（客户 where，客户子表走 `customer: { is: 条件 }`）：
 * 开关开着、这个人限在某条线时，排除别线公海客户；其余（不在公海、本线、判不出线、自己负责、自己是项目组员）照旧。
 * 判法与 pool-line-guard.ts 的 公海别线的 同源（客户属线条件 / 客户说不清线），写成「可见」的正面条件，避开 NOT 遇 NULL 的坑。
 * 开关关着、不限线的人（系统管理员、没设业务线）回 null = 不加条件。
 */
export async function 非别线公海客户条件(me: 谁 | string): Promise<Prisma.CustomerWhereInput | null> {
  const x = await 限哪条线(me);
  if (!x) return null;
  return {
    OR: [
      { pool: { is: null } },
      客户属线条件(x.线, x.外贸们) as Prisma.CustomerWhereInput,
      客户说不清线 as Prisma.CustomerWhereInput,
      { salesOwnerId: x.人.id },
      组员的客户(x.人.id) as Prisma.CustomerWhereInput,
    ],
  };
}

/** 上面那一份的另一半：别线公海客户（公海里每位客户两份里恰好中一份）。null = 不分线 */
export async function 别线公海客户条件(me: 谁 | string): Promise<Prisma.CustomerWhereInput | null> {
  const x = await 限哪条线(me);
  if (!x) return null;
  return {
    AND: [
      { pool: { isNot: null } },
      客户别线条件(x.线, x.外贸们) as Prisma.CustomerWhereInput,
      { salesOwnerId: { not: x.人.id } },
      { NOT: 组员的客户(x.人.id) as Prisma.CustomerWhereInput },
    ],
  };
}

/** 开关开着、这个人限在某条线时的人和线；否则 null */
async function 限哪条线(me: 谁 | string) {
  if (!(await 公海按线开着())) return null;
  const 人 = typeof me === "string" ? ((await prisma.user.findUnique({ where: { id: me }, select: { id: true, role: true } })) ?? { id: me }) : me;
  const org = await 权限组织();
  const 线 = 公海操作限线(人, org);
  if (!线 || !org) return null;
  const 外贸们 = [...org.成员].filter(([, m]) => m.line === "外贸").map(([id]) => id);
  return { 人, 线, 外贸们 };
}

/**
 * 「非别线公海项目」的 Prisma 条件（项目 where，项目已在公海）：公海页渠道名单和渠道页「另 M 条在公海」共用（list.ts 公海名单条件）。
 * 客户在公海的按客户判（同 非别线公海客户条件）；客户不在公海的按项目判：本线、说不清线、或本人是已同意的组员（同公海页项目行，unified-pool-db.ts 别线行ids）。
 * null = 不加条件（开关关着、不限线的人）
 */
export async function 非别线公海项目条件(me: 谁): Promise<Prisma.ProjectWhereInput | null> {
  const 非别 = await 非别线公海客户条件(me);
  const org = 非别 && (await 权限组织());
  const 线 = org && 公海操作限线(me, org);
  if (!非别 || !org || !线) return null;
  const 外贸们 = [...org.成员].filter(([, m]) => m.line === "外贸").map(([id]) => id);
  return {
    OR: [
      { customer: { is: { AND: [{ pool: { isNot: null } }, 非别] } } },
      {
        customer: { is: { pool: { is: null } } },
        OR: [项目属线条件(线, 外贸们) as Prisma.ProjectWhereInput, 项目说不清线 as Prisma.ProjectWhereInput, { members: { some: { userId: me.id, inviteStatus: "JOINED" } } }],
      },
    ],
  };
}

/**
 * 项目级判定（T-0759，P-公海-21 / E-881）：首页 AI 数项目、合计项目金额用的 where，不管项目在不在公海都能并。
 * 项目不在公海的一律放行（看不看得到由现有可见范围管，客户在别线公海也照给）；在公海的按 非别线公海项目条件。null = 不加（开关关着、不限线的人）
 */
export async function 非别线项目条件(userId: string): Promise<Prisma.ProjectWhereInput | null> {
  if (!(await 公海按线开着())) return null;
  const me = (await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })) ?? { id: userId };
  const 公海的 = await 非别线公海项目条件(me);
  return 公海的 && { OR: [项目不在公海, 公海的] };
}

/** 这批项目里只给项目名、客户名的：自己在公海、又是别线的（同 非别线项目条件，按 id 取反） */
export async function 别线公海项目只给名(userId: string, 项目ids: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(项目ids)];
  const 条件 = ids.length ? await 非别线项目条件(userId) : null;
  if (!条件) return new Set();
  const 照给 = new Set((await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, 条件] }, select: { id: true } })))).map((p) => p.id));
  return new Set(ids.filter((id) => !照给.has(id)));
}

/**
 * 沟通、计划挂的项目算不算别线：项目自己在别线公海，或项目的客户在别线公海（项目没进公海也算，T-0803）。
 * 两半就是 非别线公海客户条件 和 非别线项目条件，这里只并起来；null = 不加（开关关着、不限线的人）
 */
export async function 非别线沟通项目条件(me: 谁): Promise<Prisma.ProjectWhereInput | null> {
  const [非别客, 公海的] = [await 非别线公海客户条件(me), await 非别线公海项目条件(me)];
  return 非别客 && 公海的 && { AND: [{ customer: { is: 非别客 } }, { OR: [项目不在公海, 公海的] }] };
}

/** 这批项目里算别线的（按 非别线沟通项目条件 取反）。只传没删的项目：查不到的也算别线 */
export async function 别线沟通项目们(me: 谁, 项目ids: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(项目ids)];
  const 条件 = ids.length ? await 非别线沟通项目条件(me) : null;
  if (!条件) return new Set();
  const 照给 = new Set((await 看全部(() => 分段查(ids, (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, 条件] }, select: { id: true } })))).map((p) => p.id));
  return new Set(ids.filter((id) => !照给.has(id)));
}

/** 跨客户查沟通用的 where：挂在别线项目上的只留自己写的。null = 不加 */
export async function 非别线项目沟通条件(me: 谁): Promise<Prisma.FollowUpWhereInput | null> {
  const 条件 = await 非别线沟通项目条件(me);
  return 条件 && { OR: [{ ownerId: me.id }, { projectNode: { is: null } }, { projectNode: { is: { project: { is: 条件 } } } }] };
}

/** 计划 / 待办的收窄：同事在别线公海客户上的不给，自己名下的照给；null = 不加（计划页、AI 盯盘 team 共用） */
export async function 非别线事项条件(me: 谁 | string): Promise<{ OR: [{ ownerId: string }, { customer: { is: Prisma.CustomerWhereInput } }] } | null> {
  const 非别 = await 非别线公海客户条件(me);
  return 非别 ? { OR: [{ ownerId: typeof me === "string" ? me : me.id }, { customer: { is: 非别 } }] } : null;
}

/** 「看全部」的看板范围：别线公海项目的卡点不带出（只给项目名，T-1153），本人建的、本人认领的照给（同沟通、待办）；开关关着、不限线的人 = {} */
export async function 全部看板范围(userId: string): Promise<Prisma.EntBlockerWhereInput> {
  const 别 = await 非别线项目条件(userId);
  return 别 ? { OR: [{ creatorId: userId }, { claims: { some: { userId } } }, { project: { is: 别 } }] } : {};
}
