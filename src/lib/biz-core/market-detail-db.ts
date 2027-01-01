/** 市场视角进不进得了详情（读库部分） */
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 初判代判者, 能市场复核, 市场复核要读的, type 组织 } from "@/lib/project-core/org-core";
import { 市场视角of, 市场圈, 市场挡详情, type 市场视角 } from "@/lib/biz-core/market-view-core";
import { 无效交给 } from "@/lib/biz-core/lead-verify-route";

export type 市场身份 = { 视角: 市场视角; 圈: string[]; org: 组织; 成员集: Set<string> };

/** 这个人在项目页 / 渠道看板算哪种市场视角；不是企业版、不是市场角色 = null */
export const 读市场身份 = cache(async (我: string): Promise<市场身份 | null> => {
  if (!有规矩("渠道")) return null;
  const org = await 读组织();
  const 成员集 = await 读市场成员们(org);
  const 视角 = 市场视角of(org, 我, 成员集);
  return 视角 ? { 视角, 圈: 市场圈(org, 我, 视角), org, 成员集 } : null;
});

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
