/**
 * 纯教练搜沟通（T-1209）：别人正文里打了码的号，不能靠「搜得到」「排第几」「有几条」试出来。
 * 词里带数字、字母的，拿打过码的正文再比一次，只在被打掉的那几位上对得上的行不算搜到（总数、列表一起）。自己写的、别的角色照旧。
 */
import { 分片 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 全角转半角 } from "@/lib/fullwidth";
import { 名字号打码 } from "@/lib/name-phone";
import { 排除id们 } from "@/lib/pool-name-exception";
import { 名字打码器, 备注打码 } from "@/lib/biz-core/name-mask";
import { 正文号打码 } from "@/lib/biz-core/talk-mask";

type 条件 = Prisma.FollowUpWhereInput;
type 列 = "title" | "content";
/** 对上的太多就不逐条比了，只搜自己写的 */
const 最多比 = 5000;
const 可能是号 = (w: string): boolean => /[\dA-Za-z]/.test(全角转半角(w));
const 含 = (w: string, 列们: readonly 列[]): 条件[] => 列们.map((k) => ({ [k]: { contains: w } }));

async function 只在码里的不算(userId: string, 词们: readonly string[], 底: 条件, 列们: readonly 列[]): Promise<条件> {
  // 纯汉字的词打码打不到，对上它的行一定看得见，不用读出来比
  const 看得见的 = 词们.filter((w) => !可能是号(w)).flatMap((w) => 含(w, 列们));
  const 们 = await prisma.followUp.findMany({
    where: { AND: [底, { ownerId: { not: userId } }, { OR: 词们.filter(可能是号).flatMap((w) => 含(w, 列们)) }, ...(看得见的.length ? [{ NOT: { OR: 看得见的 } }] : [])] },
    select: { id: true, title: true, content: true }, take: 最多比 + 1,
  });
  if (们.length > 最多比) return { ownerId: userId };
  const 小 = 词们.map((w) => w.toLowerCase());
  const 露 = (f: { title: string | null; content: string | null }) => [列们.includes("title") ? 正文号打码(f.title ?? "") : "", 列们.includes("content") ? 正文号打码(f.content ?? "") : ""].join("\n").toLowerCase();
  return 排除id们(们.filter((f) => { const x = 露(f); return !小.some((w) => x.includes(w)); }).map((f) => f.id)) as 条件;
}

/** 关键词搜：总 = 总数和列表都带上；原词 = 「带原词的排前面」那一次另带（不然猜对的那行会跳到第一） */
export async function 打码处搜不出(userId: string, 词们: readonly string[], 底: 条件): Promise<{ 总: 条件; 原词: 条件 }> {
  if (!词们.some(可能是号) || !(await 名字打码器(userId)).纯教练) return { 总: {}, 原词: {} };
  return {
    总: await 只在码里的不算(userId, 词们, 底, ["title", "content"]),
    原词: 词们.length > 1 && 可能是号(词们[0]) ? await 只在码里的不算(userId, [词们[0]], 底, ["title", "content"]) : {},
  };
}

/** 标题、内容「不是……」、按它们排序或分组，比的是没打码的原文，猜对猜错看得出差别：纯教练不给用。能用 = null */
export async function 查表拒原文(userId: string, 用了: boolean): Promise<string | null> {
  return 用了 && (await 名字打码器(userId)).纯教练 ? "跟进记录的标题、内容只能按「包含」「是」筛，不能用「不是」，也不能拿来排序、分组。换成按时间、沟通方式或记录人来查。" : null;
}

/** 按「内容包含……」「标题是……」查表：每个条件各自拿打过码的那一列再比一次。条们 = [列, 值] */
export async function 查表打码处搜不出(userId: string, 条们: readonly { 列: string; 值: unknown }[], 底: 条件): Promise<条件[]> {
  const 要 = 条们.flatMap((c) => (c.列 === "title" || c.列 === "content" ? [{ 列: c.列 as 列, 词们: (Array.isArray(c.值) ? c.值 : [c.值]).filter((v) => typeof v === "string" || typeof v === "number").map(String).filter(Boolean) }] : [])).filter((c) => c.词们.some(可能是号));
  if (!要.length || !(await 名字打码器(userId)).纯教练) return [];
  const 出: 条件[] = [];
  for (const c of 要) 出.push(await 只在码里的不算(userId, c.词们, 底, [c.列]));
  return 出;
}

/* ---- 客户、联系人的备注（T-1368），堵法同上面的沟通正文 ---- */
type 备注表 = "客户" | "联系人";

/** 备注里带这个词、但打过码就看不见的行（编号）。词里没有数字字母、看的人不是纯教练 = 空 */
export async function 备注只在码里的(表: 备注表, 词: string, userId?: string): Promise<{ 藏: string[]; 露: string[] } | null> {
  if (!可能是号(词)) return null;
  const 打 = await 名字打码器(userId);
  if (!打.纯教练) return null;
  const q = { where: { remark: { contains: 词 } } };
  const 行 = 表 === "客户"
    ? (await prisma.customer.findMany({ ...q, select: { id: true, remark: true } })).map((r) => ({ ...r, 客户: r.id }))
    : (await prisma.contact.findMany({ ...q, select: { id: true, remark: true, customerId: true } })).map((r) => ({ ...r, 客户: r.customerId ?? "" }));
  const 藏: string[] = [], 露: string[] = [], 小 = 词.toLowerCase();
  for (const r of 行) (备注打码(打, r.remark ?? "", r.客户).toLowerCase().includes(小) ? 露 : 藏).push(r.id);
  return { 藏, 露 };
}

type 挡条 = Record<"id", Record<"notIn", string[]>>;
type 备注条 = { 表: string; 列: string; 运算: string; 值?: unknown };
/** X³ 查表筛客户、联系人的备注：「不是」、排序、分组、经关联拿号去比，不给纯教练；直接「包含」「是」的去掉只在码里对上的行 */
export async function 查表备注堵(userId: string, 表: string, 条们: readonly 备注条[], 经关联: readonly 备注条[], 排组: boolean): Promise<{ 拒?: string; 挡: 挡条[] }> {
  const 本 = (c: 备注条) => c.列 === "remark" && (c.表 === "客户" || c.表 === "联系人");
  const 词们 = (c: 备注条) => (Array.isArray(c.值) ? c.值 : [c.值]).filter((v) => typeof v === "string" || typeof v === "number").map(String).filter(Boolean);
  const 直 = 条们.filter(本), 绕 = 经关联.filter(本);
  if (!(排组 || 直.length || 绕.length) || !(await 名字打码器(userId)).纯教练) return { 挡: [] };
  if (排组 || [...直, ...绕].some((c) => c.运算 === "不等于") || 绕.some((c) => 词们(c).some(可能是号)))
    return { 拒: "客户、联系人的备注只能在本表按「包含」「是」筛，不能用「不是」，也不能拿来排序、分组。换别的字段查。", 挡: [] };
  const 挡: 挡条[] = [];
  for (const c of 直) for (const 词 of 词们(c)) {
    const r = await 备注只在码里的(表 as 备注表, 词, userId);
    for (const 段 of 分片(r?.藏 ?? [])) 挡.push({ id: { notIn: 段 } });
  }
  return { 挡 };
}
