/**
 * 项目进程（T-0727，E-1519）：没有对接联系人的内部会议 / 准备 / 调查 / 下一步。
 * 只写 EntProjectNote 这一张表：项目、客户、沟通一个字不动，所以跟进计时、下一步时间、回收、有效跟进、自动推进都不受影响。
 * 谁能记 = 谁能在这个项目上记沟通；谁能看 = 谁能看这个项目的沟通（load.ts 传进来）。
 */
import { 记卡记号 } from "@/lib/enterprise/ai-card-once";
import { prisma } from "@/lib/prisma";
import { 能力, 能力表 } from "@/lib/capability";
import { 分段查 } from "@/lib/sql-chunk";
import { parseDateInput } from "@/lib/date-input";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能往项目记沟通 } from "@/lib/project/follow-needs-project";
import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";
import { 教练文字打码法 } from "@/lib/enterprise/name-mask";
import { 公海码换回, 打码不能存话 } from "@/lib/enterprise/pool-mask-restore";
import type { Prisma } from "@/generated/prisma";
import { 进程类型们, 本人可改分钟, 默认进程类型, type 进程行 } from "@/lib/project-core/process-note-words";

type 谁 = { id: string; role: string };
type 结果 = { ok: true; id: string } | { ok: false; error: string };
export type 进程输入 = { kind: string; content: string; occurredAt?: string };

const 不在了 = "这个项目已经不在了，刷新看看";

async function 能记(me: 谁, projectId: string): Promise<{ node: string; name: string; customerId: string } | { error: string }> {
  if (!能力(能力表.项目)) return { error: "项目进程是企业版的功能" };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, node: true, customerId: true, ownerId: true, pooledAt: true, result: true, awaitAssignAt: true } });
  if (!p) return { error: 不在了 };
  if (p.pooledAt) return { error: "这个项目在公海里，先领取再记" };
  if (p.result) return { error: `这个项目已经结束（${p.result}），不能记项目进程` };
  const [org, 组员] = await Promise.all([权限组织(), prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } })]);
  if (!能往项目记沟通(me, p, org, 组员?.inviteStatus)) return { error: "只有项目负责人、项目组成员、老板或主管能记" };
  return { node: p.node, name: p.name, customerId: p.customerId };
}

function 认内容(x: 进程输入): { kind: string; content: string } | { error: string } {
  const content = typeof x?.content === "string" ? x.content.trim() : "";
  if (!content) return { error: "请写做了什么、结论是什么" };
  if (content.length > 5000) return { error: "内容太长（最多 5000 字）" };
  if (!(进程类型们 as readonly string[]).includes(x.kind)) return { error: "请选进程类型" };
  return { kind: x.kind, content };
}

export async function 记项目进程(me: 谁, projectId: string, input: 进程输入, now: Date = new Date()): Promise<结果 & { 项目名?: string }> {
  const 项 = await 能记(me, projectId);
  if ("error" in 项) return { ok: false, error: 项.error };
  const 好 = 认内容(input);
  if ("error" in 好) return { ok: false, error: 好.error };
  // 时间和记沟通认同一套写法（墙钟按北京）
  const at = input.occurredAt ? parseDateInput(input.occurredAt) : now;
  if (!at) return { ok: false, error: "时间格式不对" };
  if (at.getTime() > now.getTime() + 60_000) return { ok: false, error: "时间不能晚于现在" };
  const 行 = await prisma.$transaction(async (tx) => {
    const 新 = await tx.entProjectNote.create({ data: { projectId, ...好, node: 项.node, ownerId: me.id, occurredAt: at, createdAt: now } });
    await 记卡记号(tx, me.id, { 记录: 新.id, 客户: 项.customerId, 项目: projectId, 进程: true }); // AI 卡只落一次（T-1361）
    return 新;
  });
  return { ok: true, id: 行.id, 项目名: 项.name };
}

/** 建项目带的那句话没有对接联系人（T-0727）：和建项目同一笔事务记成「下一步」进程。能不能建由建项目那一关管，这里不另判 */
export async function 建时记进程(tx: Pick<Prisma.TransactionClient, "entProjectNote">, x: { projectId: string; node: string; ownerId: string; content: string; occurredAt: Date }): Promise<void> {
  await tx.entProjectNote.create({ data: { ...x, kind: 默认进程类型 } });
}

const 改到 = (createdAt: Date) => new Date(createdAt.getTime() + 本人可改分钟 * 60_000);

export async function 改项目进程(me: 谁, id: string, content: string, now: Date = new Date()): Promise<结果 & { projectId?: string }> {
  const 行 = await prisma.entProjectNote.findUnique({ where: { id: String(id ?? "") } });
  if (!行) return { ok: false, error: "这条已经不在了，刷新看看" };
  if (行.ownerId !== me.id) return { ok: false, error: "只有记的本人能改" };
  if (now > 改到(行.createdAt)) return { ok: false, error: `记下超过 ${本人可改分钟} 分钟，不能再改` };
  const 项 = await 能记(me, 行.projectId);
  if ("error" in 项) return { ok: false, error: 项.error };
  const 好 = 认内容({ kind: 行.kind, content });
  if ("error" in 好) return { ok: false, error: 好.error };
  // 客户在公海时页面上是打码的样子：没动过的换回原文，码还在的不收，星号不进库
  const 存字 = await 公海码换回(好.content, 行.content, 项.customerId);
  if (存字 === null) return { ok: false, error: 打码不能存话 };
  await prisma.entProjectNote.update({ where: { id: 行.id }, data: { content: 存字, editedAt: now } });
  return { ok: true, id: 行.id, projectId: 行.projectId };
}

/**
 * 项目详情里给看哪些进程。范围 = 和沟通同一口径，由 load.ts 判好传进来：「全部」、「本人」（别人记的不给）、「无」。
 * 原负责人回避期内的收正文（T-0804）沿用沟通那一份判法。
 */
export async function 读项目进程(
  me: 谁, p: 进程项目, 范围: 进程范围,
  打码: (content: string) => string,
  能改: boolean, now: Date = new Date(),
): Promise<进程行[]> {
  return (await 读项目进程批(me, [{ p, 范围, 打码, 能改 }], now)).get(p.id) ?? [];
}

type 进程项目 = { id: string; ownerId: string; customerId: string; pooledAt?: Date | null };
export type 进程范围 = "全部" | "本人" | "无";

/** 只数看得到几条，不读正文：可见条件和 读项目进程批 同一套（冷却收起的那种照样算一条） */
export async function 数项目进程批(me: 谁, 项们: readonly { p: { id: string }; 范围: 进程范围 }[]): Promise<number> {
  if (!能力(能力表.项目)) return 0;
  const 数 = await Promise.all((["全部", "本人"] as const).map(async (范围) =>
    (await 分段查(项们.filter((x) => x.范围 === 范围).map((x) => x.p.id), (段) => prisma.entProjectNote.findMany({ where: { projectId: { in: 段 }, ...(范围 === "本人" ? { ownerId: me.id } : {}) }, select: { id: true } }))).length));
  return 数[0] + 数[1];
}

/** 一批项目一起取（X³ 用）：单个项目的页面也走这里。查询句数不随项目数涨；没有进程的项目不在结果里 */
export async function 读项目进程批(
  me: 谁, 项们: readonly { p: 进程项目; 范围: 进程范围; 打码: (content: string) => string; 能改: boolean }[],
  now: Date = new Date(),
): Promise<Map<string, 进程行[]>> {
  const 出 = new Map<string, 进程行[]>();
  if (!能力(能力表.项目)) return 出;
  const 按项目 = new Map(项们.filter((x) => x.范围 !== "无").map((x) => [x.p.id, x]));
  const 行们 = (await Promise.all((["全部", "本人"] as const).map((范围) =>
    分段查([...按项目.values()].filter((x) => x.范围 === 范围).map((x) => x.p.id), (段) => prisma.entProjectNote.findMany({ where: { projectId: { in: 段 }, ...(范围 === "本人" ? { ownerId: me.id } : {}) }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }] }))))).flat();
  if (!行们.length) return 出;
  const 挂 = new Map(行们.map((x) => {
    const { p } = 按项目.get(x.projectId)!;
    return [x.id, { 项目: p.id, 项目在公海: !!p.pooledAt, 项目客户: p.customerId, 项目客户在公海: false }];
  }));
  const 收 = await 冷却收起的沟通(me, 行们.map((x) => ({ id: x.id, ownerId: x.ownerId, customerId: 按项目.get(x.projectId)!.p.customerId, 写于: x.createdAt })), now, { 挂, 公海客户: new Set(), 有收回: true });
  const 名 = new Map((await 分段查([...new Set(行们.map((x) => x.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  // 教练（含兼教练）看别人客户的：手写的号也打，和项目页沟通正文同一判法，自己写的给全（T-1496）。认人整批只做一次
  const 教练打 = await 教练文字打码法(行们.filter((x) => x.ownerId !== me.id && !收.has(x.id)).map((x) => x.content), me.id);
  for (const x of 行们) {
    const { p, 打码, 能改 } = 按项目.get(x.projectId)!;
    const 行: 进程行 = {
      id: x.id, kind: x.kind, node: x.node, who: 名.get(x.ownerId) ?? "已不在的成员", content: 收.has(x.id) ? 冷却内容不显示 : x.ownerId === me.id ? 打码(x.content) : 教练打(打码(x.content), p.customerId), occurredAt: x.occurredAt.toISOString(),
      接手前: x.ownerId !== p.ownerId,
      ...(收.has(x.id) ? { 正文收起: true as const } : {}),
      ...(能改 && x.ownerId === me.id && !收.has(x.id) && now <= 改到(x.createdAt) ? { 可改到: 改到(x.createdAt).toISOString() } : {}),
      ...(x.editedAt ? { 已修改: true as const } : {}),
    };
    出.set(p.id, [...(出.get(p.id) ?? []), 行]);
  }
  return 出;
}
