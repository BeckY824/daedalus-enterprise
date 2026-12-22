/**
 * 只负责项目、看不到客户的人（T-0808）：在自己项目上记沟通、改自己 30 分钟内记的那条，和网页「记沟通」同一份判定（核沟通项目 / 本人限时改挡）。
 * 这里只认「这个项目是我负责的、没进公海、没删，客户还在」，能不能记、能不能改由那两份判；不给客户名、联系方式，也不放开客户资料。
 * 认不上一律回 null（调用方照旧说不在了），免得拿编号试出来有这位客户。
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 可记沟通项目们, 核沟通项目, 沟通要选项目话, 要挂项目的类型 } from "@/lib/project/follow-needs-project";
import { 企业版 } from "./switch";
import { 视图只读话 } from "./view-as-words";
import type { 谁 } from "./permissions";

type 我 = 谁 & { 视图由?: unknown };
export type 自己的项目 = { projectId: string; name: string };

/** 我负责、不在公海、挂在这位客户名下的项目。项目走限定读（回避期这些看不到的照旧看不到）；切换视图只读，不认 */
export async function 自己负责的项目(me: 我, customerId: string, projectId: string | null | undefined): Promise<自己的项目 | null> {
  if (!企业版() || me.视图由 || !customerId || !projectId) return null;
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
  if (!企业版() || !customerId) return {};
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!me) return {};
  const 看得到 = (await prisma.customer.count({ where: { id: customerId } })) > 0;
  const 们 = 看得到 ? (await 可记沟通项目们(me, customerId)).可记.map((p) => p.id) : (await 我能记的(me, customerId)).map((p) => p.projectId);
  return 们.length === 1 ? { 出卡项目: `${们[0]}.${签名(userId, customerId, 们[0])}` } : {};
}

/**
 * 项目类卡（T-0821）：出卡时我是负责人的那些项目签进卡里（候选卡每个各签），确认被拒时凭它才说「转给别人了」。
 * 没签的（出卡时就不是负责人、旧卡、改过的）照旧那句「不在了，或者你看不到」，拿编号试不出项目在不在
 */
export async function 签出卡负责(userId: string, ids: readonly unknown[]): Promise<{ 出卡负责?: string[] }> {
  const 有 = [...new Set(ids.filter((x): x is string => typeof x === "string" && !!x))];
  if (!企业版() || !有.length) return {};
  const 我的 = await prisma.project.findMany({ where: { id: { in: 有 }, ownerId: userId, ...项目不在公海, deletedAt: null }, select: { id: true } });
  return 我的.length ? { 出卡负责: 我的.map((p) => `${p.id}.${签名(userId, "项目卡", p.id)}`) } : {};
}

/** 项目类卡没写成、而且这个项目我现在看不到了：出卡时我负责、项目还在的，说清是转走了（不写给了谁）；别的回 null 照原话 */
export async function 项目卡转走话(me: 我, 卡: { targetId?: unknown; projectId?: unknown; 出卡负责?: unknown }): Promise<string | null> {
  if (!企业版() || me.视图由 || !Array.isArray(卡.出卡负责)) return null;
  const 签们 = 卡.出卡负责.filter((x): x is string => typeof x === "string");
  const id = [卡.targetId, 卡.projectId].find((x): x is string => typeof x === "string" && !!x && 签们.some((s) => 签对(s, `${x}.${签名(me.id, "项目卡", x)}`)));
  if (!id || (await prisma.project.count({ where: { id } }))) return null;
  const p = await 看全部(() => prisma.project.findFirst({ where: { id, deletedAt: null, customer: { deletedAt: null } }, select: { ownerId: true, pooledAt: true } }));
  if (!p || (p.ownerId === me.id && !p.pooledAt)) return null;
  return p.pooledAt ? "这个项目现在不归你负责了，没有写入" : "这个项目已经转给别人了，没有写入";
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
  if (!企业版()) return null;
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

/** 撤销认不上时的实话：我记的那条还在、项目也在，只是不归我负责了；别的情况回 null（照旧说不在了） */
export async function 撤不了的话(me: 我, customerId: string, followUpId: string): Promise<string | null> {
  if (!企业版()) return null;
  if (me.视图由) return 视图只读话;
  const 挂 = await 看全部(() => prisma.followUpProject.findFirst({ where: { followUpId, followUp: { ownerId: me.id, customerId, deletedAt: null } }, select: { projectId: true } }));
  return 挂 && (await 项目还在(挂.projectId)) && !(await 自己负责的项目(me, customerId, 挂.projectId)) ? "这个项目现在不归你负责了，没有撤销" : null;
}

/** 出卡时卡上写谁：写项目名，不写客户名；几个的写头一个，具体哪个在卡上选 */
export async function 记沟通卡称呼(userId: string, customerId: string): Promise<string | null> {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  const 们 = me ? await 我能记的(me, customerId) : [];
  return 们.length > 1 ? `${们[0].name} 等 ${们.length} 个项目` : 们[0]?.name ?? null;
}

async function 我能记的(me: 我, customerId: string): Promise<自己的项目[]> {
  if (!企业版() || !customerId) return [];
  const 们 = await Promise.all((await 可记沟通项目们(me, customerId)).可记.map((p) => 自己负责的项目(me, customerId, p.id)));
  return 们.filter((p) => p !== null);
}
