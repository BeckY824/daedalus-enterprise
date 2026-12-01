/** 市场视角的读库部分：认人、圈、等我拍板的市场复核。规矩在 market-view.ts */
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "./soft-delete-core";
import { 能看项目, 权限项目选, 带已加入 } from "./permissions";
import { 企业版 } from "./switch";
import { 读组织 } from "./org";
import { 读市场成员们 } from "./market-db";
import { 能市场复核, 市场复核要读的, type 组织 } from "./org-core";
import { 并入留下项目 } from "./visibility";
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
    select: { projectId: true, project: { select: 市场复核要读的 } },
  }));
  return new Set(行.filter((v) => 能市场复核(org, 我, v.project)).map((v) => v.projectId));
}

/**
 * 详情页、收藏、搜索、提醒链接问：这条我（市场视角）是不是只能在列表看进度、不能进详情。不是市场视角 = false。
 * p 不传就自己查（负责人、公海、我是不是已加入）
 */
export async function 市场进不了详情(我: string, projectId: string, p?: { ownerId: string; pooledAt: Date | null; 已加入?: readonly string[] }): Promise<boolean> {
  const 身份 = await 读市场身份(我);
  if (!身份) return false;
  const 项 = p ?? await 看全部(async () => {
    const r = await prisma.project.findUnique({
      where: { id: projectId },
      select: { ownerId: true, pooledAt: true, members: { where: { userId: 我, inviteStatus: "JOINED" }, select: { userId: true } } },
    });
    return r ? { ownerId: r.ownerId, pooledAt: r.pooledAt, 已加入: r.members.map((m) => m.userId) } : null;
  });
  if (!项) return false;
  const 复核 = (await 等我复核的(我, 身份.org, [projectId])).has(projectId);
  return 市场挡详情(身份.org, 我, 身份.成员集, 项, 复核);
}

/** 一批项目里哪些我（市场视角）进不了详情：搜索结果、提醒、收藏一次筛完 */
export async function 市场进不了详情的(我: string, projectIds: string[]): Promise<Set<string>> {
  const 身份 = await 读市场身份(我);
  if (!身份 || !projectIds.length) return new Set();
  const ids = [...new Set(projectIds)];
  // 分段查（F-057）：公海页一屏可带上千个项目，整串 in 过 SQLite 参数上限
  const 行: { id: string; ownerId: string; pooledAt: Date | null; members: { userId: string }[] }[] = [];
  const 复核 = new Set<string>();
  for (let i = 0; i < ids.length; i += 400) {
    const 段 = ids.slice(i, i + 400);
    const [r, f] = await Promise.all([
      看全部(() => prisma.project.findMany({
        where: { id: { in: 段 } },
        select: { id: true, ownerId: true, pooledAt: true, members: { where: { userId: 我, inviteStatus: "JOINED" }, select: { userId: true } } },
      })),
      等我复核的(我, 身份.org, 段),
    ]);
    行.push(...r);
    for (const x of f) 复核.add(x);
  }
  const out = new Set<string>();
  for (const r of 行) {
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
type 被遮身份 = { 种: "市场"; org: 组织; 成员集: Set<string>; 圈: string[] } | { 种: "部门"; org: 组织 };
const 读被遮身份 = cache(async (我: string): Promise<被遮身份 | null> => {
  if (!企业版()) return null;
  const org = await 读组织();
  const 成员集 = await 读市场成员们(org);
  const 视角 = 市场视角of(org, 我, 成员集);
  if (视角) return { 种: "市场", org, 成员集, 圈: 市场圈(org, 我, 视角) };
  return 部门市场无市场角色(org, 我, 成员集) ? { 种: "部门", org } : null;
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
      : !能看项目(我, p, 身.org);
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
  return out;
}
