/**
 * 包要用的底座账号资料（解耦验收第 6 条）：在不在职、叫什么、文字里有没有客户全名、在自己的事务里记一行操作日志。
 * 包里不直接查这几张表，都经这里；库由调用处传进来（事务里的照用那笔事务）。
 */
import type { Prisma } from "@/generated/prisma";
import type { 只读库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";

type 库 = Prisma.TransactionClient;

export async function 账号在用(db: 只读库<"user">, id: string): Promise<boolean> {
  return !!(await db.user.findFirst({ where: { id, active: true }, select: { id: true } }));
}

/** 在职账号（选人用），按名字排 */
export async function 在职账号们(db: 只读库<"user">): Promise<{ id: string; name: string }[]> {
  return db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
}

/** 编号 → 名字；停用的也给 */
export async function 账号名们(db: 只读库<"user">, ids: Iterable<string>): Promise<Map<string, string>> {
  return new Map((await 分段查([...new Set(ids)], (段) => db.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
}

/** 比客户名前两边都去空白、英文转小写（SQLite 的 lower 只管英文字母，这边也只转英文） */
const 归一 = (s: string) => s.replace(/\s+/g, "").replace(/[A-Z]+/g, (x) => x.toLowerCase());

/** 这段文字里有没有哪位客户的全名（名字至少 起比字数 个字才比）。全部客户都比，不按可见范围；只答有没有，不把名字带出来 */
export async function 有客户全名(db: Pick<库, "$queryRaw">, 原: string, 起比字数: number): Promise<boolean> {
  const 文 = 原.normalize("NFKC");
  const 中 = await db.$queryRaw<unknown[]>`SELECT 1 FROM "Customer" WHERE length("name") >= ${起比字数} AND (instr(${归一(原)}, lower(replace(replace(replace("name", ' ', ''), char(160), ''), char(12288), ''))) > 0 OR instr(${归一(文)}, lower(replace(replace(replace("name", ' ', ''), char(160), ''), char(12288), ''))) > 0) LIMIT 1`;
  return 中.length > 0;
}

/** 在调用处的事务里记一行：和业务改动一起成、一起退 */
export async function 事务里记日志(tx: Pick<库, "auditLog">, 人: { id: string; name: string }, x: { action: "create" | "update"; entity: string; entityId: string; summary: string; detail?: string }): Promise<void> {
  await tx.auditLog.create({ data: { userId: 人.id, userName: 人.name, ...x } });
}
