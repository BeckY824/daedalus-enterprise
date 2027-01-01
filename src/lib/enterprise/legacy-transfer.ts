/**
 * 历史留存项目划转（T-0219，E-1107 第 4 题、E-1111 第 5 题；表 EntLegacyTransfer，标记 Project.legacyAt）：
 * 搬迁留存、只作信息留存的项目，负责人发起「划到某个阶段 / 节点」申请，直属上级审核确认后才生效；
 * 生效时免必填、可到任意阶段（含往回退、跨阶段）、走节点写入收口（留节点变更 + 操作日志）。第一版不做批量。
 * - 标记 legacyAt 只由部署后的写入脚本 / 开关打（另起单、先报再写），本模块只读它；划转后标记不动（仍算留存）。
 * - 留存项目照旧纳入超时回收 / 提醒 / 统计：本模块不碰那些路径。待审核期间项目照常走超时（不像放回审批那样退出计时）。
 * - 审核人（现算，不认申请时存的人）：申请人的直属上级（在职）；没有 = 总管理（在职 director，不含申请人）；再没有 = 系统管理员。同 release-cap 的 找审批人，直接复用。
 * - 状态：待审核 → 已生效 / 已驳回 / 已撤回 / 已作废。同一项目同一时刻只有一条待审核；之后可再申请。没有自动到期（口径没给时限，见 PR 正文）。
 * - 作废（系统判）：项目已不是留存 / 已删 / 在公海 / 申请人不再是负责人 / 项目位置和申请时不同，或有平常也不让改进程的情形（挡住的：待分配、等复核、复核判死、已并走、客户在公海、客户交接中、提成或结算已确认却要划出订单）。批准的事务里再核一遍。
 * - 两人同时审：都在写事务里（查完再写，一个接一个），updateMany 条件「仍是待审核」，先到的生效，后到的得「刚被处理过」。同一项目第二条待审核由库里的唯一索引挡（迁移 20261222090100）。
 * - 不算提成（E-1120）：划到订单（含订单里换进程）且还没固定、没标过、不是待判定的，同一笔写入带上「提成已线下结清」，以后补底价、确认结算、配比例都不会再固定；
 *   在系统里正常推进到过订单的不打（照常算提成，只在订单里换进程、划错划出再划回也一样）。
 *   划出订单时只清划转自己打的那个标记（最近一条打过标记的划转，decidedAt 和项目上的标记时刻完全相等），管理员手工标的不动。
 * - 签约日期：划出订单时清掉，原值写进节点变更和这条划转的 signDate；之后正常再成交要重填。
 *   以前进过订单的再申请划到订单，签约日期必填，不自动还原：是原来那单还是重新成交只有申请人知道，替他还原会把重新成交算回老月份；提示和界面带上原日期供照填。批准时再核一次。
 * 时钟：所有函数取 现在: Date 参数，测试注入固定时钟。
 */
import { 项目口 } from "@/packs/project-steps";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 直属上级of, 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";
import { 是系统管理员, type 谁 } from "@/lib/biz-core/permissions";
import { 找审批人 } from "./release-cap";
import { notify } from "./notify";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 改项目节点 as 收口改节点 } from "@/lib/biz-core/node-write";
import { 本套位置, 是阶段, type 位置 } from "@/lib/project-core/nodes";
import { 同名们, 阶段们 } from "@/lib/project-core/stage-dict";
import type { 阶段字典 } from "@/lib/project-core/stage-dict";
import { 留存划转前缀 } from "@/lib/project-core/imported";
import { 原下一步备注, 隐藏潜客培育不能进 } from "@/lib/project-core/db";
import { 隐藏潜客培育开着 } from "@/lib/project-core/first-node-db";
import { 推进订单留痕条件 } from "@/lib/project-core/imported-db";
import { 认签约日期, 签约日显示 } from "@/lib/project-core/sign-date";
import { 线下结清动作, 撤销线下结清动作 } from "@/lib/project-core/settle-words";
import { 等复核拦, 复核判死拦 } from "@/lib/biz-core/lead-verify-guard";
import { 项目合并单们, 已并入拦话 } from "@/lib/biz-core/project-merge-guard";
import { 交接挡住的 } from "./tri-state-db";
import { 客户在公海不能改回话 } from "@/lib/project-core/pool-rules";
import { 划转办结 } from "@/lib/enterprise/notice-settle";
import { 读附言, 附言尾 } from "@/lib/biz-core/reject-reason";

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
  待分配: "这个项目还在等分配，分配好再申请",
  交接中: "这位客户正在交接中，等接手人确认后再划转",
  要签约日期: (原: Date | null) => `这个项目以前进过订单，再划到订单要填「签约日期」，业绩按它算在哪个月${原 ? `（原签约日期 ${签约日显示(原)}：还是原来那单就照填，重新成交的填新日期）` : ""}`,
  钱定了: "这一单的提成 / 结算已经确认，不能划出订单，请找系统管理员",
} as const;

/** 只在企业版可用（不是企业版 org 也是空） */
const 能用 = (org: 组织 | null): org is 组织 => !!org && 有规矩("移交");

type 库 = Prisma.TransactionClient | typeof prisma;

/** 现算：谁能审这条（申请人的审核人集合，系统管理员都能审；自己的不能审） */
export function 能审(org: 组织, me: 谁, 申请人: string): boolean {
  if (申请人 === me.id) return false;
  if (是系统管理员(me, org)) return true;
  const 人 = 找审批人(org, 申请人);
  return !!人 && 人.收.includes(me.id);
}

const 位字 = (x: { phase: string; node: string; result?: string | null }) => `${x.phase}·${x.node}${x.result ? `（${x.result}）` : ""}`;

export type 申请结果 = { ok: true; id: string; 通知: string[]; 项目名: string; 从: string; 到: string } | { ok: false; error: string };

/** 目标位置合法性：阶段、节点在字典里；v1 只收「进行中」的位置（不带结局），结局类的口径没给，见 PR 正文 */
export function 目标问题(到: 位置, 字典: 阶段字典): string | null {
  const 对 = 本套位置({ ...到, result: null }, 字典);
  if (到.result) return "划转只能落到某个进程，不能直接落到结局";
  if (!是阶段(对.phase)) return `没有「${到.phase}」这个阶段`;
  if (!字典.节点们[对.phase].includes(对.node)) return `「${到.phase}」阶段没有「${到.node}」这个进程`;
  return null;
}

type 项目行 = NonNullable<Awaited<ReturnType<typeof prisma.project.findUnique>>>;

/**
 * 平常也不让改进程的那些情形，划转照拦（免必填不等于绕过它们）：待分配、线索在等复核 / 等销售处理、复核判死、30 天内被并走、客户在公海却要改回进行中、客户交接中，
 * 以及已固定提成 / 已确认结算的划出订单（收口会把提成和确认清掉）。回 项目 id → 那句话；没挡住的不在里面。申请、批准的事务里、清理失效都走这一处
 */
async function 挡住的(db: 库, 们: readonly { p: 项目行; 到阶段: string }[], 现在: Date): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!们.length) return 出;
  const ids = 们.map((x) => x.p.id), 客户ids = [...new Set(们.map((x) => x.p.customerId))];
  return 看全部(async () => {
    const 验 = new Set((await 分段查(ids, (段) => db.entLeadVerify.findMany({ where: { projectId: { in: 段 }, OR: [{ pending: { not: null } }, { finalResult: { not: null } }] }, select: { projectId: true } }))).map((v) => v.projectId));
    const 合 = await 项目合并单们(db, ids, 现在);
    const 海 = new Set((await 分段查(客户ids, (段) => db.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))).map((x) => x.customerId));
    const 交 = await 交接挡住的(db, 客户ids);
    const 定 = new Set((await 分段查(ids, (段) => db.entCommission.findMany({ where: { projectId: { in: 段 }, fixedAt: { not: null } }, select: { projectId: true } }))).map((x) => x.projectId));
    for (const { p, 到阶段 } of 们) {
      const 单 = 合.get(p.id);
      const 话句 = p.awaitAssignAt ? 话.待分配
        : 单?.我是 === "被并" ? 已并入拦话(单.留下名)
        : 验.has(p.id) ? (await 等复核拦(db, p.id)) ?? (p.result ? await 复核判死拦(db, p.id) : null)
        : null;
      const 因 = 话句
        ?? (p.result && 海.has(p.customerId) ? 客户在公海不能改回话 : null)
        ?? (交.has(p.customerId) ? 话.交接中 : null)
        ?? (p.result === "异常状态" ? await 项目口.取消改回拦(db, p.id, null) : null)
        ?? (p.phase === "订单" && 到阶段 !== "订单" && (定.has(p.id) || p.settleStatus === "已确认") ? 话.钱定了 : null);
      if (因) 出.set(p.id, 因);
    }
    return 出;
  });
}

/** 隐藏潜客培育打开时不许划进去（同 改节点；已经停在那里、只是去掉结局的不拦） */
const 培育拦 = (隐: boolean, 从: { phase: string; node: string }, 到: { phase: string; node: string }): string | null =>
  隐 && 到.phase === "线索" && 同名们(到.node).includes("潜客培育") && !(从.phase === "线索" && 从.node === 到.node) ? 隐藏潜客培育不能进 : null;

/** 最近一次划出订单时清掉的签约日期；没有 = null */
const 划出时签约日期 = async (db: 库, projectId: string): Promise<Date | null> =>
  (await db.entLegacyTransfer.findFirst({ where: { projectId, status: 状态.生效, fromPhase: "订单", toPhase: { not: "订单" } }, orderBy: { decidedAt: "desc" }, select: { signDate: true } }))?.signDate ?? null;

/** 以前进过订单：节点变更里进过或出过订单（搬来就在订单、后来划出去的只有「出」那条）。导入改阶段也用这一条（enterprise-import/project-target.ts） */
export const 进过订单 = async (db: 库, projectId: string): Promise<boolean> =>
  (await db.projectNodeLog.count({ where: { projectId, kind: "node", OR: [{ fromPhase: "订单" }, { toPhase: "订单" }] } })) > 0;

/** 从别的阶段划到订单、签约日期还空着、以前又进过订单：回要填的那句话（带原签约日期）；不缺 = null。申请和批准都走这一处 */
const 缺签约日期 = async (db: 库, projectId: string, 从阶段: string, 到阶段: string, 日期: Date | null): Promise<string | null> =>
  到阶段 === "订单" && 从阶段 !== "订单" && !日期 && (await 进过订单(db, projectId)) ? 话.要签约日期(await 划出时签约日期(db, projectId)) : null;

/** 首次进订单不填签约日期，业绩怎么算（同 project/sign-date.ts：没日期只认「商机→订单」那条留痕的时刻，从线索划过去的没有）；本来就在订单里的不说 */
const 不填签约怎样 = (从阶段: string): string | null =>
  从阶段 === "商机" ? "不填就算进确认那个月" : 从阶段 === "线索" ? "不填就先不算业绩，补上签约日期才算" : null;

/** 审核人看的签约日期：申请里填的，或项目上已有的；划到订单而两处都没有的回一句。以前进过订单的不填批不了，不说「不填就算…」 */
async function 审核看签约(行: { projectId: string; fromPhase: string; toPhase: string; signDate: Date | null }, 项目上: Date | null) {
  const 签约日期 = 行.signDate ?? (行.toPhase === "订单" ? 项目上 : null);
  if (签约日期 || 行.toPhase !== "订单") return { 签约日期, 签约提示: null };
  const 怎样 = (await 进过订单(prisma, 行.projectId)) ? null : 不填签约怎样(行.fromPhase);
  return { 签约日期, 签约提示: `没填签约日期${怎样 ? `，${怎样}` : ""}` };
}

/** 谁都不看库的那几条：这个人现在能不能对这个项目发起 */
function 不能申请(me: 谁, p: Pick<项目行, "legacyAt" | "ownerId" | "pooledAt" | "deletedAt">): string | null {
  if (p.deletedAt) return "这个项目已经不在了，刷新看看";
  if (!p.legacyAt) return 话.不是留存;
  if (p.ownerId !== me.id) return 话.只有负责人;
  if (p.pooledAt) return 话.在公海;
  return null;
}

/** 撞上「同一项目只有一条待审核」那条唯一索引（两个进程同时申请） */
const 撞待审 = (e: unknown): boolean => (e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed: EntLegacyTransfer/.test(e instanceof Error ? e.message : "");

/** 发起：负责人本人、留存项目、不在公海、没有待审核；落一行（查和写在同一笔事务里）。签约日期只在划到订单、项目上还没有时收：一般选填，以前进过订单的必填 */
export async function 发起划转(
  me: 谁 & { name?: string }, org: 组织 | null, projectId: string, 到: 位置, 理由原文: string, 字典: 阶段字典, 现在: Date, 签约日期?: unknown,
): Promise<申请结果> {
  if (!能用(org)) return { ok: false, error: 话.没开 };
  const 理由 = (typeof 理由原文 === "string" ? 理由原文 : "").trim();
  if (!理由) return { ok: false, error: 话.没写理由 };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 个字` };
  if (!到 || typeof 到 !== "object" || typeof 到.phase !== "string" || typeof 到.node !== "string") return { ok: false, error: "请选要划到的阶段和进程" };
  const 问 = 目标问题(到, 字典);
  if (问) return { ok: false, error: 问 };
  const 对 = 本套位置({ phase: 到.phase, node: 到.node, result: null }, 字典);
  const 认 = 对.phase === "订单" ? 认签约日期(签约日期, 现在) : { ok: true as const, 值: null };
  if (!认.ok) return { ok: false, error: 认.error };
  const 人 = 找审批人(org, me.id), 隐 = await 隐藏潜客培育开着();
  try {
    return await 查完再写(async (tx): Promise<申请结果> => {
      const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") } });
      if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
      const 不 = 不能申请(me, p);
      if (不) return { ok: false, error: 不 };
      const 现 = 本套位置({ phase: p.phase, node: p.node, result: p.result }, 字典);
      if (现.phase === 对.phase && 现.node === 对.node && !现.result) return { ok: false, error: 话.没变 };
      const 育 = 培育拦(隐, 现, 对);
      if (育) return { ok: false, error: 育 };
      const 挡 = (await 挡住的(tx, [{ p, 到阶段: 对.phase }], 现在)).get(p.id);
      if (挡) return { ok: false, error: 挡 };
      const 签 = p.signDate ? null : 认.值;
      const 缺 = await 缺签约日期(tx, p.id, 现.phase, 对.phase, p.signDate ?? 签);
      if (缺) return { ok: false, error: 缺 };
      if (!人) return { ok: false, error: 话.没人可审 };
      if (await tx.entLegacyTransfer.findFirst({ where: { projectId: p.id, status: 状态.待 }, select: { id: true } })) return { ok: false, error: 话.已在审核 };
      const 行 = await tx.entLegacyTransfer.create({
        data: {
          projectId: p.id, customerId: p.customerId, byUserId: me.id, approverId: 人.直属,
          fromPhase: 现.phase, fromNode: 现.node, fromResult: 现.result ?? null, toPhase: 对.phase, toNode: 对.node, toResult: null,
          reason: 理由, signDate: 签, createdAt: 现在,
        },
      });
      return { ok: true, id: 行.id, 通知: 人.收, 项目名: p.name, 从: 位字(现), 到: 位字(对) };
    });
  } catch (e) {
    if (撞待审(e)) return { ok: false, error: 话.已在审核 };
    throw e;
  }
}

export async function 通知审核人(申请人名: string, 项目名: string, 收: string[], id: string): Promise<void> {
  await notify(收, { kind: "划转审核", title: `${申请人名} 申请划转历史留存项目「${项目名}」`, body: "负责人申请把这个历史留存项目划到新的阶段（免必填），需要你审核确认后才生效。", link: 划转审核页, key: `legacy-transfer:${id}` });
}

/** 申请人撤回自己的待审核申请 */
export async function 撤回划转(me: 谁, id: string, 现在: Date, db: 库 = prisma): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  const r = await db.entLegacyTransfer.updateMany({ where: { id, byUserId: me.id, status: 状态.待 }, data: { status: 状态.撤回, decidedById: me.id, decidedAt: 现在 } });
  if (!r.count) return { ok: false, error: 话.刚处理过 };
  await 划转办结([id]);
  return { ok: true, projectId: (await db.entLegacyTransfer.findUniqueOrThrow({ where: { id }, select: { projectId: true } })).projectId };
}

/** 一条待审核申请现在还有效吗（只看项目这一行；要读库的那几种另见 挡住的）：回作废原因，有效回 null */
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
  const 挡 = await 挡住的(db, 行们.flatMap((r) => { const p = 项目们.get(r.projectId); return p ? [{ p, 到阶段: r.toPhase }] : []; }), 现在);
  const 隐 = await 隐藏潜客培育开着();
  let 数 = 0;
  for (const r of 行们) {
    const 因 = 失效原因(r, 项目们.get(r.projectId) ?? null, 字典) ?? 挡.get(r.projectId) ?? 培育拦(隐, { phase: r.fromPhase, node: r.fromNode }, { phase: r.toPhase, node: r.toNode });
    if (!因) continue;
    数 += (await db.entLegacyTransfer.updateMany({ where: { id: r.id, status: 状态.待 }, data: { status: 状态.作废, note: 因, decidedAt: 现在 } })).count;
  }
  return 数;
}

export type 审核结果 = { ok: true; 通知: string; 项目名: string; projectId: string; customerId: string; 从: string; 到: string; 打了提成标记: boolean; 清了提成标记: boolean; 附言: string } | { ok: false; error: string };

async function 进审核门(me: 谁, org: 组织 | null, id: string, db: 库) {
  if (!能用(org)) return { ok: false as const, error: 话.没开 };
  const 行 = await db.entLegacyTransfer.findUnique({ where: { id: String(id ?? "") } });
  if (!行) return { ok: false as const, error: "这条申请已经不在了，刷新看看" };
  if (行.status !== 状态.待) return { ok: false as const, error: 话.刚处理过 };
  if (行.byUserId === me.id) return { ok: false as const, error: 话.不能审自己 };
  if (!能审(org, me, 行.byUserId)) return { ok: false as const, error: 话.不能审 };
  return { ok: true as const, 行 };
}

/**
 * 批准：全在一笔写事务里——还是不是待审核 → 核失效（失效就作废并说明，项目不动）→ 抢定 → 免必填落位（节点写入收口）→ 提成标记的操作日志。
 * 客户状态重算开关由调用方读好传入（事务里不另走连接）
 */
async function 批准划转内(
  me: 谁 & { name?: string }, org: 组织 | null, id: string, 字典: 阶段字典, 状态重算开: boolean, 现在: Date, 附言原文?: string,
): Promise<审核结果> {
  const 门 = await 进审核门(me, org, id, prisma);
  if (!门.ok) return 门;
  const 附 = 读附言(附言原文);
  if (!附.ok) return 附;
  const 行 = 门.行, 隐 = await 隐藏潜客培育开着();
  return 查完再写(async (tx): Promise<审核结果> => {
    if (!(await tx.entLegacyTransfer.count({ where: { id: 行.id, status: 状态.待 } }))) return { ok: false, error: 话.刚处理过 };
    const p = await tx.project.findUnique({ where: { id: 行.projectId } });
    const 因 = 失效原因(行, p, 字典) ?? (p ? (await 挡住的(tx, [{ p, 到阶段: 行.toPhase }], 现在)).get(p.id) : null)
      ?? 培育拦(隐, { phase: 行.fromPhase, node: 行.fromNode }, { phase: 行.toPhase, node: 行.toNode })
      ?? (p ? await 缺签约日期(tx, p.id, p.phase, 行.toPhase, p.signDate ?? 行.signDate) : null);
    if (因 || !p) {
      const 原因 = 因 ?? "项目已经不在了";
      await tx.entLegacyTransfer.updateMany({ where: { id: 行.id, status: 状态.待 }, data: { status: 状态.作废, note: 原因, decidedAt: 现在 } });
      return { ok: false, error: `这条申请已作废：${原因}` };
    }
    const 现 = 本套位置({ phase: p.phase, node: p.node, result: p.result }, 字典);
    const 到 = { phase: 行.toPhase, node: 行.toNode, result: null };
    const 进订单 = 到.phase === "订单";
    // 不算提成：没固定、没标过、不是待判定（E-566 结清时由财务选，不盖掉）才打；在系统里正常推进到过订单的照常算提成，也不打
    const 固定了 = !!(await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true } }))?.fixedAt;
    const 打标 = 进订单 && !固定了 && !p.commissionOfflineSettledAt && !p.commissionOfflinePendingAt
      && !(await tx.projectNodeLog.count({ where: { projectId: p.id, ...推进订单留痕条件 } }));
    // 划出订单：现在这个标记是上次划转打的才清（时刻完全相等）；不清的话以后真成交会一直没提成
    const 上次 = p.phase === "订单" && !进订单 && p.commissionOfflineSettledAt
      ? await tx.entLegacyTransfer.findFirst({ where: { projectId: p.id, status: 状态.生效, offlineMarked: true }, orderBy: { decidedAt: "desc" }, select: { decidedAt: true } })
      : null;
    const 清标 = !!上次?.decidedAt && 上次.decidedAt.getTime() === p.commissionOfflineSettledAt?.getTime();
    const 清签约 = p.phase === "订单" && !进订单 ? p.signDate : null;
    const 抢 = await tx.entLegacyTransfer.updateMany({ where: { id: 行.id, status: 状态.待 }, data: { status: 状态.生效, decidedById: me.id, decidedAt: 现在, offlineMarked: 打标, ...(清签约 ? { signDate: 清签约 } : {}) } });
    if (!抢.count) return { ok: false, error: 话.刚处理过 };
    // 同改节点：换了进程才清下一步，原文写进这次节点变更
    const 换进程 = 现.phase !== 到.phase || 现.node !== 到.node;
    const 原下一步 = 换进程 ? 原下一步备注(p) : null;
    await 收口改节点(tx, {
      projectId: p.id,
      从: { phase: 现.phase, node: 现.node, result: 现.result ?? null },
      到,
      操作人: me,
      // 不校验必填 / 推进关 / 往回退 / 跨阶段（历史留存划转的本意）；结局、关闭时间清掉
      另写: {
        exceptionCategoryId: null, exceptionReason: null, closedAt: null,
        ...(换进程 ? { nextStepText: null, nextStepAt: null } : {}),
        ...(打标 ? { commissionOfflineSettledAt: 现在, commissionOfflineSettledById: me.id } : 清标 ? { commissionOfflineSettledAt: null, commissionOfflineSettledById: null } : {}),
        ...(进订单 && !p.signDate && 行.signDate ? { signDate: 行.signDate } : 清签约 ? { signDate: null } : {}),
      },
      留痕: { userId: me.id, reason: [`${留存划转前缀}${行.reason}（申请人发起，审核人确认）`, 清签约 ? `原签约日期：${签约日显示(清签约)}` : null, 原下一步].filter(Boolean).join("\n"), at: 现在 },
      状态重算: { 开: 状态重算开, 客户ids: [p.customerId] },
      不提醒点评人: true, // 划转这个动作不额外发提醒（E-1109）
      不登记汇率: true,
    });
    if (打标) await 项目口.补底价提醒标已读(tx, p.id, 现在);
    if (打标 || 清标) await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name ?? "", action: 打标 ? 线下结清动作 : 撤销线下结清动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」${打标 ? "标为提成已线下结清（不在系统计提）：历史留存划转到订单" : "撤销提成已线下结清：历史留存划转划出订单"}`,
        detail: JSON.stringify({ 提成已线下结清: 打标, 负责人: p.ownerId, 来自划转: 行.id, ...(清标 ? { 原标记时刻: p.commissionOfflineSettledAt?.toISOString() } : {}) }),
      },
    });
    return { ok: true, 通知: 行.byUserId, 项目名: p.name, projectId: p.id, customerId: p.customerId, 从: 位字(现), 到: 位字(到), 打了提成标记: 打标, 清了提成标记: 清标, 附言: 附.附言 };
  });
}

export type 驳回结果 = { ok: true; 通知: string; 项目名: string; projectId: string } | { ok: false; error: string };

async function 驳回划转内(me: 谁, org: 组织 | null, id: string, 理由原文: string, 现在: Date): Promise<驳回结果> {
  const 门 = await 进审核门(me, org, id, prisma);
  if (!门.ok) return 门;
  const 理由 = (typeof 理由原文 === "string" ? 理由原文 : "").trim();
  if (!理由) return { ok: false, error: "请写一句驳回理由" };
  if (理由.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 个字` };
  const r = await prisma.entLegacyTransfer.updateMany({ where: { id: 门.行.id, status: 状态.待 }, data: { status: 状态.驳回, note: 理由, decidedById: me.id, decidedAt: 现在 } });
  if (!r.count) return { ok: false, error: 话.刚处理过 };
  await 划转办结([门.行.id]);
  const p = await prisma.project.findUnique({ where: { id: 门.行.projectId }, select: { name: true } });
  return { ok: true, 通知: 门.行.byUserId, 项目名: p?.name ?? "", projectId: 门.行.projectId };
}

/** 我这边待审的（现算能审的人；系统管理员都看得到），先把失效的作废。审核页用：带项目名、申请人名；不带客户、号码、金额 */
export async function 待我审的划转(me: 谁, org: 组织, 字典: 阶段字典, 现在: Date) {
  await 清理失效申请(字典, 现在).catch(() => 0);
  const 行们 = (await prisma.entLegacyTransfer.findMany({ where: { status: 状态.待 }, orderBy: { createdAt: "asc" } })).filter((r) => 能审(org, me, r.byUserId));
  if (!行们.length) return [];
  const 项目们 = new Map((await 看全部(() => 分段查(行们.map((r) => r.projectId), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, signDate: true } })))).map((p) => [p.id, p]));
  const 人名 = new Map((await 分段查([...new Set(行们.map((r) => r.byUserId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  return Promise.all(行们.map(async (r) => ({
    id: r.id, projectId: r.projectId, 项目名: 项目们.get(r.projectId)?.name ?? "", 申请人: 人名.get(r.byUserId) ?? "",
    从: 位字({ phase: r.fromPhase, node: r.fromNode, result: r.fromResult }), 到: 位字({ phase: r.toPhase, node: r.toNode }), 理由: r.reason, 申请时间: r.createdAt,
    ...(await 审核看签约(r, 项目们.get(r.projectId)?.signDate ?? null)),
  })));
}

/** 申请框里能选的：每个阶段的进程。现在停的这一步（没有结局时）、藏起来的潜客培育、划不出订单时的别的阶段都不给选（提交时服务端照样再判） */
function 可划目标(字典: 阶段字典, 现: { phase: string; node: string; result?: string | null }, 隐: boolean, 只能订单: boolean): { 阶段: string; 进程们: string[] }[] {
  return 阶段们.filter((s) => !只能订单 || s === "订单")
    .map((s) => ({ 阶段: s, 进程们: 字典.节点们[s].filter((n) => !(现.phase === s && 现.node === n && !现.result) && !培育拦(隐, 现, { phase: s, node: n })) }))
    .filter((x) => x.进程们.length);
}

/** 项目页、客户页「划转阶段」那一格要的：不是留存项目 null（入口不出现）；能不能申请、不能的原因、当前待审核那条。调用方已判过这个人能看这个项目 */
export async function 读划转状态(me: 谁, org: 组织 | null, p: 项目行, 字典: 阶段字典, 现在: Date) {
  if (!能用(org) || !p.legacyAt) return null;
  const 行 = await prisma.entLegacyTransfer.findFirst({ where: { projectId: p.id, status: 状态.待 } });
  const 待 = 行 && !失效原因(行, p, 字典) ? 行 : null;
  // 到阶段按「还在原阶段」问：划出订单那条拦要看选到哪，另用 不能划出订单 给界面
  const 挡 = 不能申请(me, p) ?? (await 挡住的(prisma, [{ p, 到阶段: p.phase }], 现在)).get(p.id) ?? null;
  const 出挡 = 挡 || p.phase !== "订单" ? null : (await 挡住的(prisma, [{ p, 到阶段: "" }], 现在)).get(p.id) ?? null;
  const 在外 = p.phase !== "订单" && !p.signDate;
  const 必填签约日期 = 在外 && await 进过订单(prisma, p.id);
  const 现 = 本套位置({ phase: p.phase, node: p.node, result: p.result }, 字典);
  const 申请人 = 待 ? (await prisma.user.findUnique({ where: { id: 待.byUserId }, select: { name: true } }))?.name ?? "" : "";
  return {
    是负责人: p.ownerId === me.id, 可选: 可划目标(字典, 现, await 隐藏潜客培育开着(), !!出挡),
    /** 申请人（没申请时 = 负责人）一个能审的人都没有 */
    没人可审: 找审批人(org, 待?.byUserId ?? p.ownerId) ? null : 话.没人可审,
    /** 划到订单时：原签约日期 = 上次划出订单清掉的，给申请框预填（不填不会自动用它）；必填 = 以前进过订单 */
    原签约日期: 在外 ? await 划出时签约日期(prisma, p.id) : null, 必填签约日期,
    /** 选填时签约日期格旁那一句 */
    不填签约话: 在外 && !必填签约日期 ? 不填签约怎样(现.phase) : null,
    能申请: !挡 && !待, 不能的原因: 挡 ?? (待 ? 话.已在审核 : null), 不能划出订单: 出挡, 要问签约日期: !p.signDate, 谁审: 审核人说明(org, p.ownerId),
    待审核: 待 ? { id: 待.id, 到: 位字({ phase: 待.toPhase, node: 待.toNode }), 理由: 待.reason, 申请时间: 待.createdAt, 能撤回: 待.byUserId === me.id, 从: 位字({ phase: 待.fromPhase, node: 待.fromNode, result: 待.fromResult }), 申请人, ...(await 审核看签约(待, p.signDate)), 能审: 能审(org, me, 待.byUserId) } : null,
  };
}

/** 项目页那一格：按编号读（调用方已判过这个人能看这个项目）；不是留存项目 = null */
export async function 项目页划转状态(me: 谁, org: 组织 | null, projectId: string, 字典: 阶段字典, 现在: Date) {
  if (!能用(org)) return null;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId } }));
  return p ? 读划转状态(me, org, p, 字典, 现在) : null;
}

export async function 通知申请人结果(申请人: string, 批: boolean, 项目名: string, 审核人名: string, id: string, 理由?: string, projectId?: string, 附言 = ""): Promise<void> {
  await notify([申请人], {
    kind: "划转审核",
    title: 批 ? `历史留存项目「${项目名}」的划转已获批准` : `历史留存项目「${项目名}」的划转没有批准`,
    body: 批 ? `${审核人名} 批准了，项目已划到新的进程。${附言尾(附言)}` : `${审核人名} 驳回了：${理由 ?? ""}。项目仍在原来的进程。`,
    link: projectId ? `/projects/${projectId}` : null, key: `legacy-transfer-done:${id}`,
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
export const 批准划转 = async (...a: Parameters<typeof 批准划转内>) => {
  const r = await 看全部(() => 批准划转内(...a));
  if (r.ok) {
    await 划转办结([a[2]]);
    await 项目口.记签约事件(a[0], r.projectId); // 划进订单带上签约日期时，付款阶段算应收日（T-1056）
  }
  return r;
};
export const 驳回划转 = (...a: Parameters<typeof 驳回划转内>) => 看全部(() => 驳回划转内(...a));
