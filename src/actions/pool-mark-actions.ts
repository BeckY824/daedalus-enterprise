"use server";

/**
 * 公海里标无效客户、恢复有效客户（2026-10-29，P7；从 app/(app)/pool/actions.ts 搬来，T-1798：公用动作不反过来引页面）。
 * 规矩：老板、主管能标无效；恢复 = 系统管理员、回收站副手（V3.5.1）。只认还在客户公海里的客户（项目行的客户归别人，不在这里标）。
 * 先拦权限、再看参数：权限矩阵拿空参数调，得先说「无权」（tests/permissions/matrix.test.ts）
 */
import { 读附言 } from "@/lib/biz-core/reject-reason";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能管公海, 能恢复 } from "@/lib/biz-core/permissions";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部, 恢复写, 只读错误 } from "@/lib/team-scope";
import { 收原因, 收手写 } from "@/lib/biz-core/reason-write";
import { 手填原因缺话 } from "@/lib/biz-core/reason-text";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 记原因待归, 请归原因 } from "@/lib/biz-core/reason-enroll";
import { 公海标号, 来源登记 } from "@/lib/enterprise/reason-class";
import { 核无效原因附件, 无效要附件话, 凭证附件编号 } from "@/lib/biz-core/invalid-attach-gate";
import { 公海按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 恢复了回给申请人 } from "@/lib/enterprise/restore-request";

/** 提示 / 有没撤成：撤销公海项目整包退回客户那一半带出来的话（撤销公海 同名字段，撤销条接着写） */
export type 标记结果 = { ok: true; updated: number; unchanged: number; 已撤回?: number; 提示?: string; 有没撤成?: true; /** 客户移交没了结、跟着客户没撤的项目几个（不含已在 没撤完 里的；提示 里已经说了，界面别再按「有人动过」说一遍） */ 随客户没撤?: number; /** 恢复有效客户 才带：这个人点「撤销」（再标无效）过不过得去，过不去的界面不摆撤销（T-0991） */ 能撤?: boolean; /** 撤销中途出错、还能再撤的（T-0993） */ 没撤完?: 没撤完的 } | { ok: false; error: string; 没撤完?: 没撤完的 };
/** 再点一次撤销只交这几个项目、整包里只交这几位客户 */
export type 没撤完的 = { 项目: string[]; 客户: string[] };

const 只企业版项目模式 = { ok: false as const, error: "统一公海只在企业版项目模式里有" };

async function 开着(): Promise<boolean> {
  return 有规矩("公海") && (await getBusiness()).projectMode === true;
}

/** 参数规整：只认字符串 id，去重，最多 500 个（一页最多 100 行，留余量给以后批量） */
function 规整ids(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, 500);
}

function 刷新() {
  revalidatePath("/pool");
  revalidatePath("/customers");
  revalidatePath("/projects");
}

/** 前端交来的凭证：客户编号 → 凭证编号；形状不对的丢掉（后面核不过就是「已失效」） */
function 读凭证们(v: unknown): Record<string, string> {
  const 出: Record<string, string> = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "string" && x) 出[k] = x;
  }
  return 出;
}

const 撤恢复分钟 = 10;
/** 原因手写开着时，「恢复」后点「撤销」不再问原因：这位客户最近一次标 / 恢复就是本人刚做的恢复才算；沿用恢复前那句原因。别人标 / 恢复的也要数进来，放开查（T-1531） */
async function 刚恢复的(userId: string, 客户: string): Promise<{ 原文: string | null } | null> {
  const 近 = await 看全部(() => prisma.auditLog.findFirst({ where: { action: { in: ["pool-restore", "pool-invalid"] }, entity: "Customer", entityId: 客户 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { action: true, userId: true, at: true } }));
  if (近?.action !== "pool-restore" || 近.userId !== userId || Date.now() - 近.at.getTime() > 撤恢复分钟 * 60_000) return null;
  const 号 = 公海标号(客户);
  return { 原文: (await 看全部(() => 来源登记.判无效!.读(prisma, [号]))).get(号)?.原文 ?? null };
}

/**
 * 老板、主管把公海里的客户标成无效：标了的领不了、分不了。已经是无效的算没变。
 * 原因（P-界面-42，11-15）：设置里字典「无效原因」的一项，选「其他」写一句存成「其他：xxx」；可不传（老调用照旧）。
 * 不另加字段：原因记进这一条操作记录（审计日志 summary + detail.原因）；「入池原因」一列仍是退回时的原因，不被覆盖
 */
export async function 标无效客户(ids: string[], 原因?: unknown, 凭证?: unknown): Promise<标记结果> {
  const me = await requireUser();
  const org = await 权限组织();
  if (!能管公海(me, org)) return { ok: false, error: "只有总管理和销售管理能标无效客户" };
  if (!(await 开着())) return 只企业版项目模式;
  const 们 = 规整ids(ids);
  if (!们.length) return { ok: true, updated: 0, unchanged: 0 };
  // 销管、条线总管理只能标本业务线的（P-公海-07）：混了别线的整批不标
  const 别线 = await 公海按线拦(prisma, me, org, { 客户: 们 }, "标无效");
  if (别线) return { ok: false, error: 别线 };
  // 能标了才认原因：权限、业务线那几句照旧先说
  // T-1086：开关开着收手写整句，必写；登待归类和标记同一笔
  const 选 = await 收原因("invalid", "判无效", 原因);
  if (!选.ok) return 选;
  const 撤 = 收手写() && !选.值 && 们.length === 1 ? await 刚恢复的(me.id, 们[0]) : null;
  if (收手写() && !选.值 && !撤) return { ok: false, error: 手填原因缺话("", await 读原因门槛(), "判无效")! };
  let 归类号: string[] = [];
  // 「销售自述客户终止、无沟通佐证」：最近一条沟通带附件，或每位各传一份客户终止凭证（E-637 新口径）；只核这次真会标的那几位。
  // 凭证挂上和标无效同一个事务（标不上凭证跟着回滚）
  const 会标 = await prisma.customer.findMany({ where: { id: { in: 们 }, pool: { isNot: null }, poolInvalidAt: null }, select: { id: true } });
  const 凭证们 = 读凭证们(凭证);
  const 同时被改话 = "有客户刚被别人处理了，这次没有标，刷新看看再试";
  class 同时被改 extends Error {}
  let 结: { 错: string | null; r: { count: number } | null };
  try {
    结 = await prisma.$transaction(async (tx) => {
      const 会标ids = 会标.map((c) => c.id);
      const 附件错 = await 核无效原因附件(选.值, 会标ids, tx, { 凭证: 凭证们, 用户: me.id });
      if (附件错) return { 错: 附件错, r: null } as const;
      // 只改核过名单里、还在公海里、还没标的：领走了的不标（标了也没意义，还会在他以后再进公海时冒出来）；
      // 读名单之后才进公海的客户不在核过的名单里，不标（防绕过门槛）
      const 现在 = new Date();
      const r = await tx.customer.updateMany({ where: { id: { in: 会标ids }, pool: { isNot: null }, poolInvalidAt: null }, data: { poolInvalidAt: 现在 } });
      // 核附件时按「会标」的名单挂了凭证；这期间有人被领走 / 被别人标了，标上的比核过的少：整个事务回滚（凭证也跟着撤），不留挂了凭证没标上的
      if (r.count < 会标.length) throw new 同时被改();
      const 理由 = 选.值 ?? 撤?.原文 ?? null;
      for (const 段 of 分片(会标ids)) await tx.entPoolInvalidLog.createMany({ data: 段.map((customerId) => ({ customerId, at: 现在, byUserId: me.id, reason: 理由 })) });
      归类号 = [];
      if (选.手写) for (const id of 会标ids) 归类号.push(await 记原因待归(tx, { 来源: "判无效", sourceId: 公海标号(id), 原文: 选.值!, authorId: me.id }));
      return { 错: null, r } as const;
    });
  } catch (e) {
    if (e instanceof 同时被改) return { ok: false, error: 同时被改话 };
    throw e;
  }
  if (结.错 !== null || !结.r) return { ok: false, error: 结.错 ?? 无效要附件话 };
  const r = 结.r;
  if (r.count) {
    const 附件们 = await 凭证附件编号(Object.values(凭证们), { 用户: me.id, 客户们: Object.keys(凭证们) });
    await recordAudit({
      user: me, action: "pool-invalid", entity: "Customer", entityId: 们.length === 1 ? 们[0] : null, targets: { ids: 会标.map((c) => c.id) }, // 真标上的（上面核过 r.count 不少于会标）
      summary: `把公海里 ${r.count} 名客户标成无效客户${选.值 ?? 撤?.原文 ? `（原因：${选.值 ?? 撤?.原文}）` : ""}`,
      detail: { ids: 们, ...(选.值 ?? 撤?.原文 ? { 原因: 选.值 ?? 撤?.原文 } : {}), ...(附件们.length ? { 凭证附件: 附件们 } : {}) },
    });
    请归原因(归类号); // 原文在上面这条操作记录里，记完再归
    刷新();
  }
  return { ok: true, updated: r.count, unchanged: 们.length - r.count };
}

/**
 * 系统管理员、回收站副手能恢复：清掉无效标记，客户还在公海里，照常能领。
 * 只读管理员当回收站副手也能恢复（P-删-02）：恢复这一个动作的写放行（恢复写，判过 能恢复 才进）；领取、分配、彻底删照旧拦
 */
export async function 恢复有效客户(ids: string[], 附言?: string): Promise<标记结果> {
  const me = await requireUser();
  const org = await 权限组织();
  if (!能恢复(me, org)) return { ok: false, error: "只有系统管理员或回收站副手能恢复无效客户" };
  if (!(await 开着())) return 只企业版项目模式;
  const 们 = 规整ids(ids);
  if (!们.length) return { ok: true, updated: 0, unchanged: 0 };
  try {
    return await 恢复写(() => 恢复有效内(me, org, 们, 附言));
  } catch (e) {
    if (e instanceof 只读错误) return { ok: false, error: e.message };
    throw e;
  }
}

/** 每位最近一条还没恢复的标无效记录补上恢复时刻和人（T-1629 壬）；上线前标的没有记录，不补造 */
async function 留痕记恢复(tx: Prisma.TransactionClient, 们: string[], byUserId: string) {
  const 开着 = await 分段查(们, (段) => tx.entPoolInvalidLog.findMany({ where: { customerId: { in: 段 }, restoredAt: null }, orderBy: { at: "desc" }, select: { id: true, customerId: true } }));
  const 最近 = new Map<string, string>();
  for (const x of 开着) if (!最近.has(x.customerId)) 最近.set(x.customerId, x.id);
  for (const 段 of 分片([...最近.values()])) await tx.entPoolInvalidLog.updateMany({ where: { id: { in: 段 } }, data: { restoredAt: new Date(), restoredById: byUserId } });
}

async function 恢复有效内(me: Awaited<ReturnType<typeof requireUser>>, org: Awaited<ReturnType<typeof 权限组织>>, 们: string[], 附话?: string): Promise<标记结果> {
  // 设了业务线的回收站副手（销管、条线总管理）只能恢复本业务线的（P-公海-07）；系统管理员不限
  const 别线 = await 公海按线拦(prisma, me, org, { 客户: 们 }, "恢复");
  if (别线) return { ok: false, error: 别线 };
  const 读 = 读附言(附话);
  if (!读.ok) return { ok: false, error: 读.error };
  const { 附言 } = 读;
  const { 要恢复, r } = await prisma.$transaction(async (tx) => {
    const 要恢复 = (await 分段查(们, (段) => tx.customer.findMany({ where: { id: { in: 段 }, poolInvalidAt: { not: null } }, select: { id: true } }))).map((c) => c.id);
    const r = await tx.customer.updateMany({ where: { id: { in: 们 }, poolInvalidAt: { not: null } }, data: { poolInvalidAt: null } });
    await 留痕记恢复(tx, 要恢复, me.id);
    return { 要恢复, r };
  });
  if (r.count) {
    await recordAudit({
      user: me, action: "pool-restore", entity: "Customer", entityId: 们.length === 1 ? 们[0] : null, targets: { ids: 要恢复 },
      summary: `把 ${r.count} 名无效客户恢复成有效`,
      detail: { ids: 们, ...(附言 ? { 附言 } : {}) },
    });
    await 恢复了回给申请人(me, 们, 附言);
    刷新();
  }
  return { ok: true, updated: r.count, unchanged: 们.length - r.count, 能撤: 能管公海(me, org) };
}
