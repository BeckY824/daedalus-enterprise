/** 只因市场下级（含隔级）建过项目才看得到的客户（T-0527）：服务端用，单独成文件，别让 permissions.ts 经 offboard-scope.ts 把 team-scope 带进客户端依赖图 */
import { 本线建的客户条件, 条线范围of } from "./line-viewer";
import type { 组织 } from "./org-core";
import { 现在的限定 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import type { PrismaClient } from "@/generated/prisma";

/**
 * 「只因市场下级（含隔级）建过项目」才看得到的客户（T-0527 总控 12-17 口径 1 / 2）：线建只读（条线并市管 路径挑出的只读客户）
 * 去掉条线总管理自己那条线（本线建的）和组员、创建人那两路——剩下的号码一律藏、沟通只给本人记的。visibility.ts 算原 带进限定.市管建仅
 */
export async function 市管才看得到的客户(db: PrismaClient, org: 组织, 我: string, 线建只读: ReadonlySet<string>, 其他路径: ReadonlySet<string>): Promise<Set<string>> {
  const 出 = new Set([...线建只读].filter((c) => !其他路径.has(c)));
  const 线 = 出.size ? 条线范围of(org, 我) : null;
  if (!线) return 出;
  for (const r of await 分段查([...出], (段) => db.customer.findMany({ where: { AND: [{ id: { in: 段 } }, 本线建的客户条件(线)] }, select: { id: true } }))) 出.delete(r.id);
  return 出;
}

/** 这批客户里哪些「只因市场下级建过项目」才看得到：客户页号码一律藏，沟通只给本人记的（同 仅创建人看得到的） */
export async function 仅市管建项目看得到的(db: PrismaClient, ids: readonly string[]): Promise<Set<string>> {
  const 仅 = (await 现在的限定(db)).市管建仅;
  return 仅 ? new Set(ids.filter((i) => 仅.has(i))) : new Set();
}
