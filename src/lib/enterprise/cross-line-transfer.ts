/** 转客户接上跨线确认（T-1752 甲二a）：这次换负责人的范围、谁能发起、核确认。只给企业版用 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 转客户范围 } from "@/lib/enterprise/carry-over-batch";
import { 算市场转客户, 原负责人在市场手里 } from "./market-transfer";
import { 是系统管理员of, 直属上级of, type 组织 } from "@/lib/project-core/org-core";
import { 条线范围of } from "@/lib/biz-core/line-viewer";
import { 算跨线, 对确认, 写确认线, 线已变, 线已变话, type 线确认, type 跨线位 } from "@/lib/biz-core/cross-line-confirm";
import { 客户跨线问题, 项目跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 换成本人话 } from "@/lib/biz-core/owner-same-line-core";

export const 请上级转话 = "跨业务线请直属上级来转";
export const 市场混批话 = "市场的客户和跨业务线的客户请分开转";

/** 能发起跨线的只有：系统管理员、原负责人的直属上级、管到 TA 的条线总管理（正向判，别的都拒） */
export function 能发起跨线(org: 组织, 我: string, 原负责人: string): boolean {
  if (是系统管理员of(org, 我)) return true;
  return 原负责人 !== 我 && (直属上级of(org, 原负责人) === 我 || !!条线范围of(org, 我)?.转让人们.includes(原负责人));
}

/** 只给申请移交用（客户、单独的项目；本人发起的还要过审核、接手人确认）：负责人自己也能带确认跨线。离职交接、直接转不用它 */
export const 能申请跨线 = (org: 组织, 我: string, 原负责人: string): boolean => (原负责人 === 我 && !原负责人在市场手里(org, 原负责人)) || 能发起跨线(org, 我, 原负责人);

type 换人 = { id: string; salesOwnerId: string };

export const 旧单要确认话 = "跨业务线要先确认业务线";
export const 线变过话 = "客户的业务线变过了，请撤回后重新发起";

/** 申请单换接手人：单上的线是给原来那位选的，不带给新的。新接手人不用确认 = 空（单上旧确认线要清掉）；要确认 = null（拒，撤回重新发起再选） */
export function 改接手确认线(
  db: Prisma.TransactionClient, org: 组织, 接手人: string, 单: { fromUserId: string; customerIds: readonly string[]; projectIds: readonly string[] },
): Promise<线确认[] | null> {
  return 旧单跨线(db, org, 接手人, { ...单, lineConfirm: null });
}

/** 这几位客户名下当前这个人看得到的项目。要在 看全部 外面调 */
export async function 看得到的项目(db: Prisma.TransactionClient, 客户: readonly string[]): Promise<Set<string>> {
  return new Set((await 分段查(客户, (段) => db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true } }))).map((p) => p.id));
}

/** 本人申请时看不到、却随客户走的项目：按这位客户选的线先记上，审核人在审核条里确认 */
async function 补看不到的(db: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 确认: unknown, 看得到: ReadonlySet<string>): Promise<unknown> {
  const 本人的 = 换.filter((c) => c.salesOwnerId === 我);
  if (!Array.isArray(确认) || !本人的.length) return 确认;
  const 交来 = 确认 as Partial<线确认>[];
  const 位们 = await 算跨线(接手人, await 转客户范围(db, 本人的, 接手人, []), db, org);
  return [...交来, ...位们.filter((x) => x.需确认).flatMap((x) => {
    const 新线 = 交来.find((c) => c?.种 === "客户" && c.id === x.客户id)?.新线;
    return 新线 ? x.对象.filter((o) => o.种 === "项目" && !看得到.has(o.id) && !交来.some((c) => c?.种 === "项目" && c.id === o.id)).map((o) => ({ ...o, 新线 })) : [];
  })];
}

/** 旧转让单（确认交接、改接手人）：需确认而单上 lineConfirm 对不上 = null（拒）；否则 = 要写的确认线（不需确认 = 空） */
export async function 旧单跨线(
  db: Prisma.TransactionClient, org: 组织, 接手人: string,
  单: { fromUserId: string; customerIds: readonly string[]; projectIds: readonly string[]; lineConfirm: string | null; /** 单独转项目的单（T-1777） */ 项目单?: boolean },
): Promise<线确认[] | null> {
  if (原负责人在市场手里(org, 单.fromUserId) || 单.fromUserId === 接手人) return [];
  if (单.项目单) {
    let 认: unknown;
    try { 认 = JSON.parse(单.lineConfirm ?? "[]"); } catch { return null; }
    return 对确认(await 算跨线(接手人, { 项目: 单.projectIds }, db, org), 认 as 线确认[]) ? null : (认 as 线确认[] | null) ?? [];
  }
  const 换 = await 看全部(() => 分段查(单.customerIds, (段) => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 单.fromUserId, pool: null, deletedAt: null }, select: { id: true, salesOwnerId: true } })));
  if (!换.length) return [];
  let 确认: unknown;
  try { 确认 = JSON.parse(单.lineConfirm ?? "[]"); } catch { return null; }
  const 位们 = await 算跨线(接手人, await 转客户范围(db, 换, 接手人, 单.projectIds), db, org);
  return 对确认(位们, 确认 as 线确认[]) ? null : (确认 as 线确认[] | null) ?? [];
}

export const 请走转让话 = "跨业务线要先确认业务线，这里改不了；请到客户页点「客户转让」";

/** 带不了确认的入口（编辑页、就地改、撤销）：按新规矩要确认 = true。已归接手人、原负责人在市场手里的不算。项目 = null 时按转客户会带走的范围 */
export async function 换人要确认(db: Prisma.TransactionClient, org: 组织, 接手人: string, 换: readonly 换人[], 项目: readonly string[] | null = null): Promise<boolean> {
  const 真换 = 换.filter((c) => c.salesOwnerId !== 接手人 && !原负责人在市场手里(org, c.salesOwnerId));
  if (!真换.length) return false;
  // 只拿这几位客户名下的项目：一批里别组客户的项目不能和本组负责人比
  const 这几位 = new Set(真换.map((c) => c.id));
  const 本组 = async (ids: readonly string[]) => (await 看全部(() => 分段查(ids, (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } })))).filter((p) => 这几位.has(p.customerId)).map((p) => p.id);
  const 范围 = 项目 ? { 客户: 真换.map((c) => c.id), 项目: await 本组(项目) } : await 转客户范围(db, 真换, 接手人, []);
  return (await 算跨线(接手人, 范围, db, org)).some((x) => x.需确认);
}

/** 服务端自己记下的：这次转让（各客户从各自的转让时刻起）改没改过业务线。直接转记在操作记录 detail.改线，旧转让单记在 lineConfirm */
async function 这次改过线(db: Prisma.TransactionClient, 接手方: string, 时刻: ReadonlyMap<string, Date>): Promise<boolean> {
  if (!时刻.size) return false;
  const 起 = new Date(Math.min(...[...时刻.values()].map((d) => d.getTime())));
  const 读 = (文: string | null) => { try { return JSON.parse(文 ?? "null") as unknown; } catch { return null; } };
  const 改过: { 种: string; id: string; at: Date }[] = [];
  const 收 = (行: unknown, at: Date) => {
    if (Array.isArray(行)) for (const x of 行 as 线确认[]) if (x.原线 !== x.新线) 改过.push({ 种: x.种, id: x.id, at });
  };
  for (const l of await db.auditLog.findMany({ where: { action: "assign", entity: "Customer", at: { gte: 起 }, detail: { contains: '"改线"' } }, select: { at: true, detail: true } })) {
    const d = 读(l.detail) as { salesOwnerId?: string; 改线?: unknown } | null;
    if (d?.salesOwnerId === 接手方) 收(d.改线, l.at);
  }
  for (const h of await db.entHandover.findMany({ where: { toUserId: 接手方, status: "已确认", lineConfirm: { not: null }, doneAt: { gte: 起 } }, select: { doneAt: true, lineConfirm: true } })) 收(读(h.lineConfirm), h.doneAt!);
  if (!改过.length) return false;
  const 项目ids = 改过.filter((x) => x.种 === "项目").map((x) => x.id);
  const 归 = new Map((await 看全部(() => 分段查(项目ids, (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } })))).map((p) => [p.id, p.customerId]));
  return 改过.some((x) => { const t = 时刻.get(x.种 === "客户" ? x.id : 归.get(x.id) ?? ""); return !!t && x.at >= t; });
}

/**
 * 撤销和条线撤回共用：这次撤回要不要整批拒。原负责人是市场成员的照旧放行；
 * 否则按现在的线要确认、或这次转让改过线（只退负责人不退标签 = 半撤）都拒。回要说的那句话；null = 放行。尾 = 批量撤销时的「，一条都没改」
 */
export async function 撤回要拒(
  db: Prisma.TransactionClient, org: 组织, 原负责人: string, 接手方: string, 时刻: ReadonlyMap<string, Date>, 项目: readonly string[], 尾 = "",
): Promise<string | null> {
  if (原负责人在市场手里(org, 原负责人)) return null;
  const 话 = (因: string) => `${因}，撤不了${尾}；要改回请再转一次（客户页「客户转让」）`;
  if (await 这次改过线(db, 接手方, 时刻)) return 话("这次转让改过业务线");
  return (await 换人要确认(db, org, 原负责人, [...时刻.keys()].map((id) => ({ id, salesOwnerId: 接手方 })), 项目)) ? 话("这次换人跨业务线") : null;
}

/** 真转和预看（cross-line-preview.ts）共用：拿算好的 位们 判这批客户能不能转。市场整批 = 不走确认，已过照旧守卫 */
export async function 判转客户(
  db: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 位们: readonly 跨线位[], 申请 = false,
): Promise<{ 拒: string; 市场整批: boolean } | { 拒?: undefined; 市场整批: boolean }> {
  const 需 = new Set(位们.filter((x) => x.需确认).map((x) => x.客户id));
  if (!需.size) return { 市场整批: false };
  const 市场 = 换.filter((c) => 算市场转客户(org, { salesOwnerId: c.salesOwnerId, pool: null }, 接手人)).length;
  // 整批（含只转一位）全是市场的客户：不走确认，照旧守卫（放行就和以前一样，别线项目留下）
  if (市场 === 换.length) {
    const 旧 = await 客户跨线问题(接手人, 换.map((c) => c.id), db, org);
    return 旧 ? { 拒: 换成本人话(旧, 接手人 === 我), 市场整批: true } : { 市场整批: true };
  }
  if (市场) return { 拒: 市场混批话, 市场整批: false };
  if (换.some((c) => 需.has(c.id) && !(申请 ? 能申请跨线 : 能发起跨线)(org, 我, c.salesOwnerId))) return { 拒: 请上级转话, 市场整批: false };
  return { 市场整批: false };
}

/**
 * 转走项目预览带「已确认换线」时，真转会认下哪些项目（别线的也跟着走）：和 转客户跨线 同一套范围和判断，线全由服务端算。
 * 不需确认、真转会拒、市场整批 = 空（照旧规则）
 */
export async function 预览认下的项目(
  db: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 随转: readonly string[],
): Promise<string[]> {
  if (!换.length) return [];
  const 位们 = await 算跨线(接手人, await 转客户范围(db, 换, 接手人, 随转), db, org);
  const 判 = await 判转客户(db, org, 我, 接手人, 换, 位们, true);
  if (判.拒 !== undefined || 判.市场整批) return [];
  // 本人申请的：自己看不到的项目不认下（预览会列出名字），确认框里另说还有几个；能发起跨线的上级、管理照旧全列
  const 全列 = (原负责人: string) => 能发起跨线(org, 我, 原负责人);
  const 归 = new Map(换.map((c) => [c.id, c.salesOwnerId]));
  const 看得到 = 换.every((c) => 全列(c.salesOwnerId)) ? null : await 看得到的项目(db, 换.map((c) => c.id));
  return 位们.filter((x) => x.需确认).flatMap((x) => x.对象.filter((o) => o.种 === "项目" && (!看得到 || 全列(归.get(x.客户id) ?? 我) || 看得到.has(o.id)))).map((x) => x.id);
}

/**
 * 放行 = { 线: 要写的确认线 }（不需确认 = 空）；拒 = { 拒 }，一行都别写。换 只给这次真换负责人的客户（已归接手人的先滤掉，连点两次不报错）
 */
export async function 转客户跨线(
  db: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 随转: readonly string[], 确认: unknown, 申请 = false,
): Promise<{ 拒: string } | { 拒?: undefined; 线: 线确认[] }> {
  if (!换.length) return { 线: [] };
  const 位们 = await 算跨线(接手人, await 转客户范围(db, 换, 接手人, 随转), db, org);
  const 判 = await 判转客户(db, org, 我, 接手人, 换, 位们, 申请);
  if (判.拒 !== undefined) return { 拒: 判.拒 };
  if (判.市场整批) return { 线: [] };
  const 拒 = 对确认(位们, 确认 as 线确认[] | undefined);
  return 拒 ? { 拒 } : { 线: (确认 ?? []) as 线确认[] };
}

/**
 * 项目改负责人（项目不在公海时用）。null = 不走确认（原负责人是市场成员），照旧守卫；新线 = 同一次提交改成的业务线。
 * 放行 = { 线 }（不需确认 = 空）；拒 = { 拒 }，一行都别写
 */
export async function 转项目跨线(
  db: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 项目: { id: string; ownerId: string }, 确认: unknown, 新线?: string | null, 申请 = false,
): Promise<{ 拒: string } | { 拒?: undefined; 线: 线确认[] } | null> {
  if (原负责人在市场手里(org, 项目.ownerId)) return null;
  const 位们 = await 算跨线(接手人, { 项目: [项目.id], 项目新线: 新线 }, db, org);
  const 需 = 位们.some((x) => x.需确认);
  if (需 && !(申请 ? 能申请跨线 : 能发起跨线)(org, 我, 项目.ownerId)) return { 拒: 请上级转话 };
  const 拒 = 对确认(位们, 确认 as 线确认[] | undefined);
  if (拒) return { 拒 };
  return { 线: 需 ? (确认 as 线确认[]) : [] };
}

/**
 * 编辑项目换负责人的跨线判断（同一次又改了业务线的，新线 = 改成的线，按提交后的新线判，不按库里旧线）。
 * 不在公海、原负责人不是市场成员的走确认：要改线的只有能发起跨线的人带确认能转，接手人本就做得了这条线的直接放行
 * （按库里的标签算，同一次改业务线绕不过）；其余照旧守卫
 */
export async function 改项目换人跨线(
  db: Prisma.TransactionClient, org: 组织 | null, 我: string, 接手人: string, 项目: { id: string; ownerId: string; pooledAt: Date | null; bizLine: string | null }, 确认: unknown, 新线?: string | null, 申请 = false,
): Promise<{ 拒: string } | { 拒?: undefined; 线: 线确认[] }> {
  const 核 = org && !项目.pooledAt ? await 转项目跨线(db, org, 我, 接手人, 项目, 确认, 新线, 申请) : null;
  if (核?.拒 !== undefined) return { 拒: 核.拒 };
  if (核) {
    // 同一次又把业务线改成别的：和确认的线对不上，不猜用哪个
    if (新线 !== undefined && 新线 !== 项目.bizLine && 核.线.some((c) => c.新线 !== 新线)) return { 拒: 线已变话 };
    return 核;
  }
  const 跨线 = await 项目跨线问题(接手人, [项目.id], db, org, 新线);
  return 跨线 ? { 拒: 换成本人话(跨线, 接手人 === 我) } : { 线: [] };
}

/** 转走项目预览带「已确认换线」时的入口：随转是客户端给的，只认名单；客户只取看得到、这次真换人的 */
export async function 认下的项目of(db: Prisma.TransactionClient, org: 组织 | null, 我: string, 接手人: string, ids: readonly string[], 随转: unknown): Promise<string[]> {
  if (!org) return [];
  const 换 = await 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 }, pool: null, salesOwnerId: { not: 接手人 } }, select: { id: true, salesOwnerId: true } }));
  return 预览认下的项目(db, org, 我, 接手人, 换, 只认名单(随转));
}

const 只认名单 = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : []);

/** 发起时那道（事务外提前报错）：企业版走确认，非企业版照老写法。回要说的话；null = 放行 */
export async function 发起跨线拒(
  db: Prisma.TransactionClient, org: 组织 | null, 我: string, 接手人: string, 换: readonly 换人[], ids: readonly string[], 随转: unknown, 确认: unknown,
): Promise<string | null> {
  if (org) {
    const 全 = await 补看不到的(db, org, 我, 接手人, 换, 确认, await 看得到的项目(db, ids));
    return (await 转客户跨线(db, org, 我, 接手人, 换, 只认名单(随转), 全, true)).拒 ?? null;
  }
  const 旧 = await 客户跨线问题(接手人, ids, db);
  return 旧 ? 换成本人话(旧, 接手人 === 我) : null;
}

/**
 * 挂待确认 / 待审核的单时（事务里）：按单上这几位核确认，回要记进 lineConfirm 的那份（不需确认 = 空），标签先不动。
 * 一批几个原负责人时各记各的；随客户走的范围和确认那一刻（旧单跨线）同一套
 */
export async function 申请确认线(
  tx: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 确认: unknown, 看得到: ReadonlySet<string>,
): Promise<{ 拒: string } | { 拒?: undefined; 线: 线确认[] }> {
  if (换.every((c) => 原负责人在市场手里(org, c.salesOwnerId))) return { 线: [] };
  const 范围 = await 转客户范围(tx, 换, 接手人, []);
  const 这单的 = new Set([...范围.客户.map((id) => `客户:${id}`), ...范围.项目.map((id) => `项目:${id}`)]);
  const 交来 = Array.isArray(确认) ? (确认 as Partial<线确认>[]).filter((c) => 这单的.has(`${c?.种}:${c?.id}`)) : 确认;
  return 转客户跨线(tx, org, 我, 接手人, 换, [], await 补看不到的(tx, org, 我, 接手人, 换, 交来, 看得到), true);
}

/** 写路径（事务里）：核确认 → 写确认线。回 拒 = 调用方抛错让整批回滚 */
export async function 核并写确认线(
  读放开: <R>(f: () => Promise<R>) => Promise<R>, tx: Prisma.TransactionClient, org: 组织, 我: string, 接手人: string, 换: readonly 换人[], 随转: readonly string[], 确认: unknown,
): Promise<{ 拒: string } | { 拒?: undefined; 线: 线确认[] }> {
  const 核 = await 读放开(() => 转客户跨线(tx, org, 我, 接手人, 换, 随转, 确认));
  if (核.拒 !== undefined) return 核;
  try { await 写确认线(tx, 核.线); } catch (e) { if (e instanceof 线已变) return { 拒: e.message }; throw e; }
  return 核;
}

/** 批量撤销：按原负责人分组逐组判 撤回要拒（动手写之前判完）。组 = 原负责人 → 客户 */
export async function 分组撤回要拒(
  tx: Prisma.TransactionClient, org: 组织 | null, 组: ReadonlyMap<string, string[]>, 接手方: string, 项目: readonly string[], 多条: boolean,
): Promise<string | null> {
  if (!org) return null;
  for (const [原, cs] of 组) {
    const 时刻 = new Map<string, Date>(); // 每位被撤那次转让的时刻
    for (const 段 of 分片(cs)) for (const l of await tx.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, fromOwnerId: 原, toOwnerId: 接手方 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { customerId: true, at: true } })) if (!时刻.has(l.customerId)) 时刻.set(l.customerId, l.at);
    const 拒话 = await 撤回要拒(tx, org, 原, 接手方, 时刻, 项目, 多条 ? "，一条都没改" : "");
    if (拒话) return 拒话;
  }
  return null;
}

/** 操作日志里的「，业务线由内贸改为外贸」：没改线的项不提；客户和项目改法相同的只说一次 */
export const 改线说法 = (改线: readonly { 原线: string | null; 新线: string }[]): string => {
  const 们 = [...new Set(改线.filter((x) => x.原线 !== x.新线).map((x) => `由${x.原线 || "—"}改为${x.新线}`))];
  return 们.length ? `，业务线${们.join("、")}` : "";
};
