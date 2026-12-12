/**
 * 首页 AI 查项目：合同状态、备货状态在后台改过显示名后，人说的是新名、库里存的是值（1213A-4.1）。
 * 查之前把条件里的写法（现名 / 旧名 / 值）换成值；答出去时把值换成现名。没改过名的逐字不变。
 */
import type { 条件, 查询规格 } from "./query";
import { 认状态写法, 读状态选项 } from "@/lib/enterprise/status-dict-read";
import type { 状态类 } from "@/lib/enterprise/status-dict";

const 字段类: Record<string, 状态类> = { 合同状态: "contractStatus", 备货状态: "stockStatus" };

async function 换条件(c: 条件): Promise<条件> {
  const 类 = 字段类[c.字段];
  if (!类 || c.值 === undefined) return c;
  const 换 = async (v: string) => (await 认状态写法(类, v)) ?? v;
  if (typeof c.值 === "string") return { ...c, 值: await 换(c.值) };
  if (Array.isArray(c.值)) return { ...c, 值: await Promise.all(c.值.map(换)) };
  return c;
}

/** 条件（含关联那一跳）里的状态写法换成库里的值；没用到这两个字段时原样返回、不查库 */
export async function 状态条件换值(s: 查询规格): Promise<查询规格> {
  const 用到 = [...s.条件, ...(s.关联?.条件 ?? [])].some((c) => 字段类[c.字段]);
  if (!用到) return s;
  return {
    ...s,
    条件: await Promise.all(s.条件.map(换条件)),
    ...(s.关联 ? { 关联: { ...s.关联, 条件: await Promise.all(s.关联.条件.map(换条件)) } } : {}),
  };
}

/** 「列 + 值」→ 现名；只有查项目表才读字典 */
export async function 状态现名(是项目表: boolean): Promise<(列: string, v: unknown) => string | null> {
  if (!是项目表) return () => null;
  const [合, 备] = await Promise.all([读状态选项("contractStatus"), 读状态选项("stockStatus")]);
  const 表: Record<string, Map<string, string>> = { contractStatus: new Map(合.map((o) => [o.值, o.名])), stockStatus: new Map(备.map((o) => [o.值, o.名])) };
  return (列, v) => (typeof v === "string" ? 表[列]?.get(v) ?? null : null);
}
