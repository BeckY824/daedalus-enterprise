"use server";
/** 记项目沟通、记之前的须知、项目上「复制上一条」的页面入口（从 projects/actions.ts 搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { getBusiness } from "@/lib/business";
import { 项目模式没开提示 } from "@/lib/business-tab-name";
import { 能往项目记沟通, 核售后回访 } from "@/lib/biz-core/follow-needs-project";
import { 带沟通录音, 并待存录音 } from "@/lib/enterprise/follow-rec";
import { 记到别家挡 } from "@/lib/flows/follow-other-customer";
import { 下一步版of, 带出下一步 } from "@/lib/biz-core/follow-next-step";
import { 写了下一步标记 } from "@/lib/enterprise/follow-edited";
import { 留记of } from "@/lib/project/next-step-clash";
import { 撞上话 } from "@/lib/project/next-step-clash-note";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不算沟通的类型, type 沟通附件 } from "@/lib/biz-core/tri-state-quota";
import { 不在了 } from "@/lib/not-there";
import { 看全部 } from "@/lib/team-scope";
import { type 向导跟进 } from "@/lib/project/wizard";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";
import { 超时成员线, 超时线, 补回收起点留痕, 回收认的最近跟进 } from "@/lib/biz-core/reclaim-day";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 卡点发布通知 } from "@/lib/enterprise/notice-sources";
import { 超时回收日, 超时起点, 节点超时天数, 计时起点, 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 项目按必填走 } from "@/lib/biz-core/required";
import { 字典of, 是交付 } from "@/lib/project-core/stage-dict";
import { type 回收预演底子 } from "@/lib/enterprise/recycle-text";
import { 下一步墙钟 } from "@/lib/project-core/next-step-time";
import { 发布卡点, 读卡点默认, 能发卡点, 可选原因们, 发卡点预检 } from "@/lib/biz-core/blocker";
import { 沟通卡点, 规整原因们, type 沟通卡点输入, type 卡点默认 } from "@/lib/project-core/blocker-rules";
import { AI复核中带, 短沟通提示 } from "@/lib/enterprise/tri-state-detail";
import { 超时短沟通提示 } from "@/lib/enterprise/reply-overdue";
import { 备没联系上, 读没联系上, type 没联系上入参 } from "@/lib/enterprise/no-reach-save";
import { 记表单结果 } from "@/lib/enterprise/ai-draft-keep";
import { type 没联系上须知 } from "@/lib/enterprise/no-reach-core";
import { 沟通无意义挡, 规整附件摘要 } from "@/lib/enterprise/meaningless-follow";
import { 只有原文话 } from "@/lib/enterprise/follow-attach-kind";
import { 带号记沟通 } from "@/lib/enterprise/submit-follow";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 下一步办结 } from "@/lib/enterprise/notice-settle";
import { 写了下一步标记 } from "@/lib/enterprise/follow-edited";
import { 带出下一步 } from "@/lib/biz-core/follow-next-step";

const 没开 = { ok: false as const, error: 项目模式没开提示 };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId?: string, customerId?: string) {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/**
 * 在项目上记一条沟通（项目详情「记一条」）。下一步做什么必填一句话；开了超时回收的线索 / 商机阶段还要带下一步时间。
 * 10-31 F-跟进-08：可顺带一个卡点（类型「暂无」就不生成；11-19 起选了类型阻碍原因必填，lib/project-core/blocker-rules.ts 沟通卡点）。
 * 卡点先验好再记沟通；沟通记上了、卡点没发成（比如没有发卡点的权限）不回滚沟通，回一句 卡点没发 给界面提示
 */
/**
 * 判无意义之前先看这个项目我能不能记沟通（同 项目沟通须知 / lib/project/db.ts 记项目沟通）：不在、在公海、已结束、记不了的回 false；
 * 交付结清的项目按售后回访那道核（11-25，标了售后回访才算能记）
 */
async function 项目能记沟通(me: Awaited<ReturnType<typeof requireUser>>, projectId: string, 售后回访: boolean): Promise<boolean> {
  if (typeof projectId !== "string" || !projectId) return false;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true } }));
  if (!p || p.pooledAt) return false;
  const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
  if (是交付(p.result)) return !(await 核售后回访(me, p, 售后回访, 组员?.inviteStatus));
  if (p.result) return false;
  return 能往项目记沟通(me, p, await 权限组织(), 组员?.inviteStatus);
}

/** 附件摘要（E-843）：这条沟通保存后要传的附件按 附件of 折出的类型（录音 / 通话记录 / 聊天记录文件算有效），服务端拦「无意义」时和前端同一个结论 */
export async function 记项目沟通Action(projectId: string, input: 向导跟进 & 没联系上入参, 卡点?: 沟通卡点输入, 附件摘要?: 沟通附件, /** 从哪位客户的页面记的（T-0838） */ 客户页?: string) { const 存 = await 带号记沟通(input, projectId, [卡点, 附件摘要], () => 记项目沟通本体(projectId, input, 卡点, 附件摘要, 客户页)); await 记表单结果(存, input); return 存; } async function 记项目沟通本体(projectId: string, input: 向导跟进 & 没联系上入参, 卡点?: 沟通卡点输入, 附件摘要?: 沟通附件, 客户页?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "在项目上记沟通是企业版的功能，请去客户页记" };
    const 别家 = await 记到别家挡(projectId, 客户页); if (别家) return { ok: false as const, error: 别家 };
    /*
      无意义沟通不能保存（F-052，开关默认开）：判为无意义整条不存、卡点也不发（lib/enterprise/meaningless-follow.ts）。
      放在项目不在 / 在公海 / 已结束 / 我记不了之后（那几句更准，先让 记项目沟通 / 卡点预检 说）、卡点之前；记项目沟通 里核完权限再挡一次（以它为准，这里只是提前在卡点之前说）
    */
    const 附 = await 并待存录音(规整附件摘要(附件摘要), me, projectId, input?.录音id); if (!附 && 附件摘要?.纪要原文 && !input?.content?.trim?.()) return { ok: false as const, error: 只有原文话 };
    const 顺延 = input && !不算沟通的类型.includes(input.type) ? await 备没联系上({ ...input, userId: me.id, projectId, 附件: 附 }) : null; if (顺延?.ok === false) return 顺延;
    const 无意义 = input && typeof input === "object" && typeof input.content === "string"
      ? await 沟通无意义挡(input.content.trim(), input.type, { 标题: input.额外?.title ?? null, 附件: 附, 没联系上: 顺延?.算 }) : null; if (无意义 && await 项目能记沟通(me, projectId, input.售后回访 === true)) return { ok: false as const, error: 无意义, 无意义: true as const };
    const 要发 = 卡点 == null ? null : 沟通卡点(卡点, await 读卡点默认());
    if (要发 && "error" in 要发) return { ok: false as const, error: `卡点：${要发.error}` };
    // 11-19 先查后写：卡点会被拒（没权限、项目在公海、原因停用了）就整条拦下，沟通也不写，免得「沟通记上了、卡点没发」
    if (要发) {
      const 原因们 = 规整原因们(要发.reasons);
      const 拦 = await 发卡点预检(me, projectId, Array.isArray(原因们) ? 原因们 : []);
      if (拦) return { ok: false as const, error: `卡点：${拦}` };
    }
    const r = await 带沟通录音(me, projectId, input?.录音id, () => 记项目沟通(me, projectId, input, new Date(), { 同事务: 顺延?.落, 要下一步文字: true, 无意义, 带附件: 附 !== undefined && !不算沟通的类型.includes(input?.type) }));
    let 撞上: string | undefined, 新版: string | undefined;
    let 卡点结果: { 卡点?: string; 卡点没发?: string } = {};
    if (r.ok && 要发 && r.followUpId) {
      const b = await 发布卡点(me, r.followUpId, 要发);
      if (b.ok && b.code) {
        卡点结果 = { 卡点: b.code };
        await recordAudit({ user: me, action: "create", entity: "EntBlocker", entityId: projectId, summary: `记沟通时发布卡点 ${b.code}` });
        await 卡点发布通知(me, b.code);
      } else if (!b.ok) 卡点结果 = { 卡点没发: b.error };
    }
    if (r.ok) {
      // 售后回访的客户负责人不一定看得到这个项目（企业版项目不跟客户走）：按 id 取全，三态重算要客户 id
      const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true, nextStepText: true, nextStepAt: true } });
      const p = r.售后回访 ? await 看全部(取) : await 取();
      await recordAudit({
        user: me, action: "create", entity: "FollowUp", entityId: r.followUpId,
        summary: r.售后回访 ? `在交付结清的项目「${p?.name ?? ""}」上记了一条售后回访` : `在项目「${p?.name ?? ""}」上记了一条沟通（${input.阶段 ?? ""}阶段）${顺延?.尾 ?? ""}`,
        // 这条写了项目上的下一步：打标记（30 分钟内改这条时下一步才跟着改，follow-edited.ts 写过下一步）
        ...(r.写了下一步 ? { detail: { ...写了下一步标记, ...带出下一步(projectId, r.带出, r.followUpId, 留记of(r.顶下)) } } : {}),
      });
      if (r.顶下?.计划) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: r.顶下.计划.id, summary: `在项目「${p?.name ?? ""}」上记沟通时，原来的下一步另记成跟进计划` });
      撞上 = p ? await 撞上话(me, p.customerId, projectId, r.顶下).catch(() => "项目下一步刚被同事改过，原来那件请到跟进计划里看") : undefined;
      if (p && typeof input.下一步版 === "string") 新版 = 下一步版of(projectId, p); // 页面没刷新就再记一条时用（next-step-ver.ts）
      // 下次回访（E-283）：和回访同一个事务排上的计划，另记一条（同客户页 saveFollowUp 顺手排计划）
      if (r.下次计划id) await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: r.下次计划id, summary: `在交付结清的项目「${p?.name ?? ""}」上排了下次回访（${r.下次回访 ?? ""} ${r.下次计划主题 ?? ""}）` });
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      // 客户三态：记了一条沟通（可能还推了节点），马上重算这位的钟（关着不查库，出错不影响保存）
      await 存沟通后重算三态(p?.customerId); if (r.写了下一步) await 下一步办结([projectId]);
      刷新项目(projectId, p?.customerId);
    }
    // 这条不算有效沟通，回原因给前端一句轻提示（不拦）：线索正在超时未跟进计时的，不看三态开关、说计时不会停（E-259）；
    // 不然按客户三态（C12，三态关着不查库）。两句只出一句，超时那句为准
    const 超时短沟通 = r.ok ? await 超时短沟通提示(r.followUpId, new Date(), 规整附件摘要(附件摘要)) : null;
    const 短沟通 = r.ok && !超时短沟通 ? await 短沟通提示(r.followUpId, 规整附件摘要(附件摘要)).catch(() => null) : null;
    return r.ok ? { ok: true as const, followUpId: r.followUpId, ...顺延?.回(), ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.推前 ? { 推前: r.推前 } : {}), ...(撞上 ? { 撞上话: 撞上 } : {}), ...(新版 ? { 下一步版: 新版 } : {}), ...卡点结果, ...(超时短沟通 ? { 超时短沟通 } : {}), ...(短沟通 ? { 短沟通 } : {}), ...(r.ok ? await AI复核中带(r.followUpId) : {}),
      ...(r.下次计划id ? { 下次计划id: r.下次计划id, 下次回访: r.下次回访 } : {}), ...(r.下次没排 ? { 下次没排: r.下次没排 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

export type 项目沟通须知结果 =
  /** 卡点默认：能发卡点才给（F-跟进-08，表单摆卡点那一块）；null = 不摆 */
  | { ok: true; 能记: true; phase: string; 要下一步: boolean; 回收预演: 回收预演底子 | null; contactId: string | null; 卡点默认: 卡点默认 | null; 卡点原因们: string[];
    /** 记的人是组员（不是能改项目的人，11-19 客户答复）：下一步是负责人的格，表单不摆下一步、服务端也不写 */
    组员记: boolean; /** 摆「没联系上」（T-1372），不给 = 不摆 */ 没联系上?: 没联系上须知; /** 项目上现在约的下一步（北京墙钟）；组员记、售后回访不给 */ 原约?: string | null; /** 现在的下一步（T-1472，只有指纹），记的时候原样带回；组员记、售后回访不给 */ 下一步版?: string;
    /**
     * 交付结清的项目（11-25 售后回访）：这条只能记售后回访——表单锁着「售后回访」标、保存带 售后回访: true，
     * 不摆下一步和卡点（要下一步 false、回收预演 null、卡点默认 null），下一步换成「下次回访（选填）」走客户跟进计划
     */
    售后回访?: true }
  | { ok: true; 能记: false }
  | { ok: false; error: string };

/**
 * 客户页记沟通时选了关联项目（10-30 P0-3）：只读，告诉表单这条能不能走「记项目沟通Action」那条路、
 * 要不要填下一步时间、回收日怎么预演。谁能记和 lib/project/db.ts 记项目沟通 同一个判断；
 * 回收预演和项目详情 page.tsx 同一套（配了必填的进程记完可能自动推走，算不准就给 null）
 */
export async function 项目沟通须知(projectId: string): Promise<项目沟通须知结果> {
  try {
    const me = await requireUser();
    if (!(await 开着()) || !有规矩("项目") || typeof projectId !== "string" || !projectId) return { ok: true, 能记: false };
    const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, pooledAt: true, awaitAssignAt: true, phase: true, node: true, result: true, nextStepAt: true, nextStepText: true, createdAt: true, customerId: true, contactId: true, bizLine: true, source: true } });
    // 客户负责人不一定看得到别人负责的项目（企业版项目不跟客户走）：限定层没给的只认交付结清的（售后回访，下面再核人），同 记项目沟通
    const p = (await 取()) ?? await 看全部(取).then((x) => (x && 是交付(x.result) ? x : null));
    if (!p || p.pooledAt) return { ok: true, 能记: false };
    // 交付结清的项目（11-25 售后回访）：客户不在公海、我是项目负责人 / 组员 / 客户负责人才能记，只能记售后回访
    if (是交付(p.result)) {
      const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
      if (await 核售后回访(me, p, true, 组员?.inviteStatus)) return { ok: true, 能记: false };
      return { ok: true, 能记: true, phase: p.phase, 要下一步: false, 回收预演: null, contactId: p.contactId ?? null, 卡点默认: null, 卡点原因们: [], 组员记: !能管项目(me, p, await 权限组织()), 售后回访: true };
    }
    // 已结束 / 在公海的不走项目那条（11-17 沟通必须挂在推项目：落到 saveFollowUp 也会拦下、说清楚）
    if (p.result) return { ok: true, 能记: false };
    // 11-17：负责人或已进组的组员能记（和 lib/project/db.ts 记项目沟通 同一个判断）
    const 组员 = await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
    const org = await 权限组织();
    if (!能往项目记沟通(me, p, org, 组员?.inviteStatus)) return { ok: true, 能记: false };
    const 组员记 = !能管项目(me, p, org);
    const 规则 = await 生效组织规则();
    // 仅记录用的不回收时不强制（X-147 待定 6）
    const 要下一步 = !组员记 && 记沟通要下一步时间(规则, p);
    let 回收预演: 回收预演底子 | null = null;
    // 验证中的线索不参与超时回收（X-78）：不预演回收日
    const 验证中 = !!(await prisma.entLeadVerify.findUnique({ where: { projectId: p.id }, select: { pending: true } }))?.pending;
    if (要下一步 && !项目按必填走(规则, p) && !验证中) {
      const 字典 = 字典of(true, 规则.阶段.出口叫法);
      const c = await 看全部(() => prisma.customer.findUnique({ where: { id: p.customerId }, select: { lastFollowAt: true } }));
      // 最近一条留痕：超时自动转那行不算（客户 11-19 第 14 题 B，同 lib/project/db.ts 项目回收日）
      const [留] = await 补回收起点留痕([p]);
      // 客户最近跟进不算售后回访（E-318，同 lib/project/db.ts 项目回收日）
      const 起点 = 超时起点(p.createdAt, 留.logs[0]?.at, await 回收认的最近跟进(p.customerId, c?.lastFollowAt));
      const 线 = 超时线(p, await 超时成员线(规则));  // 按项目业务线分内外贸天数（C7）
      const 天数 = 超时回收日(规则, p, 起点, 字典, 线) ? 节点超时天数(规则, p.node, 字典, 线) : null;
      if (天数) 回收预演 = { 起点日: 计时起点(规则, 起点).format("YYYY-MM-DD"), 天数 };  // 起算日之前不算（10-31）
    }
    const 能发 = await 能发卡点(me, p.id);
    const 卡点默认 = 能发 ? await 读卡点默认() : null;
    const 卡点原因们 = 能发 ? await 可选原因们() : [];
    return { ok: true, 能记: true, phase: p.phase, 要下一步, 回收预演, contactId: p.contactId ?? null, 卡点默认, 卡点原因们, 组员记, 原约: 组员记 ? null : 下一步墙钟(p.nextStepAt), ...(组员记 ? {} : { 下一步版: 下一步版of(p.id, p) }), 没联系上: (await 读没联系上(me.id, p.id)) ?? undefined };
  } catch (e) { return 不在了(e); }
}

/**
 * 首页待办回收预警 / AI 项目沟通卡只有项目 id（E-843 状态条说「复制」）：项目我看得到才给（查项目走限定层，看不到 = 说不在了），
 * 再按项目的客户走同一份读法（读客户复制上一条），口径和 读客户上一条 / 保存时 记重复标记 完全一致
 */
export async function 读项目客户上一条(projectId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (typeof projectId !== "string" || !projectId) return { ok: false, error: "要记哪个项目？" };
    const 取 = () => prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true, result: true } });
    // 客户负责人看不到自己客户名下别人负责的交付结清项目（限定层）：没给的再按 id 取全、只认交付结清的，同 记项目沟通（售后回访）
    const p = (await 取()) ?? (有规矩("项目") ? await 看全部(取).then((x) => (x && 是交付(x.result) ? x : null)) : null);
    if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
    return await 读客户复制上一条(me, p.customerId, 内容, projectId);
  } catch (e) { return 不在了(e); }
}
