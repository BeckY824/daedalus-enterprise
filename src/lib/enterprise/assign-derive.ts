/**
 * 客户「分配方式」从项目推（1213A-B3；Even E-1229 / E-1230 / E-1236 回信，最后以 E-1236 为准）。
 *
 * 规则（Even 定的「算法 2」）：一位客户（没删）名下没删的项目里，**只看「分配方式」有值的**，取最早建的（createdAt 最小，并列 id 小）那个的值，
 * 客户这格就等于它；项目全空 / 没有项目 = 保持原值不动。
 * 不动的三类（锁定）：现值是「公海捞取」、现值是「个人自持」、被人工锁定（Customer.assignLock 有值，页面上手动改过分配方式时写，见 assign-lock.ts）。
 *
 * 本文件只放规则：纯函数（推导客户分配 / 推导们）+ 一个事务里可调的取数封装（读并推导）。
 * 存量脚本（scripts/ent-assign-from-project-backfill.ts 之类）和产品里的写入口（B4：新建线索 / 新建项目 / 导入 / 合并 / 转交进公海）都调这一个函数，不各写各的。
 * 不依赖 Next / 会话，脚本打成 cjs 时能一起打进去。
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";

export const 人工锁定 = "人工锁定";
/** 现值是这两个 = 锁定类（Even E-1236 四：公海捞取 149 + 个人自持 4,940 + 人工改过 29 = 5,097 位），重算不动 */
export const 锁定的现值: readonly string[] = ["公海捞取", "个人自持"];

export type 推导客户 = { id: string; assignWay: string | null; assignLock?: string | null };
export type 推导项目 = { id: string; customerId: string; assignMode: string | null; createdAt: Date | number | string };

export type 推导判定 =
  | { 动作: "改"; 新: string; 旧: string | null }
  | { 动作: "已是"; 值: string }
  | { 动作: "锁定"; 原因: "人工锁定" | "公海捞取" | "个人自持" }
  | { 动作: "项目全空" };

const 空 = (v: unknown) => v == null || String(v).trim() === "";
const 毫秒 = (v: Date | number | string) => (v instanceof Date ? v.getTime() : typeof v === "number" ? v : Date.parse(v));

/** 这位客户名下「分配方式有值」的项目里最早建的那个；没有返回 null */
export function 最早有值的项目(项目们: readonly 推导项目[]): { id: string; 值: string } | null {
  let 最: { id: string; t: number; 值: string } | null = null;
  for (const p of 项目们) {
    if (空(p.assignMode)) continue;
    const t = 毫秒(p.createdAt);
    if (!最 || t < 最.t || (t === 最.t && p.id < 最.id)) 最 = { id: p.id, t, 值: String(p.assignMode).trim() };
  }
  return 最 ? { id: 最.id, 值: 最.值 } : null;
}

/** 一位客户：锁定先于一切（锁定的不看项目）；再看项目；算出来和现值一样 = 已是 */
export function 推导客户分配(客户: 推导客户, 项目们: readonly 推导项目[]): 推导判定 {
  // 标记有值 = 锁定。取值（列 Customer.assignLock，E-1236 四 备案）：人工锁定 = 页面上手动改过；公海捞取 / 个人自持 = 存量脚本按「锁定类」补的标记（现值是这两类的本来就锁，标记让它改值后仍锁）
  if (!空(客户.assignLock)) { const 锁 = String(客户.assignLock).trim(); return { 动作: "锁定", 原因: 锁 === "公海捞取" || 锁 === "个人自持" ? 锁 : "人工锁定" }; }
  const 现 = 空(客户.assignWay) ? "" : String(客户.assignWay).trim();
  if (现 === "公海捞取" || 现 === "个人自持") return { 动作: "锁定", 原因: 现 };
  const 早 = 最早有值的项目(项目们);
  if (!早) return { 动作: "项目全空" };
  if (早.值 === 现) return { 动作: "已是", 值: 现 };
  return { 动作: "改", 新: 早.值, 旧: 现 === "" ? null : 客户.assignWay };
}

export type 推导变动 = { id: string; 旧: string | null; 新: string };
export type 推导结果 = {
  变: 推导变动[];
  统计: { 客户数: number; 要改: number; 已是: number; 人工锁定: number; 公海捞取: number; 个人自持: number; 项目全空: number };
};

/** 一批客户 + 他们名下没删的项目 → 要改的清单（按客户 id 排序，脚本的名单文件和产品里的写入顺序一致）和计数 */
export function 推导们(客户们: readonly 推导客户[], 项目们: readonly 推导项目[]): 推导结果 {
  const 按客户 = new Map<string, 推导项目[]>();
  for (const p of 项目们) {
    const 行 = 按客户.get(p.customerId);
    if (行) 行.push(p); else 按客户.set(p.customerId, [p]);
  }
  const 变: 推导变动[] = [];
  const 统计 = { 客户数: 客户们.length, 要改: 0, 已是: 0, 人工锁定: 0, 公海捞取: 0, 个人自持: 0, 项目全空: 0 };
  for (const c of 客户们) {
    const r = 推导客户分配(c, 按客户.get(c.id) ?? []);
    if (r.动作 === "改") { 变.push({ id: c.id, 旧: r.旧, 新: r.新 }); 统计.要改++; }
    else if (r.动作 === "已是") 统计.已是++;
    else if (r.动作 === "项目全空") 统计.项目全空++;
    else 统计[r.原因]++;
  }
  变.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { 变, 统计 };
}

type 取数库 = Pick<Prisma.TransactionClient, "customer" | "project">;

/**
 * 事务里可调的取数封装：给一批客户 id，读（没删的）客户和他们名下没删的项目，算出要改的。**只读不写**，调用方在同一个事务里拿结果去写
 * （写之前核「现值还是读到的旧值」，别盖掉并发改的）。按 500 一段读，几千位一次也不超 SQL 参数上限。
 */
export async function 读并推导(db: 取数库, 客户ids: readonly string[]): Promise<推导结果> {
  const ids = [...new Set(客户ids)];
  const 客户们 = await 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, assignWay: true, assignLock: true } }));
  const 项目们 = await 分段查(ids, (段) => db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true, customerId: true, assignMode: true, createdAt: true } }));
  return 推导们(客户们, 项目们);
}
