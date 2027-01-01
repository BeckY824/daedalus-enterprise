/**
 * 沟通须有联系人的总闸（T-0727）：新记一条沟通，没联系人就不存。判断只在这一处，各页面、AI 卡、飞书卡都认它的回话。
 * 不管的：改已有的（老沟通不回改、编辑不拦）、待办 / 提醒、背调存档（免挂项目中）；批量导入和系统自动留痕不走 saveFollowUp。
 * 客户只有一位联系人 = 默认带上；看不到客户、只负责项目的人带项目的主联系人。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 能力, 能力表 } from "@/lib/capability";
import { getBusiness } from "@/lib/business";
import { 可记沟通项目们, 免挂项目中 } from "@/lib/biz-core/follow-needs-project";
import { 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";
import { 缺联系人话, 首条缺联系人话, 项目没联系人话, type 缺联系人 } from "@/lib/biz-core/follow-contact-gate-words";

export type 闸判 =
  | { ok: true; contactId: string; 联系人名: string }
  | { ok: false; error: string; 缺联系人: 缺联系人 };

export const 归闸 = (type: string) => 能力(能力表.项目) && 要挂项目的类型(type) && !免挂项目中();
const 名下 = (customerId: string): Prisma.ContactWhereInput => ({ deletedAt: null, OR: [{ customerId }, { customerLinks: { some: { customerId } } }] });
const 列联系人 = (db: Pick<Prisma.TransactionClient, "contact">, customerId: string) =>
  db.contact.findMany({ where: 名下(customerId), select: { id: true, name: true, isPrimary: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] });

/**
 * 项目上记沟通（记项目沟通，在它自己的事务里调，项目页 / 回收预警 / X³ 项目卡都走它）：
 * 给的联系人（没给 = 项目主联系人）认，已经删掉的当没给（删联系人不清项目上的编号）；没有 = 客户只有一位就带上，没有或几位就拦，能改记这个项目的进程（结束了的记不了进程）
 */
export async function 项目沟通闸(
  tx: Prisma.TransactionClient, p: { id: string; name: string; customerId: string; result: string | null }, type: string, contactId: string | null,
): Promise<{ ok: true; contactId: string | null } | { ok: false; error: string; 缺联系人: 缺联系人 }> {
  if (contactId && !(await 看全部(() => tx.contact.findFirst({ where: { id: contactId!, deletedAt: null }, select: { id: true } })))) contactId = null;
  if (contactId || !归闸(type)) return { ok: true, contactId };
  const 联系人们 = (await 列联系人(tx, p.customerId)).map(({ id, name }) => ({ id, name }));
  if (联系人们.length === 1) return { ok: true, contactId: 联系人们[0].id };
  const 缺 = { 联系人们, 项目们: p.result ? [] : [{ id: p.id, name: p.name }] };
  // 客户其实有联系人、只是他看不到：话说成项目上还没有
  const 看不到 = !联系人们.length && (await 看全部(() => 列联系人(tx, p.customerId))).length > 0;
  return { ok: false, error: 看不到 ? 项目没联系人话(缺) : 缺联系人话(缺), 缺联系人: 看不到 ? { ...缺, 看不到: true } : 缺 };
}

/**
 * X³ 项目卡上带的联系人出卡后被删了（T-1583）：不替人换成别人（剩一位、项目另设了别人都一样），回清单让人重选；一位不剩 = 记进程那支。
 * null = 人还在（或不归总闸管），照旧。卡片取话（follow-contact-actions.ts）和确认（apply-project.ts）共用，两边说的才一样
 */
export async function 选的人删了(
  db: Pick<Prisma.TransactionClient, "contact">, p: { id: string; name: string; customerId: string; result: string | null }, type: string, contactId: string | null | undefined,
): Promise<{ ok: false; error: string; 缺联系人: 缺联系人 } | null> {
  if (!contactId || !归闸(type)) return null;
  if (await 看全部(() => db.contact.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true } }))) return null;
  const 联系人们 = (await 列联系人(db, p.customerId)).map(({ id, name }) => ({ id, name }));
  const 缺 = { 联系人们, 项目们: p.result ? [] : [{ id: p.id, name: p.name }] };
  if (联系人们.length) return { ok: false, error: "这张卡上选的联系人已经删掉了，请重新选一位", 缺联系人: 缺 };
  const 看不到 = (await 看全部(() => 列联系人(db, p.customerId))).length > 0;
  return { ok: false, error: 看不到 ? 项目没联系人话(缺) : 缺联系人话(缺), 缺联系人: 看不到 ? { ...缺, 看不到: true } : 缺 };
}

/** 建项目顺带记首条沟通的默认联系人：主联系人，没设就是唯一那位；几位都不是主联系人 = 认不出 */
export async function 认首条联系人(db: Pick<Prisma.TransactionClient, "contact">, customerId: string): Promise<string | null> {
  const 们 = await 列联系人(db, customerId);
  return 们[0] && (们[0].isPrimary || 们.length === 1) ? 们[0].id : null;
}

/**
 * 建项目带首条那句话（客户页建项目、线索转项目、挂已有客户转项目）：只定它算沟通还是项目进程，不挡建项目。
 * 客户没有联系人、或人点了「记为项目进程」= 记进程；主联系人 / 唯一那位默认带上；几位都不是主联系人 = 回清单让人点一位。
 */
export async function 首条沟通闸(customerId: string, type: string, 选: { 联系人Id?: unknown; 记进程?: unknown } = {}): Promise<
  | { ok: true; contactId: string | null; 记进程: boolean }
  | { ok: false; error: string; 缺联系人?: 缺联系人 }
> {
  const 给的 = typeof 选.联系人Id === "string" && 选.联系人Id ? 选.联系人Id : null;
  if (!归闸(type)) return { ok: true, contactId: 给的, 记进程: false };
  if (选.记进程 === true) return { ok: true, contactId: null, 记进程: true };
  const 们 = await 列联系人(prisma, customerId);
  if (给的) return 们.some((c) => c.id === 给的) ? { ok: true, contactId: 给的, 记进程: false } : { ok: false, error: "选的联系人已经不在这位客户名下了，刷新后再选" };
  if (!们.length) return { ok: true, contactId: null, 记进程: true };
  if (们[0].isPrimary || 们.length === 1) return { ok: true, contactId: 们[0].id, 记进程: false };
  return { ok: false, error: 首条缺联系人话, 缺联系人: { 联系人们: 们.map(({ id, name }) => ({ id, name })), 项目们: [] } };
}

/** null = 这一条不归总闸管 */
export async function 联系人总闸(
  me: { id: string; role: string },
  input: { id?: string; customerId: string; contactId?: string | null; projectId?: string | null },
  type: string, 只管项目: boolean = false,
): Promise<闸判 | null> {
  if (input.id || !归闸(type)) return null;
  if (input.contactId) return null;
  const 可记 = (await 可记沟通项目们(me, input.customerId)).可记;
  // 页面上已经选了项目的，记进程时默认就是它
  const 排 = [...可记].sort((a, b) => Number(b.id === input.projectId) - Number(a.id === input.projectId));
  const 联系人们 = 只管项目
    ? (await 看全部(() => 分段查(排.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { contact: { select: { id: true, name: true, deletedAt: true } } } }))))
      .flatMap((p) => (p.contact && !p.contact.deletedAt ? [{ id: p.contact.id, name: p.contact.name }] : [])).filter((c, i, 们) => 们.findIndex((x) => x.id === c.id) === i)
    : (await 列联系人(prisma, input.customerId)).map(({ id, name }) => ({ id, name }));
  if (联系人们.length === 1) return { ok: true, contactId: 联系人们[0].id, 联系人名: 联系人们[0].name };
  const 项目们 = (await getBusiness()).projectMode === true ? 排.map((p) => ({ id: p.id, name: p.name })) : [];
  const 缺 = { 联系人们, 项目们 };
  const 看不到 = 只管项目 && !联系人们.length;
  return { ok: false, error: 看不到 ? 项目没联系人话(缺) : 缺联系人话(缺), 缺联系人: 看不到 ? { ...缺, 看不到: true } : 缺 };
}
