/**
 * 拟计划卡时的改期标记（T-1373）：模型只说「改下一步」这一个是否，标记的内容一律服务端从库里取。
 * 条件：客户只有 1 个进行中项目、本人能写、那个项目有下一步的事和日子；差一样就当没给，照常出卡。
 */
import { 是同一件事 } from "./plan-same-thing";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/biz-core/org";
import { 有规矩 } from "@/lib/house-rules";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 抹金额 } from "@/lib/ai-card-money";
import { 客户材料金额遮 } from "./customer-money-mask";
import { 教练文字打码法 } from "@/lib/biz-core/name-mask";
import type { 改下一步标记 } from "./plan-to-project";
import type { Proposal } from "./proposals";
import { 同天计划卡 } from "./past-day";
import { 归改期 } from "./plan-order";
import { 沿用钟点 } from "./plan-keep-clock";

/** 标 = 卡上带的（打码、遮金额后的样子：卡会到浏览器和飞书）；给看、日 = 回给模型的 */
/** 现有那件的事给人看的样子：公海打码；教练看别人的打手写号码；不能看金额的人遮金额。卡上标记、退回和回执同一个口径 */
export async function 下一步给看(me: { id: string; name: string; role: string }, customerId: string, projectId: string, 事: string): Promise<string> {
  if (!事) return "";
  const 金额遮 = await 客户材料金额遮(me, customerId, [], [projectId]);
  const 码 = (await 在公海的客户们([customerId])).has(customerId);
  const 教练码 = await 教练文字打码法([事], me.id);
  return 教练码(公海文字打码(金额遮 ? 抹金额(事) : 事, 码), customerId);
}

export async function 认改期(userId: string, customerId: string): Promise<{ 标: 改下一步标记; 给看: string; 日: string } | null> {
  if (!有规矩("麦麦")) return null;
  const 全 = await 看全部(() => prisma.project.findMany({ where: { customerId }, select: { id: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, nextStepText: true } }));
  const 进行中 = 全.filter((p) => !p.pooledAt && !p.result);
  if (进行中.length !== 1) return null;
  const p = 进行中[0];
  const 事 = p.nextStepText?.trim() ?? "";
  if (!p.nextStepAt) return null;
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true } });
  if (!me || !能改项目下一步时间(me, p, await 权限组织())) return null;
  const 给看 = await 下一步给看(me, customerId, p.id, 事);
  return { 标: { 项目: p.id, 事: 给看, 时: p.nextStepAt.toISOString() }, 给看: 给看 || "（原来那件没写内容）", 日: 时刻转北京墙钟(p.nextStepAt)!.slice(0, 10) };
}

/** 拟计划卡时核改期（tools.ts propose_plan）：该先回给模型的给「回」，否则给这张卡要带的标记（没有就是空） */
export async function 核改期(ctx: { userId: string; b: { projectMode?: boolean }; proposals: Proposal[]; 见过下一步?: Set<string>; 说改期?: Map<string, 改下一步标记>; 原定时间?: Map<string, { 时间: string; 依据: unknown }>; 问题?: string; 前问?: string[] }, 要改: boolean, 卡: object, 客户id: string, 依据?: unknown): Promise<{ 回: { summary: string; 待重调?: boolean; data: unknown } } | { 标?: 改下一步标记; plannedAt?: string; 时间注?: string }> {
  const 改 = 要改 && ctx.b.projectMode === true ? await 认改期(ctx.userId, 客户id) : null;
  // 模型要先见过原来那件才算数：这轮没见过的，这张先不出
  if (改 && !ctx.见过下一步?.has(改.标.项目)) {
    (ctx.见过下一步 ??= new Set()).add(改.标.项目);
    return { 回: { summary: "先核对现在的下一步", 待重调: true, data: { 现在的下一步: 改.给看, 日期: 改.日, note: "这张卡还没出。是把这件换个日子，就带 改下一步=true 再调一次；不是（另一件事、后续的事、拿不准）就不带改下一步再调一次" } } };
  }
  // 两件事一个词都对不上：不替换原来那件，照另一件事记（T-1364）；但记着模型说过改期，同批有对得上的那张就归它（T-1418）
  const 说过 = (ctx.说改期 ??= new Map());
  const 客 = 改 || 说过.size ? await prisma.customer.findUnique({ where: { id: 客户id }, select: { name: true, contacts: { select: { name: true } } } }) : null;
  const 名们 = [客?.name ?? "", ...(客?.contacts ?? []).map((x) => x.name)];
  const 对得上 = (标: 改下一步标记 | undefined, 事: string) => !!标 && (!标.事 || 是同一件事(标.事, 事, 名们));
  const 算改 = 对得上(改?.标, (卡 as { subject: string }).subject);
  // 同一天：事一样就是同一张；事不同的，改期卡和别的事各出各的（只有同一件事才换日子），同是改期 / 都不是改期照旧一张
  type 计划卡 = Extract<Proposal, { kind: "add_plan" }>;
  const 同天 = ctx.proposals.filter((x) => 同天计划卡([x], 卡)) as 计划卡[];
  const 已有 = 同天.find((x) => x.subject === (卡 as 计划卡).subject) ?? 同天.find((x) => !!x.plannedAt && 对得上(说过.get(x.id), x.subject) === 算改); // 日期都空着的不算同一天，事一样才算重复
  // 哪张带标记每来一张整批重算（T-1418）：先到的可能该让给后到的，撤掉过的也可能再对上
  const 原定 = (ctx.原定时间 ??= new Map());
  // 带标记的沿用原钟点（T-1445）；标记挪走了的换回它自己的时间
  const 定时间 = (x: 计划卡, 标?: 改下一步标记) => {
    if (!原定.has(x.id)) 原定.set(x.id, { 时间: x.plannedAt, 依据: x === 卡 ? 依据 : undefined });
    const 原 = 原定.get(x.id)!;
    return 标 ? 沿用钟点(原.时间, 标.时, ctx, 原.依据, new Date()) : 原.时间;
  };
  const 重算 = (新: 计划卡[]) => {
    const 全 = [...ctx.proposals, ...新];
    const 归 = 归改期(全.map((x) => (x.kind === "add_plan" && 说过.has(x.id) ? { ...x, 改下一步: 说过.get(x.id) } : x))) as Proposal[];
    const 留 = (x: 计划卡 | undefined) => (x && 对得上(x.改下一步, x.subject) ? x.改下一步 : undefined);
    ctx.proposals.forEach((x, i) => { if (x.kind === "add_plan") { x.改下一步 = 留(归[i] as 计划卡); x.plannedAt = 定时间(x, x.改下一步); } });
    const 标 = 留(归[ctx.proposals.length] as 计划卡 | undefined);
    return { 标, plannedAt: 新[0] ? 定时间(新[0], 标) : "" };
  };
  if (!已有) {
    if (改) 说过.set((卡 as 计划卡).id, 改.标);
    if (!说过.size) return 原定.set((卡 as 计划卡).id, { 时间: (卡 as 计划卡).plannedAt, 依据 }), {};
    const { 标, plannedAt } = 重算([卡 as 计划卡]);
    if (!标) return {};
    const 原钟 = 时刻转北京墙钟(标.时)!.slice(11), 新钟 = plannedAt ? 时刻转北京墙钟(plannedAt)?.slice(11) : "";
    const 时间注 = !plannedAt ? "卡上的时间已空着（钟点认不准或已经过了）、让人在卡上补；回答里照实说" : 新钟 === 原钟 ? `原话没说几点，卡上沿用原来的 ${原钟}；回答里照这个时间说` : `卡上时间按原话定为 ${新钟}；回答里照这个时间说`;
    return { 标, ...(plannedAt === (卡 as 计划卡).plannedAt ? {} : { plannedAt, 时间注 }) };
  }
  if (!改 || !算改 || 说过.has(已有.id)) return { 回: { summary: "已经提过了", data: { note: "这张建议卡已经给出，不要重复提" } } };
  说过.set(已有.id, 改.标);
  重算([]);
  return { 回: { summary: "已给同一天那张卡补上改期标记", data: { ok: true, note: "同一天已有一张卡，已并进那张，不要再调" } } };
}
