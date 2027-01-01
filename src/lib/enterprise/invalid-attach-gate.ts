/**
 * 无效原因「销售自述客户终止、无沟通佐证」的附件门槛（E-612 / E-637，12-01 客户新口径）：
 * 选了这个原因标无效，二选一放行：① 这位客户最近一条沟通（不算任务、提醒）带附件；② 本次标无效时上传一份「客户终止凭证」
 * （表 EntInvalidProof，文件走附件存储、不进沟通表、不算任何人的沟通），提交时同事务挂到这条无效记录上。两样都没有就不让提交。
 * 凭证一份只能挂一位客户一次（批量标无效逐位各传各的），只认本人刚上传、没被占用的。
 * 公海标无效、改项目节点判无效、终止进程、线索初判四个服务端入口共用这一处；不给任何角色放行；别的无效原因不受影响。
 * 原因值是字典里的一项（客户服务器上写入的数据，不在默认项里），所以按值认；选「其他」手打、首页 AI 写的一句按 要附件佐证 归一再认（T-0878）。文案、认法只写在 invalid-attach-texts.ts 一处。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 不算沟通的类型 } from "@/lib/enterprise/tri-state-quota";
import { 不是同号留痕 } from "@/lib/project-core/same-number-mark";

import { 需附件的无效原因, 要附件佐证, 无效要附件话, 凭证无效话 } from "@/lib/enterprise/invalid-attach-texts";

export { 需附件的无效原因, 要附件佐证, 无效要附件话, 凭证无效话 };

/** 这位客户最近一条沟通（没删、不算任务提醒和系统同号留痕、不算未来时间，按发生时间倒序第一条）有没有附件。
 *  包 看全部：代判人多半打不开这位客户，按他的范围读会读不到沟通、一律当没附件（T-0899）；只回有或没有，不带出内容 */
export async function 最近沟通有附件(customerId: string, 库: Prisma.TransactionClient = prisma): Promise<boolean> {
  return 看全部(async () => {
    const 最近 = await 库.followUp.findFirst({
      where: { customerId, deletedAt: null, type: { notIn: [...不算沟通的类型] }, occurredAt: { lte: new Date() }, ...不是同号留痕 },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      select: { id: true },
    });
    if (!最近) return false;
    return (await 库.attachment.count({ where: { followUpId: 最近.id } })) > 0;
  });
}

/** 凭证选项：凭证 = 客户编号 → 凭证编号（上传接口给的 id）；用户 = 提交的人；项目 = 项目入口的项目编号 */
export type 凭证选项 = { 凭证?: Record<string, string> | null; 用户: string; 项目?: string | null; /** 只读核对（存在、属这位客户、本人上传、未用），不占用；调用方在自己的事务里抢到这一步之后再 挂无效凭证 */ 只核?: boolean };

/**
 * 选的原因是这一项（或手打了同一个意思，要附件佐证）时，逐个客户核：最近沟通带附件，或给了本人刚传的凭证；有一个不过就回那句提示，都过或原因不是这一项回 null。
 * 给了凭证就一定核、核过一定挂上（条件更新抢占，一份只能挂一次），哪怕最近沟通也带附件；凭证不对一律拒，不悄悄忽略。
 * 库传事务时挂凭证跟着事务走（后面失败一起回滚）
 */
export async function 核无效原因附件(原因值: string | null | undefined, customerIds: readonly string[], 库: Prisma.TransactionClient = prisma, 选?: 凭证选项): Promise<string | null> {
  if (typeof 原因值 !== "string" || !要附件佐证(原因值)) return null;
  const 们 = [...new Set(customerIds)];
  const 给的 = 选?.凭证 ?? {};
  // 给了不属于这批客户的凭证：当伪造
  if (Object.keys(给的).some((k) => !们.includes(k))) return 凭证无效话;
  for (const id of 们) {
    const 凭证id = 给的[id];
    if (凭证id !== undefined) {
      if (!选 || typeof 凭证id !== "string") return 凭证无效话;
      if (选.只核 ? !(await 核凭证(库, 凭证id, id, 选.用户, 选.项目 ?? null)) : !(await 挂无效凭证(库, 凭证id, id, 选.用户, 选.项目 ?? null, 原因值))) return 凭证无效话;
    } else if (!(await 最近沟通有附件(id, 库))) return 无效要附件话;
  }
  return null;
}

/** 只读核对凭证：是这位客户的、本人上传的、没用过的、文件行还在（不占用） */
async function 核凭证(库: Prisma.TransactionClient, 凭证id: string, 客户: string, 用户: string, 项目: string | null): Promise<boolean> {
  const c = await 库.entInvalidProof.findUnique({ where: { id: 凭证id } });
  if (!c || c.customerId !== 客户 || c.createdById !== 用户 || c.usedAt) return false;
  if (项目 && c.projectId && c.projectId !== 项目) return false;
  return (await 库.attachment.count({ where: { id: c.attachmentId } })) > 0;
}

/** 把凭证挂到这条无效记录：必须是这位客户的、本人上传的、没用过的、文件行还在；条件更新抢占，抢不到（别处同时用了）就算失效 */
export async function 挂无效凭证(库: Prisma.TransactionClient, 凭证id: string, 客户: string, 用户: string, 项目: string | null, 原因: string): Promise<boolean> {
  if (!(await 核凭证(库, 凭证id, 客户, 用户, 项目))) return false;
  const r = await 库.entInvalidProof.updateMany({ where: { id: 凭证id, usedAt: null }, data: { usedAt: new Date(), reason: 原因, ...(项目 ? { projectId: 项目 } : {}) } });
  return r.count === 1;
}

export type 无效凭证 = { id: string; attachmentId: string; name: string; mime: string; reason: string | null; createdAt: Date; createdById: string; projectId: string | null; customerId: string };

/** 这位客户（或这个项目）上已经挂上无效记录的凭证，新的在前。客户详情、项目详情显示无效原因处用（调用方先核过能看这位客户） */
export async function 列无效凭证(where: { customerId?: string; projectId?: string | Prisma.StringFilter }, 库: Prisma.TransactionClient = prisma): Promise<无效凭证[]> {
  const 行们 = await 库.entInvalidProof.findMany({ where: { ...where, usedAt: { not: null } }, orderBy: { usedAt: "desc" } });
  if (!行们.length) return [];
  const 件们 = await 库.attachment.findMany({ where: { id: { in: 行们.map((r) => r.attachmentId) } }, select: { id: true, name: true, mime: true } });
  const 件 = new Map(件们.map((a) => [a.id, a]));
  return 行们.flatMap((r) => {
    const a = 件.get(r.attachmentId);
    return a ? [{ id: r.id, attachmentId: r.attachmentId, name: a.name, mime: a.mime, reason: r.reason, createdAt: r.createdAt, createdById: r.createdById, projectId: r.projectId, customerId: r.customerId }] : [];
  });
}

/**
 * 凭证编号 → 已挂上的凭证附件编号（审计记录 detail 里写，事后抽查对得上哪份文件）。
 * 范围：只认本人上传、且属本项目或本批客户的（防别人的凭证编号混进审计）
 */
export async function 凭证附件编号(凭证ids: readonly unknown[], 范围: { 用户: string; 项目?: string | null; 客户们?: readonly string[] }, 库: Prisma.TransactionClient = prisma): Promise<string[]> {
  const ids = [...new Set(凭证ids.filter((x): x is string => typeof x === "string" && !!x))];
  if (!ids.length) return [];
  const 客户集 = new Set(范围.客户们 ?? []);
  if (!范围.项目 && !客户集.size) return [];
  // 凭证 id 和客户们 各可到 500 个（公海批量标无效），原来两个 in 放一句里会过 999：按凭证 id 分段查，「属于本项目或本批客户」在内存里判（同原 OR 条件）
  const 行们 = await 分段查(ids, (段) => 库.entInvalidProof.findMany({ where: { id: { in: 段 }, usedAt: { not: null }, createdById: 范围.用户 }, select: { attachmentId: true, projectId: true, customerId: true } }));
  return 行们.filter((x) => (范围.项目 ? x.projectId === 范围.项目 : false) || 客户集.has(x.customerId)).map((x) => x.attachmentId);
}
