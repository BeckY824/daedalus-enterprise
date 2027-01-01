"use server";

/**
 * 企业版统一公海的两个新动作（2026-10-29，P7）：标无效客户、恢复有效客户。领取照用原来的（客户公海 领取、项目公海 领取项目）。
 * 10-30 交互改版补两个：老板、主管把项目行分给同事（分配公海项目，客户行照用 分配公海）；领 / 分项目行的撤销（撤销公海项目，规则 B）。
 * 规矩：老板、主管能标无效；恢复 = 系统管理员、回收站副手（V3.5.1）。只认还在客户公海里的客户（项目行的客户归别人，不在这里标）。
 * 先拦权限、再看参数：权限矩阵拿空参数调，得先说「无权」（tests/permissions/matrix.test.ts）
 */
import { 读附言 } from "@/lib/enterprise/reject-reason";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 公海分不给 } from "@/lib/owners";
import { 项目分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 项目跨线问题 } from "@/lib/enterprise/owner-same-line";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能管公海, 能恢复 } from "@/lib/enterprise/permissions";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules"; import { 退放 } from "@/lib/enterprise/pool-word";
import { 看全部, 恢复写, 只读错误 } from "@/lib/team-scope";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 查完再写, 连着出错 } from "@/lib/check-then-write";
import { 持有上限起点, 整批核上限 } from "@/lib/project/db";
import { 整批或不做 } from "@/lib/project-core/db";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 撤回项目公海, 撤不了标记 } from "@/lib/enterprise/pool-undo";
import { 名下挂着移交 } from "@/lib/enterprise/transfer-recheck";
import { 撤销时限毫秒 } from "@/lib/enterprise/owner-log-db";
import { 项目痕原状态, 写回出公海前状态 } from "@/lib/enterprise/cust-status-undo";
import { 带待办勾 } from "@/lib/project/carry-tasks";
import { type 重开的 } from "@/lib/project-core/carry-tasks";
import { 公海分配通知, 同事待分配随客户通知 } from "@/lib/enterprise/notice-sources"; import { 项目分走知会客户负责人, 收回分走知会 } from "@/lib/enterprise/notice-pool-owner";
import { 改小公海分给你通知 } from "@/lib/enterprise/notice-recall";
import { 分配方式叫法 } from "@/lib/enterprise/dict";
import { 收原因, 收手写 } from "@/lib/enterprise/reason-write";
import { 手填原因缺话 } from "@/lib/enterprise/reason-text";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 记原因待归, 请归原因 } from "@/lib/enterprise/reason-class-run";
import { 公海标号, 来源登记 } from "@/lib/enterprise/reason-class";
import { 核无效原因附件, 无效要附件话, 凭证附件编号 } from "@/lib/enterprise/invalid-attach-gate";
import { 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 在事务里分公海项目们, type 整包撤销 } from "@/lib/enterprise/pool-assign-projects";
import { 回避的公海项目, 对随带, type 随带分出 } from "@/lib/enterprise/pool-assign-avoid";
import { 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import { 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 公海按线拦 } from "@/lib/enterprise/pool-line-guard";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 恢复了回给申请人 } from "@/lib/enterprise/restore-request";
import { 不设配额开着 } from "@/lib/enterprise/assign-eta";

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

export type { 整包撤销 };

export type 分项目结果 =
  | { ok: true; 分到: string[]; 没分到: { id: string; 原因: string }[]; 给谁: { id: string; name: string }; 整包?: 整包撤销; 随带?: 随带分出; 撤不了?: string }
  | { ok: false; error: string };

/**
 * 老板、主管把线索公海里的项目分给同事（10-30，P0 #6）：权限同客户公海的 分配公海，持有上限照拦指派（超上限）。
 * 规矩同 领取公海项目：标了无效的客户的项目分不了、已结束的项目分不了（X-70）；记一行 pool-claim（操作人 = 我，到 = 给的那位），撤销认的就是这一行；
 * 客户不在客户公海里：分到的只换项目负责人，客户负责人不变；客户在客户公海里：客户和名下别的公海项目整包出公海给这位（P-公海-10，11-09 定，
 * 只有能管公海的销售管理、总管理走得到这里）。一个事务里逐个分（在事务里分公海项目们，lib/enterprise/pool-assign-projects.ts），分不了的说原因、不拦别的；
 * 持有上限整批核（M-公海-18，11-10）：这一批分完他会超上限就一个都不分。公海页同时勾了客户行的走 分配公海（带 项目ids），和客户同一个事务
 * 带待办（C-06，公海页页头的勾，没传按默认勾）：进公海时关掉的那批待办重新打开给分到的人
 */
export async function 分配公海项目(ids: string[], userId: string, 带待办?: boolean): Promise<分项目结果> {
  // E-503：一次人手批量操作 = 一轮，同一人收到的不同类型飞书合成 1 条、每类一行（站内照旧逐条）
  return 在一轮里(() => 分配公海项目内(ids, userId, 带待办));
}
async function 分配公海项目内(ids: string[], userId: string, 带待办?: boolean): Promise<分项目结果> {
  const me = await requireUser();
  const org = await 权限组织();
  if (!能管公海(me, org)) return { ok: false, error: "只有总管理和销售管理能把公海里的项目分给同事" };
  if (!(await 开着())) return 只企业版项目模式;
  const 给 = await prisma.user.findFirst({ where: { id: String(userId ?? ""), active: true }, select: { id: true, name: true } });
  if (!给) return { ok: false, error: "这位同事不在了或已停用，换一位" };
  // 只分给能当负责人的，不限业务线（P-转-08）；操作人只能动本线的另在下面拦（P-公海-07）
  const 不行 = await 公海分不给(me, 给.id);
  if (不行) return { ok: false, error: 不行 };
  const 们 = 规整ids(ids);
  const 非销售 = await 项目分出后只能销售(给.id, 们, prisma, undefined, true); // T-0226：公海项目分出去负责人只能是销售
  if (非销售) return { ok: false, error: 非销售 };
  const 挡 = await 回避的公海项目(me, 们); // T-1063：自己放回的不分，其余照分；下面的跨线不核它们
  { const 跨线 = await 项目跨线问题(给.id, 们.filter((x) => !挡.has(x)), prisma, org); if (跨线) return { ok: false, error: 跨线 }; } // 1212A-70：不跨业务线当负责人（公海分配）
  // 销管、条线总管理只能分本业务线的（P-公海-07）：混了别线的整批不分
  const 别线 = await 公海按线拦(prisma, me, org, { 项目: 们 }, "分配");
  if (别线) return { ok: false, error: 别线 };
  const 规则 = await 生效组织规则();
  // 客户在客户公海里的会整包换客户负责人（P-公海-10）、客户还在市场手里的整体给这位销售（P-公海-11）：事务外先钉住老签约（没缺的就不写）
  if (有规矩("公海")) await 钉住老签约();
  const way = 有规矩("公海") ? await 分配方式叫法(0) : "";
  const 查额 = 有规矩("公海") && !(await 不设配额开着()); // 恢复过的客户整包出公海计本月已分、查满额（E-666 七），设置事务外读好
  const 冷却 = await 读冷却设置(); // E-926：冷却设置事务前读好
  await 刷新公司自定日(); // 恢复分配事务里记 slot 用同步取时段，公司日历事务前读好（restore-count.ts）
  // 一个事务分完（M-公海-18，11-10 用户定）：分不了的（被人领走、已结束、验证中……）各说各的原因、不拦别的；
  // 持有上限整批核：动手前记下他名下原有几个，全部写完再数，超了整个事务回滚、一个都不分，回那句话（并发的后到那次同样整批失败）
  const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
    const 起 = await 持有上限起点(tx, 规则, 给.id);
    const 结果 = await 在事务里分公海项目们(tx, me.id, 给.id, 们, { org, way, 带: 带待办勾(带待办), 查额, 冷却, 挡 });
    await 整批核上限(tx, 起, "接");
    return 结果;
  })));
  if (!整批.ok) return { ok: false, error: 整批.超 };
  const { 分到, 没分到, 跟来, 连客户, 整包, 随客户 } = 整批.值;
  if (分到.length) {
    await recordAudit({
      user: me, action: "pool-assign", entity: "Project", entityId: 分到.length === 1 ? 分到[0] : null, targets: { ids: 分到, 含所属客户: true },
      summary: `把线索公海里 ${分到.length} 个项目分给 ${给.name}`,
      detail: { ids: 分到, 给: 给.id },
    });
    刷新();
    await 公海分配通知(me, 给.id, "项目", 分到, 跟来, 连客户); await 项目分走知会客户负责人(me, 给, 分到);
    if (随客户.length) await 同事待分配随客户通知(me.id, 给.id, 随客户);
  }
  const 随带 = 对随带({ 客户: [], 项目: 们 }, { 客户: [], 项目: 分到 }, 整包); // 回避的那个可能随客户整包走了
  return { ok: true, 分到, 没分到: 没分到.filter((x) => !随带.项目.includes(x.id)), 给谁: 给, ...(整包.原.length ? { 整包 } : {}), ...(随带.话 ? { 随带 } : {}), ...(await 撤不了标记(给, 整包.原.map((x) => x.id), 分到)) };
}

/** 撤销条带回来的 整包 不可信：只留形状对的，id 都是字符串 */
function 规整重开(v: unknown): 重开的 {
  const o = v as { 待办?: unknown; 计划?: unknown; 留原?: { 待办?: unknown; 计划?: unknown } };
  return { 待办: 规整ids(o.待办), 计划: 规整ids(o.计划), ...(o.留原 ? { 留原: { 待办: 规整ids(o.留原.待办), 计划: 规整ids(o.留原.计划) } } : {}) };
}

function 规整整包(x: unknown): 整包撤销 | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const 原 = Array.isArray(o.原)
    ? o.原.filter((r): r is { id: string; 值: string } => !!r && typeof r === "object" && typeof (r as { id?: unknown }).id === "string" && typeof (r as { 值?: unknown }).值 === "string")
        // 分 = 出公海前的客户分配（customer-assign-way.ts）：空或字符串才留，认不认得撤销时再核
        .map((r) => {
          const 分 = (r as { 分?: unknown }).分;
          return { id: r.id, 值: r.值, ...(分 === null || typeof 分 === "string" ? { 分 } : {}) };
        }).slice(0, 500)
    : [];
  if (!原.length) return null;
  const 带 = (o.带过来 ?? {}) as Record<string, unknown>;
  return { 原, 带过来: { 计划: 规整ids(带.计划), 待办: 规整ids(带.待办), 商机: 规整ids(带.商机), 项目: 规整ids(带.项目), ...(带.重开 && typeof 带.重开 === "object" ? { 重开: 规整重开(带.重开) } : {}) }, 公海项目: 规整ids(o.公海项目) };
}

/**
 * 撤销公海项目没撤成的那几个里，哪几个是我自己刚才已经撤回的（小修 1126-g 第 4 条，同 #478 客户那边的 刚撤回过的）：
 * A 标签页撤回了，B 标签页再点撤销，原来按「有人动过」说。撤回时 pool-claim 那一行删掉了，只能按撤销那条操作日志认：
 * 现在在线索公海里，时限内我记的「撤销领取 / 撤销分配」那条 撤成 里有它，且那之后没有领取、放回、转让留痕（projectNodeLog）。
 * 在公海 = 没有负责人在推，不会被别的路换走，比客户那边的判法稳
 */
async function 刚撤回过的项目(我: string, 动作: "领取" | "分配", ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  // 上界（P2029 核对）：ids 来自 撤销公海项目 的 规整ids（去重后 .slice(0, 500)），下面两条 in 最多 500 个 + 几个固定条件，不会过 999
  // 包 看全部：回了公海，限定着查不到
  const 在公海 = (await 看全部(() => prisma.project.findMany({ where: { id: { in: ids }, pooledAt: { not: null } }, select: { id: true } }))).map((p) => p.id);
  if (!在公海.length) return new Set();
  const 要 = new Set(在公海);
  const 日志 = await prisma.auditLog.findMany({
    where: { userId: 我, entity: "Project", at: { gte: new Date(Date.now() - 撤销时限毫秒) }, summary: { startsWith: `撤销${动作}：` } },
    orderBy: { at: "desc" }, select: { at: true, detail: true },
  });
  const 撤回于 = new Map<string, Date>();
  for (const l of 日志) {
    let 们: unknown;
    try { 们 = (JSON.parse(l.detail ?? "{}") as { 撤成?: unknown }).撤成; } catch { continue; }
    if (!Array.isArray(们)) continue;
    for (const id of 们) if (typeof id === "string" && 要.has(id) && !撤回于.has(id)) 撤回于.set(id, l.at);
  }
  if (!撤回于.size) return new Set();
  const 这几个 = [...撤回于.keys()];
  const 最早 = new Date(Math.min(...[...撤回于.values()].map((d) => d.getTime())));
  const 痕 = await 看全部(() => prisma.projectNodeLog.findMany({
    where: { projectId: { in: 这几个 }, kind: { in: ["pool-claim", "pool-release", "transfer"] }, at: { gt: 最早 } },
    select: { projectId: true, at: true },
  }));
  const 动过 = new Set(痕.filter((x) => x.at > 撤回于.get(x.projectId)!).map((x) => x.projectId));
  return new Set(这几个.filter((id) => !动过.has(id)));
}

/**
 * 撤销刚才从项目公海领 / 分走的项目（规则 B，6 秒内点）：项目回项目公海，负责人还给原来那位。
 * 认不认看留痕（撤回项目公海）：得是我在撤销时限内领 / 分给 现 的那一下。撤分配只有老板、主管能点
 * 分配时客户整包出了客户公海的（整包，P-公海-10）：整包退回——客户回客户公海、负责人还原，一起带出的项目回线索公海，
 * 带过来的活还回去，被撤的换负责人记录删掉（P-撤销-01、M-公海-01）。走 撤销公海 的分配那一支，认不认按它（得是我刚把客户从原负责人换给 给谁 的）。
 * 只退这次带出的：整包 是这次分配返回的，别的客户、项目不碰
 * 客户状态（P-撤销-01 按原样回滚，复审 11-25）：一位客户一个事务，这位这一批的项目全撤成了、这次的出公海都撤完了，
 * 还回各项目 pool-claim 上记的原值（cust-status-undo.ts，只认服务端留痕）；撤了一半、老留痕没记：照旧按 撤回项目公海 里的重算。
 * 哪位客户按事务里库里项目所属的认；整包出了客户公海的客户交给下面 撤销公海「分配」统一还（读领取行上的原值）
 * 整包出了客户公海的客户，分到的人已发起移交、还没了结：客户那一半不撤（撤销公海），这里的项目也跟着不撤，整位不动（T-0931）。
 * 整包的客户先撤、勾的项目放进同一位客户那笔事务里一起撤：中间发起或收回移交都不会撤一半（T-0935）；客户因别的原因没撤成的，项目照旧在下面自己撤
 */
export async function 撤销公海项目(动作: "领取" | "分配", ids: string[], 给谁?: string, 整包?: 整包撤销): Promise<标记结果> {
  const me = await requireUser();
  const org = 动作 === "分配" ? await 权限组织() : null;
  if (动作 === "分配" && (!能管公海(me, org) || !给谁)) return { ok: false, error: "只有总管理和销售管理能撤销分配" };
  if (!(await 开着())) return 只企业版项目模式;
  const 现 = 动作 === "分配" ? String(给谁) : me.id;
  const 们 = 规整ids(ids);
  const 包 = 动作 === "分配" ? 规整整包(整包) : null;
  if (动作 === "分配") {
    // 销管、条线总管理只能撤本业务线的（P-公海-07）：连整包带出的客户、项目一起核
    const 别线 = await 公海按线拦(prisma, me, org, { 项目: [...们, ...(包?.公海项目 ?? [])], 客户: 包?.原.map((x) => x.id) ?? [] }, "撤销分配");
    if (别线) return { ok: false, error: 别线 };
  }
  const 撤成的: string[] = [];
  // 按客户分组（事务外先分，事务里再核）：撤不成的项目各自不动，同原来逐个撤
  const 项目客户 = new Map((await 看全部(() => prisma.project.findMany({ where: { id: { in: 们 } }, select: { id: true, customerId: true, pooledAt: true } }))).map((p) => [p.id, p]));
  const 组 = new Map<string, string[]>();
  for (const id of 们) {
    const k = 项目客户.get(id)?.customerId ?? `?${id}`;
    组.set(k, [...(组.get(k) ?? []), id]);
  }
  const 整包客户 = new Set(包?.原.map((x) => x.id) ?? []);
  const 随包 = 们.filter((id) => { const p = 项目客户.get(id); return !!p && !p.pooledAt && 整包客户.has(p.customerId); });
  const 包果 = 包 ? await 撤销公海("分配", 包.原, 包.带过来, 现, [...new Set([...包.公海项目, ...随包])]) : null;
  const 移交没撤 = new Set(包果?.移交没撤);
  // 只认这一次真撤成的（撤销公海 带回来）：另一个标签页先撤掉的不算自己的，留给下面 刚撤回过的项目 认
  const 随包撤了 = new Set(包果?.ok ? 包果.撤成项目 : []);
  let 随客户没撤 = 0;
  let 跟着出错 = 0; // 随客户没撤 里因客户那一半出错的
  // 中途出错的记下、接着撤后面的，做法同 撤销公海（T-0993）；客户那一半出错没撤的，项目跟着不撤，留给再点一次
  const 客户没撤完 = new Set(包果?.没撤完);
  const 没撤完: string[] = [];
  let 出错项目 = 0;
  const 连错 = 连着出错();
  for (const [客户, 全部] of 组) {
    撤成的.push(...全部.filter((id) => 随包撤了.has(id)));
    const 这几个 = 全部.filter((id) => !随包撤了.has(id));
    if (!这几个.length) continue;
    if (客户没撤完.has(客户)) { 没撤完.push(...这几个); 随客户没撤 += 这几个.length; 跟着出错 += 这几个.length; continue; }
    if (连错.该停()) { 没撤完.push(...这几个); 出错项目 += 这几个.length; continue; }
    let 出错了 = false;
    const 这组 = await 看全部(() => 查完再写(async (tx) => {
      if (整包客户.has(客户) && (移交没撤.has(客户) || (await 名下挂着移交(tx, [客户], 现)))) return null;
      // 以库里项目所属的客户为准：事务里再读一遍，有一个不是这位的（查完到这里之间被合并、换了客户）就不写回
      const 属 = await tx.project.findMany({ where: { id: { in: 这几个 } }, select: { customerId: true } });
      const 都是 = 属.length === 这几个.length && 属.every((p) => p.customerId === 客户);
      // 撤回项目公海 会删掉 pool-claim 那一行：先读原值
      const 原状态 = 都是 && !整包客户.has(客户) ? await 项目痕原状态(tx, 这几个) : undefined;
      const 成: string[] = [];
      for (const id of 这几个) if (await 撤回项目公海(tx, id, 现, me.id)) 成.push(id);
      if (成.length === 这几个.length) await 写回出公海前状态(tx, 客户, 原状态);
      return 成;
    })).catch((e): string[] => {
      出错了 = true;
      没撤完.push(...这几个);
      出错项目 += 这几个.length;
      连错.记(e, "撤销公海项目");
      return [];
    });
    if (!出错了) 连错.清();
    if (这组) 撤成的.push(...这组);
    else 随客户没撤 += 这几个.length;
  }
  const 撤了 = 撤成的.length;
  if (动作 === "分配") await 改小公海分给你通知(me, 现, "项目", 们, 没撤完, { 项目: 包?.公海项目, 客户: 包?.原.map((x) => x.id) });
  const 再撤 = 没撤完.length || 客户没撤完.size ? { 没撤完: { 项目: 没撤完, 客户: [...客户没撤完] } } : {};
  const 出错话 = 出错项目 ? `${们.length === 1 ? "这个项目" : `${出错项目} 个项目`}没撤成，可以再点一次撤销` : undefined;
  // 没撤成的里，我自己刚才已经撤回的（另一个标签页撤过，小修 1126-g 第 4 条，同 #478 客户那边）：算撤成、说一句，不让界面说「有人动过」
  const 早撤回 = await 刚撤回过的项目(me.id, 动作, 们.filter((id) => !撤成的.includes(id)));
  const 已撤回 = 早撤回.size;
  // 只按真撤回的收「分走」知会：没撤成的（接手人已推进、项目换了手、移交没了结）还在原处，通知留着
  if (动作 === "分配") await 收回分走知会(现, [...撤成的, ...早撤回]);
  const 已撤回话 = 已撤回 ? `${们.length === 1 ? "这个项目" : `${已撤回} 个项目`}刚才已经撤回公海了` : undefined;
  // 整包退回客户那一半：已撤回 / 改过 / 培育拦 / 事先筛掉 拼好的那句（提示、有没撤成）带出去，别只看 ok（复审 11-26 S1）。
  // 客户那一半一位都没撤成、项目这边撤了的：项目照样算撤了、照记日志，客户那句当没撤成说
  let 包话: string | undefined;
  let 包没撤成 = false;
  if (包果) {
    const r = 包果;
    if (!r.ok) {
      if (!撤了 && !已撤回) return { ok: false, error: [r.error, 出错话].filter(Boolean).join("；"), ...再撤 };
      包话 = `客户没撤销：${r.error}`;
      包没撤成 = true;
    } else {
      包话 = r.提示;
      包没撤成 = !!r.有没撤成;
      // 项目一个都没撤成、客户那一半撤成了（小修 1126-g 第 1 条）：客户那句一定带出去（撤干净了服务端不带话，这里补「已撤销 N 位客户」），
      // 界面按 提示 认「有撤成的」，不报撤销不了；只勾了项目行，「已撤销 N 位」后补上「客户」
      if (!撤了) 包话 = (包话 ?? (r.updated ? `已撤销 ${r.updated} 位` : undefined))?.replace(/^已撤销 (\d+) 位(?!客户)/, "已撤销 $1 位客户");
    }
  }
  // 只勾了项目行、整包退回客户的：撤销条先说撤了几个项目，客户那一半接在后面（复审 S-b）；客户那句的「已撤销 N 位」改成「另撤销 N 位客户」，不叠两个「已撤销」
  if (包话 && 撤了) 包话 = 包话.replace(/^已撤销 (\d+) 位/, "另撤销 $1 位客户");
  // 撤成几个项目在前，已撤回的接着说，客户那一半接在后面
  const 随客户话 = 随客户没撤 ? `${随客户没撤} 个项目跟着客户一起没撤` : undefined;
  if (出错话 && !撤了 && !已撤回 && !包话) return { ok: false, error: 出错话, ...再撤 };
  const 话 = 包话 || 已撤回话 || 随客户话 || 出错话 ? [撤了 ? `已撤销 ${撤了} 个项目` : undefined, 已撤回话, 包话, 随客户话, 出错话].filter(Boolean).join("；") : undefined;
  if (撤了) {
    忘掉企业版范围(); // 回到公海，原负责人回避名单变了
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: 们.length === 1 ? 们[0] : null, targets: { ids: 撤成的, 含所属客户: true }, // 记真撤成的，不记勾了但没撤成的
      summary: `撤销${动作}：${撤了} 个项目${退放()}线索公海`,
      // 撤成: 真撤回的那几个，刚撤回过的项目 按它认（ids 是这次要撤的全部，含没撤成的）
      detail: { ids: 们, 撤成: 撤成的 },
    });
    刷新();
  }
  return {
    ok: true, updated: 撤了, unchanged: 们.length - 撤了 - 已撤回,
    ...(已撤回 ? { 已撤回 } : {}),
    ...(话 ? { 提示: 话 } : {}),
    ...再撤,
    ...(包没撤成 || 随客户没撤 || 出错项目 ? { 有没撤成: true as const } : {}),
    // 客户出错跟着没撤的项目已在 没撤完 里，这里只回移交没了结的：两份不重叠，界面直接相加
    ...(随客户没撤 > 跟着出错 ? { 随客户没撤: 随客户没撤 - 跟着出错 } : {}),
  };
}
