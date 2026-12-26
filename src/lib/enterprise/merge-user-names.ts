/** 合并单预览 / 记录里按账号 id 取人名（customer-merge.ts 用） */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";

type Tx = Prisma.TransactionClient;

export async function 人名们(db: Pick<Tx, "user">, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const 们 = [...new Set(ids.filter((x): x is string => !!x))];
  if (!们.length) return new Map();
  return new Map((await 分段查(们, (段) => db.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
}
