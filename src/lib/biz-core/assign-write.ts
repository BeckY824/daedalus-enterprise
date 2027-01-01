/**
 * 客户「分配方式」从项目推 —— 写入口共用的这一个函数（1213A-B4；Even E-1229 / E-1230 / E-1236 回信，最后以 E-1236 为准）。
 *
 * 各写入口（新建线索 / 市场转销售、新建客户、新建项目的几条路、导入、合并、项目改分配方式 / 换客户）在**原来的事务里**、项目那一格写好之后调 重算客户分配：
 * 读这几位客户和名下没删的项目（读并推导，两句一段、每段 500 位），按 (旧值, 新值) 分组各写一句 updateMany（每段 500 位），
 * 所以一次几百、几千位也只是几句，不逐位查库、不逐位写库。
 * 写的时候带上「现值还是读到的旧值、没有人工锁定标记」：两个人同时操作同一位客户，写进去的永远是按库里最后状态算的那个（事务排队执行，后到的看得到先到的项目），
 * 并发改的不会被盖掉。锁定三类（公海捞取、个人自持、人工锁定）和「项目全空」不动（规则见 assign-derive.ts）。
 *
 * 批量入口（导入）用 收集后重算：事务里各处只登记客户 id，一趟写完统一重算一次。
 * 撤销要还原：重算回的 推导变动 编码进 编码还原（和原来的 补分配 同一个字符串数组，老记录里单个 id 的照老办法还成空）。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段写 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 分配方式五值名, 是客户分配项 } from "@/lib/biz-core/dict";
import { 五种分配方式, 是五值 } from "@/lib/biz-core/assign-five";
import { 还补的客户分配 } from "@/lib/biz-core/customer-assign-way";
import { 看全部 } from "@/lib/team-scope";
import { 推导客户分配, 读并推导, 读锁定名表, 原名锁定名表, type 推导变动 } from "@/lib/biz-core/assign-derive";

type 库 = Pick<Prisma.TransactionClient, "customer" | "project" | "entDictItem">;
type 写库 = Pick<Prisma.TransactionClient, "customer" | "project" | "entDictItem">;

/** 本文件各入口共用的一处企业版判断（只有企业版有「分配方式」这一格；团队版 / 桌面端什么都不做） */
const 分配格可用 = () => 有规矩("线索分配");

const 空串 = (v: string | null) => v == null || v.trim() === "";

/** 现值条件：旧值是空 = 空或 null；有值 = 等于它 */
const 现值是 = (旧: string | null): Prisma.CustomerWhereInput =>
  空串(旧) ? { OR: [{ assignWay: null }, { assignWay: "" }] } : { assignWay: 旧 as string };
const 没人工锁: Prisma.CustomerWhereInput = { OR: [{ assignLock: null }, { assignLock: "" }] };

/**
 * 这几位客户按名下项目重算分配方式并写库（同一个事务里调）。回「要改的清单」（旧、新），不分配格可用回 []。
 * 项目那一格要先写好再调。客户 id 可以重复、可以几千个。
 */
export async function 重算客户分配(db: 库, 客户ids: readonly string[]): Promise<推导变动[]> {
  if (!分配格可用() || !客户ids.length) return [];
  // 放开范围：销售建项目时看不到同一客户名下同事的项目，按看得见的算会错
  return 看全部(() => 算并写(db, 客户ids));
}

async function 算并写(db: 库, 客户ids: readonly string[]): Promise<推导变动[]> {
  const { 变: 推出 } = await 读并推导(db, 客户ids);
  if (!推出.length) return [];
  // T-0710 落值闸：项目上带的不是五值（旧值 / 字典里自己加的）不往客户上推，留着不动、等人处理（不写库）
  // 默认叫法全是五值时不多读字典（批量路径的句数有用例卡着）；出现非默认叫法（改过名 / 旧值 / 第六项）才读一句字典核
  const 全: readonly string[] = 推出.some((c) => !是五值(c.新)) ? (await 分配方式五值名(db)).全部 : 五种分配方式;
  const 变 = 推出.filter((c) => 是五值(c.新, 全));
  if (!变.length) return [];
  const 组 = new Map<string, { 旧: string | null; 新: string; ids: string[] }>();
  for (const c of 变) {
    const k = `${c.旧 ?? ""}\u0001${c.新}`;
    const g = 组.get(k);
    if (g) g.ids.push(c.id); else 组.set(k, { 旧: c.旧, 新: c.新, ids: [c.id] });
  }
  for (const g of 组.values()) {
    await 分段写(g.ids, (段) => db.customer.updateMany({ where: { id: { in: 段 }, deletedAt: null, AND: [现值是(g.旧), 没人工锁] }, data: { assignWay: g.新 } }));
  }
  return 变;
}

/* ───────── 批量入口：先登记、一趟写完统一重算 ───────── */

const 收着 = new WeakMap<object, Set<string>>();

/**
 * 项目那一格写好了（新建 / 改分配方式 / 换客户）：登记这几位客户要重算。
 * 事务外面套了 收集后重算 就只登记、收尾统一算一次；没套就当场算。回当场算出来的清单（只登记时回 []）
 */
export async function 项目变了(db: 库, 客户ids: readonly string[]): Promise<推导变动[]> {
  if (!分配格可用()) return [];
  const 集 = 收着.get(db);
  if (集) { for (const id of 客户ids) 集.add(id); return []; }
  return 重算客户分配(db, 客户ids);
}

/** 做事期间 项目变了 只登记；做完（没抛错）统一重算一次。同一个事务对象嵌套调用时外层说了算 */
export async function 收集后重算<T>(db: 库, 做: () => Promise<T>): Promise<T> {
  if (收着.has(db)) return 做();
  const 集 = new Set<string>();
  收着.set(db, 集);
  let 结果: T;
  try {
    结果 = await 做();
  } finally {
    收着.delete(db);
  }
  await 重算客户分配(db, [...集]);
  return 结果;
}

/* ───────── 撤销还原 ───────── */

/** 一条变动编码成字符串（和 补分配 同一个 string[]，浏览器带回来也不用改形状） */
export const 编码还原 = (c: 推导变动): string => `${c.id}\u0001${c.旧 ?? ""}\u0001${c.新}`;

/**
 * 撤销：把 编码还原 记下的客户还回写之前的值——只在「现值还是我们写的那个新值、且没被人工锁定」时还（之后被人改过 / 锁定的不动）；旧值要是空或字典里有的一项才还
 * （浏览器带回来的，不信）。老记录里不带 \u0001 的单个 id = 从前「补了指定分配、还成空」，照老办法
 */
export async function 还原客户分配(db: 写库, 记: unknown, 只在: readonly string[]): Promise<void> {
  if (!分配格可用() || !Array.isArray(记)) return;
  const 允许 = new Set(只在);
  const 老: string[] = [];
  const 组 = new Map<string, { 旧: string | null; 新: string; ids: string[] }>();
  for (const x of 记) {
    if (typeof x !== "string") continue;
    const 段们 = x.split("\u0001");
    if (!允许.has(段们[0])) continue;
    if (段们.length !== 3) { 老.push(段们[0]); continue; }
    const 旧 = 段们[1] === "" ? null : 段们[1];
    const k = `${段们[1]}\u0001${段们[2]}`;
    const g = 组.get(k);
    if (g) g.ids.push(段们[0]); else 组.set(k, { 旧, 新: 段们[2], ids: [段们[0]] });
  }
  if (老.length) await 还补的客户分配(db, 老, 老);
  for (const g of 组.values()) {
    if (g.旧 !== null && !(await 是客户分配项(g.旧, db))) continue;
    await 分段写(g.ids, (段) => db.customer.updateMany({ where: { id: { in: 段 }, assignWay: g.新, AND: [没人工锁] }, data: { assignWay: g.旧 } }));
  }
}

/**
 * 合并（E-1230 四、E-1236 五）：两位并成 A 之后，A 的分配方式按合并后名下所有项目重算；项目全空算不出值 = 留空（不填占位、不取较早那位的值）。
 * 回要写进 A 的值：undefined = 不动（A 是锁定类，或本来就对）；null = 清空；字符串 = 新值。项目要先挪到 A 再调
 * 没说到、本件没自己定：B 是锁定类、A 不是时，B 的锁定不带过来（按 A 的项目推）——列给总控报 Even
 */
export async function 合并后客户分配(db: 库, A: { id: string; assignWay: string | null; assignLock?: string | null }): Promise<string | null | undefined> {
  if (!分配格可用()) return undefined;
  const 项目们 = await 看全部(() => db.project.findMany({ where: { customerId: A.id, deletedAt: null }, select: { id: true, customerId: true, assignMode: true, createdAt: true } }));
  if (!项目们.length) return undefined; // 合并后一个项目都没有：保持原值（E-1229 第 3 条）；有项目但分配方式全空才留空（E-1236 五）
  // 锁定名按字典现名 + 原名认；A 的现值是空 / 原名 / 已有标记时不用多读字典
  const 要查名 = !空串(A.assignWay) && 空串(A.assignLock ?? null);
  const r = 推导客户分配({ id: A.id, assignWay: A.assignWay, assignLock: A.assignLock }, 项目们, 要查名 ? await 读锁定名表(db) : 原名锁定名表);
  if (r.动作 === "改") return 是五值(r.新) || 是五值(r.新, (await 分配方式五值名(db)).全部) ? r.新 : undefined; // T-0710：项目上不是五值的不推给客户
  if (r.动作 === "项目全空") return 空串(A.assignWay) ? undefined : null;
  return undefined;
}
