/**
 * 分错业务线（T-0435；Even E-1308 题二选 A、E-1412 第 08 条选 A）：转让里的「分错业务线」。表 EntLineFix，开关 line-fix 默认关（只管收不收新申请）。
 * - 客户负责人写明原因提交，市场管理确认（系统管理员也能确认，免得没人办）；提交人自己不能确认自己的。
 * - 同意：客户和项目改到另一条线 → 按那条线自动分配（产品的定时分配那条系统路径）→ 客户、没做完的待办和计划随走 → 原负责人占过名额的记 1 条待补。
 * - 等确认时：不能转让、放回、放弃、合并，超时不计时——都在 objection-guard.ts 那道闸里认「待确认」。
 * - 三段各自提交（分配自己开事务）：先抢成「处理中」再做；没分出去就改回待确认、线改回；断在中间的，再点一次同意接着做，不会再分一次、也不会补两条。
 * - 第一版只管客户名下只有 1 个项目、还在线索或商机、没签约的；别的请系统管理员改。
 * 时钟：都取 现在: Date，测试注入。
 */
import type { EntLineFix, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 换负责人待办 } from "@/lib/biz-core/carry-tasks";
import { 项目在公海 } from "@/lib/project-core/pool-cond";
import { 权限组织, 读组织, 读组织于 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是系统管理员, 只读角色, 只看的人, type 谁 } from "@/lib/biz-core/permissions";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 核手填原因 } from "@/lib/biz-core/reason-text";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 人工待补种类, 是补发来的 } from "@/lib/biz-core/invalid-makeup";
import { 转客户给销售 } from "./market-transfer";
import { 客户有未裁定异议 } from "@/lib/biz-core/objection-guard";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";
import { 待审批的客户ids } from "./release-cap";
import { 删除申请状态 } from "./delete-request-core";
import { 分配方式叫法 } from "@/lib/biz-core/dict";
import { notify } from "./notify";
import { 挑不到原因 } from "@/lib/biz-core/await-assign-core"; // 去掉「可以手动指派」「或者手动分」：等确认时别处也分不了
import { 分错线办结 } from "./notice-settle";
import { 读附言, 附言尾 } from "@/lib/biz-core/reject-reason";
import { 分错线状态 as 状态, 分错线页, 分错线开着, 另一条线 } from "@/lib/biz-core/line-fix-core";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 在夜里 } from "@/lib/biz-core/quiet-hours";

type 库 = Prisma.TransactionClient;
type 人 = 谁 & { name?: string };
type 线 = "内贸" | "外贸";
export type 可报 = { 能: boolean; 原因?: string; 现线?: 线; 去线?: 线; /** 这条占过他的名额，同意后补 1 条 */ 会补?: boolean };
export type 客户分错线 = NonNullable<Awaited<ReturnType<typeof 客户的分错线>>>;
export type 结果 = 分错线结果;
export type 分错线结果 = { ok: true; 话: string } | { ok: false; error: string };
const 处理过话 = "这条已经处理过了，请刷新看看";
const 找管理员 = "，请找系统管理员改";
const 没做完 = { OR: [{ status: 状态.待 as string }, { status: 状态.中 as string }] };

export function 能确认分错线(me: 谁, org: 组织 | null): boolean {
  if (!org || 只读角色(me, org) || 只看的人(org, me.id)) return false;
  const m = org.成员.get(me.id);
  return !!m && (m.角色们.includes("marketing_mgr") || 是系统管理员(me, org)); // 成员里只有在职的人
}

/** 能不能报（页面和提交共用）：事务里、页面上都走这一份 */
async function 核能报(db: 库 | typeof prisma, me: 谁, customerId: string): Promise<{ 能: false; 原因: string; 不摆?: true } | { 能: true; 现线: 线; 去线: 线; projectId: string; 名: string }> {
  const 否 = (原因: string, 不摆?: true) => ({ 能: false as const, 原因, ...(不摆 ? { 不摆 } : {}) });
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { ...显名列, salesOwnerId: true, bizLine: true, deletedAt: true, pool: { select: { customerId: true } } } });
  if (!c || c.deletedAt || c.pool || c.salesOwnerId !== me.id) return 否("只有客户负责人能报", true);
  const 去线 = 另一条线(c.bizLine);
  if (!去线) return 否(`这位客户没填业务线${找管理员}`);
  const ps = await 看全部(() => db.project.findMany({ where: { customerId }, select: { id: true, ownerId: true, bizLine: true, phase: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true } }));
  const 在 = ps.filter((p) => !p.deletedAt);
  if (在.length !== 1) return 否(`${在.length ? "这位客户有几个项目" : "这位客户还没有项目"}${找管理员}`);
  const p = 在[0];
  if (p.ownerId !== me.id) return 否(`项目在别的同事名下${找管理员}`);
  if (p.bizLine && p.bizLine !== c.bizLine) return 否(`客户和项目的业务线不一致${找管理员}`);
  if (p.pooledAt || p.awaitAssignAt || p.result !== null || (p.phase !== "线索" && p.phase !== "商机")) return 否(`项目已经走到${p.result !== null ? "结束" : p.phase}${找管理员}`);
  if (await db.contract.findFirst({ where: { customerId }, select: { id: true } })) return 否(`这位客户已经签约${找管理员}`);
  if (await db.entLineFix.findFirst({ where: { customerId, ...没做完 }, select: { id: true } })) return 否("已经报过了，等市场管理确认");
  const 拦 = await 客户有未裁定异议(db, [customerId]);
  if (拦) return 否(拦);
  if ((await 看全部(() => 交接中的客户([customerId], db))).size) return 否("这位客户正在移交，等对方确认；要报先撤回移交");
  if ((await 待审批的客户ids(db)).has(customerId)) return 否("这位客户的退回公海还在等审批");
  if (await db.entDeleteRequest.findFirst({ where: { status: 删除申请状态.待, customerId }, select: { id: true } })) return 否("这位客户的删除申请还在等审批");
  return { 能: true, 现线: c.bizLine as 线, 去线, projectId: p.id, 名: 客户显名(c) };
}

export async function 能报分错线(me: 谁, customerId: string): Promise<可报> {
  if (!分错线开着()) return { 能: false }; // 没带原因 = 页面上不摆这一项
  const org = await 读组织();
  if (只读角色(me, org) || 只看的人(org, me.id)) return { 能: false };
  const r = await 核能报(prisma, me, customerId);
  if (!r.能) return r.不摆 ? { 能: false } : { 能: false, 原因: r.原因 };
  return { 能: true, 现线: r.现线, 去线: r.去线, 会补: await 占过名额(prisma, r.projectId, me.id) };
}

/** 这条线索占过他的名额：有算数的分配记录，或本身是补发来的（自己新建的不算） */
const 占过名额 = async (db: 库 | typeof prisma, projectId: string, userId: string): Promise<boolean> =>
  !!(await db.entLeadAssign.findFirst({ where: { projectId, toUserId: userId, counted: true }, select: { id: true } })) || (await 是补发来的(db, projectId, userId));

const 留痕 = (me: 人, action: string, r: { customerId: string; customerName: string; fromLine: string; toLine: string; reason: string }, 做了: string, 另: object = {}) =>
  recordAudit({ user: { id: me.id, name: me.name ?? "" }, action, entity: "Customer", entityId: r.customerId, summary: `${做了}：客户「${r.customerName}」${r.fromLine} → ${r.toLine}`, detail: { 从: r.fromLine, 到: r.toLine, 理由: r.reason, ...另 } });

export async function 提交分错线(me: 人, customerId: string, reason: unknown, 现在: Date): Promise<分错线结果> {
  if (!分错线开着()) return { ok: false, error: "「分错业务线」还没打开" };
  const org = await 读组织();
  if (只读角色(me, org) || 只看的人(org, me.id)) return { ok: false, error: "你现在只能看，不能提交" };
  const 核 = 核手填原因(reason, await 读原因门槛(), "转让");
  if (!核.ok) return 核;
  const 成 = await 查完再写(async (tx) => {
    const r = await 核能报(tx, me, customerId);
    if (!r.能) return { ok: false as const, error: r.原因 };
    const 行 = await tx.entLineFix.create({ data: { customerId, projectId: r.projectId, customerName: r.名, fromLine: r.现线, toLine: r.去线, byUserId: me.id, reason: 核.值, status: 状态.待, createdAt: 现在, updatedAt: 现在 } });
    return { ok: true as const, 行 };
  }).catch((e) => {
    if ((e as { code?: string } | null)?.code === "P2002") return { ok: false as const, error: "已经报过了，等市场管理确认" };
    throw e;
  });
  if (!成.ok) return 成;
  await 留痕(me, "line-fix", 成.行, "报分错业务线");
  await notify([...org.成员.keys()].filter((id) => id !== me.id && org.成员.get(id)!.角色们.includes("marketing_mgr") && 能确认分错线({ id }, org)), {
    kind: "分错业务线", title: `${me.name ?? ""} 报了分错业务线，等你确认`, body: `客户「${成.行.customerName}」${成.行.fromLine} → ${成.行.toLine}。原因：${核.值}`, link: 分错线页, key: `line-fix:${成.行.id}`,
  });
  return { ok: true, 话: "已提交，等市场管理确认。确认前客户仍在你名下，超时不计时" };
}

/** 抢定：还是「从」这个状态才改，抢到回这一行 */
async function 抢(id: string, 从: string, data: Prisma.EntLineFixUpdateManyMutationInput): Promise<EntLineFix | null> {
  return 查完再写(async (tx) => ((await tx.entLineFix.updateMany({ where: { id, status: 从 }, data })).count ? tx.entLineFix.findUnique({ where: { id } }) : null));
}

export async function 撤回分错线(me: 人, id: string, 现在: Date): Promise<分错线结果> {
  const r = await prisma.entLineFix.findUnique({ where: { id } });
  if (!r || r.byUserId !== me.id) return { ok: false, error: "只有提交的人能撤回" };
  if (!(await 抢(id, 状态.待, { status: 状态.撤回, decidedById: me.id, decidedAt: 现在, updatedAt: 现在 }))) return { ok: false, error: 处理过话 };
  await 留痕(me, "line-fix-withdraw", r, "撤回分错业务线");
  await 分错线办结();
  return { ok: true, 话: "已撤回，客户还在你名下，超时接着算" };
}

async function 核确认人(me: 人, id: string): Promise<{ r: EntLineFix; org: 组织 } | { error: string }> {
  const org = await 读组织();
  if (!能确认分错线(me, org)) return { error: "只有市场管理或系统管理员能确认" };
  const r = await prisma.entLineFix.findUnique({ where: { id } });
  if (!r) return { error: 处理过话 };
  if (r.byUserId === me.id) return { error: "自己提交的不能自己确认" };
  return { r, org };
}

export async function 退回分错线(me: 人, id: string, note: unknown, 现在: Date): Promise<分错线结果> {
  const x = await 核确认人(me, id);
  if ("error" in x) return { ok: false, error: x.error };
  const 核 = 核手填原因(note, await 读原因门槛(), "凭证退回"); // 来源只用来套字数校验，退回理由不进原因归类
  if (!核.ok) return 核;
  if (!(await 抢(id, 状态.待, { status: 状态.退回, note: 核.值, decidedById: me.id, decidedAt: 现在, updatedAt: 现在 }))) return { ok: false, error: 处理过话 };
  await 留痕(me, "line-fix-reject", x.r, "退回分错业务线", { 退回理由: 核.值 });
  await 分错线办结();
  await notify([x.r.byUserId], { kind: "分错业务线", title: `客户「${x.r.customerName}」的分错业务线被退回`, body: `市场管理：${核.值}。客户仍由你跟进，超时接着算`, link: `/customers/${x.r.customerId}`, key: `line-fix-done:${id}` });
  return { ok: true, 话: "已退回，客户仍由原来的销售跟进" };
}

class 拦下 extends Error {}

/** 对象还是不是提交时那样：回作废原因，没变回 null */
function 变了话(r: EntLineFix, c: { salesOwnerId: string | null; bizLine: string | null; deletedAt: Date | null; pool: object | null } | null, p: { customerId: string; ownerId: string; bizLine: string | null; pooledAt: Date | null; deletedAt: Date | null; result: string | null; phase: string } | null, 几个: number, 该在 = r.fromLine): string | null {
  if (!c || c.deletedAt || !p || p.deletedAt) return "客户或项目已经删除";
  if (c.pool || p.pooledAt) return "客户已经进了公海";
  if (p.customerId !== r.customerId || 几个 !== 1) return "客户名下的项目变了"; // 等确认时又建了项目、或项目挪到了别的客户
  if (c.salesOwnerId !== r.byUserId || p.ownerId !== r.byUserId) return "已经换了负责人";
  if (c.bizLine !== 该在 || (p.bizLine && p.bizLine !== 该在)) return "业务线已经改过";
  if (p.result !== null || (p.phase !== "线索" && p.phase !== "商机")) return "项目已经往后走了";
  return null;
}
const 客列 = { salesOwnerId: true, bizLine: true, deletedAt: true, pool: { select: { customerId: true } } } as const;
const 项列 = { customerId: true, ownerId: true, bizLine: true, assignDir: true, pooledAt: true, deletedAt: true, result: true, phase: true, name: true, awaitAssignAt: true } as const;
const 读现状 = (db: 库 | typeof prisma, r: EntLineFix) => 看全部(async () => ({
  c: await db.customer.findUnique({ where: { id: r.customerId }, select: 客列 }),
  p: await db.project.findUnique({ where: { id: r.projectId }, select: 项列 }),
  几个: await db.project.count({ where: { customerId: r.customerId, deletedAt: null } }),
}));

/** 这条项目是不是这次系统按新线从原负责人手里分出去的：回接手人 */
async function 这次分给(db: 库 | typeof prisma, r: EntLineFix, 系统号: string): Promise<string | null> {
  const a = await db.entLeadAssign.findFirst({ where: { projectId: r.projectId }, orderBy: { createdAt: "desc" }, select: { toUserId: true, fromUserId: true, byUserId: true, line: true } });
  return a && a.fromUserId === r.byUserId && a.byUserId === 系统号 && a.line === r.toLine && a.toUserId !== r.byUserId ? a.toUserId : null;
}

/** 改线：客户、项目、分配方向一起改；原来的方向记在 note，退线时还原 */
const 改线 = (r: EntLineFix, 现在: Date) => 看全部(() => 查完再写(async (tx) => {
  const { c, p, 几个 } = await 读现状(tx, r);
  const 变 = 变了话(r, c, p, 几个);
  if (变) throw new 拦下(变);
  await tx.customer.update({ where: { id: r.customerId }, data: { bizLine: r.toLine } });
  await tx.project.update({ where: { id: r.projectId }, data: { bizLine: r.toLine, ...(p!.assignDir === r.fromLine ? { assignDir: r.toLine } : {}) } });
  await tx.entLineFix.update({ where: { id: r.id }, data: { note: JSON.stringify({ 原线: p!.bizLine, 原向: p!.assignDir }), updatedAt: 现在 } });
}));

/** 改过线的改回报之前的值，回原来的值；已经到了别人名下的不碰 */
async function 还线(tx: 库, r: EntLineFix) {
  const 现 = await tx.entLineFix.findUniqueOrThrow({ where: { id: r.id }, select: { note: true } });
  const 原 = 现.note ? (JSON.parse(现.note) as { 原线: string | null; 原向: string | null }) : null;
  if (!原) return null;
  await tx.project.updateMany({ where: { id: r.projectId, bizLine: r.toLine, OR: [{ ownerId: r.byUserId }, 项目在公海] }, data: { bizLine: 原.原线, assignDir: 原.原向 } });
  await tx.customer.updateMany({ where: { id: r.customerId, bizLine: r.toLine, OR: [{ salesOwnerId: r.byUserId }, { pool: { isNot: null } }] }, data: { bizLine: r.fromLine } });
  return { 客户线: r.fromLine, 项目线: 原.原线, 分配方向: 原.原向 };
}

/** 没分出去：线和方向改回，申请回到待确认 */
const 退线 = (r: EntLineFix, 现在: Date) => 看全部(() => 查完再写(async (tx) => {
  await 还线(tx, r);
  await tx.entLineFix.update({ where: { id: r.id }, data: { status: 状态.待, note: null, decidedById: null, decidedAt: null, updatedAt: 现在 } });
}));

/** 客户、待办随走，占过名额的记 1 条待补，申请落定（同一事务） */
async function 收尾(r: EntLineFix, 新: string, 系统号: string, me: 人, 现在: Date): Promise<{ 补了: boolean }> {
  const way = await 分配方式叫法(1);
  return 看全部(() => 查完再写(async (tx) => {
    const { c, p } = await 读现状(tx, r);
    let 动过 = false;
    if (!c || c.deletedAt || c.pool || !p || p.customerId !== r.customerId || p.ownerId !== 新 || (c.salesOwnerId !== r.byUserId && c.salesOwnerId !== 新)) 动过 = true;
    // 分出去以后又被转手、删除、放回的：客户和待办不再碰，名额照补、申请照样落定
    if (!动过 && c!.salesOwnerId === r.byUserId) await 转客户给销售(tx, r.customerId, r.byUserId, 新, 系统号, way);
    if (!动过) await 换负责人待办(tx, { id: r.projectId, customerId: r.customerId, name: p!.name, pooledAt: p!.pooledAt }, r.byUserId, 新, true, 现在);
    const 占过 = await 占过名额(tx, r.projectId, r.byUserId);
    const 有 = await tx.entLeadMakeup.findFirst({ where: { userId: r.byUserId, projectId: r.projectId, usedAt: null, voidAt: null, kind: 人工待补种类 }, select: { id: true } });
    if (占过 && !有) await tx.entLeadMakeup.create({ data: { userId: r.byUserId, projectId: r.projectId, line: r.fromLine, kind: 人工待补种类, createdAt: 现在 } });
    await tx.entLineFix.update({ where: { id: r.id }, data: { status: 状态.同意, note: null, toUserId: 新, decidedById: me.id, decidedAt: 现在, updatedAt: 现在 } });
    return { 补了: 占过 };
  }));
}

/** 处理中多久没动静算断了，可以接着点 */
const 断了分钟 = 2;

export async function 同意分错线(me: 人, id: string, 现在: Date, 附话?: string): Promise<分错线结果> {
  const x = await 核确认人(me, id);
  if ("error" in x) return { ok: false, error: x.error };
  const 读 = 读附言(附话);
  if (!读.ok) return 读;
  const { 附言 } = 读;
  // 断在中间的那条：两分钟没动静才让接着做（updatedAt 当锁，抢到的那位往前拨）
  const r = (await 抢(id, 状态.待, { status: 状态.中, decidedById: me.id, updatedAt: 现在 }))
    ?? (await 查完再写(async (tx) => ((await tx.entLineFix.updateMany({ where: { id, status: 状态.中, updatedAt: { lt: new Date(现在.getTime() - 断了分钟 * 60_000) } }, data: { decidedById: me.id, updatedAt: 现在 } })).count ? tx.entLineFix.findUnique({ where: { id } }) : null)));
  if (!r) return { ok: false, error: x.r.status === 状态.中 ? "正在处理，请过两分钟再看" : 处理过话 };
  const { 系统操作人 } = await import("./scheduled-assign");
  try {
    let 新 = await 这次分给(prisma, r, 系统操作人.id);
    if (!新) {
      if (!r.note) await 改线(r, 现在);
      else {
        // 上次断在改线之后：接着分之前再核一遍没人动过，不从别人手里分走
        const { c, p, 几个 } = await 读现状(prisma, r);
        const 变 = 变了话(r, c, p, 几个, r.toLine);
        if (变) throw new 拦下(变);
      }
      const [{ 定时分出去 }, { 定时分配令牌 }] = await Promise.all([import("@/app/(app)/leads/assign-actions"), import("./scheduled-assign-token")]);
      let 错 = "";
      try {
        const 分 = await 看全部(() => 定时分出去(定时分配令牌, 系统操作人, r.projectId, null, "分错业务线改派", true));
        if (!分.ok) 错 = 分.error;
      } catch (e) { 错 = "分配时出错"; console.error("[分错业务线] 分配出错", e); }
      // 以库里为准：抛错也可能已经分出去
      新 = await 这次分给(prisma, r, 系统操作人.id);
      if (!新) {
        await 退线(r, 现在);
        return { ok: false, error: `${r.toLine}现在没有分出去：${挑不到原因(错).replace(/：线索留在原处/, "").replace(/，或者手动分/, "") || "没有能接的人"}。申请还在，稍后再点同意` };
      }
    }
    const { 补了 } = await 收尾(r, 新, 系统操作人.id, me, 现在);
    await 留痕(me, "line-fix-approve", r, "同意分错业务线", { 接手人: 新, 补一条: 补了, ...(附言 ? { 附言 } : {}) });
    await 分错线办结();
    await notify([r.byUserId], { kind: "分错业务线", title: `客户「${r.customerName}」已改到${r.toLine}`, body: `市场管理同意了，客户已分给${r.toLine}的同事${补了 ? "，给你补 1 条名额" : ""}${附言尾(附言)}`, link: null, key: `line-fix-done:${id}` });
    const 名 = (await prisma.user.findUnique({ where: { id: 新 }, select: { name: true } }))?.name ?? "";
    return { ok: true, 话: `已改到${r.toLine}，分给了${名}${补了 ? "，原来的销售补 1 条" : ""}` };
  } catch (e) {
    if (!(e instanceof 拦下)) throw e;
    // 对象被人动过：不硬做，作废了结（留在处理中就没有出口了）
    // 上次改过线的同一事务里改回，原值留在记录里
    const 报前 = await 看全部(() => 查完再写(async (tx) => {
      const 原 = await 还线(tx, r);
      await tx.entLineFix.updateMany({ where: { id, status: 状态.中 }, data: { status: 状态.作废, note: e.message, decidedAt: 现在, updatedAt: 现在 } });
      return 原;
    }));
    await 留痕(me, "line-fix-approve", r, "同意分错业务线没做成", { 原因: e.message, ...(报前 ? { 报之前: 报前 } : {}) });
    await 分错线办结();
    await notify([r.byUserId], { kind: "分错业务线", title: `客户「${r.customerName}」的分错业务线申请已作废`, body: `${e.message}，不用再等确认`, link: null, key: `line-fix-done:${r.id}` });
    return { ok: false, error: `${e.message}，这条申请已作废` };
  }
}

/** 对象变了的待确认申请作废（钟上每分钟、打开页面时） */
export async function 作废失效分错线(现在: Date): Promise<number> {
  const 们 = await prisma.entLineFix.findMany({ where: { status: 状态.待 }, take: 200, orderBy: { createdAt: "asc" } });
  if (!们.length) return 0;
  const org = await 权限组织(prisma);
  if (!org) return 0;
  let n = 0;
  for (const r of 们) {
    const { c, p, 几个 } = await 读现状(prisma, r);
    const 因 = 变了话(r, c, p, 几个) ?? (org.成员.has(r.byUserId) ? null : "提交的人已停用");
    if (!因 || !(await 抢(r.id, 状态.待, { status: 状态.作废, note: 因, decidedAt: 现在, updatedAt: 现在 }))) continue;
    n++;
    await notify([r.byUserId], { kind: "分错业务线", title: `客户「${r.customerName}」的分错业务线申请已作废`, body: `${因}，不用再等确认`, link: null, key: `line-fix-done:${r.id}` });
  }
  if (n) await 分错线办结();
  return n;
}

/** 满 24 小时没处理：再提醒市场管理一次，同时提醒系统管理员（同一条只提醒一次，键去重） */
export async function 钟上分错线提醒(现在: Date): Promise<number> {
  await 刷新公司自定日();
  if (在夜里(现在)) return 0; // 夜里到点的等免打扰结束后第一遍再办（E-1786）
  const 们 = await prisma.entLineFix.findMany({ where: { ...没做完, createdAt: { lte: new Date(现在.getTime() - 24 * 3600_000) } }, take: 200, orderBy: { createdAt: "asc" } });
  if (!们.length) return 0;
  const org = await 权限组织(prisma);
  if (!org) return 0;
  for (const r of 们) {
    await notify([...org.成员.keys()].filter((id) => id !== r.byUserId && 能确认分错线({ id }, org)), { kind: "分错业务线", title: `分错业务线等了一天，还没确认`, body: `客户「${r.customerName}」${r.fromLine} → ${r.toLine}。等确认时超时不计时，请尽快处理`, link: 分错线页, key: `line-fix-remind:${r.id}` });
  }
  return 们.length;
}

export async function 客户的分错线(me: 谁, customerId: string): Promise<null | { id: string; 状态: string; 理由: string; 现线: string; 去线: string; 提交人: string; 提交时刻: Date; 能撤回: boolean; 能处理: boolean; 退回理由?: string }> {
  const r = await prisma.entLineFix.findFirst({ where: { customerId }, orderBy: { createdAt: "desc" } });
  if (!r) return null;
  const 等 = r.status === 状态.待 || r.status === 状态.中;
  if (!等) {
    // 退回的只给提交人看，换了负责人就不再显示
    if (r.status !== 状态.退回 || r.byUserId !== me.id) return null;
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true } });
    if (c?.salesOwnerId !== me.id) return null;
  }
  const org = await 读组织();
  const u = await prisma.user.findUnique({ where: { id: r.byUserId }, select: { name: true } });
  return { id: r.id, 状态: r.status, 理由: r.reason, 现线: r.fromLine, 去线: r.toLine, 提交人: u?.name ?? "", 提交时刻: r.createdAt, 能撤回: r.status === 状态.待 && r.byUserId === me.id, 能处理: 等 && r.byUserId !== me.id && 能确认分错线(me, org), ...(r.status === 状态.退回 && r.note ? { 退回理由: r.note } : {}) };
}

export type 分错线行 = { id: string; customerId: string; 客户名: string; 编号: number | null; 现线: string; 去线: string; 提交人: string; 理由: string; 提交时刻: Date; 能打开: boolean; 能处理: boolean };
/** 市场管理、系统管理员看全部；只读管理员看得到、没有按钮；别人空 */
export async function 待确认的分错线(me: 谁): Promise<分错线行[] | null> {
  const org = await 权限组织();
  if (!org) return null;
  const 办 = 能确认分错线(me, org);
  if (!办 && !只读角色(me, org)) return null;
  const 们 = await prisma.entLineFix.findMany({ where: 没做完, orderBy: { createdAt: "asc" }, take: 200 });
  if (!们.length) return [];
  const 人们 = new Map((await prisma.user.findMany({ where: { OR: 们.map((r) => ({ id: r.byUserId })) }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 客 = { OR: 们.map((r) => ({ id: r.customerId })) };
  const 号们 = new Map((await 看全部(() => prisma.customer.findMany({ where: 客, select: { id: true, customerNo: true } }))).map((c) => [c.id, c.customerNo]));
  const 看得到 = new Set((await prisma.customer.findMany({ where: 客, select: { id: true } })).map((c) => c.id));
  return 们.map((r) => ({ id: r.id, customerId: r.customerId, 客户名: r.customerName, 编号: 号们.get(r.customerId) ?? null, 现线: r.fromLine, 去线: r.toLine, 提交人: 人们.get(r.byUserId) ?? "", 理由: r.reason, 提交时刻: r.createdAt, 能打开: 看得到.has(r.customerId), 能处理: 办 && r.byUserId !== me.id }));
}
