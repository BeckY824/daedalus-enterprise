/**
 * query_records 问到某个项目时要查库的那几样（T-1227）。查项目一律过 AI 口（别线公海项目不在内），看不到的照旧当没有。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import type { AI口 } from "@/lib/enterprise/pool-line-gate";
import { 仅创建人条件 } from "@/lib/project/list";
import { 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 看得到的客户, 露客户 } from "@/lib/project/db";
import type { BusinessConfig } from "../business-config";
import { 关联们, 编译, type 名映射, type 条件, type 查询规格 } from "./query";
import { 各关联 } from "./name-conditions";

const 是项目名 = (路径: string, c: 条件) => 关联们[路径].到 === "项目" && c.字段 === "名称" && c.运算 === "包含";
/** 指名道姓的几种运算：模型也会写「等于」「属于一串名字」，同样可能对上不止一位 */
const 是指名 = (c: 条件) => ["包含", "等于", "属于"].includes(c.运算);
const 是客户名 = (路径: string, c: 条件) => 关联们[路径].到 === "客户" && c.字段 === "姓名" && 是指名(c);
const 最多项目 = 30;

/** 「某某项目」整个对不上任何看得到的项目、去掉末尾「项目」二字再查（名字本身带这两个字的先按原样认） */
export async function 去项目二字(规格: 查询规格, userId: string): Promise<查询规格> {
  const 要改 = (路径: string, c: 条件) => 是项目名(路径, c) && /.{2}项目$/.test(String(c.值));
  if (!各关联(规格).some((关) => 关.条件.some((c) => 要改(关.路径, c)))) return 规格;
  const { 开AI口 } = await import("@/lib/enterprise/pool-line-gate");
  const 口 = await 开AI口(userId);
  const 换 = async (关: NonNullable<查询规格["关联"]>) => ({ ...关, 条件: await Promise.all(关.条件.map(async (c) =>
    要改(关.路径, c) && !(await prisma.project.count({ where: 口.项目({ name: { contains: String(c.值) } }) }))
      ? { ...c, 值: String(c.值).slice(0, -2) } : c)) });
  return { ...规格, 关联: await 换(规格.关联!), ...(规格.另关联 ? { 另关联: await Promise.all(规格.另关联.map(换)) } : {}) };
}

export type 问到的 = {
  /** 除了项目名 / 客户名，没带别的条件：查到 0 笔才敢说「没有」 */
  只按名: boolean;
  /** 不出总数、按项目分开给：按项目名问对上多个，或对上了不止一位客户 */
  分开: boolean;
  /** 超过上限没列出的项目个数 */
  没列: number;
  /** 客户 = 本来就看得到客户名的才有 */
  项目们: { id: string; 项目: string; 客户?: string; customerId: string; 阶段: string; 钱看不到: boolean }[];
};

/** 按项目名 / 客户名查时，对上了哪几个看得到的项目；两样都没写 = undefined */
export async function 问到的项目(规格: 查询规格, userId: string, b: BusinessConfig, 口: AI口, 仅创: Parameters<typeof 仅创建人条件>[1], 映射: 名映射): Promise<问到的 | undefined> {
  const 们 = 各关联(规格);
  const 按项目名 = 们.some((关) => 关.条件.some((c) => 关联们[关.路径].到 === "项目" && c.字段 === "名称" && 是指名(c)));
  if (!按项目名 && !们.some((关) => 关.条件.some((c) => 是客户名(关.路径, c)))) return undefined;
  const 段 = 们.map((关) => {
    const 到 = 关联们[关.路径].到;
    const 编 = 编译({ 表: 到, 条件: 关.条件, 取: 1 }, b, 映射).where;
    // 项目表编译时会另加「不进统计」；回款不排那些项目，认名字也不能排，只取人写的这几条（用户给的条件排在最前）
    const w = 到 === "项目" ? { AND: (编.AND as Record<string, unknown>[]).slice(0, 关.条件.length) } : 编;
    return 到 === "项目" ? w : { customer: { is: w }, ...映射.露客户 };
  }) as Prisma.ProjectWhereInput[];
  const where = 口.项目({ AND: 段 });
  const 行 = await prisma.project.findMany({ where, select: { id: true, name: true, phase: true, customerId: true, ownerId: true, pooledAt: true, customer: { select: 显名列 } }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 最多项目 });
  const 藏 = 仅创.size ? new Set((await prisma.project.findMany({ where: { AND: [where, 仅创建人条件({ id: userId }, 仅创)] }, select: { id: true } })).map((p) => p.id)) : new Set<string>();
  const [在公海, 可见] = [await 在公海的客户们(行.map((p) => p.customerId)), await 看得到的客户(行.map((p) => p.customerId))];
  // 只列得下一部分时，有几位客户要按全部对上的项目数，不能只看列出的这些
  const 满 = 行.length === 最多项目;
  const 总 = 满 ? await prisma.project.count({ where }) : 行.length;
  const 客户们 = 满 ? await prisma.project.findMany({ where, select: { customerId: true }, distinct: ["customerId"], take: 2 }) : 行;
  return {
    只按名: !规格.条件.length,
    分开: 总 > 1 && (按项目名 || new Set(客户们.map((p) => p.customerId)).size > 1),
    没列: 总 - 行.length,
    项目们: 行.map((p) => ({ id: p.id, 项目: 公海名打码(p.name, 在公海.has(p.customerId)), ...(露客户({ id: userId }, p, 可见) ? { 客户: 公海名打码(客户显名(p.customer), 在公海.has(p.customerId)) } : {}), customerId: p.customerId, 阶段: p.phase, 钱看不到: 藏.has(p.id) })),
  };
}
