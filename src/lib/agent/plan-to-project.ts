/**
 * 首页 AI「跟进计划建议卡」在企业版（项目模式）里的落点（T-0563，联动 D，F-085 延伸，用户 12-19 定口径）：
 *   - 客户只有 1 个进行中项目：写到它的下一步（Project.nextStepAt + nextStepText）；
 *   - 有多个：卡上选，默认选下一步最近到期的（都没有下一步就选最近更新的）；服务端核：选的项目属于该客户、进行中、本人能写；
 *   - 没有进行中项目（含项目在公海 / 已有结局）：照旧写客户跟进计划（D11）。
 * 进行中 = 不在公海、没有结局。写权限同项目页改下一步（能改项目下一步时间：负责人本人且是业务角色）。
 * 时间一律按北京墙钟（D15），「现在」由调用方注入，不读宿主时区。只由 dashboard/apply.ts 的 add_plan 分支调。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只看换话 } from "@/lib/enterprise/permissions";
import { 能改项目下一步时间 } from "@/lib/project/db";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 解析下一步时间 } from "@/lib/project/next-step-time";
import { 下一步不能早于今天 } from "@/lib/project/wizard";
import { 空值符 } from "@/lib/empty-value";
import { 查完再写 } from "@/lib/check-then-write";
import { 下一步文字上限 } from "@/lib/project/project-fields";
import { 公海文字打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 公海码换回, 打码不能存话 } from "@/lib/enterprise/pool-mask-restore";

type 我 = { id: string; name: string; role: string };
export type 计划候选项目 = { id: string; name: string; nextStepAt: Date | null; nextStepText: string | null; updatedAt: Date };

/** 默认选哪个：下一步时间最近的（早的在前）；都没有下一步就选最近更新的。同分按 id 稳定 */
export function 默认落点项目(项目们: 计划候选项目[]): string | null {
  if (!项目们.length) return null;
  const 有 = 项目们.filter((p) => p.nextStepAt).sort((a, b) => a.nextStepAt!.getTime() - b.nextStepAt!.getTime() || a.id.localeCompare(b.id));
  if (有.length) return 有[0].id;
  return [...项目们].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id))[0].id;
}

export type 计划可选项目结果 = { 项目们: { id: string; name: string; 原下一步文字?: string }[]; 默认?: string; 有进行中但不能写: boolean };

/** 这位客户上我能写下一步的进行中项目（卡上选项目用）；有进行中项目但我一个都写不了 = 有进行中但不能写 */
export async function 读计划可选项目(me: 我, customerId: string): Promise<计划可选项目结果> {
  const 全 = await 看全部(() => prisma.project.findMany({
    where: { customerId },
    select: { id: true, name: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, nextStepText: true, updatedAt: true },
    orderBy: { id: "asc" },
  }));
  const 进行中 = 全.filter((p) => !p.pooledAt && !p.result);
  const org = await 权限组织();
  const 能写 = 进行中.filter((p) => 能改项目下一步时间(me, p, org));
  const 默认 = 默认落点项目(能写);
  // 原下一步只给人看「会替换什么」：客户在公海就打码，同项目详情
  const 码 = 能写.some((p) => p.nextStepText) && (await 在公海的客户们([customerId])).has(customerId);
  return { 项目们: 能写.map((p) => ({ id: p.id, name: p.name, ...(p.nextStepText?.trim() ? { 原下一步文字: 公海文字打码(p.nextStepText.trim(), 码) } : {}) })), ...(默认 ? { 默认 } : {}), 有进行中但不能写: 进行中.length > 0 && 能写.length === 0 };
}

export type 计划落点 =
  | { ok: true; 去: "客户" }
  | { ok: true; 去: "项目"; 项目: string }
  | { ok: false; error: string };

/**
 * 定落点（服务端判，不信卡上的）：卡上带了项目就必须是这位客户的、进行中、我能写，否则拒（不悄悄改写别处）；
 * 没带：0 个进行中 → 客户；有进行中但我都写不了 → 拒；1 个 / 多个 → 默认那个
 */
export async function 定计划落点(me: 我, customerId: string, 选的?: string | null): Promise<计划落点> {
  const 选 = typeof 选的 === "string" ? 选的.trim() : "";
  const 全 = await 看全部(() => prisma.project.findMany({ where: { customerId }, select: { id: true, pooledAt: true, result: true } }));
  if (选) {
    const 它 = 全.find((p) => p.id === 选);
    if (!它) return { ok: false, error: "选的项目不属于这位客户，刷新看看" };
    if (它.pooledAt || 它.result) return { ok: false, error: "选的项目已不在进行中（在公海或已有结局），不能写下一步" };
    const r = await 读计划可选项目(me, customerId);
    if (!r.项目们.some((x) => x.id === 选)) return { ok: false, error: 只看换话(await 权限组织(), me.id, "只有项目负责人能改项目的下一步") };
    return { ok: true, 去: "项目", 项目: 选 };
  }
  const r = await 读计划可选项目(me, customerId);
  if (r.默认) return { ok: true, 去: "项目", 项目: r.默认 };
  if (r.有进行中但不能写) return { ok: false, error: 只看换话(await 权限组织(), me.id, "只有项目负责人能改项目的下一步") };
  return { ok: true, 去: "客户" };
}

/** 卡上的时间（YYYY-MM-DD 或 ISO 时刻）→ 北京墙钟「YYYY-MM-DD HH:mm」；纯日期补 08:30 */
export function 计划时间转下一步(plannedAt: string): Date | null {
  const s = (plannedAt ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return 解析下一步时间(s);
  const 刻 = new Date(s);
  if (Number.isNaN(刻.getTime())) return null;
  return 北京墙钟转时刻(时刻转北京墙钟(刻)!);
}

/** 事务里条件不满足：抛它回滚，外面转成 { ok:false } */
class 写不了 extends Error {}

/** 写到项目的下一步（下一步时间 + 下一步文字）。同步「设出这条下一步的那条沟通」的提醒时间；时间和文字都没变不写、不留痕。查和写在同一事务里（同项目页改下一步时间） */
export async function 写项目下一步(me: 我, 项目id: string, 文字: string, plannedAt: string, 现在: Date): Promise<{ ok: true; 项目名: string; 客户id: string; 替换: boolean } | { ok: false; error: string }> {
  const 新 = 计划时间转下一步(plannedAt);
  if (!新) return { ok: false, error: "下一步时间格式不对" };
  const 新日 = 时刻转北京墙钟(新)!.slice(0, 10);
  if (新日 < 时刻转北京墙钟(现在)!.slice(0, 10)) return { ok: false, error: 下一步不能早于今天 };
  const 交回 = 文字.trim();
  if (!交回) return { ok: false, error: "下一步做什么不能空" };
  // 组织表在事务外读（事务里再用全局连接读会等到超时），同 改项目下一步时间
  const org = await 权限组织();
  type 行 = { id: string; name: string; customerId: string; nextStepAt: Date | null; nextStepText: string | null };
  let 结果: { p: 行; 变了: boolean; 字: string };
  try {
    结果 = await 查完再写(async (tx) => {
      const q = await 看全部(() => tx.project.findUnique({ where: { id: 项目id }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, nextStepText: true } }));
      if (!q) throw new 写不了("这个项目已经不在了，刷新看看");
      if (q.pooledAt) throw new 写不了("这个项目在公海里，先领取再改");
      if (q.result) throw new 写不了(`这个项目已经结束（${q.result}），不能改下一步`);
      if (!能改项目下一步时间(me, q, org)) throw new 写不了(只看换话(org, me.id, "只有项目负责人能改项目的下一步"));
      // AI 读到的、卡上显示的下一步是打码样子：没动的换回原文，动过还带码的拒，绝不落库
      const 换 = await 公海码换回(交回, q.nextStepText, async () => !!(await 看全部(() => tx.customerPool.findUnique({ where: { customerId: q.customerId }, select: { customerId: true } }))));
      if (换 === null) throw new 写不了(打码不能存话);
      const 字 = 换.slice(0, 下一步文字上限);
      if ((q.nextStepAt?.getTime() ?? null) === 新.getTime() && (q.nextStepText ?? "") === 字) { return { p: q, 变了: false, 字 }; }
      if (q.nextStepAt) {
        const 沟通 = await 看全部(() => tx.entFollowUpMeta.findFirst({ where: { projectId: q.id, nextAt: q.nextStepAt, followUp: { deletedAt: null } }, orderBy: { followUp: { createdAt: "desc" } }, select: { followUpId: true } }));
        if (沟通) await tx.entFollowUpMeta.update({ where: { followUpId: 沟通.followUpId }, data: { nextAt: 新 } });
      }
      await tx.project.update({ where: { id: q.id }, data: { nextStepAt: 新, nextStepText: 字 } });
      return { p: q, 变了: true, 字 };
    });
  } catch (e) {
    if (e instanceof 写不了) return { ok: false, error: e.message };
    throw e;
  }
  const { p, 变了, 字 } = 结果;
  const 替换 = !!(p.nextStepAt || p.nextStepText?.trim());
  if (!变了) return { ok: true, 项目名: p.name, 客户id: p.customerId, 替换: false };
  const 原 = p.nextStepAt ? (时刻转北京墙钟(p.nextStepAt) ?? 空值符) : 空值符;
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: p.id,
    summary: `编辑项目「${p.name}」：下一步 ${p.nextStepText ?? 空值符} → ${字}；下一步时间 ${原} → ${时刻转北京墙钟(新)}（AI 跟进计划卡确认）`,
    detail: { 下一步: { 原: p.nextStepText, 新: 字 }, 下一步时间: { 原: p.nextStepAt?.toISOString() ?? null, 新: 新.toISOString() }, 来源: "AI 跟进计划卡" },
  });
  return { ok: true, 项目名: p.name, 客户id: p.customerId, 替换 };
}

/**
 * AI 跟进计划卡确认后的落库（dashboard/apply.ts add_plan 分支调）：项目模式按落点写项目下一步，否则 / 无进行中项目照旧写客户跟进计划（写客户计划的动作由调用方传入）。
 * 同一批（网页合并确认 / 飞书一次记待办）里同一客户多张卡：前面已有一张写到项目下一步的（同批已占客户），后面的退回写客户跟进计划，不覆盖前一张。
 * 回的形状同 apply.ts 里的 done：ok 时 项目 = 写到的项目 id、提示 = 卡上落印补一句、退回 = 这张是被退回写客户计划的
 */
export async function 落计划卡(
  me: 我, p: { customerId: string; subject: string; plannedAt: string; projectId?: string }, 项目模式: boolean, 写客户计划: () => Promise<{ ok: boolean }>, 现在: Date, 同批已占客户: readonly string[] = [],
): Promise<{ ok: true; 项目?: string; 提示?: string; 退回?: true } | { ok: false; error: string }> {
  const 落点 = 项目模式 ? await 定计划落点(me, p.customerId, p.projectId) : ({ ok: true, 去: "客户" } as const);
  if (!落点.ok) return { ok: false, error: 落点.error };
  if (落点.去 === "客户") return (await 写客户计划()).ok ? { ok: true } : { ok: false, error: "计划没能保存" };
  if (同批已占客户.includes(p.customerId)) {
    if (!(await 写客户计划()).ok) return { ok: false, error: "计划没能保存" };
    return { ok: true, 退回: true, 提示: "这位客户的项目下一步这一批里已经写过一张，这张记成了客户跟进计划（没有覆盖）" };
  }
  const w = await 写项目下一步(me, 落点.项目, p.subject, p.plannedAt, 现在);
  if (!w.ok) return { ok: false, error: w.error };
  revalidatePath(`/projects/${落点.项目}`);
  revalidatePath(`/customers/${w.客户id}`);
  const 替 = w.替换 ? "（替换了原来的下一步）" : "";
  return { ok: true, 项目: 落点.项目, 提示: `写到了项目「${w.项目名}」的下一步${替}（没有另建客户跟进计划）` };
}
