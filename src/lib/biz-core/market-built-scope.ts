/** 只因市场下级（含隔级）建过项目才看得到的客户（T-0527）：服务端用，单独成文件，别让 permissions.ts 经 offboard-scope.ts 把 team-scope 带进客户端依赖图 */
import { 本线建的客户条件, 条线范围of } from "@/lib/biz-core/line-viewer";
import { 实线下属 } from "@/lib/project-core/org-core";
import type { 组织 } from "@/lib/project-core/org-core";
import { 现在的限定, 仅创建人看得到的 } from "@/lib/team-scope";
import { 市场相关客户 } from "@/lib/biz-core/market";
import { 分段查 } from "@/lib/sql-chunk";
import type { PrismaClient } from "@/generated/prisma";

/**
 * 「只因市场下级（含隔级）建过项目」才看得到的客户（T-0527 总控 12-17 口径 1 / 2）：线建只读（条线并市管 路径挑出的只读客户）
 * 去掉条线总管理自己那条线（本线建的）、组员、创建人、市场相关客户（E-745）那几路——剩下的号码一律藏、沟通只给本人记的。visibility.ts 算原 带进限定.市管建仅。
 * 名下有直属一级下属建的项目的不算（P-看-04 / E-1293：沟通正文仍只给直属下级建的，照原路径看；号码按角色电话权限），只有隔级才看得到的才进来
 */
export async function 市管才看得到的客户(db: PrismaClient, org: 组织, 我: string, 线建只读: ReadonlySet<string>, 其他路径: ReadonlySet<string>): Promise<Set<string>> {
  const 出 = new Set([...线建只读].filter((c) => !其他路径.has(c)));
  const 线 = 出.size ? 条线范围of(org, 我) : null;
  if (线) for (const r of await 分段查([...出], (段) => db.customer.findMany({ where: { AND: [{ id: { in: 段 } }, 本线建的客户条件(线)] }, select: { id: true } }))) 出.delete(r.id);
  const 直属 = new Set([...实线下属(org, 我, 1), 我]); // 本人 + 直属（P-看-04）：市场管理自己建的项目不算隔级
  if (出.size && 直属.size) for (const r of await 分段查([...出], (段) => db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { customerId: true, creatorId: true } }))) if (r.customerId && r.creatorId && 直属.has(r.creatorId)) 出.delete(r.customerId);
  return 出;
}

/**
 * visibility.ts 算限定用：只有市场管理、且有线建只读客户才算，其余给空。其他路径 = 组员、创建人那几路；市场成员相关的客户（E-745）在这里按 线建只读 里的现查，
 * 不让 visibility.ts 再为它留集合（该文件有行数基线）。返回可直接展开进限定
 */
export async function 市管建仅带(db: PrismaClient, org: 组织, 我: string, 是市管: boolean, 线建只读: ReadonlySet<string>, 其他路径: readonly ReadonlySet<string>[], 市场: readonly string[], 并入: readonly string[], 停用建: readonly string[] = []): Promise<{ 市管建仅?: Set<string> }> {
  if (!线建只读.size || !是市管) return {};
  const 市场客户 = new Set<string>();
  if (市场.length || 停用建.length) for (const r of await 分段查([...线建只读], (段) => db.customer.findMany({ where: { AND: [{ id: { in: 段 } }, 市场相关客户(市场, 并入, 停用建)] }, select: { id: true } }))) 市场客户.add(r.id);
  const 仅 = await 市管才看得到的客户(db, org, 我, 线建只读, new Set([...其他路径.flatMap((x) => [...x]), ...市场客户]));
  return 仅.size ? { 市管建仅: 仅 } : {};
}

/** 这批客户里哪些「只因市场下级建过项目」才看得到：客户页号码一律藏，沟通只给本人记的（同 仅创建人看得到的） */
export async function 仅市管建项目看得到的(db: PrismaClient, ids: readonly string[]): Promise<Set<string>> {
  const 仅 = (await 现在的限定(db)).市管建仅;
  return 仅 ? new Set(ids.filter((i) => 仅.has(i))) : new Set();
}

/** 只给本人记的那批：创建人只读的（E-602）+ 只因市场下级建过项目才看得到的（T-0527）；不挂项目的老沟通也一样不露。沟通、附件、预览简报都过这一个 */
export async function 仅创建或市管(db: PrismaClient, ids: readonly string[]): Promise<Set<string>> {
  const 去重 = [...new Set(ids)];
  return new Set([...(await 仅创建人看得到的(db, 去重)), ...(await 仅市管建项目看得到的(db, 去重))]);
}
