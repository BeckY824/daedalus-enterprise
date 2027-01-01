/** AI 卡确认过没有、写过了回什么、「查看」去哪，从 dashboard/apply.ts 搬出 */
import type { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult, 撤销凭据 } from "@/app/(app)/dashboard/apply";
import { 项目链接们 } from "@/lib/biz-core/project-links";
import type { 记下的卡 } from "@/lib/biz-core/ai-card-once";
import { 有规矩 } from "@/lib/house-rules";
import { 给人看的错 } from "@/lib/action-error";
import { 记的还在, 补发卡点, 记过删了话, 记过改了话, 项目在我名下 } from "@/lib/enterprise/ai-card-after"; import { 补分配 } from "@/lib/flows/ai-card-assign";

export const 确认过的卡 = new Map<string, number>();
export const 卡记多久 = 10 * 60_000;
export function 记下确认过(k: string) {
  const now = Date.now();
  if (确认过的卡.size > 2000) for (const [key, t] of 确认过的卡) if (now - t > 卡记多久) 确认过的卡.delete(key);
  确认过的卡.set(k, now);
}
/** 撤销凭据 → 那张卡的占位。撤销成功就把位让出来：撤完卡又回到能确认的样子，再点不该被说「已经确认过了」（第三轮 B7） */
export const 凭据对应卡 = new Map<string, string>();
export const 凭据键 = (userId: string, u: unknown) => `${userId}:${JSON.stringify(u && typeof u === "object" ? { ...u, 出卡负责: undefined } : u)}`; // 签名不算进键：飞书撤销的凭据不带它
/** 撤销成功：同一张卡可以再确认一次 */
export function 放掉凭据(userId: string, u: unknown) {
  const 卡 = 凭据对应卡.get(凭据键(userId, u));
  if (卡) {
    确认过的卡.delete(卡);
    凭据对应卡.delete(凭据键(userId, u));
  }
}

/** 改期卡第一遍确认的结果，第二遍照它回（T-1373） */
export const 改期结果 = new Map<string, { r: ApplyResult; 项目?: string; 照?: string }>();
/** 项目现在的下一步长什么样：第二遍确认时比，写完又被改过就不能拿上次的结果当这次办成（T-1373 首审） */
export const 下一步样 = async (id?: string) => (id ? JSON.stringify(await 看全部(() => prisma.project.findUnique({ where: { id }, select: { nextStepAt: true, nextStepText: true } }))) : undefined);

/** 服务端抛错、查过记号确认没写成（T-1449）：回失败原因，卡上照实说没写进去；Next 的跳转照抛 */
export function 没写成(e: unknown): ApplyResult {
  if (/^NEXT_/.test(String((e as { digest?: unknown } | null)?.digest ?? ""))) throw e;
  const 因 = 给人看的错(e, "服务出错了", "AI 卡").replace(/。$/, "");
  return { ok: false, error: 因.startsWith("没写进去") ? 因 : `没写进去：${因}，可以再点一次` };
}

/** 这张卡写过了：回「已记下」和去处，不再写 */
export async function 已记下(me: Awaited<ReturnType<typeof requireUser>>, p: Proposal, key: string, 上: 记下的卡, 摘要: string): Promise<ApplyResult> {
  if (!(await 记的还在(上))) return { ok: false, error: 上.种类 ? 记过改了话 : 记过删了话 };
  const 补 = p.kind === "project_followup" && p.要卡点 && !p.售后回访 && !上.进程 ? await 补发卡点(me, 上, p) : await 补分配(me, key, 上);
  const 项目 = 上.种类 === "项目" && !(await 项目在我名下(me.id, 上.记录)) ? undefined : 上.项目;
  const 改了话 = 上.种类 === "回款" ? `已经记过 ${上.额}，这次改的没有写进去；要改去项目页改` : "这张卡之前已经记过了，这次改的没有写进去；要改请到那条记录里改";
  const 记话 = 上.摘要 === 摘要 ? "已记下" : 改了话;
  const 话 = 补 ? `${记话}；${补}` : 记话;
  // 第一次的回包丢了，名片原图还在页面里：带上去处让卡补传（传过的已从内存取走，不会重；传不上卡上会说）。T-1369
  const 附件去处 = p.kind !== "add_lead" ? undefined : 上.联系人 ? { contactId: 上.联系人 } : 上.种类 === "线索" && 有规矩("麦麦") ? { leadId: 上.记录 } : undefined;
  return { ok: true, message: 话, 结果话: 话, ...(补 ? { 提示: 补 } : {}), ...(上.撤销 ? { 撤销: 上.撤销 as 撤销凭据 } : {}), ...(项目 ? { 项目 } : {}), ...(附件去处 ? { 附件去处 } : {}), ...(await 查看直达(me, p, 项目).catch(() => ({}))) };
}

/** 卡上「查看」可能去的项目（建成的、卡上挂的、项目类卡的对象）：会跳客户页的给最终地址；一个都不跳 = 不带这一格 */
export async function 查看直达(me: { id: string; role: string }, p: Proposal, 建成?: string): Promise<{ 直达?: Record<string, string> }> {
  const q = p as { projectId?: unknown; targetId?: unknown };
  const ids = [建成, q.projectId, q.targetId].filter((x): x is string => typeof x === "string" && !!x);
  if (!ids.length) return {};
  const 直达 = Object.fromEntries([...(await 项目链接们(me, ids))].filter(([id, 到]) => !到.startsWith(`/projects/${encodeURIComponent(id)}`)));
  return Object.keys(直达).length ? { 直达 } : {};
}
