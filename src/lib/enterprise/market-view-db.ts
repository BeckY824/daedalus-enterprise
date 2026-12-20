/** 市场视角的读库部分：认人、圈、等我拍板的市场复核。规矩在 market-view.ts */
import { 创建人算市场成员 } from "./creator-market";
import { cache } from "react";
import { prisma, defaultClient } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 看已删 } from "./soft-delete-core";
import { 能看项目, 权限项目选, 带已加入, 有, 能看全部, 兼读全部, 市场管理看的下级, 看得到的全部下级 } from "./permissions";
import { 隔级才看得到 } from "./cross-level-view";
export { 隔级才看得到 }; // 项目详情 load.ts 从这里取，和 被遮项目们 同一判定
import { 企业版 } from "./switch";
import { 读组织 } from "./org";
import { 读市场成员们 } from "./market-db";
import { 初判代判者, 能市场复核, 市场复核要读的, 是市场成员of, 管理员类别们of, 实线下属, type 组织 } from "./org-core";
import { 并入留下项目 } from "./visibility";
import { 停用直属下属们, 是停用直属上级 } from "./offboard-scope";
import { 市场视角of, 市场圈, 市场挡详情, 部门市场无市场角色, type 市场视角 } from "./market-view";
import { 无效交给 } from "@/lib/project/lead-verify";

export type 市场身份 = { 视角: 市场视角; 圈: string[]; org: 组织; 成员集: Set<string> };

/** 这个人在项目页 / 渠道看板算哪种市场视角；不是企业版、不是市场角色 = null */
export const 读市场身份 = cache(async (我: string): Promise<市场身份 | null> => {
  if (!企业版()) return null;
  const org = await 读组织();
  const 成员集 = await 读市场成员们(org);
  const 视角 = 市场视角of(org, 我, 成员集);
  return 视角 ? { 视角, 圈: 市场圈(org, 我, 视角), org, 成员集 } : null;
});

/** 圈里的人建的项目被合并走后留下的那几个项目（市场项目条件 的 并入，E-575 同类）；不是市场视角 = 空。同一请求内算一次 */
export const 读市场并入项目 = cache(async (我: string): Promise<string[]> => {
  const 身份 = await 读市场身份(我);
  return 身份 ? 看全部(() => 并入留下项目(prisma, 身份.圈)) : [];
});

/** 停用（离职）直属下级编号（T-0565，仅市场管理；纯内存、随 读市场身份 同请求内算一次）：并进 市场项目条件，项目页看得到他们建的、没交接走的项目 */
export const 读市场停用建 = cache(async (我: string): Promise<string[]> => {
  const 身份 = await 读市场身份(我);
  return 身份 ? 停用直属下属们(身份.org, 我) : [];
});

/** 项目详情用（include 里的 logs 带的是最近几条，不一定含离职交接痕）：只有「我是创建人（停用者）的直属上级」才要看交接痕，才查库；别的人回空数组（能看项目 那条路径不看它） */
export async function 读离职交接自(org: 组织 | null, 我: string, p: { id: string; creatorId: string | null }): Promise<string[]> {
  if (!org || !是停用直属上级(org, 我, p.creatorId)) return [];
  return (await 看全部(() => defaultClient.projectNodeLog.findMany({ where: { projectId: p.id, kind: "transfer", reason: { startsWith: "离职交接" } }, select: { fromOwnerId: true } }))).flatMap((l) => (l.fromOwnerId ? [l.fromOwnerId] : []));
}

/** 我自己建的项目被合并走后留下的那几个项目（按部门认的市场成员没有市场身份，读市场并入项目 给空，这里直接按本人算）。同一请求内算一次 */
export const 读本人并入项目 = cache(async (我: string): Promise<string[]> => 看全部(() => 并入留下项目(prisma, [我])));

/** 是不是按部门认的市场成员、没有市场角色（P-看-17 / X-165，market-view.ts 部门市场无市场角色）；不是企业版 = false */
export async function 是部门市场无市场角色(我: string): Promise<boolean> {
  if (!企业版()) return false;
  const org = await 读组织();
  return 部门市场无市场角色(org, 我, await 读市场成员们(org));
}

/** 等「市场复核」、我是市场管理能拍板的那几条（只看进度的例外：复核要进详情） */
export async function 等我复核的(我: string, org: 组织, projectIds?: string[]): Promise<Set<string>> {
  // 规则关了「市场复核」或没有市场管理时，存着的「市场复核」实际按总管理终判走（lead-verify.ts 实际待），不给例外。
  // 谁能拍按 能市场复核（11-05：建线索的人或他的直属市场管理；11-18 补客户创建人、无主线索复核人、系统管理员兜底）
  if ((await 无效交给(org)) !== "市场复核") return new Set();
  const 行 = await 看全部(() => prisma.entLeadVerify.findMany({
    where: { pending: "市场复核", ...(projectIds ? { projectId: { in: projectIds } } : {}), project: { pooledAt: null, result: null } },
    select: { projectId: true, verifiedById: true, verifyNote: true, project: { select: 市场复核要读的 } },
  }));
  return new Set(行.filter((v) => 能市场复核(org, 我, { ...v.project, 代判人: 初判代判者(v) })).map((v) => v.projectId));
}

/**
 * 详情页、收藏、搜索、提醒链接问：这条我（市场视角）是不是只能在列表看进度、不能进详情。不是市场视角 = false。
 * p 不传就自己查（负责人、公海、我是不是已加入）
 */
export async function 市场进不了详情(我: string, projectId: string, p?: { ownerId: string; pooledAt: Date | null; 已加入?: readonly string[]; creatorId?: string | null }): Promise<boolean> {
  const 身份 = await 读市场身份(我);
  if (!身份) return false;
  // 自己建的项目一定能进详情（只读，E-846）：传了创建人就直接认，没传的下面查
  if (p?.creatorId === 我 && 创建人算市场成员(身份.org, 我)) return false;
  const 项 = p ?? await 看全部(async () => {
    const r = await prisma.project.findUnique({
      where: { id: projectId },
      select: { ownerId: true, pooledAt: true, creatorId: true, members: { where: { userId: 我, inviteStatus: "JOINED" }, select: { userId: true } } },
    });
    return r ? { ownerId: r.ownerId, pooledAt: r.pooledAt, creatorId: r.creatorId, 已加入: r.members.map((m) => m.userId) } : null;
  });
  if (!项) return false;
  if (项.creatorId === 我 && 创建人算市场成员(身份.org, 我)) return false;
  const 复核 = (await 等我复核的(我, 身份.org, [projectId])).has(projectId);
  return 市场挡详情(身份.org, 我, 身份.成员集, 项, 复核);
}

/** 一批项目里哪些我（市场视角）进不了详情：搜索结果、提醒、收藏一次筛完 */
export async function 市场进不了详情的(我: string, projectIds: string[]): Promise<Set<string>> {
  const 身份 = await 读市场身份(我);
  if (!身份 || !projectIds.length) return new Set();
  const ids = [...new Set(projectIds)];
  // 分段查（F-057）：公海页一屏可带上千个项目，整串 in 过 SQLite 参数上限
  const 行: { id: string; ownerId: string; pooledAt: Date | null; creatorId: string; members: { userId: string }[] }[] = [];
  const 复核 = new Set<string>();
  for (let i = 0; i < ids.length; i += 400) {
    const 段 = ids.slice(i, i + 400);
    const [r, f] = await Promise.all([
      看全部(() => prisma.project.findMany({
        where: { id: { in: 段 } },
        select: { id: true, ownerId: true, pooledAt: true, creatorId: true, members: { where: { userId: 我, inviteStatus: "JOINED" }, select: { userId: true } } },
      })),
      等我复核的(我, 身份.org, 段),
    ]);
    行.push(...r);
    for (const x of f) 复核.add(x);
  }
  const out = new Set<string>();
  for (const r of 行) {
    if (r.creatorId === 我 && 创建人算市场成员(身份.org, 我)) continue;
    if (市场挡详情(身份.org, 我, 身份.成员集, { ownerId: r.ownerId, pooledAt: r.pooledAt, 已加入: r.members.map((m) => m.userId) }, 复核.has(r.id))) out.add(r.id);
  }
  return out;
}

/**
 * 被遮的沟通（P-看-20，E-497；11-28 口径 A；11-30 E-585 改按记录人分：别人记的遮，本人记的不遮）：同一把尺 = 「这条项目我进不进得去详情」。
 * 市场视角（市场成员、市场管理）：市场挡详情（负责人不在圈里、我没进组、不在公海、不是等我拍板的市场复核）；
 * 按部门认的市场成员、没有市场角色（P-看-17）：不在公海、能看项目 不过；别的角色一律不遮。
 * 读项目行时连回收站里的项目一起读（挂在已删项目上、记在客户名下的沟通照旧按负责人遮，客户页、客户列表、左侧名单同口径）。
 */
type 被遮身份 = { 种: "市场"; org: 组织; 成员集: Set<string>; 圈: string[] } | { 种: "部门"; org: 组织 } | { 种: "兼"; org: 组织 };
const 读被遮身份 = cache(async (我: string): Promise<被遮身份 | null> => {
  if (!企业版()) return null;
  const org = await 读组织();
  const 成员集 = await 读市场成员们(org);
  const 视角 = 市场视角of(org, 我, 成员集);
  if (视角) return { 种: "市场", org, 成员集, 圈: 市场圈(org, 我, 视角) };
  if (部门市场无市场角色(org, 我, 成员集)) return { 种: "部门", org };
  // 兼了销售管理等的市场管理（不是市场视角）：只遮「隔级建的」那一类（cross-level-view.ts，E-1292 / E-1293）；系统管理员 / 教练看全部的不遮
  return 有(org, 我, ["marketing_mgr"]) && !能看全部({ id: 我 }, org) && !兼读全部({ id: 我 }, org) ? { 种: "兼", org } : null;
});

/** 这批项目里哪些我（市场视角 / 部门市场）进不了详情、该遮沟通。不是这两种人 = 空集，不读项目 */
export async function 被遮项目们(我: { id: string; role?: string | null }, projectIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(projectIds)];
  if (!ids.length) return out;
  const 身 = await 读被遮身份(我.id);
  if (!身) return out;
  const 行 = await 看全部(() => 看已删(() => prisma.project.findMany({ where: { id: { in: ids } }, select: { id: true, ...权限项目选 } })));
  const 复核 = 身.种 === "市场" ? await 等我复核的(我.id, 身.org, ids) : null;
  for (const r of 行) {
    const p = 带已加入(r);
    if (r.pooledAt) continue;
    const 挡 = 身.种 === "市场"
      ? 市场挡详情(身.org, 我.id, 身.成员集, { ownerId: r.ownerId, pooledAt: r.pooledAt, 已加入: p.已加入 }, 复核!.has(r.id))
      : 身.种 === "兼" ? 隔级才看得到(我, p, 身.org)
      : !能看项目(我, { ...p, creatorId: null }, 身.org); // 去掉创建人那条路径：E-846 只给项目详情，客户页沟通照 P-看-20 遮
    if (挡) out.add(r.id);
  }
  return out;
}

/** 给 where 用：这批项目里被遮的那几个上、别人记的沟通（E-585：记录人 = 我的不遮）。没有被遮的 = null（不加条件） */
export async function 被遮沟通条件(我: { id: string; role?: string | null }, projectIds: readonly string[]): Promise<Prisma.FollowUpWhereInput | null> {
  const 遮 = await 被遮项目们(我, projectIds);
  return 遮.size ? { ownerId: { not: 我.id }, projectNode: { projectId: { in: [...遮] } } } : null;
}

/**
 * 不知道是哪批项目时用（AI 跨客户搜沟通、首页 AI 我的跟进）：保守的子查询写法，宁可多遮不漏。不是这两种人 = null
 * - 市场视角：负责人不在圈里、没进组、不在公海的项目上的沟通都遮（等我拍板的市场复核那几条也遮）
 * - 部门市场（P-看-17）：只遮「自己建的、已分给别人、没进组、不在公海」的项目上的沟通；
 *   不按「非自己负责」一刀切，免得兼销售管理 / 条线总管理、按部门认下属项目点得进详情的人，在这两处被多遮
 */
export async function 被遮沟通条件宽(我: string): Promise<Prisma.FollowUpWhereInput | null> {
  const 身 = await 读被遮身份(我);
  if (!身) return null;
  const 没进组 = { members: { none: { userId: 我, inviteStatus: "JOINED" as const } } };
  // 兼角色：隔级（非直属）下属建的、负责人不是我也不是我看得到的下属、没进组；条线 / 按线范围内的也一并遮（宁可多遮，逐条的入口按 被遮项目们 精确判）
  if (身.种 === "兼") {
    const 直 = new Set(实线下属(身.org, 我, 1));
    const 隔 = [...市场管理看的下级(身.org, 我)].filter((x) => !直.has(x));
    if (!隔.length) return null;
    return { ownerId: { not: 我 }, projectNode: { is: { project: { is: { pooledAt: null, OR: 隔.map((x) => ({ creatorId: x })), AND: [我, ...看得到的全部下级(身.org, 我)].map((x) => ({ ownerId: { not: x } })), ...没进组 } } } } };
  }
  const 项目条件: Prisma.ProjectWhereInput = 身.种 === "市场"
    ? { pooledAt: null, ownerId: { notIn: 身.圈 }, ...没进组 }
    : { pooledAt: null, creatorId: 我, ownerId: { not: 我 }, ...没进组 };
  // E-585：只遮别人记的，记录人 = 我的照常给（ownerId 非空）
  return { ownerId: { not: 我 }, projectNode: { is: { project: { is: 项目条件 } } } };
}

/**
 * 逐条判用（客户列表、左侧名单「最近一句」）：这几条沟通里哪些被遮。挂的项目直接从 FollowUpProject 读（不走 select 嵌套：
 * 软删扩展会把已删项目的嵌套关联滤成 null，判成不遮，和客户页对不上）。不是这两种人不读库
 */
export async function 被遮的沟通们(我: { id: string; role?: string | null }, followUpIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!followUpIds.length || !(await 读被遮身份(我.id))) return out;
  const [挂, 本人记的] = await Promise.all([
    看全部(() => 看已删(() => prisma.followUpProject.findMany({ where: { followUpId: { in: [...followUpIds] } }, select: { followUpId: true, projectId: true } }))),
    // E-585：记录人 = 我的不遮（取记录人单独查，不走 select 嵌套，同上）
    看全部(() => 看已删(() => prisma.followUp.findMany({ where: { id: { in: [...followUpIds] }, ownerId: 我.id }, select: { id: true } }))),
  ]);
  const 自己的 = new Set(本人记的.map((x) => x.id));
  const 遮 = await 被遮项目们(我, 挂.map((x) => x.projectId));
  for (const x of 挂) if (遮.has(x.projectId) && !自己的.has(x.followUpId)) out.add(x.followUpId);
  // E-745：有市场角色的人对自己（市场管理含直属下级）创建的客户不遮非导入沟通；导入旧跟进保持基线不变
  if (out.size) {
    const 创建人们 = await 市场可全看创建人们(我.id);
    if (创建人们) {
      const 遮ids = [...out];
      const 跟进们 = await 分段查(遮ids, (段) => 看全部(() => 看已删(() => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }))));
      const 客户ids = [...new Set(跟进们.map((f) => f.customerId))];
      const 创们 = await 分段查(客户ids, (段) => 看全部(() => defaultClient.customerCreator.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, userId: true } })));
      const 全看客 = new Set(创们.filter((c) => 创建人们.has(c.userId)).map((c) => c.customerId));
      const 候选ids = 跟进们.filter((f) => 全看客.has(f.customerId)).map((f) => f.id);
      if (候选ids.length) {
        const 导入 = await 是导入旧跟进们(候选ids);
        for (const id of 候选ids) if (!导入.has(id)) out.delete(id);
      }
    }
  }
  return out;
}

/**
 * Even E-745：有市场角色的人（渠道运营 channel_ops、市场管理 marketing_mgr，复用 是市场成员of + P-看-04 实线下属 1 级；E-1226 第二步不放宽这一处：Even E-753「手下」= 直属下级，隔级 / 虚线下属建的客户沟通照旧遮）
 * 对自己（市场管理含直属下级）创建的客户，返回允许全看客户名下沟通和项目历史的创建人集合；不是市场成员 = null。
 */
export const 市场可全看创建人们 = cache(async (我: string): Promise<Set<string> | null> => {
  if (!企业版()) return null;
  const org = await 读组织();
  if (!是市场成员of(org, 我)) return null;
  const 们 = new Set([我]);
  if (管理员类别们of(org, 我).has("市场管理")) {
    for (const sub of 实线下属(org, 我, 1)) 们.add(sub);
  }
  return 们;
});

/** 这位市场成员能不能全看这位客户名下（非导入）沟通与项目历史（Even E-745） */
export const 是市场创建全看客户 = cache(async (我: string, customerId: string): Promise<boolean> => {
  const 创建人们 = await 市场可全看创建人们(我);
  if (!创建人们) return false;
  const c = await 看全部(() => defaultClient.customerCreator.findUnique({ where: { customerId }, select: { userId: true } }));
  return !!c && 创建人们.has(c.userId);
});

/**
 * 认出「导入带进来的旧跟进」（enterprise-import/apply.ts 写进来的）：
 * 对照表 EntExternalRef（entity = followup）或导入记录 EntImportRow（entity = followup, kind = create）。
 * 两张表都有 (entity, targetId) 索引（prisma/schema.prisma）。
 */
export async function 是导入旧跟进们(followUpIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(followUpIds)];
  if (!ids.length) return out;
  const [refs, rows] = await Promise.all([
    分段查(ids, (段) => 看全部(() => defaultClient.entExternalRef.findMany({ where: { entity: "followup", targetId: { in: 段 } }, select: { targetId: true } }))),
    分段查(ids, (段) => 看全部(() => defaultClient.entImportRow.findMany({ where: { entity: "followup", kind: "create", targetId: { in: 段 } }, select: { targetId: true } }))),
  ]);
  for (const r of refs) out.add(r.targetId);
  for (const r of rows) out.add(r.targetId);
  return out;
}

/** 某位客户名下非导入的跟进 id（没删的；按 customerId + deletedAt 索引 + 两张导入表索引） */
export async function 客户非导入跟进ids(customerId: string): Promise<string[]> {
  const rows = await 看全部(() => defaultClient.$queryRawUnsafe<{ id: string }[]>(
    `SELECT f."id" AS id FROM "FollowUp" f
     WHERE f."customerId" = ?
       AND f."deletedAt" IS NULL
       AND NOT EXISTS (SELECT 1 FROM "EntExternalRef" r WHERE r."entity" = 'followup' AND r."targetId" = f."id")
       AND NOT EXISTS (SELECT 1 FROM "EntImportRow" ir WHERE ir."entity" = 'followup' AND ir."kind" = 'create' AND ir."targetId" = f."id")`,
    customerId,
  ));
  return rows.map((r) => r.id);
}

/** 这几位创建人名下客户的所有非导入跟进 id（没删的；跨客户 AI 条件用） */
export async function 创建人们客户非导入跟进ids(creatorIds: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const 段 of 分片(creatorIds, 400)) {
    const 占位 = 段.map(() => "?").join(", ");
    const rows = await 看全部(() => defaultClient.$queryRawUnsafe<{ id: string }[]>(
      `SELECT f."id" AS id FROM "FollowUp" f
       JOIN "CustomerCreator" cc ON cc."customerId" = f."customerId"
       WHERE cc."userId" IN (${占位})
         AND f."deletedAt" IS NULL
         AND NOT EXISTS (SELECT 1 FROM "EntExternalRef" r WHERE r."entity" = 'followup' AND r."targetId" = f."id")
         AND NOT EXISTS (SELECT 1 FROM "EntImportRow" ir WHERE ir."entity" = 'followup' AND ir."kind" = 'create' AND ir."targetId" = f."id")`,
      ...段,
    ));
    for (const r of rows) out.push(r.id);
  }
  return [...new Set(out)];
}
