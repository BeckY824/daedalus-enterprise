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
import { 分配方式曾用类, 曾用名归哪项 } from "@/lib/biz-core/assign-five";

export const 人工锁定 = "人工锁定";
/** 现值是这两个 = 锁定类（Even E-1236 四：公海捞取 149 + 个人自持 4,940 + 人工改过 29 = 5,097 位），重算不动 */
export const 锁定的现值: readonly string[] = ["公海捞取", "个人自持"];

/**
 * 「公海捞取」「个人自持」两类锁定的名字表（1213A-assignstock：设置里这两项改名后，新领 / 新建的客户存的是新名，也要锁）：
 * 每一类 = 原名 + 字典里这一项（按固定 id dict-assign-2 / dict-assign-4，改名不变，停用的也算）现在的名字，和系统写入用的取名（dict.ts 客户分配叫法）认同一项。
 * 原名永远算（改名前已经存着原名的客户照锁）。不给 = 只认原名（纯函数、脚本、老调用的默认）。
 */
export type 锁定名表 = { 公海捞取: readonly string[]; 个人自持: readonly string[] };
/** 字典里这两项的固定 id（和 assign-use.ts 分配方式id 同值，有用例钉住；不 import 它是为了本文件保持轻、脚本可打包） */
export const 锁定项id = { 公海捞取: "dict-assign-2", 个人自持: "dict-assign-4" } as const;
export const 原名锁定名表: 锁定名表 = { 公海捞取: ["公海捞取"], 个人自持: ["个人自持"] };

const 规 = (v: unknown) => (v == null ? "" : String(v).trim());
/** 现值是哪一类锁定（按名字表）；不是锁定名 = null */
export function 锁定类(现: unknown, 名: 锁定名表 = 原名锁定名表): "公海捞取" | "个人自持" | null {
  const v = 规(现);
  if (!v) return null;
  if (名.公海捞取.includes(v)) return "公海捞取";
  if (名.个人自持.includes(v)) return "个人自持";
  return null;
}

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
export function 推导客户分配(客户: 推导客户, 项目们: readonly 推导项目[], 名: 锁定名表 = 原名锁定名表): 推导判定 {
  // 标记有值 = 锁定。取值（列 Customer.assignLock，E-1236 四 备案）：人工锁定 = 页面上手动改过；公海捞取 / 个人自持 = 存量脚本按「锁定类」补的标记（现值是这两类的本来就锁，标记让它改值后仍锁）
  if (!空(客户.assignLock)) { const 锁 = String(客户.assignLock).trim(); return { 动作: "锁定", 原因: 锁 === "公海捞取" || 锁 === "个人自持" ? 锁 : "人工锁定" }; }
  const 现 = 空(客户.assignWay) ? "" : String(客户.assignWay).trim();
  const 类 = 锁定类(现, 名);
  if (类) return { 动作: "锁定", 原因: 类 };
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
export function 推导们(客户们: readonly 推导客户[], 项目们: readonly 推导项目[], 名: 锁定名表 = 原名锁定名表): 推导结果 {
  const 按客户 = new Map<string, 推导项目[]>();
  for (const p of 项目们) {
    const 行 = 按客户.get(p.customerId);
    if (行) 行.push(p); else 按客户.set(p.customerId, [p]);
  }
  const 变: 推导变动[] = [];
  const 统计 = { 客户数: 客户们.length, 要改: 0, 已是: 0, 人工锁定: 0, 公海捞取: 0, 个人自持: 0, 项目全空: 0 };
  for (const c of 客户们) {
    const r = 推导客户分配(c, 按客户.get(c.id) ?? [], 名);
    if (r.动作 === "改") { 变.push({ id: c.id, 旧: r.旧, 新: r.新 }); 统计.要改++; }
    else if (r.动作 === "已是") 统计.已是++;
    else if (r.动作 === "项目全空") 统计.项目全空++;
    else 统计[r.原因]++;
  }
  变.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { 变, 统计 };
}

type 取数库 = Pick<Prisma.TransactionClient, "customer" | "project" | "entDictItem">;

/**
 * 名字表怎么认（纯函数，行们 = 字典 assign 一类的行，含停用的）。规矩同物流「已签收」（dict.ts 默认项认法）：
 *   - 按固定 id 认那一项：现在的名字算；原名也算（改名前已存着原名的客户照锁）
 *   - 改名之后设置里又新加了一项叫原名（别的 id）：那是另一项，原名不再认（只认固定 id 那一项现在的名字）
 *   - 那一项不在了（按理不会，字典只停用不删）：只认原名
 *   - 曾用名（T-0710，行们里 kind = assignOld 的行，按 id 认归哪一项）也算；现在被别的项用着的不算
 */
export function 锁定名表认法(行们: readonly { id: string; name: string }[]): 锁定名表 {
  const 认 = (id: string, 原名们: readonly string[]): string[] => {
    const 那项 = 行们.find((r) => r.id === id);
    if (!那项) return [...原名们];
    const 现名 = 规(那项.name);
    const 被占 = (名: string) => 行们.some((r) => r.id !== id && 曾用名归哪项(r.id) === null && 规(r.name) === 名);
    const 曾用 = 行们.filter((r) => { const 号 = 曾用名归哪项(r.id); return 号 !== null && id === `dict-assign-${号}`; }).map((r) => 规(r.name));
    return [...new Set([...原名们.filter((原) => !被占(原)), ...(现名 ? [现名] : []), ...曾用.filter((名) => 名 && !被占(名))])];
  };
  return { 公海捞取: 认(锁定项id.公海捞取, 原名锁定名表.公海捞取), 个人自持: 认(锁定项id.个人自持, 原名锁定名表.个人自持) };
}

/** 读字典 assign 一类的行（连同曾用名行），按 锁定名表认法 认出名字表。一句查询，不随客户数增加 */
export async function 读锁定名表(db: Pick<Prisma.TransactionClient, "entDictItem">): Promise<锁定名表> {
  return 锁定名表认法(await db.entDictItem.findMany({ where: { OR: [{ kind: "assign" }, { kind: 分配方式曾用类 }] }, select: { id: true, name: true } }));
}

/**
 * 事务里可调的取数封装：给一批客户 id，读（没删的）客户和他们名下没删的项目，算出要改的。**只读不写**，调用方在同一个事务里拿结果去写
 * （写之前核「现值还是读到的旧值」，别盖掉并发改的）。按 500 一段读，几千位一次也不超 SQL 参数上限。
 * 锁定名按字典现名 + 原名认（读锁定名表；原名被别的项占了就不再认原名）：只在这批客户里有「现值有内容、也没标记」的才多读那一句字典（整批最多一句，不逐位查）；
 * 全是空值 / 已标记的批次不多查。
 */
export async function 读并推导(db: 取数库, 客户ids: readonly string[]): Promise<推导结果> {
  const ids = [...new Set(客户ids)];
  const 客户们 = await 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, assignWay: true, assignLock: true } }));
  const 项目们 = await 分段查(ids, (段) => db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true, customerId: true, assignMode: true, createdAt: true } }));
  const 要查名 = 客户们.some((c) => 空(c.assignLock) && 规(c.assignWay) !== "");
  return 推导们(客户们, 项目们, 要查名 ? await 读锁定名表(db) : 原名锁定名表);
}
