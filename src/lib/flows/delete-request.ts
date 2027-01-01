/**
 * 删客户、删项目改申请（T-1025，E-1600；表 EntDeleteRequest，开关 delete-request 默认关）。
 * - 走法是「申请」的人（销售、销售管理、渠道运营删自己负责的）提交，系统管理员同意才进回收站；系统管理员自己照旧直接删（要写原因，delete-request-core.ts）。
 * - 状态：待处理 → 已同意 / 已拒绝 / 已撤回 / 已作废。同一对象同时只有一条待处理（库里部分唯一索引，迁移 20261224110000），没有自动到期。
 * - 对象变了就作废：不在每个转让入口挂钩子，按对象现状现算（失效原因们）；处理页、同意前、每分钟的钟各清一次。
 *   系统收回公海的保留：对象在公海、最近一条进公海留痕的操作人是 system、原负责人是申请人。人退的（本人、上级代退、离职）作废。
 * - 同意在一笔事务里：核失效 → 抢定 → 按申请人的身份重跑拦法 → 删。抢定之后任何一步不过都抛 申请拦下，整笔回滚，申请仍是待处理。
 *   系统管理员直接删的两个例外（连同事项目一起删、待分配照删）在这里都不给。
 * - 同意、拒绝都不许处理自己提的（提交后升成系统管理员的）：撤回后直接删。
 * - 批量的提交、同意、拒绝：某一条出错记进 没成的、接着做后面的（同一种错连着 3 条就停），通知和日志照跑。
 * - 开关只管收不收新申请。关掉后已有的申请还在库里、服务端撤回和处理仍认，但没有页面能看（处理页、首页、详情页头都不给，旧通知点进去 404）：关掉前请先处理完待处理的申请。
 * 时钟：都取 现在: Date，测试注入。
 */
import { randomUUID } from "node:crypto";
import type { EntDeleteRequest, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getBusiness } from "@/lib/business";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 查完再写, 连着出错 } from "@/lib/check-then-write";
import { 系统 } from "@/lib/project-core/timeout";
import { 项目不能删提示 } from "@/lib/project-core/db";
import { 删项目内, 项目删除拦, 最后项目话 } from "@/lib/project/delete-project";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 读组织, 读组织于 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是教练, 是系统管理员, 只读角色, 只看的人, type 谁 } from "@/lib/biz-core/permissions";
import { 删除走法, 能当删除申请人 } from "@/lib/biz-core/permissions-delete";
import { 按线的线, 按线范围of } from "@/lib/biz-core/line-viewer";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 客户删除阻塞, 删客户内, 删除依赖错误 } from "@/lib/enterprise/customer-delete";
import { 客户状态自动 } from "@/lib/biz-core/cust-status-auto-db";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 核手填原因 } from "@/lib/biz-core/reason-text";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { 记原因待归, 请归原因 } from "@/lib/enterprise/reason-class-run";
import { 只有总管理能删话, 回收站保留天数 } from "@/lib/enterprise/soft-delete";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 处理页列们 } from "@/lib/flows/delete-request-list";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 读附言, 附言尾 } from "@/lib/biz-core/reject-reason";
import { 客户被删通知 } from "@/lib/enterprise/customer-deleted-notice";
import { 本版有删除申请, 删除申请开着, 删除申请状态 as 状态, 删除申请页, 申请名, 申请名单, 随删作废, 通知申请作废, 种类叫法, type 作废行, type 删除种类 } from "@/lib/enterprise/delete-request-core";
import { 删除办结 } from "@/lib/enterprise/notice-settle";

type 库 = Prisma.TransactionClient;
type 人 = 谁 & { name?: string };
export const 拒绝理由上限 = 200;
export const 申请话 = {
  没开: "还没有开通删除申请",
  刚处理过: "这条申请刚被处理过了，刷新看看",
  不能处理: "只有系统管理员能处理删除申请",
  直接删: "你可以直接删除，不用申请",
  自己的: "不能处理自己提的，撤回后可直接删",
  出错: "这一条系统出错没做成，请稍后再试",
  停了: "连着出错，这一条还没处理，请稍后再试",
  客户已申请: "这位客户已经申请过删除，等系统管理员处理",
  项目已申请: "这个项目已经申请过删除，等系统管理员处理",
  项目随客户: "这个项目的客户已经申请删除，项目会跟着客户一起处理，不用另外申请",
  客户在途: "这位客户已申请删除，等系统管理员处理",
  公海里: "已经在公海里，不能申请删除",
  验证中: "名下有线索正在验证，等验证走完再删",
} as const;

/** 同意时拦下（申请保留）：抛它整笔回滚 */
class 申请拦下 extends Error {}

const 客户验证中 = async (tx: 库, customerId: string): Promise<boolean> =>
  !!(await 看全部(() => tx.entLeadVerify.findFirst({ where: { pending: { not: null }, project: { customerId, deletedAt: null } }, select: { projectId: true } })));

export const 能处理删除申请 = (me: 谁, org: 组织 | null): boolean =>
  本版有删除申请() && !!org && 是系统管理员(me, org) && !只读角色(me, org) && !只看的人(org, me.id);

/** 处理页看得到谁的申请：系统管理员、没设业务线的只读管理员 = 全部；设了业务线的只读管理员 = 本线的人提交的；其余（含销售教练）null = 看不到 */
export function 处理页看谁的(me: 谁, org: 组织 | null): "全部" | readonly string[] | null {
  if (!本版有删除申请() || !org) return null;
  if (能处理删除申请(me, org)) return "全部";
  if (!只读角色(me, org) || 是教练(me, org)) return null;
  return 按线的线(org, me.id) ? 按线范围of(org, me.id)?.人们 ?? [] : "全部";
}

/* ───────────── 提交 / 撤回 ───────────── */

export type 提交结果 =
  | { ok: true; batchId: string; 成的: { id: string; targetId: string; 名: string }[]; 没成的: { targetId: string; 名: string; 原因: string; /** 这位客户自己已经申请过（回执单独计数） */ 已申请?: true }[] }
  | { ok: false; error: string };

/** 提交（单个、批量同一个入口）：一条原因管这一批，每个对象各一笔事务，一个不成不影响别的；一个都没成回 ok: false */
export async function 提交删除申请(me: 人, org: 组织 | null, kind: 删除种类, ids: readonly string[], 写: unknown, 现在: Date): Promise<提交结果> {
  if (!删除申请开着() || !org) return { ok: false, error: 申请话.没开 };
  if (kind !== "customer" && kind !== "project") return { ok: false, error: "只有客户和项目能申请删除" };
  const 要 = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))];
  if (!要.length) return { ok: false, error: `请先选要删除的${种类叫法[kind]}` };
  const 核 = 核手填原因(写, await 读原因门槛(), "删除");
  if (!核.ok) return 核;
  const b = await getBusiness();
  const batchId = randomUUID();
  const 成的: { id: string; targetId: string; 名: string; 类别行: string }[] = [], 没成的: { targetId: string; 名: string; 原因: string; 已申请?: true }[] = [];
  const 挡 = 连着出错(), 废: 作废行[] = [];
  for (const id of 要) {
    if (挡.该停()) { 没成的.push({ targetId: id, 名: await 对象名(kind, id), 原因: 申请话.停了 }); continue; }
    const 记: { 名: string } = { 名: "" }; // 出错时也说得出是哪一个
    const r = await 查完再写((tx) => 提交一条(tx, me, org, kind, id, 核.值, batchId, b.customer, 现在, 记)).then((x) => { 挡.清(); return x; }).catch((e) => {
      // 部分唯一索引撞上 = 别处刚交了一条
      if ((e as { code?: string } | null)?.code === "P2002") return { 原因: kind === "customer" ? 申请话.客户已申请 : 申请话.项目已申请, 名: 记.名 };
      挡.记(e, "提交删除申请");
      return { 原因: 申请话.出错, 名: 记.名 };
    });
    if ("id" in r) { 成的.push({ id: r.id, targetId: id, 名: r.名, 类别行: r.类别行 }); 废.push(...r.废); }
    else 没成的.push({ targetId: id, 名: r.名, 原因: r.原因, ...(r.原因 === 申请话.客户已申请 ? { 已申请: true as const } : {}) });
  }
  await 通知申请作废(废);
  if (!成的.length) return { ok: false, error: 没成的.length === 1 ? 没成的[0].原因 : 没成的.map((x) => `${x.名 ? `「${x.名}」` : ""}${x.原因}`).join("；") };
  请归原因(成的.map((x) => x.类别行));
  const 名单 = 申请名单(成的.map((x) => ({ kind, targetName: x.名 })));
  await recordAudit({
    user: { id: me.id, name: me.name ?? "" }, action: "delete-request", entity: kind === "customer" ? "Customer" : "Project", entityId: 成的.length === 1 ? 成的[0].targetId : null,
    targets: { ids: 成的.map((x) => x.targetId) }, summary: `申请删除${名单}`, detail: { 申请: 成的.map((x) => x.id), 原因: 核.值 },
  });
  await notify([...org.成员.keys()].filter((x) => 能处理删除申请({ id: x }, org)), {
    kind: "删除申请", title: `${me.name ?? ""} 申请删除 ${成的.length} ${kind === "customer" ? "位客户" : "个项目"}`, body: `${名单}。原因：${核.值}`, link: 删除申请页, key: `delete-request:${batchId}`,
  });
  return { ok: true, batchId, 成的: 成的.map(({ id, targetId, 名 }) => ({ id, targetId, 名 })), 没成的 };
}

/** 连着出错停下后没轮到的那些：名字照样带上，让人知道是哪几位没处理；读不出来就空着 */
async function 对象名(kind: 删除种类, id: string): Promise<string> {
  if (kind === "project") return (await prisma.project.findUnique({ where: { id }, select: { name: true } }).catch(() => null))?.name ?? "";
  const c = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, pool: { select: { customerId: true } } } }).catch(() => null);
  return c ? 公海名打码(客户显名(c), !!c.pool) : "";
}
async function 申请对象名(id: string): Promise<string> {
  const r = await prisma.entDeleteRequest.findUnique({ where: { id }, select: { targetName: true } }).catch(() => null);
  return r ? 公海名打码(r.targetName, true) : "";
}

async function 提交一条(tx: 库, me: 人, org: 组织, kind: 删除种类, id: string, 原因: string, batchId: string, 客户叫法: string, 现在: Date, 记: { 名: string }): Promise<{ id: string; 名: string; 类别行: string; 废: 作废行[] } | { 原因: string; 名: string }> {
  const 待审 = (k: 删除种类, t: string) => tx.entDeleteRequest.findFirst({ where: { kind: k, targetId: t, status: 状态.待 } });
  // 换了负责人还挂着的旧申请：查完各项拦法、要建新的那一刻才作废
  const 旧们: EntDeleteRequest[] = [];
  let 名 = "", customerId = id;
  if (kind === "customer") {
    // 按提交的人的范围查：看不到的和不是自己负责的回同一句
    const c = await tx.customer.findUnique({ where: { id }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } });
    if (!c) return { 名, 原因: 只有总管理能删话 };
    记.名 = 名 = 公海名打码(客户显名(c), !!c.pool);
    if (c.pool) return { 名, 原因: 申请话.公海里 };
    const 走 = 删除走法(me, org, c.salesOwnerId);
    if (走 !== "申请") return { 名, 原因: 走 === "直接" ? 申请话.直接删 : 只有总管理能删话 };
    const 旧 = await 待审("customer", id);
    if (旧?.byUserId === me.id) return { 名, 原因: 申请话.客户已申请 };
    if (旧) 旧们.push(旧);
    const 错 = (await 删除依赖错误(tx, [id], 客户叫法)) ?? ((await 客户验证中(tx, id)) ? 申请话.验证中 : null);
    if (错) return { 名, 原因: 错 };
  } else {
    const p = await tx.project.findUnique({ where: { id }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true } });
    if (!p) return { 名, 原因: 项目不能删提示 };
    记.名 = 名 = p.name; customerId = p.customerId;
    if (p.pooledAt) return { 名, 原因: 申请话.公海里 };
    const 走 = 删除走法(me, org, p.ownerId);
    if (走 !== "申请") return { 名, 原因: 走 === "直接" ? 申请话.直接删 : 项目不能删提示 };
    const 旧 = await 待审("project", id), 随 = await 待审("customer", customerId);
    if (旧?.byUserId === me.id) return { 名, 原因: 申请话.项目已申请 };
    if (旧) 旧们.push(旧);
    if (随) {
      if ((await 失效原因们(tx, org, [随])).get(随.id) !== "已经换了负责人") return { 名, 原因: 申请话.项目随客户 };
      旧们.push(随);
    }
    const 错 = await 项目删除拦(tx, p, me);
    if (错) return { 名, 原因: 错 };
  }
  const 废: 作废行[] = [], note = "负责人已换，自动作废";
  for (const r of 旧们) {
    const n = await tx.entDeleteRequest.updateMany({ where: { id: r.id, status: 状态.待 }, data: { status: 状态.作废, note, decidedAt: 现在 } });
    if (n.count) 废.push({ ...r, note });
  }
  const 行 = await tx.entDeleteRequest.create({ data: { batchId, kind, targetId: id, targetName: 名, customerId, byUserId: me.id, reason: 原因, status: 状态.待, createdAt: 现在 } });
  return { id: 行.id, 名, 废, 类别行: await 记原因待归(tx, { 来源: "删除", sourceId: 行.id, 原文: 原因, authorId: me.id }) };
}

/**
 * 打开确认框之前先拦（客户删除预检）：走法是「申请」的客户里，在公海、已申请过、有验证中线索的先说，不等写完原因提交才拦。
 * 批量里只有几位是「已申请过」、其余没问题：放行，提交时那几位自然跳过；全都申请过才只说明
 * 开关关着、系统管理员直接删 = 不多拦；提交时事务里仍会再查一遍
 */
export async function 申请预检(me: 谁, org: 组织 | null, ids: readonly string[]): Promise<string | null> {
  if (!删除申请开着()) return null;
  const 们 = await 分段查([...new Set(ids)], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } }));
  const 错: { 名: string; 话: string }[] = [];
  for (const c of 们) {
    if (删除走法(me, org, c.salesOwnerId) !== "申请") continue;
    const 话 = c.pool ? 申请话.公海里
      : (await prisma.entDeleteRequest.findFirst({ where: { kind: "customer", targetId: c.id, byUserId: me.id, status: 状态.待 }, select: { id: true } })) ? 申请话.客户已申请
        : (await 客户验证中(prisma, c.id)) ? 申请话.验证中 : null;
    if (话) 错.push({ 名: 公海名打码(客户显名(c), !!c.pool), 话 });
  }
  const 别的 = 错.filter((x) => x.话 !== 申请话.客户已申请);
  if (!别的.length && 错.length < 们.length) return null;
  return 错.length ? (们.length === 1 ? 错[0].话 : (别的.length ? 别的 : 错).map((x) => `「${x.名}」${x.话}`).join("；")) : null;
}

/** 项目页开「申请删除」框之前问：它的客户有没有在途申请（提交一条 同样会拦，这里只为不让人白写原因）。换了负责人的旧申请不算 */
export async function 客户在途挡项目(org: 组织, projectId: string): Promise<boolean> {
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  const 随 = p && (await prisma.entDeleteRequest.findFirst({ where: { kind: "customer", targetId: p.customerId, status: 状态.待 } }));
  return !!随 && (await 失效原因们(prisma, org, [随])).get(随.id) !== "已经换了负责人";
}

/** 项目页开删除框之前问（走申请、直接删都问）：它是客户名下最后一个项目时回挡话和下一步，不让人白写原因；删的时候 项目删除拦 照旧再查 */
export async function 最后项目挡话(me: 谁, projectId: string, 要申请: boolean): Promise<string | null> {
  return 看全部(async () => {
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true, customer: { select: { salesOwnerId: true } } } });
    if (!p || (await prisma.project.count({ where: { customerId: p.customerId, id: { not: projectId } } }))) return null;
    if (要申请 && p.customer.salesOwnerId !== me.id) return `${最后项目话}，请让客户负责人申请`;
    return `${最后项目话}：点「更多操作」里的「${要申请 ? "申请删除" : "删除"}客户」`;
  });
}

/** 客户列表这一页里哪几位有在途的删除申请：本人提的、或能处理的人（同详情页头那一行）；不作数的不算。一页一次查，不逐行 */
export async function 在途删除客户们(me: 谁, org: 组织 | null, ids: readonly string[]): Promise<Set<string>> {
  if (!删除申请开着() || !org || !ids.length) return new Set();
  const 行们 = await 分段查([...ids], (段) => prisma.entDeleteRequest.findMany({ where: { kind: "customer", targetId: { in: 段 }, status: 状态.待, ...(能处理删除申请(me, org) ? {} : { byUserId: me.id }) } }));
  if (!行们.length) return new Set();
  const 废 = await 失效原因们(prisma, org, 行们);
  return new Set(行们.filter((r) => !废.has(r.id)).map((r) => r.targetId));
}

/** 申请人撤回自己的待处理申请 */
export async function 撤回删除申请(me: 人, id: string, 现在: Date): Promise<{ ok: true; kind: 删除种类; targetId: string } | { ok: false; error: string }> {
  const r = await prisma.entDeleteRequest.updateMany({ where: { id: String(id ?? ""), byUserId: me.id, status: 状态.待 }, data: { status: 状态.撤回, decidedById: me.id, decidedAt: 现在 } });
  if (!r.count) return { ok: false, error: 申请话.刚处理过 };
  await 删除办结();
  const 行 = await prisma.entDeleteRequest.findUniqueOrThrow({ where: { id } });
  await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "delete-request-withdraw", entity: 行.kind === "customer" ? "Customer" : "Project", entityId: 行.targetId, summary: `撤回删除申请：${申请名(行)}`, detail: { 申请: 行.id } });
  return { ok: true, kind: 行.kind as 删除种类, targetId: 行.targetId };
}

/* ───────────── 失效 ───────────── */

type 申请行 = Pick<EntDeleteRequest, "id" | "kind" | "targetId" | "byUserId">;

/**
 * 这几条待处理的申请现在还作不作数：申请 id → 作废原因（有效的不在表里）。
 * 读一律看全部、连回收站里的也看（看已删）：不受打开页面的人的范围影响，也分得清「删了」和「并掉了」
 */
export async function 失效原因们(db: 库, org: 组织, 行们: readonly 申请行[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!行们.length) return 出;
  const 号 = (k: 删除种类) => [...new Set(行们.filter((r) => r.kind === k).map((r) => r.targetId))];
  const 全看 = <T,>(fn: () => Promise<T>) => 看全部(() => 看已删(fn));
  const 客户 = new Map((await 全看(() => 分段查(号("customer"), (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, deletedAt: true, salesOwnerId: true, pool: { select: { customerId: true } } } })))).map((c) => [c.id, { 删了: !!c.deletedAt, 主: c.salesOwnerId, 公海: !!c.pool }]));
  const 项目 = new Map((await 全看(() => 分段查(号("project"), (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, deletedAt: true, ownerId: true, pooledAt: true } })))).map((p) => [p.id, { 删了: !!p.deletedAt, 主: p.ownerId, 公海: !!p.pooledAt }]));
  const 现 = (r: 申请行) => (r.kind === "customer" ? 客户 : 项目).get(r.targetId);
  const 公海的 = (k: 删除种类) => [...new Set(行们.filter((r) => r.kind === k && 现(r)?.公海 && !现(r)?.删了).map((r) => r.targetId))];
  const 序 = [{ at: "desc" as const }, { id: "desc" as const }];
  // 最近一条进公海的留痕：谁放的、从谁手里
  const 痕 = new Map<string, { userId: string; fromOwnerId: string | null }>();
  for (const l of await 全看(() => 分段查(公海的("customer"), (段) => db.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" }, orderBy: 序, select: { customerId: true, userId: true, fromOwnerId: true } })))) if (!痕.has(`customer:${l.customerId}`)) 痕.set(`customer:${l.customerId}`, l);
  for (const l of await 全看(() => 分段查(公海的("project"), (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "pool-release" }, orderBy: 序, select: { projectId: true, userId: true, fromOwnerId: true } })))) if (!痕.has(`project:${l.projectId}`)) 痕.set(`project:${l.projectId}`, l);
  // 被并掉的项目不进回收站（结束为重复线索，行还在），所以项目一律查合并单；撤回了的合并不算
  const 没了 = [...new Set(行们.filter((r) => r.kind === "project" || !现(r) || 现(r)!.删了).map((r) => r.targetId))];
  const 并 = new Map((await 全看(() => 分段查(没了, (段) => db.entCustomerMerge.findMany({ where: { fromId: { in: 段 }, status: "已合并" }, orderBy: { at: "asc" }, select: { fromId: true, intoId: true } })))).map((m) => [m.fromId, m.intoId]));
  const 留下 = [...new Set(并.values())];
  const 名 = new Map<string, string>([
    ...(await 全看(() => 分段查(留下, (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 })))).map((c) => [c.id, 公海名打码(客户显名(c), true)] as const),
    ...(await 全看(() => 分段查(留下, (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((p) => [p.id, 公海名打码(p.name, true)] as const),
  ]);
  for (const r of 行们) {
    const x = 现(r);
    const 因 = ((): string | null => {
      if (并.has(r.targetId)) return `已并入「${名.get(并.get(r.targetId)!) ?? ""}」`;
      if (!x || x.删了) return "已经删除了";
      if (!org.成员.has(r.byUserId)) return "申请人已停用";
      if (!能当删除申请人(org, r.byUserId)) return "申请人现在的角色不能删除";
      if (x.公海) {
        const l = 痕.get(`${r.kind}:${r.targetId}`);
        if (l?.fromOwnerId !== r.byUserId) return "已经不在申请人名下";
        return l.userId === 系统.id ? null : "已经退回公海";
      }
      return x.主 === r.byUserId ? null : "已经换了负责人";
    })();
    if (因) 出.set(r.id, 因);
  }
  return 出;
}

/**
 * 把失效的待处理申请作废并通知申请人，回条数。打开处理页前、每分钟的钟各跑一次（同意时事务里另核）。
 * 只读的人打开页面也清得动（系统写）；切换视角里不写库，跳过（页面显示按现状现算，不靠这一步）
 */
export async function 作废失效申请(现在: Date): Promise<number> {
  if (!本版有删除申请() || (await 视图中跳过())) return 0;
  const 行们 = await prisma.entDeleteRequest.findMany({ where: { status: 状态.待 } });
  if (!行们.length) return 0;
  const org = await 读组织();
  const 因 = await 失效原因们(prisma, org, 行们);
  const 废: 作废行[] = [];
  for (const r of 行们) {
    const note = 因.get(r.id);
    if (!note) continue;
    const n = await 系统写(() => prisma.entDeleteRequest.updateMany({ where: { id: r.id, status: 状态.待 }, data: { status: 状态.作废, note, decidedAt: 现在 } }));
    if (n.count) 废.push({ ...r, note });
  }
  await 通知申请作废(废);
  if (废.length) await 删除办结();
  return 废.length;
}

/* ───────────── 同意 / 拒绝 ───────────── */

export type 处理结果 = { ok: true; 成的: { id: string; kind: 删除种类; targetId: string; 名: string }[]; 没成的: { id: string; 名: string; 原因: string }[] } | { ok: false; error: string };
const 去重 = (ids: unknown): string[] => [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))];

/** 同意并删除（可多条，每条一笔事务，部分不成不影响其余） */
export async function 同意删除申请(me: 人, org: 组织 | null, ids: readonly string[], 现在: Date, 附言原文?: string): Promise<处理结果> {
  if (!能处理删除申请(me, org)) return { ok: false, error: 申请话.不能处理 };
  const 要 = 去重(ids);
  if (!要.length) return { ok: false, error: "请先选要处理的申请" };
  const 附 = 读附言(附言原文);
  if (!附.ok) return { ok: false, error: 附.error };
  const b = await getBusiness(), 状态开 = await 客户状态自动();
  const 成的: EntDeleteRequest[] = [], 没成的: { id: string; 名: string; 原因: string }[] = [], 作废的: 作废行[] = [];
  const 挡 = 连着出错();
  for (const id of 要) {
    if (挡.该停()) { 没成的.push({ id, 名: await 申请对象名(id), 原因: 申请话.停了 }); continue; }
    const r = await 同意一条(me, id, b.customer, 状态开, 现在, 附.附言);
    if (!r.ok && r.错) 挡.记(r.错, "同意删除申请");
    else 挡.清();
    if (r.作废的) 作废的.push(...r.作废的);
    if (!r.ok) { 没成的.push({ id, 名: r.名, 原因: r.原因 }); continue; }
    const 行 = r.行;
    成的.push(行);
    const 申请人 = (await 看全部(() => prisma.user.findUnique({ where: { id: 行.byUserId }, select: { name: true } })).catch(() => null))?.name ?? "";
    await recordAudit({
      user: { id: me.id, name: me.name ?? "" }, action: "delete", entity: 行.kind === "customer" ? "Customer" : "Project", entityId: 行.targetId,
      summary: `同意 ${申请人} 的删除申请：删除${申请名(行)}（进回收站，${回收站保留天数} 天内可恢复）`, detail: { 申请: 行.id, 申请人: 行.byUserId, 原因: 行.reason, ...(附.附言 ? { 附言: 附.附言 } : {}) },
    });
  }
  if (成的.length) 忘掉企业版范围(); // 看得到的客户、项目名单跟着变
  await 删除办结();
  await 通知结果(成的, "同意", me.name ?? "", 附.附言);
  const 删的客户 = new Map(成的.filter((x) => x.kind === "customer").map((x) => [x.targetId, x.byUserId])); // 申请人已有「同意」那条，只告诉别人（T-1604）
  if (删的客户.size) await 客户被删通知({ id: me.id, name: me.name ?? "" }, [...删的客户.keys()], 现在, 删的客户);
  await 通知申请作废(作废的);
  return { ok: true, 成的: 成的.map((x) => ({ id: x.id, kind: x.kind as 删除种类, targetId: x.targetId, 名: 公海名打码(x.targetName, true) })), 没成的 };
}

/** 同意时附的一句存进申请，「我提交的」里看得到；和通知一样打码，原话在操作记录 */
const 附言留底 = (附言: string) => `附言：${通知文字打码(附言)}`;

type 一条结果 = { ok: true; 行: EntDeleteRequest; 作废的?: 作废行[] } | { ok: false; 名: string; 原因: string; 作废的?: 作废行[]; 错?: unknown };
async function 同意一条(me: 人, id: string, 客户叫法: string, 状态开: Awaited<ReturnType<typeof 客户状态自动>>, 现在: Date, 附言: string): Promise<一条结果> {
  let 名 = "";
  try {
    // 整段看全部：申请人的客户、同事的项目不受处理人的范围影响。查完再写 会整段重跑，通知和日志都在外面
    return await 看全部(() => 查完再写(async (tx): Promise<一条结果> => {
      const 行 = await tx.entDeleteRequest.findUnique({ where: { id } });
      名 = 行 ? 公海名打码(行.targetName, true) : "";
      if (!行 || 行.status !== 状态.待) return { ok: false, 名, 原因: 申请话.刚处理过 };
      // 组织在事务里现读（读组织于 用 tx：事务占着单连接，走全局 prisma 会卡死）：点下去到写之间处理人被撤了管理员、申请人停用了，都按现在的算
      const org = await 读组织于(tx);
      if (!能处理删除申请(me, org)) return { ok: false, 名, 原因: 申请话.不能处理 };
      if (行.byUserId === me.id) return { ok: false, 名, 原因: 申请话.自己的 };
      const note = (await 失效原因们(tx, org, [行])).get(行.id);
      if (note) {
        const n = await tx.entDeleteRequest.updateMany({ where: { id, status: 状态.待 }, data: { status: 状态.作废, note, decidedAt: 现在 } });
        return { ok: false, 名, 原因: `这条申请已作废：${note}`, 作废的: n.count ? [{ ...行, note }] : [] };
      }
      const 抢 = await tx.entDeleteRequest.updateMany({ where: { id, status: 状态.待 }, data: { status: 状态.同意, ...(附言 ? { note: 附言留底(附言) } : {}), decidedById: me.id, decidedAt: 现在 } });
      if (!抢.count) return { ok: false, 名, 原因: 申请话.刚处理过 };
      // 从这里起只抛不回：正常返回会提交，留下「已同意但没删」
      const 申请人 = { id: 行.byUserId };
      if (行.kind === "customer") {
        if (await 客户验证中(tx, 行.targetId)) throw new 申请拦下(申请话.验证中);
        if (!(await 删客户内(tx, [行.targetId], { 客户叫法, 操作人: me, 管: false, 时刻: 现在, 当负责人: 行.byUserId }))) throw new 申请拦下("这位客户已经不在了，刷新看看");
      } else {
        const p = await tx.project.findUnique({ where: { id: 行.targetId }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true } });
        if (!p) throw new 申请拦下("这个项目已经不在了，刷新看看");
        const 拦 = await 项目删除拦(tx, p, 申请人);
        if (拦) throw new 申请拦下(拦);
        if (!(await 删项目内(tx, me, 状态开, p, 现在))) throw new 申请拦下("这个项目已经不在了，刷新看看");
      }
      return { ok: true, 行, 作废的: await 随删作废(tx, 行.kind as 删除种类, [行.targetId], me.name ?? "", 现在) };
    }));
  } catch (e) {
    if (e instanceof 申请拦下 || e instanceof 客户删除阻塞) return { ok: false, 名, 原因: `${e.message}（没有删除，申请还在）` };
    return { ok: false, 名, 原因: 申请话.出错, 错: e };
  }
}

/** 拒绝（可多条共用一句理由） */
export async function 拒绝删除申请(me: 人, org: 组织 | null, ids: readonly string[], 写: unknown, 现在: Date): Promise<处理结果> {
  if (!能处理删除申请(me, org)) return { ok: false, error: 申请话.不能处理 };
  const 理由 = (typeof 写 === "string" ? 写 : "").trim();
  if (!理由) return { ok: false, error: "请写一句拒绝理由" };
  if ([...理由].length > 拒绝理由上限) return { ok: false, error: `理由最多 ${拒绝理由上限} 个字` };
  const 要 = 去重(ids);
  if (!要.length) return { ok: false, error: "请先选要处理的申请" };
  const 成的: EntDeleteRequest[] = [], 没成的: { id: string; 名: string; 原因: string }[] = [];
  const 挡 = 连着出错();
  for (const id of 要) {
    if (挡.该停()) { 没成的.push({ id, 名: await 申请对象名(id), 原因: 申请话.停了 }); continue; }
    let 名 = "";
    try {
      // 和同意一样：组织在事务里现读，点下去到写之间处理人被撤了管理员的不落库
      const r = await 看全部(() => 查完再写(async (tx): Promise<{ 行: EntDeleteRequest } | { 原因: string }> => {
        const 行 = await tx.entDeleteRequest.findUnique({ where: { id } });
        名 = 行 ? 公海名打码(行.targetName, true) : "";
        if (!行 || 行.status !== 状态.待) return { 原因: 申请话.刚处理过 };
        if (!能处理删除申请(me, await 读组织于(tx))) return { 原因: 申请话.不能处理 };
        if (行.byUserId === me.id) return { 原因: 申请话.自己的 };
        const n = await tx.entDeleteRequest.updateMany({ where: { id, status: 状态.待 }, data: { status: 状态.拒绝, note: 理由, decidedById: me.id, decidedAt: 现在 } });
        return n.count ? { 行 } : { 原因: 申请话.刚处理过 };
      }));
      挡.清();
      if (!("行" in r)) { 没成的.push({ id, 名, 原因: r.原因 }); continue; }
      const 行 = r.行;
      成的.push(行);
      await recordAudit({ user: { id: me.id, name: me.name ?? "" }, action: "delete-request-reject", entity: 行.kind === "customer" ? "Customer" : "Project", entityId: 行.targetId, summary: `拒绝删除申请：${申请名(行)}：${理由}`, detail: { 申请: id, 申请人: 行.byUserId, 理由 } });
    } catch (e) {
      挡.记(e, "拒绝删除申请");
      没成的.push({ id, 名, 原因: 申请话.出错 });
    }
  }
  await 删除办结();
  await 通知结果(成的, "拒绝", me.name ?? "", 理由);
  return { ok: true, 成的: 成的.map((x) => ({ id: x.id, kind: x.kind as 删除种类, targetId: x.targetId, 名: 公海名打码(x.targetName, true) })), 没成的 };
}

/** 结果告诉申请人：一人一条 */
async function 通知结果(们: readonly EntDeleteRequest[], 结: "同意" | "拒绝", 处理人: string, /** 拒绝 = 理由；同意 = 附言（可空） */ 话 = ""): Promise<void> {
  for (const 人 of new Set(们.map((r) => r.byUserId))) {
    const 他的 = 们.filter((r) => r.byUserId === 人);
    await notify([人], {
      kind: "删除申请", title: 结 === "同意" ? `你的 ${他的.length} 条删除申请已同意` : `你的 ${他的.length} 条删除申请没有同意`,
      body: 结 === "同意" ? `${处理人} 同意了：${申请名单(他的)}已进回收站，${回收站保留天数} 天内可以找系统管理员恢复。${附言尾(通知文字打码(话))}` : `${处理人} 拒绝了：${话}。${申请名单(他的)}没有删除。`,
      link: 删除申请页, key: `delete-request-done:${他的[0].id}`,
    });
  }
}

/* ───────────── 读 ───────────── */

/** 待处理的（处理页那一段）：已失效 = 按现状现算，不只看库里的状态（清理失败、切换视角时也对）；看不到处理页的人回 null */
export async function 待处理的删除申请(me: 谁, org: 组织 | null, 现在: Date) {
  const 看 = 处理页看谁的(me, org);
  if (!看 || !org) return null;
  await 作废失效申请(现在).catch((e) => console.error("[删除申请] 打开页面时清理出错", e));
  const 全 = await prisma.entDeleteRequest.findMany({ where: { status: 状态.待 }, orderBy: { createdAt: "asc" } });
  const 行们 = 看 === "全部" ? 全 : 全.filter((r) => 看.includes(r.byUserId));
  const 因 = await 失效原因们(prisma, org, 行们);
  const 人名 = new Map((await 看全部(() => 分段查([...new Set(行们.map((r) => r.byUserId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((u) => [u.id, u.name]));
  const 列 = await 处理页列们(me, org, 行们);
  return 行们.map((r) => ({ ...给看的(r), ...列.get(r.id)!, 申请人: 人名.get(r.byUserId) ?? "", 自己提的: r.byUserId === me.id, 已失效: 因.get(r.id) ?? null }));
}

const 给看的 = (r: EntDeleteRequest) => ({ id: r.id, batchId: r.batchId, kind: r.kind as 删除种类, targetId: r.targetId, customerId: r.customerId, 名: 公海名打码(r.targetName, true), 原因: r.reason, 状态: r.status, 说明: r.note, 提交时间: r.createdAt, 处理时间: r.decidedAt });

/** 我提交的（申请人看），新的在前；名字是提交时的样子 */
export async function 我提交的删除申请(me: 谁) {
  if (!本版有删除申请()) return [];
  const 行们 = await prisma.entDeleteRequest.findMany({ where: { byUserId: me.id, status: { not: 状态.直接 } }, orderBy: { createdAt: "desc" }, take: 200 });
  const 因 = await 失效原因们(prisma, await 读组织(), 行们.filter((r) => r.status === 状态.待));
  return 行们.map((r) => ({ ...给看的(r), 已失效: 因.get(r.id) ?? null, 能撤回: r.status === 状态.待 }));
}

/** 详情页头「已申请删除，等系统管理员处理」：只给申请人和能处理的人看，别人回 null */
export async function 对象的删除申请(me: 谁, org: 组织 | null, kind: 删除种类, targetId: string) {
  if (!本版有删除申请() || !org) return null;
  const r = await prisma.entDeleteRequest.findFirst({ where: { kind, targetId, status: 状态.待 } });
  if (!r || (r.byUserId !== me.id && !能处理删除申请(me, org)) || (await 失效原因们(prisma, org, [r])).size) return null;
  return { ...给看的(r), 能撤回: r.byUserId === me.id, 能处理: r.byUserId !== me.id && 能处理删除申请(me, org) };
}
