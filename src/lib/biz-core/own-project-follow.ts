/**
 * 只负责项目、看不到客户的人（T-0808）：在自己项目上记沟通、改自己 30 分钟内记的那条，和网页「记沟通」同一份判定（核沟通项目 / 本人限时改挡）。
 * 这里只认「这个项目是我负责的、没进公海、没删，客户还在」，能不能记、能不能改由那两份判；不给客户名、联系方式，也不放开客户资料。
 * 认不上一律回 null（调用方照旧说不在了），免得拿编号试出来有这位客户。
 */
import { 分段查 } from "@/lib/sql-chunk";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { readSecret } from "@/lib/secret";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海, 项目在公海 } from "@/lib/project-core/pool-cond";
import { 可记沟通项目们, 核沟通项目 } from "@/lib/biz-core/follow-needs-project";
import { 沟通要选项目话, 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";
import { 有规矩 } from "@/lib/house-rules";
import { 视图只读话 } from "@/lib/biz-core/view-as-words";
import type { 谁 } from "@/lib/biz-core/permissions";

type 我 = 谁 & { 视图由?: unknown };
export type 自己的项目 = { projectId: string; name: string };

/** 我负责、不在公海、挂在这位客户名下的项目。项目走限定读（回避期这些看不到的照旧看不到）；切换视图只读，不认 */
export async function 自己负责的项目(me: 我, customerId: string, projectId: string | null | undefined): Promise<自己的项目 | null> {
  if (!有规矩("公海") || me.视图由 || !customerId || !projectId) return null;
  const p = await prisma.project.findFirst({ where: { id: projectId, customerId, ownerId: me.id, ...项目不在公海, deletedAt: null }, select: { id: true, name: true } });
  if (!p || !(await 看全部(() => prisma.customer.count({ where: { id: customerId, deletedAt: null } })))) return null;
  return { projectId: p.id, name: p.name };
}

/** 我记的这条沟通挂在我负责的项目上（同上）；别人记的、没挂项目的不认 */
export async function 自己项目上我记的(me: 我, customerId: string, followUpId: string): Promise<自己的项目 | null> {
  const 挂 = await 看全部(() => prisma.followUpProject.findFirst({ where: { followUpId, followUp: { ownerId: me.id, customerId, deletedAt: null } }, select: { projectId: true } }));
  return 自己负责的项目(me, customerId, 挂?.projectId);
}

export const 项目不归我话 = "这个项目现在不归你负责了，没有记上";
export const 项目没了话 = "这个项目已经不在了，没有记上";
export const 卡对不上话 = "这张卡和出卡时的项目对不上，没有记上，请重新说一遍";
export const 没项目可记话 = "没有记上：现在没有归你负责、能记沟通的项目，请重新说一遍";

const 签名 = (userId: string, customerId: string, projectId: string) =>
  createHmac("sha256", createHash("sha256").update(`followup-card-project:${readSecret()}`).digest()).update(JSON.stringify([userId, customerId, projectId])).digest("base64url");

/** 交回来的签名对不对（同一个比法：不因前几位对上就早回） */
const 签对 = (给: string, 要: string) => {
  const a = Buffer.from(要), b = Buffer.from(给);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * 出卡时能记的项目只有一个：把它的编号签进卡里（只认这个人 + 这位客户），确认时只认它，不改记到后来的别的项目。
 * 几个的不签：人在卡上选。卡要经过浏览器，签名是防改；不放时间，同一张卡两次确认照旧认得出是同一张
 */
export async function 签出卡项目(userId: string, customerId: string): Promise<{ 出卡项目?: string }> {
  if (!有规矩("公海") || !customerId) return {};
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!me) return {};
  const 看得到 = (await prisma.customer.count({ where: { id: customerId } })) > 0;
  const 们 = 看得到 ? (await 可记沟通项目们(me, customerId)).可记.map((p) => p.id) : (await 我能记的(me, customerId)).map((p) => p.projectId);
  return 们.length === 1 ? { 出卡项目: `${们[0]}.${签名(userId, customerId, 们[0])}` } : {};
}

/**
 * 项目类卡（T-0821）：出卡时我是负责人的那些项目签进卡里（候选卡每个各签），确认被拒时凭它才说「转给别人了」。
 * 没签的（出卡时就不是负责人、旧卡、改过的）照旧那句「不在了，或者你看不到」，拿编号试不出项目在不在。
 * 客户类卡（T-0822）同一套：客户编号放 客户ids，出卡时我是这位客户负责人的才签
 */
export async function 签出卡负责(userId: string, ids: readonly unknown[], 客户ids: readonly unknown[] = []): Promise<{ 出卡负责?: string[] }> {
  if (!有规矩("公海")) return {};
  const 留 = (们: readonly unknown[]) => [...new Set(们.filter((x): x is string => typeof x === "string" && !!x))];
  const 项 = 留(ids), 客 = 留(客户ids);
  const 我的项 = await 分段查(项, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ownerId: userId, ...项目不在公海, deletedAt: null }, select: { id: true } }));
  const 我的客 = await 分段查(客, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: userId, pool: null, deletedAt: null }, select: { id: true } }));
  const 签 = [...我的项.map((p) => 出卡签(userId, "项目卡", p.id)), ...我的客.map((c) => 出卡签(userId, "客户卡", c.id))];
  return 签.length ? { 出卡负责: 签 } : {};
}

const 出卡签 = (userId: string, 类: "项目卡" | "客户卡", id: string) => `${id}.${签名(userId, 类, id)}`;
/** 几个编号里，出卡时签过「我负责」的头一个 */
const 签过的 = (me: 我, 类: "项目卡" | "客户卡", ids: readonly unknown[], 出卡负责: unknown): string | undefined => {
  if (me.视图由 || !Array.isArray(出卡负责)) return undefined; // 只有企业版会签（签出卡负责），别处没有这一格
  const 签们 = 出卡负责.filter((x): x is string => typeof x === "string");
  return ids.find((x): x is string => { if (typeof x !== "string" || !x) return false; const 该 = 出卡签(me.id, 类, x); return 签们.some((s) => 签对(s, 该)); });
};

/** 项目类卡没写成、而且这个项目我现在看不到了：出卡时我负责、项目还在的，说清是转走了（不写给了谁）；别的回 null 照原话 */
export async function 项目卡转走话(me: 我, 卡: { targetId?: unknown; projectId?: unknown; 出卡负责?: unknown }, 尾 = "没有写入"): Promise<string | null> {
  const id = 签过的(me, "项目卡", [卡.targetId, 卡.projectId], 卡.出卡负责);
  if (!id || (await prisma.project.count({ where: { id } }))) return null;
  const p = await 看全部(() => prisma.project.findFirst({ where: { id, deletedAt: null, customer: { deletedAt: null } }, select: { ownerId: true, pooledAt: true } }));
  if (!p || (p.ownerId === me.id && !p.pooledAt)) return null;
  return `${p.pooledAt ? "这个项目现在不归你负责了" : "这个项目已经转给别人了"}，${尾}`;
}

/**
 * 记沟通框开着时项目被转走 / 退回公海，再点保存（T-1562）：以前是我负责的（流转痕里有我）、项目和客户都还在，才说清是不归我了；
 * 别的回 null，照旧说不在了——免得拿编号试出来有这个项目。读走调用方的事务（db），不另开连接。
 */
export async function 记时转走话(db: Pick<Prisma.TransactionClient, "project">, 我id: string, projectId: string): Promise<string | null> {
  const p = await 看全部(() => db.project.findFirst({
    where: { id: projectId, deletedAt: null, customer: { deletedAt: null }, logs: { some: { kind: { in: ["transfer", "pool-release"] }, fromOwnerId: 我id } } },
    select: { pooledAt: true },
  }));
  return p ? `${p.pooledAt ? "这个项目已经进公海了" : "这个项目已经转给别人了"}，没有存进去；要留着写的字，先复制再刷新` : null;
}

/** 客户类卡没写成、而且这位客户我现在看不到了（T-0822）：出卡时我负责、客户还在的，说清是进了公海还是转走了（不写给了谁）；删了、合并掉的和没签的回 null 照原话 */
export async function 客户卡转走话(me: 我, 卡: { customerId?: unknown; 出卡负责?: unknown }, 尾 = "没有写入"): Promise<string | null> {
  const id = 签过的(me, "客户卡", [卡.customerId], 卡.出卡负责);
  if (!id || (await prisma.customer.count({ where: { id } }))) return null;
  const c = await 看全部(() => prisma.customer.findFirst({ where: { id, deletedAt: null }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!c || (c.salesOwnerId === me.id && !c.pool)) return null;
  return `${c.pool ? "这位客户已经进公海了" : "这位客户已经转给别人了"}，${尾}`;
}

/** 写成的卡再点「撤销」（T-0824）：卡上签过「出卡时我负责」的，把那一条带进撤销凭据；没签、签名不对的凭据照旧 */
export function 凭据带签<T extends { customerId: string; projectId?: string }>(me: 我, 凭据: T, 卡: unknown): T & { 出卡负责?: string[] } {
  const 类 = 凭据.projectId ? "项目卡" : "客户卡";
  const id = 签过的(me, 类, [凭据.projectId ?? 凭据.customerId], (卡 as { 出卡负责?: unknown } | null)?.出卡负责);
  return id ? { ...凭据, 出卡负责: [出卡签(me.id, 类, id)] } : 凭据;
}

/** 没撤成、而且现在看不到了：说法同上面两句，只是写「没有撤销」；凭据没签的、真删了的回 null 照原话 */
export async function 撤销转走话(me: 我, u: { customerId?: unknown; projectId?: unknown; 出卡负责?: unknown }): Promise<string | null> {
  return u?.projectId ? 项目卡转走话(me, u, "没有撤销") : 客户卡转走话(me, u, "没有撤销");
}

/** 记沟通卡没认上项目：只有「不归我了」「没有能记的」这两句换成客户转走的实话；要选项目、卡对不上、项目删了照原话 */
export async function 沟通卡没认上话(me: 我, 卡: { customerId?: unknown; 出卡负责?: unknown }, 错: string): Promise<string> {
  return (错 === 项目不归我话 || 错 === 没项目可记话 ? await 客户卡转走话(me, 卡) : null) ?? 错;
}

type 沟通卡 = { customerId: string; type: string; projectId?: string; 换自?: string; 出卡项目?: unknown };

/** 卡上签着的项目编号；没带（旧卡、出卡时有几个、换成了另一位客户）= null；带了但对不上 = 错 */
function 认出卡项目(me: 我, 卡: 沟通卡): { id: string } | { 错: string } | null {
  if (卡.出卡项目 === undefined || (卡.换自 && 卡.换自 !== 卡.customerId)) return null;
  const [id, 签, 多] = typeof 卡.出卡项目 === "string" ? 卡.出卡项目.split(".") : [];
  if (!id || !签 || 多 !== undefined) return { 错: 卡对不上话 };
  return 签对(签, 签名(me.id, 卡.customerId, id)) ? { id } : { 错: 卡对不上话 };
}

/**
 * 记沟通卡（X³）挂哪个：出卡时签了项目就只认那一个，权限重新核；没签的，卡上选了就核那一个，没选时我负责又能记的只有一个就挂它，几个要人选。
 * 看得到客户的人：没在卡上选时才填出卡那个，能不能记由 saveFollowUp 核（回 null = 照原来的走）
 */
export async function 记沟通卡的项目(me: 我, 卡: 沟通卡, 看得到: boolean): Promise<自己的项目 | { 错: string } | null> {
  if (!有规矩("公海")) return null;
  const 签的 = 认出卡项目(me, 卡);
  if (签的 && "错" in 签的) return 签的;
  if (看得到) return 签的 && !卡.projectId && 要挂项目的类型(卡.type) ? { projectId: 签的.id, name: "" } : null;
  if (me.视图由) return { 错: 视图只读话 };
  if (签的 && 卡.projectId && 卡.projectId !== 签的.id) return { 错: 卡对不上话 };
  const 定 = 签的?.id ?? 卡.projectId;
  if (定) {
    const p = await 自己负责的项目(me, 卡.customerId, 定);
    // 「不在了」只对签过的说：没签的编号一律同一句，拿编号试不出有没有
    if (!p) return { 错: 签的 && !(await 项目还在(定)) ? 项目没了话 : 项目不归我话 };
    const 错 = await 核沟通项目(me, 卡.customerId, 定);
    return 错 ? { 错 } : p;
  }
  const 们 = await 我能记的(me, 卡.customerId);
  return 们.length > 1 ? { 错: 沟通要选项目话 } : 们[0] ?? { 错: 没项目可记话 };
}

const 项目还在 = async (id: string) => (await 看全部(() => prisma.project.count({ where: { id, deletedAt: null, customer: { deletedAt: null } } }))) > 0;

/** 撤销认不上时的实话：我记的那条还在、项目也在，只是进了公海（T-0849，客户跟着一起进的也说项目）或不归我负责了；别的情况回 null（照旧说不在了） */
export async function 撤不了的话(me: 我, customerId: string, followUpId: string): Promise<string | null> {
  if (!有规矩("公海")) return null;
  if (me.视图由) return 视图只读话;
  const 挂 = await 看全部(() => prisma.followUpProject.findFirst({ where: { followUpId, followUp: { ownerId: me.id, customerId, deletedAt: null } }, select: { projectId: true } }));
  if (!挂 || !(await 项目还在(挂.projectId)) || (await 自己负责的项目(me, customerId, 挂.projectId))) return null;
  const 在公海 = (await 看全部(() => prisma.project.count({ where: { id: 挂.projectId, ...项目在公海 } }))) > 0;
  return `${在公海 ? "这个项目已经进公海了" : "这个项目现在不归你负责了"}，没有撤销`;
}

/** 出卡时卡上写谁：写项目名，不写客户名；几个的写头一个，具体哪个在卡上选 */
export async function 记沟通卡称呼(userId: string, customerId: string): Promise<string | null> {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  const 们 = me ? await 我能记的(me, customerId) : [];
  return 们.length > 1 ? `${们[0].name} 等 ${们.length} 个项目` : 们[0]?.name ?? null;
}

async function 我能记的(me: 我, customerId: string): Promise<自己的项目[]> {
  if (!有规矩("公海") || !customerId) return [];
  const 们 = await Promise.all((await 可记沟通项目们(me, customerId)).可记.map((p) => 自己负责的项目(me, customerId, p.id)));
  return 们.filter((p) => p !== null);
}
