/**
 * 通知里写明是哪位客户 / 哪条线索（T-1546）。名字一律走 notice-mask 的叫法（自带遮号），不带手机号、微信号。
 * 查不到（已删）就回空串，调用处退回原来那句。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { notify } from "./notify"; import { 打得开链接的 } from "./notice-open";
import { 分段查 } from "@/lib/sql-chunk";
import { 通知里的客户名, 通知里的项目名 } from "@/lib/biz-core/notice-mask";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 北京时刻话 } from "@/lib/biz-core/cn-workday";

const 客户列 = { id: true, name: true, shortName: true, customerNo: true } as const;

/** 「：客户名」；查不到回空串 */
export async function 客户名尾(customerId: string | null | undefined): Promise<string> {
  if (!customerId) return "";
  const c = await 看全部(() => prisma.customer.findFirst({ where: { id: customerId }, select: 客户列 }));
  return c ? `：${通知里的客户名(c)}` : "";
}

export type 目标 = { kind: string; targetId: string };

/**
 * 几条线索的「：甲、乙、丙 等 N 条」和只有一条时的详情链接。
 * 公海：已经进了公海的，名字按公海那套打码。链接只给还归收信人的场合用，由调用处决定。
 */
export async function 线索清单(行们: readonly 目标[], 公海 = false): Promise<{ 段: string; link: string | null }> {
  const 号 = (kind: string) => 行们.filter((r) => r.kind === kind).map((r) => r.targetId);
  const 名 = await 看全部(async () => new Map<string, string>([
    ...(await 分段查(号("customer"), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 客户列 }))).map((c) => [`customer:${c.id}`, 通知里的客户名(c)] as const),
    ...(await 分段查(号("project"), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customer: { select: 客户列 } } }))).map((p) => [`project:${p.id}`, 通知里的项目名(p.name, p.customer)] as const),
  ]));
  const 有 = 行们.flatMap((r) => { const n = 名.get(`${r.kind}:${r.targetId}`); return n ? [公海 ? 公海名打码(n, true) : n] : []; });
  if (!有.length) return { 段: "", link: null };
  const [首] = 行们;
  return {
    段: `：${有.slice(0, 3).join("、")}${行们.length > Math.min(有.length, 3) ? ` 等 ${行们.length} 条` : ""}`,
    link: 行们.length === 1 ? `/${首.kind === "customer" ? "customers" : "projects"}/${首.targetId}` : null,
  };
}

/** 再次新建申请内容里的客户名：建档向导交 { 客户: {…} }，手工建档最外层就是客户。全称空用简称；都没有、内容被截断读不出 = null */
export function 申请内容里的客户名(payload: string | null): string | null {
  type 客 = { name?: unknown; shortName?: unknown };
  try {
    const p = JSON.parse(payload || "{}") as (客 & { 客户?: 客 }) | null;
    const c = p?.客户 ?? p;
    return [c?.name, c?.shortName].map((x) => (typeof x === "string" ? x.trim() : "")).find(Boolean) ?? null;
  } catch {
    return null;
  }
}

/** 再次新建审批的正文：申请人填的客户名（没带过来就不写）和申请时刻；不写号码 */
export function 再建正文(payload: string | null, 时刻: Date): string {
  const 名 = 申请内容里的客户名(payload);
  return [名 ? `客户：${通知里的客户名({ name: 名 })}` : "", `申请时间：${北京时刻话(时刻)}`].filter(Boolean).join("；");
}

/** 和这条台账同一次挂起的几条（同一人、同一时刻写进去的） */
export async function 同批待审批(首行id: string): Promise<目标[]> {
  const 首 = await prisma.entReleaseCap.findUnique({ where: { id: 首行id }, select: { userId: true, createdAt: true, kind: true, targetId: true } });
  if (!首) return [];
  return prisma.entReleaseCap.findMany({ where: { userId: 首.userId, createdAt: 首.createdAt, status: "待审批" }, select: { kind: true, targetId: true } });
}

/** 合并撤回：这一次合并时收过「已并入」的人再收一条（同一对项目以前并过的那几轮不算），去掉撤的人和另有通知的（原负责人、不发、提了异议的） */
export async function 告诉收过已并入的(要: { mergeId: string; 原负责人: string; 撤人?: string; 不发?: readonly string[]; 谁撤: string; A: { id: string; name: string }; B: { id: string; name: string }; 终止?: readonly { objectorUserId: string }[] }, kind: string): Promise<void> {
  const 尾 = `:${要.B.id}:${要.A.id}:`;
  const 单 = await prisma.entCustomerMerge.findUnique({ where: { id: 要.mergeId }, select: { at: true } });
  if (!单) return;
  const 行 = await prisma.entNotice.findMany({ where: { createdAt: { gte: 单.at }, OR: [{ dedupeKey: { startsWith: `merge-project${尾}` } }, { dedupeKey: { startsWith: `merge-project-a${尾}` } }] }, select: { userId: true } });
  const 收 = [...new Set(行.map((x) => x.userId))].filter((u) => u !== 要.撤人 && u !== 要.原负责人 && !要.不发?.includes(u) && !要.终止?.some((t) => t.objectorUserId === u));
  if (!收.length) return;
  await notify(收, {
    kind,
    title: `项目「${要.B.name}」已撤回合并`,
    body: `${要.谁撤}撤回了把项目「${要.B.name}」并进「${要.A.name}」的合并，「${要.B.name}」已拆回。`,
    link: `/projects/${要.B.id}`,
    key: `merge-project-undone:${要.mergeId}`,
  });
}

/**
 * 客户合并撤回：这一次合并时收过「已并入」的人（合并后通知）和发起合并申请的人再收一条，撤的人自己、停用的人不发。
 * 两家分开判打不打得开：打不开的那家不写名字、不给链接。
 * 键和 撤回合并告知同意人 同一个：点过同意的那几位已收到带项目去向的那条，notify 按人＋键去重，不会收两条
 */
export async function 告诉收过客户并入的(mergeId: string, 撤: { id: string; name: string }, kind: string): Promise<void> {
  const 单 = await prisma.entCustomerMerge.findUnique({ where: { id: mergeId }, select: { at: true, fromId: true, intoId: true } });
  if (!单) return;
  const 行 = await prisma.entNotice.findMany({ where: { createdAt: { gte: 单.at }, dedupeKey: { startsWith: `merge:${单.fromId}:${单.intoId}:` } }, select: { userId: true } });
  const 申请 = await prisma.entMergeRequest.findFirst({ where: { mergeId }, select: { byUserId: true } });
  const 们 = [...new Set([...行.map((x) => x.userId), ...(申请 ? [申请.byUserId] : [])])].filter((u) => u !== 撤.id);
  const 收 = (await 分段查(们, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }))).map((u) => u.id);
  if (!收.length) return;
  const 客 = new Map((await 看全部(() => prisma.customer.findMany({ where: { id: { in: [单.fromId, 单.intoId] } }, select: 客户列 }))).map((c) => [c.id, 通知里的客户名(c)]));
  const B = 客.get(单.fromId) ?? "", A = 客.get(单.intoId) ?? "";
  const 开B = await 打得开链接的(收, `/customers/${单.fromId}`), 开A = await 打得开链接的(收, `/customers/${单.intoId}`);
  for (const u of 收) {
    const 见B = 开B.has(u), 见A = 开A.has(u);
    await notify([u], {
      kind,
      title: 见B ? `「${B}」已撤回合并` : 见A ? `并进「${A}」的一位客户已撤回合并` : "一次客户合并已撤回",
      body: `${撤.name} 撤回了把${见B ? `「${B}」` : "一位客户"}并进${见A ? `「${A}」` : "另一位客户"}的合并，两家客户已各归各。`,
      link: 见B ? `/customers/${单.fromId}` : 见A ? `/customers/${单.intoId}` : null,
      key: `merge-undo:${mergeId}`,
    });
  }
}

/** 无效原因那条指的是哪条线索 / 哪位客户；认不出回空串 */
export async function 原因对象名尾(对象: { 实体: string; id: string } | undefined, 公海: boolean): Promise<string> {
  if (!对象) return "";
  const 名 = await 看全部(async () => {
    if (对象.实体 === "Customer") {
      const c = await prisma.customer.findFirst({ where: { id: 对象.id }, select: 客户列 });
      return c ? 通知里的客户名(c) : "";
    }
    if (对象.实体 === "Project") {
      const p = await prisma.project.findFirst({ where: { id: 对象.id }, select: { name: true, customer: { select: 客户列 } } });
      return p ? 通知里的项目名(p.name, p.customer) : "";
    }
    if (对象.实体 === "Lead") {
      const l = await prisma.lead.findFirst({ where: { id: 对象.id }, select: { name: true } });
      return l?.name ? 通知里的客户名({ name: l.name }) : "";
    }
    return "";
  });
  return 名 ? `：${公海 ? 公海名打码(名, true) : 名}` : "";
}
