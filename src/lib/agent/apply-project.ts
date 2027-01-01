/**
 * 首页 AI 项目类建议卡的落库（全页面 AI 写入）：只由 dashboard/apply.ts 的 applyProposal 调，人点了确认才走到这里。
 *
 * 一条铁律和 apply.ts 一样：这里不自己写库，每一种卡都转给页面上同一个 server action
 * （改项目节点 / 终止项目进程 / 记项目沟通Action / 完成卡点并收尾 / 记回款 / 删回款 / 线索验证几步 / saveContact / deleteCustomers），
 * 权限、字段权限、团队范围、操作记录都在那里面，用的是确认人自己的身份。没权限 = 原样把那里的话回给卡片，什么都不写。
 *
 * 落库前把卡按库里此刻的样子再核一遍：项目进程、验证走到哪步变了就不写（卡是几分钟前按旧样子出的）。
 */
import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { prisma, defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 留痕带号 } from "@/lib/biz-core/ai-card-once";
import type { BusinessConfig } from "@/lib/business-config";
import { 看全部, 只读客户, 只读话 } from "@/lib/team-scope";
import { 选的人删了 } from "@/lib/biz-core/follow-contact-gate";
import { 客户卡转走话, 项目卡转走话, 撤销转走话, 签出卡负责 } from "@/lib/biz-core/own-project-follow";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of, 本套位置, 同名们 } from "@/lib/project-core/nodes";
import { 改节点, type 推前 } from "@/lib/project/db"; import { 进程被改过话 } from "@/lib/project/apply-ended-words";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 在潜客培育, 读线索验证 } from "@/lib/project/lead-verify";
import { buildProjectProposal, 项目卡缺, 描述项目卡, 认目标, 同一落点, 并进描述, type 项目卡 } from "./project-proposals";
import { 自动推进话of } from "@/lib/project-core/auto-advance-text";
import { 短沟通话of, 未计入of } from "@/lib/biz-core/tri-state-quota";
import { 默认进程类型 } from "@/lib/project-core/process-note-words";
import { 记成进程提示, 缺联系人of, 进程正文, 卡上附带 } from "@/lib/biz-core/follow-contact-gate-words";
import { 无效要附件话, 需附件的无效原因 } from "@/lib/biz-core/invalid-attach-texts";
import { 读落笔底子, 画像落笔, 读现值, 同值 } from "@/lib/project/profile-suggest";
import { 项目画像项, 字典定义 } from "@/lib/biz-core/dict-kinds";
import { 带事务内留痕 } from "@/lib/project/profile";
import { 沟通落笔钩子, 自动记号, 确认记号 } from "@/lib/project/follow-autofill-mark";
import { 取撤销现况, 取改过说明 } from "@/lib/project/profile-receipts";
import { 推进状态话, 推进下一步, 项目管不了话, 合一句 } from "@/lib/project-core/profile-undo-hint";
import { 合同锁列, 合同锁着 } from "@/lib/project/node-back";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 完成卡点并收尾 } from "@/lib/enterprise/blocker-finish";
import { 端口, type 同款回款 } from "@/packs/agent-ports";
import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import { 删除走法 } from "@/lib/biz-core/permissions-delete";
import { 权限组织 as 删除组织 } from "@/lib/biz-core/org";
import { 页面动作 } from "@/lib/biz-core/page-acts";

// 页面动作经开机登记口取（T-1798）
const 记项目进程Action = 页面动作("记项目进程Action");
const 改项目画像Action = 页面动作("改项目画像Action");
const 改项目节点 = 页面动作("改项目节点");
const 终止项目进程 = 页面动作("终止项目进程");
const 线索初判Action = 页面动作("线索初判Action");
const 市场复核Action = 页面动作("市场复核Action");
const 销售终验Action = 页面动作("销售终验Action");
const 总管理终判Action = 页面动作("总管理终判Action");
const 销售认领Action = 页面动作("销售认领Action");
const 记项目沟通Action = 页面动作("记项目沟通Action");
const saveContact = 页面动作("saveContact");
const deleteCustomers = 页面动作("deleteCustomers");
const 申请删除 = 页面动作("申请删除");

type 我 = { id: string; name: string; role: string };
/** 项目类卡确认后能撤的两种凭据：新记的回款（删回去）、补画像（把各项改回旧值，旧值在 ai_apply 留痕里，凭据只带号） */
export type 项目卡撤销 =
  | { kind: "payment_add"; customerId: string; projectId: string; id: string }
  | { kind: "project_profile"; customerId: string; projectId: string; 号: string };
/** 补画像回执里列出的每一项（逐项退回用）：旧文 = 退回去会变成的样子 */
export type 画像回执项 = { 键: string; 名: string; 旧文: string; 新文: string };
/** 和 apply.ts ApplyResult 一个形状（那边 "use server" 文件不能导出类型以外的东西，这里自己写一份） */
export type 项目卡落库 =
  /** 推进：这张卡写进去时顺带按必填把项目推了一格，推到哪（卡上落印下面那一行，不悄悄推，11-20） */
  /** 提示：这条沟通不算有效沟通的那句（E-259，已去掉「已保存。」）、项目沟通卡的卡点没发出去那句，卡上落印下面一行 */
  | { ok: true; message: string; 撤销?: 项目卡撤销; 画像项?: 画像回执项[]; 项目?: string; 推进?: string; 提示?: string; 未计入?: string; AI复核中?: true; /** 项目沟通卡新记了一条沟通（T-1355）：卡上确认后凭它请补画像建议；售后回访、记成项目进程的不带 */ 画像待补?: { 项目: string; 跟进: string }; /** 直接填的画像撤回号（带推进的没有撤销凭据，回执关掉时仍要认它） */ 号?: string; /** 等模型时节点变了，这次没顺带推进 */ 节点变了?: true; /** 服务端回话里的真实结果（已送市场复核 / 已判无效，这条线索结束）：卡上「已写入」那行取它，不取预告 */ 结果话?: string }
  | { ok: false; error: string; /** 回款重复记（payment-dup.ts）：卡上弹确认，带着这几笔再确认一次 */ 同款?: 同款回款 };

const 话 = (r: unknown, 兜底 = "没写成"): string =>
  r && typeof r === "object" && "error" in r && typeof (r as { error: unknown }).error === "string" ? (r as { error: string }).error : 兜底;

/** 来源：进留痕（区分粘贴直写第二步、记沟通后直接填的，两种都只补空）；不推进：这次补画像不顺带按必填推进（home-paste-autoadvance 显式关） */
export type 做卡选项 = { 来源?: "粘贴直写" | "沟通自动填"; 不推进?: boolean; 照记回款?: string[]; /** 调模型前项目在哪（直接填的两条路带）：写入事务里读到的不一样，只填字段不推进 */ 原节点?: { phase: string; node: string | null } };

export async function 做项目卡(input: 项目卡, me: 我, b: BusinessConfig, 选项?: 做卡选项): Promise<项目卡落库> {
  // 卡上的值人能改、前端交回来的不可信：同一套校验从头收一遍
  const base = { id: String(input?.id ?? ""), customerId: String(input?.customerId ?? ""), customerName: String(input?.customerName ?? ""), reason: typeof input?.reason === "string" ? input.reason.trim().slice(0, 120) : "" };
  if (!base.reason) return { ok: false, error: "reason 必填" };
  const r = buildProjectProposal(base, input.kind, input as unknown as Record<string, unknown>, b);
  if (!r.ok) return r;
  const p = r.proposal;
  const miss = 项目卡缺(p);
  if (miss.length) return { ok: false, error: `还差${miss.join("、")}，填好再确认` };

  const done = await 分派(p, me, 选项);
  if (!done.ok) return { ok: false, error: (await 项目卡转走话(me, input as object)) ?? (await 客户卡转走话(me, input as object)) ?? done.error, ...(done.同款 ? { 同款: done.同款 } : {}) };
  // 线索判无效走的是送复核 / 当场结束（成了话），回执和操作记录都写它，不写「定结局」
  const summary = `${选项?.来源 === "沟通自动填" ? "AI 按沟通自动填入" : "确认 AI 建议"}：${描述项目卡(p, done.成了话, true)}`;
  // 留痕单独兜：写已经成了，留痕失败不把回执变成「没写成」；没有留痕 = 撤回找不到凭据，照实标为不可撤（撤销凭据不给）
  let 留痕成 = true;
  try {
    await recordAudit({ user: me, action: "ai_apply", entity: "Ai", entityId: p.kind, summary, detail: { 对象: p.targetName, 理由: p.reason, 卡: p.id, ...(选项?.来源 ? {} : 留痕带号(done.撤销)), ...(选项?.来源 ? { 来源: 选项.来源 } : {}), ...(done.留痕 ?? {}), targetId: p.targetId, customerId: p.customerId } });
  } catch (e) {
    留痕成 = false;
    console.warn("[做项目卡] 留痕失败（写入已成，回执标为不可撤）：", e instanceof Error ? e.message : e);
  }
  const 撤销 = 留痕成 ? done.撤销 : undefined;
  // 画像项：分派始终算出；原来只有可撤时才给卡片（卡上「退回」按钮凭它出），粘贴直写第二步要照实拼回执，带了来源就给
  const 给画像项 = done.画像项 && (撤销 || 选项?.来源);
  return { ok: true, message: (done.成了话 ? summary.replace("确认 AI 建议：", "") : summary.replace("确认 AI 建议：", "已")) + (done.补话 ?? ""), ...(撤销 ? { 撤销 } : {}), ...(给画像项 ? { 画像项: done.画像项 } : {}), ...(done.项目 ? { 项目: done.项目 } : {}), ...(done.推进 ? { 推进: done.推进 } : {}), ...(done.提示 ? { 提示: done.提示 } : {}), ...(done.未计入 ? { 未计入: done.未计入 } : {}), ...(done.AI复核中 ? { AI复核中: true as const } : {}), ...(选项?.来源 && done.号 ? { 号: done.号 } : {}), ...(done.画像待补 ? { 画像待补: done.画像待补 } : {}), ...(done.节点变了 ? { 节点变了: true as const } : {}), ...(done.成了话 || p.kind === "project_node" ? { 结果话: summary.replace("确认 AI 建议：", "") } : {}) };
}

type 分派结果 = { ok: true; 补话?: string; 撤销?: 项目卡撤销; 成了话?: string; /** 并进 ai_apply 留痕的 detail（补画像：旧值在这里，撤回凭它认） */ 留痕?: Record<string, unknown>; 画像项?: 画像回执项[]; 项目?: string; 推进?: string; 提示?: string; 未计入?: string; AI复核中?: true; 号?: string; 节点变了?: true; 画像待补?: { 项目: string; 跟进: string } } | { ok: false; error: string; 同款?: 同款回款 };

async function 分派(p: 项目卡, me: 我, 选项?: 做卡选项): Promise<分派结果> {
  switch (p.kind) {
    case "project_node": {
      // 用库里此刻的位置把「去哪一步」重算一遍：和卡上的落点不一样 = 卡出来之后项目被人推过，不写
      const 项 = await prisma.project.findUnique({ where: { id: p.targetId }, select: { id: true, phase: true, node: true, result: true } });
      if (!项) return { ok: false, error: "这个项目已经不在了，或者你看不到它" };
      const 字典 = 字典of(true, (await 生效组织规则()).阶段.出口叫法);
      // 卡被拒后去补齐必填，项目常自己推到了这一步：要的已经成了，收卡，不叫人重新出卡（再说一遍「下一步」会多推一格，T-1587）
      if (!项.result && !p.到?.result && 同一落点(本套位置(项, 字典), p.到)) {
        const 核 = await 改项目节点(p.targetId, p.到!, { categoryId: null, 备注: null }, { 期望在: p.到 }, "首页AI"); // 照样过权限那几道；位置没变就不写
        if (!核.ok) return { ok: false, error: 话(核) };
        const 说 = "项目刚才已经到这一步了，没有重复推";
        return { ok: true, 项目: p.targetId, 成了话: `项目「${p.targetName}」已在 ${p.到!.phase}·${p.到!.node}，没有重复推`, 提示: 说 };
      }
      const 认 = 认目标(p.目标, 本套位置(项, 字典), 字典);
      if (!认.ok) return 认;
      if (!同一落点(认.到, p.到)) return { ok: false, error: "项目进程已经变了，刷新后重新让 AI 出卡" };
      let categoryId: string | null = null;
      if (认.到.result === "异常状态") {
        const 类 = await prisma.projectExceptionCategory.findFirst({ where: { name: p.异常类别, active: true }, select: { id: true } });
        if (!类) return { ok: false, error: `没有叫「${p.异常类别}」的启用中的异常类别` };
        categoryId = 类.id;
      }
      const 附 = { categoryId, 备注: p.原因 || null };
      const 结 = 认.终止 ? await 终止项目进程(p.targetId, 附) : await 改项目节点(p.targetId, 认.到, 附, null, "首页AI", p.签约日期 || undefined);
      // 要附件佐证（T-0878）：卡上传不了凭证，说清到哪传
      if (!结.ok) return { ok: false, error: 话(结) === 无效要附件话 ? `这个原因要附件佐证：请到项目详情点「终止进程」，无效原因选「${需附件的无效原因}」并上传客户终止凭证，或先补一条带附件的沟通` : 话(结) };
      if ("变了" in 结 && 结.变了 === false) return { ok: false, error: "项目已经在这一步了，没有改动" };
      const 推 = "自动推到" in 结 && Array.isArray(结.自动推到) && 结.自动推到.length ? `；按规则自动推到了 ${结.自动推到.join("、")}` : "";
      const 推进 = 自动推进话of(结);
      const 成了话 = "成了话" in 结 && typeof 结.成了话 === "string" && 结.成了话 ? 结.成了话 : null;
      return { ok: true, 项目: p.targetId, 补话: 推, ...(推进 ? { 推进 } : {}), ...(成了话 ? { 成了话 } : {}) };
    }
    case "project_followup": {
      const 项 = await prisma.project.findUnique({ where: { id: p.targetId }, select: { id: true, phase: true, name: true, customerId: true, result: true } });
      if (!项) return { ok: false, error: "这个项目已经不在了，或者你看不到它" };
      const 结 = (await 选的人删了(prisma, 项, p.type, p.contactId)) ?? await 记项目沟通Action(
        p.targetId,
        // 旧卡（11-19 前）带着卡点描述：接在沟通内容后面，不丢
        // 售后回访（11-25）：交付结清的项目只记这一条，不带阶段、下一步（服务端也不写项目任何一格）
        p.售后回访
          ? { type: p.type, content: 并进描述(p.content, p.卡点描述), occurredAt: new Date().toISOString(), 售后回访: true, ...(p.contactId ? { 额外: { contactId: p.contactId } } : {}) }
          : { type: p.type, content: 并进描述(p.content, p.卡点描述), occurredAt: new Date().toISOString(), 下一步时间: p.下一步时间 || null, 阶段: 项.phase, 下一步: p.下一步, 下一步版: p.下一步版, ...(p.contactId ? { 额外: { contactId: p.contactId } } : {}) },
        // 11-19：卡点带阻碍原因（必填，服务端 规整发布 兜），不再带描述
        p.要卡点 && !p.售后回访 ? { type: p.卡点类型, impact: p.影响等级 || undefined, reasons: p.阻碍原因 ?? [] } : undefined,
      );
      // 沟通须有联系人（T-0727）：客户一位联系人都没有的，这句话记成项目进程；卡上写的下一步一并写进正文
      const 缺 = 缺联系人of(结);
      if (!结.ok && 缺 && !缺.联系人们.length && 缺.项目们.length) {
        const 记 = await 记项目进程Action(p.targetId, { kind: 默认进程类型, content: 进程正文(并进描述(p.content, p.卡点描述), 卡上附带(p)) });
        if (!记.ok) return { ok: false, error: 记.error };
        const 话们 = p.要卡点 ? `${记成进程提示}；卡点没有发布，请到项目页发` : 记成进程提示;
        return { ok: true, 项目: p.targetId, 成了话: `记了一条项目进程（${p.targetName}）`, 补话: `；${话们}`, 提示: 话们 };
      }
      if (!结.ok) return { ok: false, error: 话(结) };
      const 卡 = "卡点" in 结 && 结.卡点 ? `；卡点 ${结.卡点} 已发布` : "";
      // 沟通已经记上，卡点没发出去：不回滚沟通，把原因说清（人去项目页再发）
      const 没发话 = "卡点没发" in 结 && 结.卡点没发 ? `沟通已记上，但卡点没发出去：${结.卡点没发}` : "";
      const 没发 = 没发话 ? `；${没发话}` : "";
      // 记沟通顺带按必填推了一格（画像早就齐了、这次记沟通才推的）：卡上说推到哪，不悄悄推（11-20）；这张卡没有撤销，要退回去到项目页改进程
      const 推进 = 自动推进话of(结);
      // 这条不算有效沟通（超时未跟进计时中的线索 E-259 / 客户三态 C12）：卡上一起说（「已保存」那半句卡上已经有了）
      const 短话 = 短沟通话of(结)?.replace(/^已保存。/u, "");
      // 卡点没发出去那句卡上也说（原来只进 message，卡上看不见）：和短沟通那句同一行提示（落印下面 prop-done-hint）
      const 撞 = "撞上话" in 结 && 结.撞上话 ? 结.撞上话 : ""; // 出卡后同事改过下一步（T-1472）
      const 卡上提示 = [撞, 没发话, 短话].filter(Boolean).join("；");
      return { ok: true, 项目: p.targetId, 补话: 卡 + (撞 ? `；${撞}` : "") + 没发 + (推进 ? `；${推进}` : "") + (短话 ? `；${短话}` : ""), ...(推进 ? { 推进: `${推进}（这张卡不能撤销，要退回去到项目页改进程）` } : {}), ...(卡上提示 ? { 提示: 卡上提示 } : {}), ...(未计入of(结) ? { 未计入: 未计入of(结) as string } : {}), ...("AI复核中" in 结 && 结.AI复核中 ? { AI复核中: true as const } : {}), ...(!p.售后回访 && "followUpId" in 结 && 结.followUpId ? { 画像待补: { 项目: p.targetId, 跟进: 结.followUpId } } : {}) };
    }
    case "blocker_resolve": {
      const 卡点 = await prisma.entBlocker.findUnique({ where: { id: p.targetId }, select: { projectId: true } });
      // 「我已完成」：只点确认人自己那行；最后一个点的才写进 解决方案 / 解决结果，其余人的结果记成自己的处理说明
      const 结 = await 完成卡点并收尾(me, p.targetId, { note: p.result, solution: p.solution, result: p.result });
      if (!结.ok) return { ok: false, error: 话(结) };
      const 补 = "解决了" in 结 && 结.解决了 ? "；所有认领人都完成了，卡点已解决" : "；你这份已完成，还在等其他认领人";
      return { ok: true, ...(卡点?.projectId ? { 项目: 卡点.projectId } : {}), 补话: 补 };
    }
    case "payment_add": {
      const 结 = await 端口.记回款(p.targetId, { paidAt: p.paidAt, currency: p.currency, amount: p.amount, ...(选项?.照记回款 ? { 照记: 选项.照记回款 } : {}) });
      if (!结.ok) return { ok: false, error: 话(结), ...("同款" in 结 && 结.同款 ? { 同款: 结.同款 as 同款回款 } : {}) };
      const id = "id" in 结 ? 结.id : undefined;
      const 推 = "自动推到" in 结 ? 结.自动推到 : undefined;
      // 记这笔顺手把项目自动推走了：撤销只删回款、推回不去，就不给撤销
      const 撤销 = id && !推?.length ? { kind: "payment_add" as const, customerId: p.customerId, projectId: p.targetId, id } : undefined;
      const 推进 = 自动推进话of(结);
      return { ok: true, 项目: p.targetId, ...(撤销 ? { 撤销 } : {}), 补话: 推?.length ? `；按规则自动推到了 ${推.join("、")}（这笔不能从卡上撤销）` : "", ...(推进 ? { 推进: `${推进}（这笔不能从卡上撤销）` } : {}) };
    }
    case "payment_delete": {
      const 笔 = await prisma.entProjectPayment.findUnique({ where: { id: p.targetId }, select: { projectId: true } });
      const 结 = await 端口.删回款(p.targetId);
      if (!结.ok) return { ok: false, error: 话(结) };
      return { ok: true, ...(笔?.projectId ? { 项目: 笔.projectId } : {}) };
    }
    case "lead_verify": {
      // 复核的人多半看不到这位销售的项目：和 lib/project/lead-verify.ts 一样看全部读；能不能拍板交给各步的 Action 判
      const 项 = await 看全部(() => prisma.project.findUnique({
        where: { id: p.targetId },
        select: { id: true, name: true, phase: true, node: true, result: true, ownerId: true, pooledAt: true, awaitAssignAt: true, customerId: true, creatorId: true },
      }));
      const 看不到 = { ok: false as const, error: "这个项目已经不在了，或者你看不到它" };
      if (!项) return 看不到;
      const 字典 = 字典of(true, (await 生效组织规则()).阶段.出口叫法);
      const 位 = 本套位置(项, 字典);
      const 验 = await 读线索验证(me, { ...项, node: 位.node });
      // 底层规则 28：这一步不归我判、项目我也看不到的，和编号不存在同一句，下面几句（带节点名、等哪一步）不说给 TA
      if (!验?.我能 && !(await prisma.project.count({ where: { id: 项.id } }))) return 看不到;
      // 停在潜客培育、正等着复核 / 终验 / 终判 / 认领的也能判，和项目页同一规则（F-079，T-0870）；潜客培育里没在等的不从这张卡判
      const 潜客 = 在潜客培育(项);
      if (!潜客 && !(位.phase === "线索" && 位.node === 有效线索节点 && !项.result && !项.pooledAt)) return { ok: false, error: `这条线索现在不在「${有效线索节点}」，没法验证` };
      if (潜客 && !验?.待) return { ok: false, error: `这条线索在「${位.node}」，现在没有等着判的一步：要判无效请到项目详情判，或让 AI 终止这条线索` };
      const 该 = 验?.待 ?? "初判";
      if (该 !== p.步) return { ok: false, error: `这条线索现在该「${步叫法[该] ?? 该}」，不是「${步叫法[p.步] ?? p.步}」：刷新后重新让 AI 出卡` };
      const 结 =
        p.步 === "初判" ? await 线索初判Action(p.targetId, p.判 as "有效" | "无效" | "还需培育", { invalidReason: p.无效原因 || null, verifyNote: p.说明 || null, 下一步时间: p.下一步时间 || null, 计划内容: p.计划内容 || null })
        : p.步 === "市场复核" ? await 市场复核Action(p.targetId, p.判 === "有效", p.说明 || null)
        : p.步 === "销售终验" ? await 销售终验Action(p.targetId, p.判 === "接受", p.说明 || null)
        : p.步 === "总管理终判" ? await 总管理终判Action(p.targetId, p.判 === "有效", p.说明 || null)
        : await 销售认领Action(p.targetId, p.判 === "继续", p.退回原因);
      if (!结.ok) {
        // 「销售自述客户终止、无沟通佐证」要附件佐证（E-637）：AI 里不传凭证，叫人去页面传
        const 错 = 话(结);
        return { ok: false, error: 错 === 无效要附件话 ? "这个无效原因要附件佐证：请到页面（项目详情 → 线索验证 → 判无效）上传客户终止凭证，或先补一条带附件的沟通" : 错 };
      }
      // 初判判无效：回读写完的状态，回话写清是「已送复核」还是「已结束」（不沿用出卡时的预告）
      let 补话: string | undefined;
      if (p.步 === "初判" && p.判 === "无效") {
        const 后 = await 看全部(() => Promise.all([
          prisma.entLeadVerify.findUnique({ where: { projectId: p.targetId }, select: { pending: true } }),
          prisma.project.findUnique({ where: { id: p.targetId }, select: { result: true } }),
        ]));
        const 待 = 后[0]?.pending;
        补话 = 待 ? `；已送${步叫法[待] ?? 待}` : 后[1]?.result === "线索流失" ? "；已结束，这条线索结束" : undefined;
      }
      return { ok: true, 项目: p.targetId, ...(补话 ? { 补话 } : {}) };
    }
    case "contact_update": {
      const 人 = await prisma.contact.findFirst({
        where: { id: p.targetId, deletedAt: null },
        select: { id: true, name: true, position: true, phone: true, email: true, wechat: true, remark: true, customerId: true, isPrimary: true, updatedAt: true, customer: { select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: true } } },
      });
      if (!人) return { ok: false, error: "这位联系人已经不在了，或者你看不到" };
      // saveContact 自己不拦只读（客户页上只读时编辑按钮直接不摆）：这里照界面的规矩先拦
      if (人.customer && (await 只读客户(defaultClient, 人.customer))) return { ok: false, error: await 只读话(defaultClient) };
      const 改 = Object.fromEntries(p.改.map((c) => [c.field, c.value])) as Record<string, string>;
      const 企: Record<string, string> = {};
      for (const k of ["gender", "birthday", "hobby", "address"] as const) if (k in 改) 企[k] = 改[k];
      const 结 = await saveContact({
        id: 人.id,
        name: 改.name ?? 人.name,
        position: "position" in 改 ? 改.position : 人.position ?? "",
        phone: 人.phone ?? "", email: 人.email ?? "", wechat: 人.wechat ?? "",
        remark: "remark" in 改 ? 改.remark : 人.remark ?? "",
        customerId: 人.customerId, isPrimary: 人.isPrimary,
        版本: 人.updatedAt.toISOString(),
        ...(Object.keys(企).length ? { 企业: 企 } : {}),
      });
      if (!结.ok) return { ok: false, error: 话(结) };
      return { ok: true };
    }
    case "project_profile": {
      // 确认只走 改项目画像Action（字典校验、只有负责人能改、留痕、按必填推进都在那里面）；卡上勾的值照库里此刻的样子重算一遍
      const 底 = await 读落笔底子(me, p.targetId);
      if ("错" in 底) return { ok: false, error: 底.错 };
      const 落 = 画像落笔(p.条们, 底.现值, 底.选项);
      if (!Object.keys(落.patch).length) return { ok: false, error: 落.没写.length ? `没有能写的项：${落.没写.join("；")}` : "没有勾上的项" };
      // 写入后的读回在写入事务里做（经事务内留痕回调、用 tx 读）：写完到读回之间别人改了，不会被记成我们写的
      const 回读盒: { 值: ReturnType<typeof 读现值> | null } = { 值: null };
      // 直接填的「只补空」在并发下也要成立：事务内再核一遍这些项此刻仍是空，被人填过就整次不写（调用方吞错 = 没补）
      const 只补空期望 = 选项?.来源 ? Object.fromEntries(Object.keys(落.patch).map((k) => [k, [] as string[]])) : undefined;
      const 号 = globalThis.crypto.randomUUID();
      // 按沟通号查重、记记号、最多推一格（T-0814）；粘贴直写不走（它有自己的那一次）
      const 钩 = 选项?.来源 === "粘贴直写" ? undefined : await 沟通落笔钩子(me, { 记号: 选项?.来源 ? 自动记号 : 确认记号, projectId: p.targetId, followUpId: p.followUpId, 号, 键们: Object.keys(落.patch), ...(选项?.来源 ? {} : { 底: 底.现值 }) });
      // 等模型的十几秒里节点被人动过（往前、退回都算）：只填字段。在写入事务里核
      const 原 = 选项?.原节点;
      let 节点变了 = false;
      const 前 = !原 && 钩 ? 钩.前 : async (tx: Parameters<NonNullable<typeof 钩>["前"]>[0]) => {
        const 果 = (await 钩?.前(tx)) ?? {};
        // 粘贴直写没有 钩：等模型时沟通被撤了也整次不写（T-1422）
        if (!钩 && p.followUpId && !(await tx.$queryRaw<unknown[]>`SELECT 1 FROM "FollowUp" WHERE id = ${p.followUpId} AND "deletedAt" IS NULL`).length) return { 拒: "这条沟通已撤销，没有写入" };
        const 现 = await tx.project.findUnique({ where: { id: p.targetId }, select: { phase: true, node: true } });
        if (果.拒 || !原 || (现?.phase === 原.phase && 现?.node === 原.node)) return 果;
        节点变了 = true;
        return { ...果, 不推: true };
      };
      const 结 = await 带事务内留痕(async (tx) => {
        const 回行 = await tx.project.findUnique({ where: { id: p.targetId }, select: Object.fromEntries(项目画像项.map((x) => [x.键, true])) });
        回读盒.值 = 回行 ? 读现值(回行 as unknown as Record<string, unknown>) : null;
      }, () => 改项目画像Action(p.targetId, 落.patch), 只补空期望, { ...(选项?.不推进 ? { 不推进: true } : {}), ...钩, 前 });
      if (!结.ok) return { ok: false, error: 话(结) };
      // 一项都没真写（读现值到写入之间别人写成了一样的值）：不记第二条回执
      if (!回读盒.值) return { ok: false, error: "这几项刚被写过了，刷新看看" };
      const 推到 = "自动推到" in 结 && Array.isArray(结.自动推到) ? 结.自动推到 : [];
      const 推 = 推到.length ? `；按规则自动推到了 ${推到.join("、")}` : "";
      const 推进 = 自动推进话of(结);
      // 每项的旧值 / 新值记进留痕（撤回凭这条认「现在仍是我写进去的值」再改回旧值）；顺带推进里退不回节点的那几种不给撤销
      const 签 = await 签出卡负责(me.id, [p.targetId]).catch(() => ({})); // 这张卡只出给负责人；签名记进留痕，回执、操作记录、项目画像三处撤销都认它（T-0824）
      // 新值取写入后从库里读回的（字典规范化后和卡上勾的可能不是同一个字），撤回凭它核「现值仍是写进去的」
      const 回读 = 回读盒.值;
      const 写入 = Object.entries(落.patch).map(([键, v]) => ({ 键, 旧: 底.现值[键 as keyof typeof 底.现值], 新: 回读 ? (回读 as Record<string, string[]>)[键] : Array.isArray(v) ? v : v ? [v] : [] }));
      // 带自动推进又退不回的整次不能撤：下一步要写「找谁拖回节点」，这里按项目此刻的负责人算（写入人是负责人本人 / 系统管理员）
      const 属行 = 推到.length || 推进 ? await prisma.project.findUnique({ where: { id: p.targetId }, select: { id: true, ownerId: true, ...合同锁列 } }) : null;
      const 属 = { 合同锁: !!属行 && 合同锁着((await 改写合同列([属行]))[0]), 自己负责: !!属行?.ownerId && 属行.ownerId === me.id, 负责人名: 属行?.ownerId && 属行.ownerId !== me.id ? (await prisma.user.findUnique({ where: { id: 属行.ownerId }, select: { name: true } }))?.name ?? null : null };
      // 顺带推的是同一大阶段里的一步：整张撤回时节点一起退（T-1670）。签约、首款、订单阶段里的节点不给撤
      const 推前 = "推前" in 结 ? 结.推前 : undefined;
      const 推记 = "推记" in 结 ? 结.推记 : undefined;
      const 能退节点 = 推前 && 推记 && 推到.length === 1 && 属行 && 属行.phase === 推前.phase && 属行.node === 推到[0] && 属行.phase !== "订单" && !同名们(推到[0]).some((n) => n === "签订合同" || n === "首款支付")
        ? { 推前, 推记, 推到: { phase: 属行.phase, node: 属行.node } } : null;
      const 撤销 = (推到.length || 推进) && !能退节点 ? undefined : { kind: "project_profile" as const, customerId: p.customerId, projectId: p.targetId, 号 };
      const 画像项 = 写入.map((w) => ({ 键: w.键, 名: 画像项名(w.键), 旧文: w.旧.join("、") || "—", 新文: w.新.join("、") || "—" }));
      return {
        ok: true, 项目: p.targetId, ...(撤销 ? { 撤销 } : {}), 号, ...(节点变了 ? { 节点变了: true as const } : {}), 画像项, 留痕: { 画像: { 号, 项目: p.targetId, 写入, 可撤: !!撤销, ...能退节点, ...签 }, ...(选项?.来源 && p.followUpId ? { 沟通: p.followUpId } : {}) },
        补话: `（${落.写了.join("、")}${落.没写.length ? `；没写：${落.没写.join("；")}` : ""}）${推}`,
        ...(能退节点 ? { 推进: `${推进 ?? `按规则自动推到了 ${推到[0]}`}（撤回会退到「${能退节点.推前.node}」）` } : 推进 ? { 推进: `${推进}（${推进状态话}。${推进下一步({ 合同锁: 属.合同锁, 能管: true, 负责人名: 属.负责人名, 自己负责: 属.自己负责, 能领: false, 自己放的: false })}）` } : 推到.length ? { 推进: `按规则自动推到了 ${推到.join("、")}（${推进状态话}。${推进下一步({ 合同锁: 属.合同锁, 能管: true, 负责人名: 属.负责人名, 自己负责: 属.自己负责, 能领: false, 自己放的: false })}）` } : {}),
      };
    }
    case "customer_delete": {
      const c = await prisma.customer.findUnique({ where: { id: p.targetId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: true } });
      if (!c) return { ok: false, error: "这位客户已经不在了，或者你看不到" };
      if (await 只读客户(defaultClient, c)) return { ok: false, error: await 只读话(defaultClient) };
      // T-1025 开关开着：原因取卡上的 原因（出卡时核过是人这一轮的原话）；开关打开前出的老卡没有它，请人重新发起
      const 要原因 = 删除申请开着();
      if (要原因 && !p.原因) return { ok: false, error: "现在删除客户要写原因：这张卡是之前出的，请重新说一遍要删哪位客户、为什么删" };
      if (要原因 && 删除走法(me, await 删除组织(), c.salesOwnerId) === "申请") {
        const 申 = await 申请删除("customer", [c.id], p.原因 ?? "");
        return 申.ok ? { ok: true, 成了话: `已申请删除客户「${p.targetName}」`, 补话: "（还没有删，等系统管理员同意）", 留痕: { 删除只是申请: true } } : { ok: false, error: 申.error };
      }
      const 结 = await deleteCustomers([c.id], 要原因 ? p.原因 : undefined);
      if (!结.ok) return { ok: false, error: 结.error };
      return { ok: true, 补话: "（进了回收站，30 天内能恢复）" };
    }
  }
}

/**
 * 撤回刚确认的补画像卡（整卡 / 逐项，E-535）：旧值 / 新值取自确认时记在 ai_apply 留痕里的那条（凭据只带号，前端带回来的不可信）。
 * - 只限确认写入的本人：留痕里的确认人不是 me 就拒（界面上别人也看不到撤销按钮）；时限同原来，没有
 * - 逐项（项们 = 要退的键）：只退点的那几项；这一项现在不是写进去的值（又被人改过）就不退、说「写入后又改过，不能退」；已经退回去的说已退过
 * - 整卡（不传项们）：写入后又改过的项跳过并说明，其余照退；一项都退不了才整个拒
 * - 改回去走 改项目画像Action（权限、字典、留痕都在里面）；「谁撤的、什么时候、哪些项从什么退回什么」那条 ai_undo 留痕预约进改回去的同一个事务
 */
export type 撤回结果 = {
  ok: true; 项目名: string;
  /** 这次退回去的项（键 → 中文名） */
  退了: { 键: string; 名: string }[];
  /** 没退的：写入后又改过（说明 = 谁什么时候改成了什么 + 下一步） */
  没退: { 键: string; 名: string; 说明?: string }[];
  /** 这次写入的每一项现在都回到了旧值（卡可以回到「等你确认」） */
  全退: boolean;
} | { ok: false; error: string; /** 结构化原因：卡按它标这一项的去向 */ 原因?: "改过" | "已退"; /** 原因 = 改过时，各项的下一步（键 → 一句） */ 说明?: Record<string, string>; /** 整卡一项都退不了、因为又改过：是哪几项 */ 没退?: { 键: string; 名: string }[] };

export const 画像项名 = (键: string): string => { const 项 = 项目画像项.find((x) => x.键 === 键); return 项 ? 字典定义[项.种类].名 : 键; };

export async function 撤回画像卡(me: 我, u: { projectId?: unknown; 号?: unknown }, 项们?: unknown, /** 写入后有人动过的项（键）：现值碰巧一样也不是这次填的，算改过（T-1422） */ 动过?: ReadonlySet<string>): Promise<撤回结果> {
  const 号 = typeof u?.号 === "string" && /^[0-9a-f-]{36}$/.test(u.号) ? u.号 : "";
  const projectId = String(u?.projectId ?? "");
  if (!号 || !projectId) return { ok: false, error: "这张卡不支持撤销" };
  const 留 = await prisma.auditLog.findFirst({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", detail: { contains: `"号":${JSON.stringify(号)}` } },
    select: { detail: true, userId: true },
  });
  if (!留) return { ok: false, error: "找不到那次写入的记录，没法撤销" };
  if (留.userId !== me.id) return { ok: false, error: "只有确认写入的那位本人能撤销" };
  let 留项目 = "";
  let 写入: { 键: string; 旧: string[]; 新: string[] }[] = [];
  let 可撤: boolean | undefined;
  let 出卡负责: unknown;
  let 节点: { 推前?: 推前; 推记?: string; 推到?: { phase: string; node: string } } = {};
  try {
    const d = JSON.parse(留.detail ?? "null") as { 画像?: { 项目?: string; 写入?: typeof 写入; 可撤?: boolean; 出卡负责?: unknown; 推前?: 推前; 推记?: string; 推到?: { phase: string; node: string } } } | null;
    节点 = { 推前: d?.画像?.推前, 推记: d?.画像?.推记, 推到: d?.画像?.推到 };
    出卡负责 = d?.画像?.出卡负责;
    可撤 = d?.画像?.可撤;
    写入 = Array.isArray(d?.画像?.写入) ? d!.画像!.写入! : [];
    留项目 = String(d?.画像?.项目 ?? "");
  } catch { /* 读不出就当没有 */ }
  if (!写入.length) return { ok: false, error: "找不到那次写入的记录，没法撤销" };
  // 推进了又退不回去的那次不给撤销：服务端兜底，老留痕没有这个字段的照原逻辑
  if (留项目 !== projectId) return { ok: false, error: "这张卡的撤销凭据和项目对不上，没撤" };
  // 撤不掉的三种都带下一步（找谁改、从哪个入口改）：带自动推进的整次不能撤；项目转走 / 进公海管不了
  const 现况 = await 取撤销现况(me, projectId);
  if (可撤 === false) return { ok: false, error: `${推进状态话}。${推进下一步({ 合同锁: 现况?.合同锁, 能管: !!现况?.能管, 能看: 现况?.能看, 负责人名: 现况?.负责人名 ?? null, 在公海: !!现况?.在公海, 能领: !!现况?.能领, 自己放的: !!现况?.自己放的, 自己负责: !!现况?.自己负责 })}` };
  if (现况 && !现况.能管) return { ok: false, error: 合一句(项目管不了话({ 负责人名: 现况.负责人名, 在公海: 现况.在公海, 能领: 现况.能领, 自己放的: 现况.自己放的, 自己负责: 现况.自己负责, 只看话: 现况.只看话, ...(现况.待裁定 ? { 异议: { 待裁定: true } } : 现况.异议id ? { 异议: { id: 现况.异议id } } : {}) })) };
  const 行 = await prisma.project.findFirst({ where: { id: projectId }, select: { name: true, ...Object.fromEntries(项目画像项.map((x) => [x.键, true])) } });
  if (!行) return { ok: false, error: (await 撤销转走话(me, { projectId, 出卡负责 })) ?? "这个项目已经不在了，没法撤销" };
  const 现 = 读现值(行 as unknown as Record<string, unknown>);
  const 项目名 = String((行 as { name?: string }).name ?? "");
  const 全部 = 写入.map((w) => ({ w, 项: 项目画像项.find((x) => x.键 === w.键) }));
  if (全部.some(({ w, 项 }) => !项 || !Array.isArray(w.旧) || !Array.isArray(w.新))) return { ok: false, error: "那次写入的记录不完整，没法撤销" };

  const 逐项 = 项们 !== undefined && 项们 !== null;
  let 要退 = 全部;
  if (逐项) {
    const 键们 = Array.isArray(项们) ? (项们 as unknown[]).map(String) : [];
    if (!键们.length || 键们.some((k) => !全部.some(({ w }) => w.键 === k))) return { ok: false, error: "要退回的项不在这次写入里" };
    要退 = 全部.filter(({ w }) => 键们.includes(w.键));
  }
  const 在新 = ({ w, 项 }: (typeof 全部)[number]) => !动过?.has(w.键) && 同值(现[项!.键], w.新);
  const 在旧 = ({ w, 项 }: (typeof 全部)[number]) => 同值(现[项!.键], w.旧);
  // 旧值和新值相同的项（不会有，落笔时丢了）按「在新」算，不会走到下面
  const 能退 = 要退.filter(在新);
  const 改过 = 要退.filter((x) => !在新(x) && !在旧(x));
  const 改过说明 = 改过.length ? await 取改过说明(me, projectId, 号) : {};
  const 句 = (键: string) => 改过说明[键] ?? "";
  if (逐项) {
    if (改过.length) return { ok: false, error: `${画像项名(改过[0].w.键)}：这一项写入后又改过，不能退`, 原因: "改过", 说明: 改过说明 };
    if (!能退.length) return { ok: false, error: "这一项已经退回去过了", 原因: "已退" };
  } else if (!能退.length) {
    return { ok: false, error: 改过.length ? `写入后这几项都又改过，不能退：${改过.map(({ w }) => 画像项名(w.键)).join("、")}` : "已经撤过了", 原因: 改过.length ? "改过" : "已退", ...(改过.length ? { 说明: 改过说明, 没退: 改过.map(({ w }) => ({ 键: w.键, 名: 画像项名(w.键) })) } : {}) };
  }
  const patch: Record<string, string | string[] | null> = {};
  for (const { w, 项 } of 能退) patch[项!.键] = 项!.多选 ? w.旧 : w.旧[0] ?? null;
  const 退了 = 能退.map(({ w }) => ({ 键: w.键, 名: 画像项名(w.键) }));
  const 没退 = 改过.map(({ w }) => ({ 键: w.键, 名: 画像项名(w.键), ...(句(w.键) ? { 说明: 句(w.键) } : {}) }));
  // 留痕和改回去同一个事务（要么都有要么都没有）；留痕函数只管这一次调用（AsyncLocalStorage，并发的各带各的）
  // 当时顺带推了一步：整张撤回先退节点，退不了整次不动；逐项退回不动节点（T-1670）
  const { 推前, 推记, 推到 } = 节点;
  let 节点已退 = "";
  // 只退「那一次」推的：自动推那条之后又有节点变更就整次不动；撤回自己退过节点、画像没退成的，再点只补画像
  const 退记备注 = "撤回补画像时退回";
  const 推行 = !逐项 && 推记 ? await prisma.projectNodeLog.findFirst({ where: { id: 推记, projectId }, select: { at: true } }) : null;
  const 之后 = { projectId, id: { not: 推记 }, at: { gte: 推行?.at } };
  // 恰好只有一条、且就是撤回退的那条才算；之后又有人动过的交给下面的事务去拦
  const 之后们 = 推行 ? await prisma.projectNodeLog.findMany({ where: 之后, take: 2, select: { userId: true, fromNode: true, toNode: true, reason: true } }) : [];
  const 退过 = 之后们.length === 1 && 之后们[0].userId === me.id && 之后们[0].fromNode === 推到?.node && 之后们[0].toNode === 推前?.node && !!之后们[0].reason?.includes(退记备注);
  if (!逐项 && 推前 && 推记 && 推到 && !退过) {
    // 推之后别人新写了下一步就留着，没写才带回推之前那一份
    const 步 = await prisma.project.findUnique({ where: { id: projectId }, select: { nextStepText: true, nextStepAt: true } });
    const 恢复下一步 = 步?.nextStepText || 步?.nextStepAt ? { 文字: 步.nextStepText, 时间: 步.nextStepAt?.toISOString() ?? null } : { 文字: 推前.下一步文字, 时间: 推前.下一步时间 };
    const 退 = await 改节点(me, projectId, { phase: 推前.phase, node: 推前.node }, undefined, {
      期望在: 推到, 是撤销: true, 恢复下一步, 留痕备注: 退记备注,
      // 在改节点的同一个事务里核：人手退了又推回同一格，现在的节点看着一样，认节点变更记录
      同事务: async (tx) => {
        if (推行 && !(await tx.projectNodeLog.count({ where: 之后 }))) return null;
        const 现在在 = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { phase: true, node: true, result: true } });
        return { ok: false, error: 进程被改过话(现在在) };
      },
    });
    if (!退.ok) return { ok: false, error: 退.error };
    节点已退 = 推前.node;
  }
  const 半成 = (原话: string) => (节点已退 ? `节点已退回「${节点已退}」，画像没退成：${原话}` : 原话);
  const 现在 = new Date();
  let 记了 = false;
  let 退后全旧 = false;
  const 期望: Record<string, string[]> = {};
  for (const { w } of 能退) 期望[w.键] = w.新;
  const 结 = await 带事务内留痕(async (tx) => {
    // 全退按写完之后事务里重读的画像判（不用撤前快照：并发的另一项可能同时退了）
    const 后行 = await tx.project.findUnique({ where: { id: projectId }, select: Object.fromEntries(项目画像项.map((x) => [x.键, true])) });
    const 后 = 读现值((后行 ?? {}) as unknown as Record<string, unknown>);
    退后全旧 = 全部.every(({ w }) => 同值(后[w.键 as keyof typeof 后], w.旧));
    await tx.auditLog.create({
      data: {
        userId: me.id, userName: me.name, action: "ai_undo", entity: "Ai", entityId: "project_profile", at: 现在,
        summary: `撤销 AI 建议：项目「${项目名}」补的画像（${逐项 ? "逐项退回" : "整卡撤销"}：${退了.map((x) => x.名).join("、")}）${没退.length ? `；没退：${没退.map((x) => x.名).join("、")}（写入后又改过）` : ""}`,
        detail: JSON.stringify({
          号, ...(退后全旧 ? { 全退: true } : {}), 项目: projectId, 项目名, 撤销人: me.id, 撤销人名: me.name, 撤销于: 现在.toISOString(), 方式: 逐项 ? "逐项" : "整卡",
          项们: 能退.map(({ w }) => ({ 键: w.键, 名: 画像项名(w.键), 从: 现[w.键 as keyof typeof 现], 退回: w.旧 })),
          ...(没退.length ? { 没退: 没退.map((x) => ({ 键: x.键, 名: x.名, 原因: "写入后又改过" })) } : {}),
        }),
      },
    });
    记了 = true;
  }, () => 改项目画像Action(projectId, patch as never), 期望, 推前 ? { 不推进: true } : undefined); // 改回旧值不能又推一格
  if (!结.ok) {
    const 原因 = "原因" in 结 && 结.原因 ? (结.原因 as "改过" | "已退") : undefined;
    // 整卡在事务里发现有项刚被改过 / 刚被退过而整单拒：用复数、不沿用逐项的单数话
    const 错 = !逐项 && 原因 === "改过" ? "写入后有几项又改过，这次没撤，刷新再试" : !逐项 && 原因 === "已退" ? "已经撤过了" : 话(结);
    return { ok: false, error: 半成(错), ...(原因 ? { 原因 } : {}) };
  }
  // 改项目画像 在「没有要改的」时不进事务（并发里另一边刚把它退了）：留痕没写，不说撤了
  if (!记了) return { ok: false, error: 半成(逐项 ? "这一项已经退回去过了" : "已经撤过了"), 原因: "已退" };
  return { ok: true, 项目名, 退了, 没退, 全退: 退后全旧 };
}
