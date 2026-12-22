/**
 * 历史留存项目划转（T-0219，E-1107 第 4 题、E-1111 第 5 题；表 EntLegacyTransfer，标记 Project.legacyAt）：
 * 搬迁留存、只作信息留存的项目，负责人发起「划到某个阶段 / 节点」申请，直属上级审核确认后才生效；
 * 生效时免必填、可到任意阶段（含往回退、跨阶段）、走节点写入收口（留节点变更 + 操作日志）。第一版不做批量。
 * - 标记 legacyAt 只由部署后的写入脚本 / 开关打（另起单、先报再写），本模块只读它；划转后标记不动（仍算留存）。
 * - 留存项目照旧纳入超时回收 / 提醒 / 统计：本模块不碰那些路径。待审核期间项目照常走超时（不像放回审批那样退出计时）。
 * - 审核人（现算，不认申请时存的人）：申请人的直属上级（在职）；没有 = 总管理（在职 director，不含申请人）；再没有 = 系统管理员。同 release-cap 的 找审批人，直接复用。
 * - 状态：待审核 → 已生效 / 已驳回 / 已撤回 / 已作废。同一项目同一时刻只有一条待审核；之后可再申请。没有自动到期（口径没给时限，见 PR 正文）。
 * - 作废（系统判）：项目已不是留存 / 已删 / 在公海 / 申请人不再是负责人 / 项目位置和申请时不同。批准那一刻也再核一遍。
 * - 两人同时审：updateMany 条件「仍是待审核」，先到的生效，后到的得「刚被处理过」。
 * 时钟：所有函数取 现在: Date 参数，测试注入固定时钟。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { 直属上级of, 是系统管理员of, type 组织 } from "./org-core";
import { 是系统管理员, type 谁 } from "./permissions";
import { 找审批人 } from "./release-cap";
import { notify } from "./notify";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 改项目节点 as 收口改节点 } from "@/lib/project/node-write";
import { 本套位置, 是阶段, type 位置 } from "@/lib/project/nodes";
import type { 阶段字典 } from "@/lib/project/stage-dict";

export const 划转审核页 = "/pool/approvals";
export const 理由上限 = 200;
export const 状态 = { 待: "待审核", 生效: "已生效", 驳回: "已驳回", 撤回: "已撤回", 作废: "已作废" } as const;

export const 话 = {
  没开: "这个功能只在企业版可用",
  不是留存: "这个项目不是历史留存项目，不能走划转",
  只有负责人: "只有项目负责人能发起划转申请",
  在公海: "项目在公海里，先领取再申请",
  已在审核: "这个项目已经有一条划转申请在审核中，先撤回再重新申请",
  没人可审: "现在没有在岗的直属上级、总管理或系统管理员可以审核，请联系系统管理员",
  没写理由: "请写一句划转理由",
  没变: "项目已经在这个阶段和进程了，不用划转",
  刚处理过: "这条申请刚被处理过了，刷新看看",
  不能审: "这条申请不归你审核",
  不能审自己: "不能审核自己发起的申请",
} as const;

type 库 = Prisma.TransactionClient | typeof prisma;

/** 现算：谁能审这条（申请人的审核人集合，系统管理员都能审；自己的不能审） */
export function 能审(org: 组织, me: 谁, 申请人: string): boolean {
  if (申请人 === me.id) return false;
  if (是系统管理员(me, org)) return true;
  const 人 = 找审批人(org, 申请人);
  return !!人 && 人.收.includes(me.id);
}

export type 申请结果 = { ok: true; id: string; 通知: string[] } | { ok: false; error: string };

/** 目标位置合法性：阶段、节点在字典里；v1 只收「进行中」的位置（不带结局），结局类的口径没给，见 PR 正文 */
export function 目标问题(到: 位置, 字典: 阶段字典): string | null {
  const 对 = 本套位置({ ...到, result: null }, 字典);
  if (到.result) return "划转只能落到某个进程，不能直接落到结局";
  if (!是阶段(对.phase)) return `没有「${到.phase}」这个阶段`;
  if (!字典.节点们[对.phase].includes(对.node)) return `「${到.phase}」阶段没有「${到.node}」这个进程`;
  return null;
}

/** 发起：负责人本人、留存项目、不在公海、没有待审核；落一行 + 通知审核人 */
export async function 发起划转(
  me: 谁 & { name?: string }, org: 组织 | null, projectId: string, 到: 位置, 理由原文: string, 字典: 阶段字典, 现在: Date, db: 库 = prisma,
): Promise<申请结果> {
  if (!企业版() || !org) return { ok: false, error: 话.没开 };
  const 理由 = (typeof 理由原文 === "string" ? 理由原文 : "").trim();
  if (!理由) return { ok: false, error: 话.没写理由 };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 个字` };
  const p = await db.project.findUnique({ where: { id: String(projectId ?? "") } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (!p.legacyAt) return { ok: false, error: 话.不是留存 };
  if (p.ownerId !== me.id) return { ok: false, error: 话.只有负责人 };
  if (p.pooledAt) return { ok: false, error: 话.在公海 };
  const 问 = 目标问题(到, 字典);
  if (问) return { ok: false, error: 问 };
  const 现 = 本套位置({ phase: p.phase, node: p.node, result: p.result }, 字典);
  const 对 = 本套位置({ phase: 到.phase, node: 到.node, result: null }, 字典);
  if (现.phase === 对.phase && 现.node === 对.node && !现.result) return { ok: false, error: 话.没变 };
  const 人 = 找审批人(org, me.id);
  if (!人) return { ok: false, error: 话.没人可审 };
  if (await db.entLegacyTransfer.findFirst({ where: { projectId: p.id, status: 状态.待 }, select: { id: true } })) return { ok: false, error: 话.已在审核 };
  const 行 = await db.entLegacyTransfer.create({
    data: {
      projectId: p.id, customerId: p.customerId, byUserId: me.id, approverId: 人.直属,
      fromPhase: 现.phase, fromNode: 现.node, fromResult: 现.result ?? null, toPhase: 对.phase, toNode: 对.node, toResult: null,
      reason: 理由, createdAt: 现在,
    },
  });
  return { ok: true, id: 行.id, 通知: 人.收 };
}

export async function 通知审核人(申请人名: string, 项目名: string, 收: string[], id: string): Promise<void> {
  await notify(收, { kind: "划转审核", title: `${申请人名} 申请划转历史留存项目「${项目名}」`, body: "负责人申请把这个历史留存项目划到新的阶段（免必填），需要你审核确认后才生效。", link: 划转审核页, key: `legacy-transfer:${id}` });
}

/** 申请人撤回自己的待审核申请 */
export async function 撤回划转(me: 谁, id: string, 现在: Date, db: 库 = prisma): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await db.entLegacyTransfer.updateMany({ where: { id, byUserId: me.id, status: 状态.待 }, data: { status: 状态.撤回, decidedById: me.id, decidedAt: 现在 } });
  return r.count ? { ok: true } : { ok: false, error: 话.刚处理过 };
}

/** 一条待审核申请现在还有效吗：回作废原因，有效回 null */
export function 失效原因(行: { byUserId: string; fromPhase: string; fromNode: string; fromResult: string | null }, p: { legacyAt: Date | null; ownerId: string; pooledAt: Date | null; deletedAt?: Date | null; phase: string; node: string; result: string | null } | null, 字典: 阶段字典): string | null {
  if (!p || p.deletedAt) return "项目已经不在了";
  if (!p.legacyAt) return "项目已不是历史留存项目";
  if (p.pooledAt) return "项目已进公海";
  if (p.ownerId !== 行.byUserId) return "项目已不在申请人名下";
  const 现 = 本套位置({ phase: p.phase, node: p.node, result: p.result }, 字典);
  if (现.phase !== 行.fromPhase || 现.node !== 行.fromNode || (现.result ?? null) !== (行.fromResult ?? null)) return "项目的进程在申请后已经被改过";
  return null;
}

/** 把已失效的待审核申请作废（列表页、审核前各扫一次；也可挂定时）。回作废条数 */
async function 清理失效申请内(字典: 阶段字典, 现在: Date, db: 库 = prisma): Promise<number> {
  const 行们 = await db.entLegacyTransfer.findMany({ where: { status: 状态.待 } });
  if (!行们.length) return 0;
  const 项目们 = new Map((await 分段查(行们.map((r) => r.projectId), (段) => db.project.findMany({ where: { id: { in: 段 } } }))).map((p) => [p.id, p]));
  let 数 = 0;
  for (const r of 行们) {
    const 因 = 失效原因(r, 项目们.get(r.projectId) ?? null, 字典);
    if (!因) continue;
    数 += (await db.entLegacyTransfer.updateMany({ where: { id: r.id, status: 状态.待 }, data: { status: 状态.作废, note: 因, decidedAt: 现在 } })).count;
  }
  return 数;
}

export type 审核结果 = { ok: true; 通知: string; 项目名: string } | { ok: false; error: string };

async function 进审核门(me: 谁, org: 组织 | null, id: string, db: 库) {
  if (!企业版() || !org) return { ok: false as const, error: 话.没开 };
  const 行 = await db.entLegacyTransfer.findUnique({ where: { id: String(id ?? "") } });
  if (!行) return { ok: false as const, error: "这条申请已经不在了，刷新看看" };
  if (行.status !== 状态.待) return { ok: false as const, error: 话.刚处理过 };
  if (行.byUserId === me.id) return { ok: false as const, error: 话.不能审自己 };
  if (!能审(org, me, 行.byUserId)) return { ok: false as const, error: 话.不能审 };
  return { ok: true as const, 行 };
}

/** 批准：核失效（作废并说明）→ 抢定（并发先到的生效）→ 免必填落位（节点写入收口，同一事务）。客户状态重算开关由调用方读好传入 */
async function 批准划转内(
  me: 谁, org: 组织 | null, id: string, 字典: 阶段字典, 状态重算开: boolean, 现在: Date,
): Promise<审核结果> {
  const 门 = await 进审核门(me, org, id, prisma);
  if (!门.ok) return 门;
  const 行 = 门.行;
  const p = await prisma.project.findUnique({ where: { id: 行.projectId } });
  const 因 = 失效原因(行, p, 字典);
  if (因) {
    await prisma.entLegacyTransfer.updateMany({ where: { id: 行.id, status: 状态.待 }, data: { status: 状态.作废, note: 因, decidedAt: 现在 } });
    return { ok: false, error: `这条申请已作废：${因}` };
  }
  const 结 = await 查完再写(async (tx) => {
    const 抢 = await tx.entLegacyTransfer.updateMany({ where: { id: 行.id, status: 状态.待 }, data: { status: 状态.生效, decidedById: me.id, decidedAt: 现在 } });
    if (!抢.count) return { ok: false as const, error: 话.刚处理过 };
    // 事务里再读一次项目：核失效到这里之间被改过 = 整笔回滚（抛出），不写
    const 新 = await tx.project.findUnique({ where: { id: 行.projectId } });
    const 又 = 失效原因(行, 新, 字典);
    if (又 || !新) throw new Error(`划转作废：${又 ?? "项目已不在"}`);
    await 收口改节点(tx, {
      projectId: 新.id,
      从: { phase: 新.phase, node: 新.node, result: 新.result },
      到: { phase: 行.toPhase, node: 行.toNode, result: null },
      操作人: me,
      // 同改节点：换节点清下一步、结局清掉；不校验必填 / 推进关 / 往回退 / 跨阶段（历史留存划转的本意）
      另写: { exceptionCategoryId: null, exceptionReason: null, closedAt: null, nextStepText: null, nextStepAt: null },
      留痕: { userId: me.id, reason: `历史留存划转：${行.reason}（申请人发起，审核人确认）`, at: 现在 },
      状态重算: { 开: 状态重算开, 客户ids: [新.customerId] },
    });
    return { ok: true as const, 通知: 行.byUserId, 项目名: 新.name };
  }).catch((e: unknown) => {
    const m = e instanceof Error ? e.message : "";
    if (m.startsWith("划转作废：")) return { ok: false as const, error: m, 作废: m.slice(5) };
    throw e;
  });
  if (!结.ok && "作废" in 结) {
    await prisma.entLegacyTransfer.updateMany({ where: { id: 行.id, status: 状态.待 }, data: { status: 状态.作废, note: String(结.作废), decidedAt: 现在 } });
    return { ok: false, error: `这条申请已作废：${结.作废}` };
  }
  return 结;
}

async function 驳回划转内(me: 谁, org: 组织 | null, id: string, 理由原文: string, 现在: Date): Promise<审核结果> {
  const 门 = await 进审核门(me, org, id, prisma);
  if (!门.ok) return 门;
  const 理由 = (typeof 理由原文 === "string" ? 理由原文 : "").trim();
  if (!理由) return { ok: false, error: "请写一句驳回理由" };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 个字` };
  const r = await prisma.entLegacyTransfer.updateMany({ where: { id: 门.行.id, status: 状态.待 }, data: { status: 状态.驳回, note: 理由, decidedById: me.id, decidedAt: 现在 } });
  if (!r.count) return { ok: false, error: 话.刚处理过 };
  const p = await prisma.project.findUnique({ where: { id: 门.行.projectId }, select: { name: true } });
  return { ok: true, 通知: 门.行.byUserId, 项目名: p?.name ?? "" };
}

/** 我这边待审的（现算能审的人；系统管理员都看得到） */
export async function 待我审的划转(me: 谁, org: 组织, 字典: 阶段字典, 现在: Date) {
  await 清理失效申请(字典, 现在).catch(() => 0);
  const 行们 = await prisma.entLegacyTransfer.findMany({ where: { status: 状态.待 }, orderBy: { createdAt: "asc" } });
  return 行们.filter((r) => 能审(org, me, r.byUserId));
}

export async function 通知申请人结果(申请人: string, 批: boolean, 项目名: string, 审核人名: string, id: string, 理由?: string): Promise<void> {
  await notify([申请人], {
    kind: "划转审核",
    title: 批 ? `历史留存项目「${项目名}」的划转已获批准` : `历史留存项目「${项目名}」的划转没有批准`,
    body: 批 ? `${审核人名} 批准了，项目已划到新的进程。` : `${审核人名} 驳回了：${理由 ?? ""}。项目仍在原来的进程。`,
    link: null, key: `legacy-transfer-done:${id}`,
  });
}

/** 直属上级找不到时的说明（界面提示用） */
export function 审核人说明(org: 组织, 申请人: string): string {
  const 上 = 直属上级of(org, 申请人);
  if (上) return "直属上级审核";
  const 有总管 = [...org.成员.values()].some((m) => m.角色们.includes("director") && m.userId !== 申请人);
  return 有总管 ? "没有直属上级，由总管理审核" : [...org.成员.keys()].some((x) => x !== 申请人 && 是系统管理员of(org, x)) ? "没有直属上级和总管理，由系统管理员审核" : "没有可审核的人";
}

// 审核人通常不是项目的负责人 / 创建人：读写项目要看得见全部（同放回审批）。下面三个是对外入口，内部实现在 …内
export const 清理失效申请 = (...a: Parameters<typeof 清理失效申请内>) => 看全部(() => 清理失效申请内(...a));
export const 批准划转 = (...a: Parameters<typeof 批准划转内>) => 看全部(() => 批准划转内(...a));
export const 驳回划转 = (...a: Parameters<typeof 驳回划转内>) => 看全部(() => 驳回划转内(...a));
