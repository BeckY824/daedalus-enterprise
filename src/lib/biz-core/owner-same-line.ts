/**
 * 不允许跨业务线当负责人（E-1245-回 01 选 A）的查库那层，一处判定；纯判定在 owner-same-line-core.ts。
 * 签名跟 owner-sales-only.ts 一一对应，每个写入口紧挨着它调一行：
 *   客户跨线问题 / 项目跨线问题 / 交接跨线问题 = 客户分出后只能销售 / 项目分出后只能销售 / 交接分出后只能销售。
 * 公海领取（自己领、重复客户领取）本件不拦，仍由 enterprise.pool_by_line 开关管；公海「分配给某人」照拦。
 * 对象已归接手人的不算「换」，不拦；非企业版（org = null）不拦。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 名字号打码 } from "@/lib/name-phone";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是市场角色, 是销售角色 } from "@/lib/biz-core/permissions";
import { 分配方式认名 } from "@/lib/biz-core/assign-five-db";
import { 同线话, 批不符话, 对象的线, 接手人对线, 只留同线, 真两边, 改成别线话, 受线管的线, 批分两次交话, type 线名 } from "@/lib/biz-core/owner-same-line-core";

type Db = Prisma.TransactionClient | typeof prisma;

/** 话里点了名的那位客户（拦话出口按看的人打码用） */
export type 点名 = { 字?: string; 编号?: string };

/** 拦话是给正在操作的人看的：名字里带号码、他又不该看到这位客户的号，就打码（T-1343）。名字里没有号码的不多查；认不出是谁按打码给；在事务里不查是谁（会等主连接、卡住写入），一律打码 */
async function 按看的人打名(名: string, 客户id: string, 事务里: boolean): Promise<string> {
  const 打过 = 名字号打码(名);
  if (打过 === 名 || 事务里) return 打过;
  try { return (await 名字打码器()).名(名, 客户id); } catch { return 打过; }
}

/** 这批客户里和接手人不同线的；放行 = null。点名第一个问题的话 */
/**
 * 新线 = 同一次提交里又改了业务线（1212A-70 三）：按提交后的新线判接手人，不按库里旧线（旧线是别线的会被误拦、旧线同线的会漏）。
 * undefined = 这次没改线，按库里的；null / 空 = 改成空，按库里取法也不拦（没有这种提交，保险）
 */
/**
 * 方向线（1212A-70i，总控定）：客户没标线、又在市场成员手里（负责人只有市场角色、没有销售角色）的，客户的线按这次分配 / 建项目的方向判
 * （项目标的线，没有就按地区），不按市场负责人的线推；方向线是 null（说不清）= 不拦。不传 = 照旧按对象的线取法。
 * 占位 = 负责人只是豁免退回的占位人（T-0737，客户是豁免带来的）：不看他是什么角色，没标线的一样按方向线判（没设线的管理员不当内贸）。
 */
export async function 客户跨线问题(userId: string, customerIds: readonly string[], db: Db = prisma, org?: 组织 | null, 新线?: string | null, 方向线?: 线名 | null, 占位 = false, 点名?: 点名): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !customerIds.length) return null;
  const 客户选 = { ...显名列, bizLine: true, salesOwnerId: true, pool: { select: { customerId: true } }, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;
  const 行们 = await 分段查([...new Set(customerIds)], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: userId }, deletedAt: null }, select: 客户选 })));
  // 点名第一位不同线的客户（公海里的打码）、写明还有几位同样不符、说清这一批都没有分（1212A-70f，一处生成，各入口共用）
  let 第一话: string | null = null, 第一名 = "", 不符 = 0;
  for (const c of 行们) {
    const 本标 = 新线 === undefined ? c.bizLine : 新线;
    const 按方向 = 方向线 !== undefined && !c.pool && 本标 !== "内贸" && 本标 !== "外贸" && 本标 !== "暂不分配" && (占位 || (是市场角色(o, c.salesOwnerId) && !是销售角色(o, c.salesOwnerId)));
    const 线 = 按方向 ? 方向线 : 对象的线({ bizLine: 本标, ownerId: c.salesOwnerId, 在公海: !!c.pool, 公海前负责人们: c.ownerLogs.map((l) => l.fromOwnerId) }, o);
    const 话 = 同线话(线, 接手人对线(o, userId, 线), "客户");
    if (!话) continue;
    if (第一话 === null) {
      第一话 = 话; 第一名 = 公海名打码(客户显名(c), !!c.pool);
      if (点名) Object.assign(点名, { 字: 第一名, 编号: c.id }); // 调的人自己按看的人打码
      else 第一名 = await 按看的人打名(第一名, c.id, db !== prisma);
    }
    不符++;
  }
  return 第一话 === null ? null : 批不符话(第一名, 第一话, 不符, 行们.length > 1 || customerIds.length > 1);
}

export async function 项目跨线问题(userId: string, projectIds: readonly string[], db: Db = prisma, org?: 组织 | null, 新线?: string | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || !projectIds.length) return null;
  const 项目选 = { bizLine: true, ownerId: true, pooledAt: true, logs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;
  const 行们 = await 分段查([...new Set(projectIds)], (段) => 看全部(() => db.project.findMany({ where: { id: { in: 段 }, ownerId: { not: userId }, deletedAt: null }, select: 项目选 })));
  for (const p of 行们) {
    const 线 = 对象的线({ bizLine: 新线 === undefined ? p.bizLine : 新线, ownerId: p.ownerId, 在公海: !!p.pooledAt, 公海前负责人们: p.logs.map((l) => l.fromOwnerId) }, o);
    const 话 = 同线话(线, 接手人对线(o, userId, 线), "项目");
    if (话) return 话;
  }
  return null;
}

/**
 * 名下全部：这个人名下的客户 + 项目交给 toId。项目只取实际会交的那批：没删、没结局、不在公海（和 offboard-db.ts 停用分拣 的 他的项目 同一范围，
 * 已结束的别线项目不能永久拦住「全部交给」，1212A-70i）。
 * 名下客户（和 名下全部 二选一）：只取名下客户，项目不判——离职「全部交给」遇到在推的别线项目留在原负责人名下、不整批拒（1212A-70i）。
 * 还归：只判此刻还归这位交出人的（客户：负责人是他、不在公海；项目：负责人是他、不在公海），交接期间已换人 / 进公海的不判，和确认时「已换人的照旧跳过」同一把尺（1212A-70i）
 */
export type 交接范围 = { 客户?: readonly string[]; 项目?: readonly string[]; 名下全部?: string; 名下客户?: string; 还归?: string };

/** 一笔交接真会换人的客户 / 项目（交接跨线问题 判的就是它；改接手人的候选名单用同一份，两边口径一致） */
export async function 交接范围对象(范围: 交接范围, db: Db = prisma): Promise<{ 客户: string[]; 项目: string[] }> {
  let 客户 = [...(范围.客户 ?? [])], 项目 = [...(范围.项目 ?? [])];
  if (范围.名下全部 || 范围.名下客户) {
    const [c, p] = await 看全部(() => Promise.all([
      db.customer.findMany({ where: { salesOwnerId: (范围.名下全部 ?? 范围.名下客户)!, deletedAt: null }, select: { id: true } }),
      范围.名下全部 ? db.project.findMany({ where: { ownerId: 范围.名下全部, deletedAt: null, pooledAt: null, result: null }, select: { id: true } }) : Promise.resolve([] as { id: string }[]),
    ]));
    客户 = [...客户, ...c.map((x) => x.id)]; 项目 = [...项目, ...p.map((x) => x.id)];
  }
  if (范围.还归) {
    const 谁 = 范围.还归;
    客户 = (await 分段查([...new Set(客户)], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 谁, pool: { is: null } }, select: { id: true } })))).map((x) => x.id);
    项目 = (await 分段查([...new Set(项目)], (段) => 看全部(() => db.project.findMany({ where: { id: { in: 段 }, ownerId: 谁, pooledAt: null }, select: { id: true } })))).map((x) => x.id);
  }
  return { 客户, 项目 };
}

export async function 交接跨线问题(toId: string, 范围: 交接范围, db: Db = prisma, org?: 组织 | null, 点名?: 点名): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return null;
  const { 客户, 项目 } = await 交接范围对象(范围, db);
  return (await 客户跨线问题(toId, 客户, db, o, undefined, undefined, false, 点名)) ?? (await 项目跨线问题(toId, 项目, db, o));
}

/** 这批客户内贸、外贸各几位（说不清的不计）。非企业版 = 空 */
export async function 批客户线数(客户ids: readonly string[], db: Db = prisma, org?: 组织 | null): Promise<{ 内贸: number; 外贸: number }> {
  const o = org === undefined ? await 权限组织() : org;
  const 数 = { 内贸: 0, 外贸: 0 };
  if (!o || !客户ids.length) return 数;
  const 客户选 = { bizLine: true, salesOwnerId: true, pool: { select: { customerId: true } }, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;
  const 行们 = await 分段查([...new Set(客户ids)], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: 客户选 })));
  for (const c of 行们) {
    const l = 对象的线({ bizLine: c.bizLine, ownerId: c.salesOwnerId, 在公海: !!c.pool, 公海前负责人们: c.ownerLogs.map((x) => x.fromOwnerId) }, o);
    if (l) 数[l]++;
  }
  return 数;
}

/** 1212A-70g：这批客户自己标的业务线各几位（只数标签，没标的不计；不按负责人推，和转让框「手选方向 vs 标签」同一口径）。转让框跨页全选时页面不知道页外客户的线，打开时取一次。只读，非企业版 = 空 */
export async function 批客户标签线数(客户ids: readonly string[], db: Db = prisma, org?: 组织 | null): Promise<{ 内贸: number; 外贸: number }> {
  const o = org === undefined ? await 权限组织() : org;
  const 数 = { 内贸: 0, 外贸: 0 };
  if (!o || !客户ids.length) return 数;
  const 行们 = await 分段查([...new Set(客户ids)], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { bizLine: true } })));
  for (const c of 行们) if (c.bizLine === "内贸" || c.bizLine === "外贸") 数[c.bizLine]++;
  return 数;
}

/** 这批客户两条线都有 = 「请按业务线分两次交」（各几位）；否则 null（筛选交 / 平均移交 / 全部交给：只按这次实际交的这批判） */
export async function 批两线问题(客户ids: readonly string[], db: Db = prisma, org?: 组织 | null, 接手人?: string): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (o && 接手人 && 真两边(o, 接手人)) return null; // 两边都做的人两条线一批接得了（T-1755）
  const 数 = await 批客户线数(客户ids, db, org);
  return 数.内贸 && 数.外贸 ? 批分两次交话(数.内贸, 数.外贸) : null;
}

/**
 * 线索分配（新线索指定 / 改分 / 公海分配 / 定时 / 自动，都经 assign-actions 的 分给）这一处：
 * 项目标了内贸 / 外贸 = 按标签；没标：自动分配按这次定的方向（地区 / 电话，总控 12-12：没标或暂不分配才按现行地区、电话判），方向也没有 = 不拦；
 * 手动指定没标 = 按库里取法（项目跨线问题）；标了「暂不分配」的手动指定不拦、自动本来就不进。
 */
export type 目标线 = { 线: 线名 | null; 按库: boolean; /** 项目标的线和客户标的线相反（1212A-70f）：不能按任一边分，自动分配当「挑不到」、手动拒 */ 标签冲突?: { 项目: 线名; 客户: 线名 } };

/**
 * 项目上的内贸 / 外贸是不是「系统按负责人推的」（1213A fix70b）：自动建的潜客培育项目，客户没标线时项目线取负责人的线（没设线 = 内贸，nurture.ts，「项目业务线永不为空」），
 * 这不是人选的线，不能压过客户地区。认法（推断，没有单独的来源字段，也没有「改过线」的单独日志可查）：客户没标内贸 / 外贸、项目分配方式是暂不分配或个人自持（系统自建的两种）、项目线正好等于负责人的线（没设线按内贸）。
 * 是推的 = true，调用方把它当「项目没标线」
 */
export async function 项目线是推的(
  p: { bizLine: string | null; ownerId: string | null; assignMode: string | null } | null | undefined, 客户线: string | null | undefined, db: Db = prisma,
): Promise<boolean> {
  if (!p || (p.bizLine !== "内贸" && p.bizLine !== "外贸") || 客户线 === "内贸" || 客户线 === "外贸") return false;
  // 系统自动建的培育项目分配方式有两种：建给市场成员 = 暂不分配，建给别人（系统管理员 / 销售自建等）= 个人自持（self-assign-mode.ts）；后者 1213A 补认（原来只认暂不分配，
  // 系统管理员建「业务线暂不分配 + 国外」的客户，培育项目线落成内贸 / 个人自持，被当成人标的，转让框默认方向偏内贸）
  if (!p.assignMode || !(await 分配方式认名([3, 4], db)).includes(p.assignMode)) return false;
  const 负责人线 = p.ownerId ? (await db.entMember.findUnique({ where: { userId: p.ownerId }, select: { line: true } }))?.line : null;
  return p.bizLine === (负责人线 === "内贸" || 负责人线 === "外贸" ? 负责人线 : "内贸");
}

export async function 项目目标线(projectId: string, 方向线: 线名 | null, 自动: boolean, db: Db = prisma): Promise<目标线> {
  const p = await 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { bizLine: true, ownerId: true, assignMode: true, customer: { select: { bizLine: true } } } }));
  const 项目线 = (p?.bizLine === "内贸" || p?.bizLine === "外贸") && !(await 项目线是推的(p, p.customer?.bizLine, db)) ? p.bizLine : null;
  const 客户线 = p?.customer?.bizLine === "内贸" || p?.customer?.bizLine === "外贸" ? p.customer.bizLine : null;
  // 两个标签都标了又相反：说不清听谁的，不硬分（1212A-70f）
  if (项目线 && 客户线 && 项目线 !== 客户线) return { 线: null, 按库: false, 标签冲突: { 项目: 项目线, 客户: 客户线 } };
  if (项目线) return { 线: 项目线, 按库: false };
  // 项目没标（空）：用客户的标签（1212A-70f）；项目标了「暂不分配」：自动分配也先用客户的标签（1212A-70i，不然会连客户一起转到别线），手动指定照旧不拦
  if (客户线 && (p?.bizLine !== "暂不分配" || 自动)) return { 线: 客户线, 按库: false };
  if (自动) return { 线: 方向线, 按库: false };
  return { 线: null, 按库: p?.bizLine !== "暂不分配" };
}

export const 标签冲突话 = (c: { 项目: 线名; 客户: 线名 }) => `这个项目标的是${c.项目}线，所在客户标的是${c.客户}线，两边对不上，分不了：请先把项目和客户的业务线改成同一条`;

export async function 项目分配跨线问题(userId: string, projectId: string, 方向线: 线名 | null, 自动: boolean, db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return null;
  const 目标 = await 项目目标线(projectId, 方向线, 自动, db);
  if (目标.标签冲突) return 标签冲突话(目标.标签冲突);
  if (目标.线) return 同线话(目标.线, 接手人对线(o, userId, 目标.线), "项目");
  return 目标.按库 ? 项目跨线问题(userId, [projectId], db, o) : null;
}

/** 自动挑人前：候选只留同线的人（目标线 null 不筛） */
export async function 自动候选只留同线(人们: readonly string[], projectId: string, 方向线: 线名 | null, db: Db = prisma, org?: 组织 | null): Promise<string[]> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return [...人们];
  const { 线 } = await 项目目标线(projectId, 方向线, true, db);
  return 只留同线(人们.map((id) => ({ id })), o, 线, true).map((x) => x.id);
}


/**
 * 销售、销售管理、条线总管理把客户 / 项目的业务线改成别线（1212A-70 二，E-1246-回）：旧线 = 库里标签，空的按负责人取法（同对象的线）。
 * 没改线 / 改成自己的线 / 改成暂不分配 / 系统管理员、市场管理 = 放行；从暂不分配改过去也拦。放行 = null
 */
export async function 改成别线问题(我: string, 旧: { bizLine?: string | null; ownerId: string | null; 在公海?: boolean; 公海前负责人们?: readonly (string | null)[] }, 新线: string | null | undefined, 对象: "客户" | "项目", org?: 组织 | null): Promise<string | null> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o || 新线 === undefined || 新线 === null) return null;
  return 改成别线话(受线管的线(o, 我), 对象的线(旧, o) ?? (旧.bizLine === "内贸" || 旧.bizLine === "外贸" ? 旧.bizLine : null), 新线, 对象);
}
