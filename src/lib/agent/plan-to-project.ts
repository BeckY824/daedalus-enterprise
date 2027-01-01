/**
 * 首页 AI「跟进计划建议卡」在企业版（项目模式）里的落点（T-0563，联动 D，F-085 延伸，用户 12-19 定口径）：
 *   - 客户只有 1 个进行中项目：写到它的下一步（Project.nextStepAt + nextStepText）；
 *   - 有多个：卡上选，默认选下一步最近到期的（都没有下一步就选最近更新的）；服务端核：选的项目属于该客户、进行中、本人能写；
 *   - 没有进行中项目（含项目在公海 / 已有结局）：照旧写客户跟进计划（D11）。
 * 进行中 = 不在公海、没有结局。写权限同项目页改下一步（能改项目下一步时间：负责人本人且是业务角色）。
 * 时间一律按北京墙钟（D15），「现在」由调用方注入，不读宿主时区。只由 dashboard/apply.ts 的 add_plan 分支调。
 */
import { 指纹 } from "@/lib/biz-core/follow-next-step";
import { 记卡记号 } from "@/lib/biz-core/ai-card-once";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 计划内容列, 计划版of } from "@/lib/project-core/clash-plan";
import { 北京墙钟转时刻, 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { 下一步不能早于今天 } from "@/lib/project/wizard";
import { 空值符 } from "@/lib/empty-value";
import { 查完再写 } from "@/lib/check-then-write";
import { 下一步文字上限 } from "@/lib/project-core/project-fields";
import { 公海文字打码, 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 公海码换回, 打码不能存话 } from "@/lib/biz-core/pool-mask-restore";
import { 教练文字打码法 } from "@/lib/biz-core/name-mask";
import { 下一步给看 } from "@/lib/project/next-step-view";
import { AI计划卡来源, 下一步方式, 不核同刻, 拦同刻, 要核标题, 核同刻, 记同刻落点, 这张方式 } from "./plan-same-time";

type 我 = { id: string; name: string; role: string };
/** 拟卡时 AI 标的「这张是把现有下一步改日子」：带着拟卡那一刻的项目、事项（给人看的样子，已打码）和时刻（ISO），确认时和库里核 */
export type 改下一步标记 = { 项目: string; 事: string; 时: string; /** 不按改期记、另加一条：人点了「不是改期」，或退回时现在那件已不是卡上要改的那件 */ 另记?: boolean; /** 只换日子：事情的文字留库里原文，卡上的字可能换了说法或打过码（T-1461） */ 只换日子?: boolean };
export type 计划候选项目 = { id: string; name: string; nextStepAt: Date | null; nextStepText: string | null; updatedAt: Date };

/** 默认选哪个：下一步时间最近的（早的在前）；都没有下一步就选最近更新的。同分按 id 稳定 */
export function 默认落点项目(项目们: 计划候选项目[]): string | null {
  if (!项目们.length) return null;
  const 有 = 项目们.filter((p) => p.nextStepAt).sort((a, b) => a.nextStepAt!.getTime() - b.nextStepAt!.getTime() || a.id.localeCompare(b.id));
  if (有.length) return 有[0].id;
  return [...项目们].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id))[0].id;
}

export type 计划可选项目结果 = { 项目们: { id: string; name: string; 原下一步文字?: string; /** 有事没日子：新的不顶它（T-1373） */ 原下一步没日子?: true }[]; 默认?: string; 有进行中但不能写: boolean };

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
  // 原下一步只给人看「会替换什么」：客户在公海就打码、教练看别人的打手写号码，同项目详情
  const 码 = 能写.some((p) => p.nextStepText) && (await 在公海的客户们([customerId])).has(customerId);
  const 教练码 = await 教练文字打码法(能写.map((p) => p.nextStepText), me.id);
  return { 项目们: 能写.map((p) => ({ id: p.id, name: p.name, ...(p.nextStepText?.trim() ? { 原下一步文字: 教练码(公海文字打码(p.nextStepText.trim(), 码), customerId), ...(p.nextStepAt ? {} : { 原下一步没日子: true as const }) } : {}) })), ...(默认 ? { 默认 } : {}), 有进行中但不能写: 进行中.length > 0 && 能写.length === 0 };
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
/** 核过之后、写之前，项目的下一步被别人改了 */
class 又变了 extends Error {}

/** 这次写入撤回要用的：改前、改后（只存指纹）、跟着挪的沟通、被顶下另记的客户计划（T-1463） */
export type 下一步撤记 = { 项目: string; 事指纹: string; 改前: string | null; 改前事: string | null; 改后: string; 沟通?: string; 计划?: { id: string; 版: string }; /** 这次写入的操作日志：撤销日志指着它，两条相抵 */ 日志?: string };

/** 写到项目的下一步（下一步时间 + 下一步文字）。同步「设出这条下一步的那条沟通」的提醒时间；时间和文字都没变不写、不留痕。查和写在同一事务里（同项目页改下一步时间） */
export async function 写项目下一步(me: 我, 项目id: string, 文字: string, plannedAt: string, 现在: Date, /** 调用方核过的那份：事务里对不上就不写，回 变了 */ 核?: { nextStepAt: Date | null; nextStepText: string | null }): Promise<{ ok: true; 项目名: string; 客户id: string; 替换: boolean; 撤记?: 下一步撤记 } | { ok: false; error: string; 变了?: true }> {
  const 新 = 计划时间转下一步(plannedAt);
  if (!新) return { ok: false, error: "下一步时间格式不对" };
  const 新日 = 时刻转北京墙钟(新)!.slice(0, 10);
  if (新日 < 时刻转北京墙钟(现在)!.slice(0, 10)) return { ok: false, error: 下一步不能早于今天 };
  const 交回 = 文字.trim();
  if (!交回) return { ok: false, error: "下一步做什么不能空" };
  // 组织表在事务外读（事务里再用全局连接读会等到超时），同 改项目下一步时间
  const org = await 权限组织();
  const 方式 = 这张方式();
  type 行 = { id: string; name: string; customerId: string; nextStepAt: Date | null; nextStepText: string | null };
  let 结果: { p: 行; 变了: boolean; 字: string; 沟通?: string };
  try {
    结果 = await 查完再写(async (tx) => {
      const q = await 看全部(() => tx.project.findUnique({ where: { id: 项目id }, select: { id: true, name: true, customerId: true, ownerId: true, pooledAt: true, result: true, nextStepAt: true, nextStepText: true } }));
      if (!q) throw new 写不了("这个项目已经不在了，刷新看看");
      if (q.pooledAt) throw new 写不了("这个项目在公海里，先领取再改");
      if (q.result) throw new 写不了(`这个项目已经结束（${q.result}），不能改下一步`);
      if (!能改项目下一步时间(me, q, org)) throw new 写不了(只看换话(org, me.id, "只有项目负责人能改项目的下一步"));
      await 核同刻(tx);
      // AI 读到的、卡上显示的下一步是打码样子：没动的换回原文，动过还带码的拒，绝不落库
      const 换 = await 公海码换回(交回, q.nextStepText, async () => !!(await 看全部(() => tx.customerPool.findUnique({ where: { customerId: q.customerId }, select: { customerId: true } }))));
      if (换 === null) throw new 写不了(打码不能存话);
      const 字 = 换.slice(0, 下一步文字上限);
      const 记号 = () => 记卡记号(tx, me.id, { 记录: q.id, 客户: q.customerId, 项目: q.id, 种类: "计划", ...(方式 ? { 方式, 刻: 新.toISOString() } : {}) }); // AI 计划卡、改期卡只落一次
      if ((q.nextStepAt?.getTime() ?? null) === 新.getTime() && (q.nextStepText ?? "") === 字) { await 记号(); return { p: q, 变了: false, 字 }; }
      if (核 && ((q.nextStepAt?.getTime() ?? null) !== (核.nextStepAt?.getTime() ?? null) || (q.nextStepText ?? "") !== (核.nextStepText ?? ""))) throw new 又变了();
      let 挪了: string | undefined;
      if (q.nextStepAt) {
        const 沟通 = await 看全部(() => tx.entFollowUpMeta.findFirst({ where: { projectId: q.id, nextAt: q.nextStepAt, followUp: { deletedAt: null } }, orderBy: { followUp: { createdAt: "desc" } }, select: { followUpId: true } }));
        if (沟通) await tx.entFollowUpMeta.update({ where: { followUpId: 沟通.followUpId }, data: { nextAt: 新 } });
        挪了 = 沟通?.followUpId;
      }
      await tx.project.update({ where: { id: q.id }, data: { nextStepAt: 新, nextStepText: 字 } });
      await 记号();
      return { p: q, 变了: true, 字, 沟通: 挪了 };
    });
  } catch (e) {
    if (e instanceof 写不了) return { ok: false, error: e.message };
    if (e instanceof 又变了) return { ok: false, error: "项目的下一步刚被改过", 变了: true };
    throw e;
  }
  const { p, 变了, 字, 沟通 } = 结果;
  const 替换 = !!(p.nextStepAt || p.nextStepText?.trim());
  if (!变了) return { ok: true, 项目名: p.name, 客户id: p.customerId, 替换: false };
  const 原 = p.nextStepAt ? (时刻转北京墙钟(p.nextStepAt) ?? 空值符) : 空值符;
  const 日志 = await recordAudit({
    user: me, action: "update", entity: "Project", entityId: p.id,
    summary: `编辑项目「${p.name}」：下一步 ${p.nextStepText ?? 空值符} → ${字}；下一步时间 ${原} → ${时刻转北京墙钟(新)}（AI 跟进计划卡确认）`,
    detail: { 下一步: { 原: p.nextStepText, 新: 字 }, 下一步时间: { 原: p.nextStepAt?.toISOString() ?? null, 新: 新.toISOString() }, 来源: AI计划卡来源, ...(方式 ? { 方式 } : {}) },
  });
  const 撤记: 下一步撤记 = { 项目: p.id, 事指纹: 指纹(字), 改前: p.nextStepAt?.toISOString() ?? null, 改前事: p.nextStepText, 改后: 新.toISOString(), ...(沟通 ? { 沟通 } : {}), ...(日志 ? { 日志 } : {}) };
  return { ok: true, 项目名: p.name, 客户id: p.customerId, 替换, 撤记 };
}

/**
 * AI 跟进计划卡确认后的落库（dashboard/apply.ts add_plan 分支调）：项目模式按落点写项目下一步，否则 / 无进行中项目照旧写客户跟进计划（写客户计划的动作由调用方传入）。
 * 同一批（网页合并确认 / 飞书一次记待办）里同一客户多张卡：成组的卡（同批多张 / 同批已占客户）只看项目现在这条没过期的下一步：它更近（同一天且这批写过也算）就退回写客户跟进计划，不覆盖；
 * 新这张更近就写项目下一步、原来那件另记客户跟进计划；过期或清掉了照常写。单张卡（人让 AI 改期）照旧替换（T-1364）。
 * 改期只认卡上的 改下一步 标记（不靠文字猜，T-1373）：标记里的项目、原事项、原时刻和库里现在的一致，才直接换成新日子、旧的不另记；
 * 带了标记但对不上（别人改过了 / 办完了）：先不写，回现在的样子和新标记（改下一步），人再确认一次才按新的写；办完了的新标记 事、时 都是空。
 * 现有那件有事没日子：客户计划必须有日子、搬不过去，所以它留在项目下一步，新的记客户计划；是它的改期就给它填上日子。核过之后写之前又被人改了：不写，同对不上一样退回。
 * 没标的（含人取消了标记）一张也一样：两件都留，近的当下一步、远的进客户计划，回执两件都写；过期的旧下一步照常替换。
 * 回的形状同 apply.ts 里的 done：ok 时 项目 = 写到的项目 id、提示 = 卡上落印补一句、退回 = 这张是被退回写客户计划的、点名 = 退回时认不准是不是改期的那句（飞书合并回执用）
 */
export async function 落计划卡(...参: Parameters<typeof 落>): ReturnType<typeof 落> {
  const [me, p, , , , 已占们, 同批多张] = 参;
  // 改期卡只记方式不拦；同一句话里给这位出的几件事（同批多张）是不同的事，照旧都留
  return 拦同刻(me, { 客户: p.customerId, 方式: p.method ?? "", 刻: 计划时间转下一步(p.plannedAt), 挂: p.挂 || p.projectId, 标题: 要核标题(p), 不拦: !!改期标(p) || !!同批多张 || !!已占们?.includes(p.customerId) }, () => 落(...参));
}
/** 另记的、卡上换到了别的项目的：一律当没标（两件都留） */
const 改期标 = (p: { projectId?: string; 改下一步?: 改下一步标记 }) => (p.改下一步 && !p.改下一步.另记 && !(p.projectId && p.projectId !== p.改下一步.项目) ? p.改下一步 : undefined);

async function 落(
  me: 我, p: { customerId: string; subject: string; plannedAt: string; method?: string; 默认钟点?: string; projectId?: string; /** 客户计划会挂的项目 */ 挂?: string; 改下一步?: 改下一步标记 }, 项目模式: boolean, 写客户计划: (另一件?: { subject: string; plannedAt: string; 项目?: string; 方式?: string }) => Promise<{ ok: boolean; id?: string }>, 现在: Date, 同批已占客户: readonly string[] = [], 同批多张 = false,
): Promise<{ ok: true; 撤记?: 下一步撤记; 项目?: string; 提示?: string; 退回?: true; 点名?: string } | { ok: false; error: string; 改下一步?: 改下一步标记 }> {
  const 标 = 改期标(p);
  const 办完了 = (项目: string) => ({ ok: false as const, error: "原来那件已办完，这张还没记；再确认一次就按新的记", 改下一步: { 项目, 事: "", 时: "" } });
  const 落点 = 项目模式 ? await 定计划落点(me, p.customerId, p.projectId) : ({ ok: true, 去: "客户" } as const);
  if (!落点.ok) return { ok: false, error: 落点.error };
  // 出卡后项目结束 / 进了公海：原来那件没处改了，也先不写
  if (落点.去 === "客户" && 项目模式 && 标?.时) return { ok: false, error: "原来那件所在的项目已不在进行中，这张还没记；再确认一次就记成客户跟进计划", 改下一步: { 项目: 标.项目, 事: "", 时: "" } };
  if (落点.去 === "客户") return (await 写客户计划()).ok ? { ok: true } : { ok: false, error: "计划没能保存" };
  记同刻落点(落点.项目);
  const 已占 = 同批已占客户.includes(p.customerId);
  let 顶下: { subject: string; plannedAt: string; 项目: string; 方式?: string } | undefined;
  let 原件 = ""; // 「现有那件」MM-DD，给回执点名
  let 更远 = false;
  let 改期话 = "";
  let 同一刻 = false;
  let 时间 = p.plannedAt;
  const 读现 = () => 看全部(() => prisma.project.findUnique({ where: { id: 落点.项目 }, select: { nextStepAt: true, nextStepText: true } }));
  const 现 = await 读现();
  const 新 = 计划时间转下一步(p.plannedAt);
  const 墙 = (d: Date) => 时刻转北京墙钟(d)!;
  const 日 = (d: Date) => 墙(d).slice(0, 10);
  /** 和参照那天不同年就带年份 */
  const 短 = (d: Date, 照: Date) => (日(d).slice(0, 4) === 日(照).slice(0, 4) ? 日(d).slice(5) : 日(d));
  const 原文 = 现?.nextStepText?.trim() ?? "";
  const 给看 = await 下一步给看(me, p.customerId, 落点.项目, 原文);
  // 同一件事：同一个项目、事没变（日子可能被同事改过）
  const 是同件 = (原: string, 看: string) => !!(标?.时 && 标.项目 === 落点.项目 && [原, 看, 公海文字打码(原, true)].includes(标.事));
  const 同件 = 是同件(原文, 给看);
  /** 有事没日子 */
  const 没日子 = !!原文 && !现?.nextStepAt;
  /** 先不写：回现在的样子和新标记，人看过再确认 */
  const 退回再看 = (at: Date | null, 看: string, 同: boolean) => ({ ok: false as const, error: `现在的下一步是${看 ? `「${看}」` : "原来约的 "}${at ? 短(at, 现在) : "（没定日子）"}，这张还没记；看过再确认一次就按新的记${同 ? "" : "，两件都留"}`, 改下一步: { 项目: 落点.项目, 事: 看, 时: at?.toISOString() ?? "", ...(同 ? {} : { 另记: true }) } });
  const 认标 = 同件 && (没日子 || (!!现?.nextStepAt && 标!.时 === 现.nextStepAt.toISOString()));
  // 库里已经是卡上这件、这个时刻（回包丢了，隔久了再点）：不再写，也不说还没记
  if (标 && !认标 && 新 && 现?.nextStepAt?.getTime() === 新.getTime() && [原文, 给看].includes(p.subject.trim())) return { ok: true, 项目: 落点.项目, 提示: `项目下一步已经是「${给看}」${短(新, 现在)}，没有再改` };
  if (标 && !认标) {
    if (现?.nextStepAt || 没日子) return 退回再看(现!.nextStepAt, 给看, 同件);
    // 第二次带着「已办完」的空标记：库里还是空的就照记
    if (标.时 || 标.项目 !== 落点.项目) return 办完了(落点.项目);
  }
  if (认标 && 新 && 没日子) 改期话 = `（给「${给看}」定了日子 ${短(新, 现在)}）`;
  else if (!认标 && 新 && 没日子 && ![原文, 给看].includes(p.subject.trim())) {
    if (!(await 写客户计划()).ok) return { ok: false, error: "计划没能保存" };
    const 点名 = 已占 || !同批多张 ? "" : `记这条时项目下一步是「${给看}」（没定日子），没有覆盖；如果这件就是它，请到项目里改下一步`;
    return { ok: true, 退回: true, 提示: `项目下一步还是「${给看}」（没定日子，没有覆盖），「${p.subject.trim()}」${短(新, 现在)}记进了客户跟进计划${点名 ? `；${点名}` : ""}`, ...(点名 ? { 点名 } : {}) };
  } else if (认标 && 新) {
    const 原时 = 现!.nextStepAt!;
    const 称 = 给看 ? `「${给看}」` : "原来约的 ";
    if (日(原时) === 日(新)) {
      // 卡上只有日期、还是原来那天：钟点照原来的
      const 只日期 = /^\d{4}-\d{2}-\d{2}$/.test(p.plannedAt.trim());
      if (只日期 || 原时.getTime() === 新.getTime()) { 时间 = 原时.toISOString(); 同一刻 = true; }
      else 改期话 = `（改期：${称}${短(原时, 新)} 从 ${墙(原时).slice(11)} 改到 ${墙(新).slice(11)}）`;
    } else 改期话 = `（改期：${称}${给看 ? "从 " : ""}${短(原时, 新)} 改到 ${短(新, 原时)}）`;
  } else if (!认标 && 新 && 现?.nextStepAt && 日(现.nextStepAt) >= 日(现在)) {
    原件 = `${给看 ? `「${给看}」` : "原来约的 "}${短(现.nextStepAt, 新)}`;
    const 这件 = `「${p.subject.trim()}」${短(新, 现.nextStepAt)}`;
    const 同天 = 日(现.nextStepAt) === 日(新);
    if (日(现.nextStepAt) < 日(新) || (已占 && 同天)) {
      if (!(await 写客户计划()).ok) return { ok: false, error: "计划没能保存" };
      const 点名 = 已占 || !同批多张 ? "" : `记这条时项目下一步是${原件}，没有覆盖；如果这件就是它改期，请到项目里改下一步`;
      return { ok: true, 退回: true, 提示: `项目下一步还是${原件}（没有覆盖），${这件}记进了客户跟进计划${点名 ? `；${点名}` : ""}`, ...(点名 ? { 点名 } : {}) };
    }
    更远 = !同天;
    // 纯日期写进下一步时补的 08:30，记回客户计划时还按纯日期
    const 钟 = 墙(现.nextStepAt);
    // 同一天、字也一样的就是这一件，不另记一份
    if (更远 || (原文 && 原文 !== p.subject.trim())) 顶下 = { subject: 原文 || "项目下一步", plannedAt: 钟.endsWith("08:30") ? 钟.slice(0, 10) : 现.nextStepAt.toISOString(), 项目: 落点.项目, 方式: await 下一步方式(prisma, me.id, 落点.项目, 现.nextStepAt) };
  }
  const w = await 写项目下一步(me, 落点.项目, (认标 && 标!.只换日子 && 原文) || p.subject, 时间, 现在, 现 ?? undefined);
  if (!w.ok && w.变了) {
    const 今 = await 读现();
    const 字 = 今?.nextStepText?.trim() ?? "";
    if (!字 && !今?.nextStepAt) return 办完了(落点.项目);
    const 看 = await 下一步给看(me, p.customerId, 落点.项目, 字);
    return 退回再看(今!.nextStepAt, 看, 是同件(字, 看));
  }
  if (!w.ok) return { ok: false, error: w.error };
  revalidatePath(`/projects/${落点.项目}`);
  revalidatePath(`/customers/${w.客户id}`);
  let 替 = 改期话 || (w.替换 && !同一刻 ? "（替换了原来的下一步）" : "");
  let 尾 = "（没有另建客户跟进计划）";
  let 撤记 = w.撤记;
  if (顶下 && w.替换) {
    const 另 = await 不核同刻(() => 写客户计划(顶下));
    const 建 = 另.ok && 另.id ? await prisma.followPlan.findUnique({ where: { id: 另.id }, select: 计划内容列 }) : null;
    if (撤记 && 建) 撤记 = { ...撤记, 计划: { id: 另.id!, 版: 计划版of(另.id!, 建) } };
    替 = 另.ok ? `（这件「${p.subject.trim()}」${短(新!, 现!.nextStepAt!)}当下一步；原来那件${原件}${更远 ? "日子更远" : "是同一天的另一件"}，改记成了客户跟进计划）` : `（替换了原来的下一步；原来那件${原件}没能另记）`;
    尾 = "";
  }
  return { ok: true, 项目: 落点.项目, 提示: `写到了项目「${w.项目名}」的下一步${替}${尾}`, ...(撤记 ? { 撤记 } : {}) };
}
