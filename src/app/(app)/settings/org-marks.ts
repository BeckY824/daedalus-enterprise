/** 系统管理员标记的读写，从 org-actions.ts 搬出（T-1056，只为它不再变长） */
import type { Prisma } from "@/generated/prisma";
import { 系统管理员标记键 } from "@/lib/enterprise/org";

type 库 = Prisma.TransactionClient;

/** 标记原文里的 userId（不按在职滤：停用的人复职回来标记还在）；存坏了当空 */
export function 标记名单(原文: string | null): Set<string> {
  let v: unknown = null;
  try { v = 原文 ? JSON.parse(原文) : null; } catch { v = 原文; }
  const 们 = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return new Set(们.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean));
}
/** 事务里存标记：空了存 null（同 setSetting 的存法）。提交后调用方清设置缓存 */
export async function 存标记(tx: 库, 们: ReadonlySet<string>): Promise<string[] | null> {
  const 存 = 们.size ? [...们].sort() : null;
  const value = JSON.stringify(存);
  await tx.setting.upsert({ where: { key: 系统管理员标记键 }, update: { value }, create: { key: 系统管理员标记键, value } });
  return 存;
}
