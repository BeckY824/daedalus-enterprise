"use server";

import { type 缺联系人, 缺联系人of } from "@/lib/enterprise/follow-contact-gate-words"; import { 名字号打码 } from "@/lib/name-phone";
import { 客户跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 换成本人话 } from "@/lib/enterprise/owner-same-line-core";
import { scheduleValue } from "@/lib/schedule-date";
import { 读现值, 字段名, 显示值 } from "@/lib/agent/current-values";
import { 备注认回, 接备注, 认不回话 } from "@/lib/agent/remark-append";
import { 库里值, 真变了的, 没变话 } from "@/lib/agent/applied-diff";
import { 号码脱敏器, 号码脱敏器按客户 } from "@/lib/enterprise/phone-mask";
import { 认回打码号 } from "@/lib/phone";
import { prisma, defaultClient } from "@/lib/prisma";
import { 认卡上渠道 } from "./apply-channel";
import { 按卡号认 } from "./apply-by-card";
import type { 撞号露出 } from "@/lib/enterprise/dupe-ledger";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { recordAudit } from "@/lib/audit";
import { 记有用 } from "@/lib/ai-feedback";
import { buildProposal, missingFields, summarizeApplied, 线索号码行, 线索卡地址, type Proposal, type 一处改动 } from "@/lib/agent/proposals"; import { 终止免下一步 } from "@/lib/enterprise/market-judge-entry";
import { patchCustomer, saveCustomer, saveContract } from "../customers/actions";
import { saveFollowUp, savePlan, deleteFollowUp } from "../customers/[id]/actions";
import { 落计划卡, 计划时间转下一步, type 下一步撤记 } from "@/lib/agent/plan-to-project"; import { 拦同刻, 要核标题 } from "@/lib/agent/plan-same-time"; import { 撤下一步 } from "@/lib/agent/plan-to-project-undo"; import { 记回访计划 } from "@/lib/project/after-sale-plan";
import { 自动推进话of } from "@/lib/project-core/auto-advance-text";
import { 短沟通话of, 未计入of } from "@/lib/enterprise/tri-state-quota";
import { saveLead } from "../leads/actions";
import { 卡写记号, 画像卡撤了, 删卡记号, 第二笔, 状态记录, 本次卡号, 留痕带号, 撤键, 认卡号 } from "@/lib/enterprise/ai-card-once";
import { 改期结果, 下一步样, 确认过的卡, 卡记多久, 记下确认过, 凭据对应卡, 凭据键, 放掉凭据, 查看直达 } from "@/lib/enterprise/ai-card-seen";
import { 建档向导 } from "../projects/actions";
import { 给客户建项目, type 给客户建项目输入 } from "../customers/[id]/project-actions";
import { 落到渠道 } from "@/lib/enterprise/channel-main";
import { 客户名查重, 名撞说法, type 名撞结论 } from "@/lib/enterprise/dupe-ledger";
import { 核客户名, type 名称挡, type 确认单位名 } from "@/lib/enterprise/customer-name-rule";
import { 名键 } from "@/lib/enterprise-import/clean";
import { 读的我, 看全部 } from "@/lib/team-scope";
import { 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { 有规矩 } from "@/lib/house-rules";
import { 卡片刚记的能撤, 卡片撤销放行, 卡片撤销过时话 } from "@/lib/enterprise/follow-perm";
import { 是业务线 } from "@/lib/enterprise/assign-line";
import { 记沟通卡的项目, 客户卡转走话, 沟通卡没认上话, 自己项目上我记的, 撤不了的话, 凭据带签, 撤销转走话 } from "@/lib/enterprise/own-project-follow";
import { 要下一步时间, 联系人地址上限 } from "@/lib/project/wizard";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 号码库类型, 库类型到号码类型 } from "@/lib/enterprise/contact-dedupe";
import { 验联系人号码们 } from "@/lib/enterprise/customer-v2-db";
import { 老三格 } from "@/lib/enterprise/customer-v2";
import { 认出备注里的号码, AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 渠道口 } from "@/packs/channel-steps";
import { 按名字找负责人 } from "@/lib/owners";
import { 是项目卡, type 项目卡 } from "@/lib/agent/project-proposals";
import { 做项目卡, 撤回画像卡 } from "@/lib/agent/apply-project"; import { 退这条自动填的 } from "@/lib/project-core/undo-followup-autofill";
import { 粘贴直写后续 } from "@/lib/agent/paste-autofill";
import { 项目动作口 } from "@/packs/project-actions";
import { 换人核对 } from "@/lib/enterprise/customer-lookalike";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 有打码样子 } from "@/lib/enterprise/name-restore";

/**
 * 确认之后怎么撤回去。只给能**干净还原**的两种：记了一条跟进（删掉它）、改了一个状态（改回原值）。
 * 别的几种撤回会牵连别处——签约会顺手把客户改成「已签约」，排计划会顶掉原来那条计划，
 * 删掉新建的商机或线索前还可能已经被人接着改过——这些要各自想清楚再开，不在这里凑合。
 */
export type 撤销凭据 = { /** 出卡时我负责的签名（T-0824）：撤不了时凭它说清是转走了 */ 出卡负责?: string[] } & (
  | { kind: "add_followup"; customerId: string; id: string }
  /**
   * to = 改回去的原值；改成 = 卡片当时改成的值（2026-10-04 J-172）。
   * 撤销前拿它和库里现在的值比：不一样就是确认之后有人（同事或自己）又改过，撤销不能盖掉那次改动
   */
  | { kind: "set_status"; customerId: string; field: "followStatus" | "decisionStatus"; to: string; 改成: string; /** 确认那条留痕的号 */ 号?: string }
  /** 全页面 AI 记的一笔项目回款（删掉它）；记这笔时项目被自动推走了就不给（推不回去） */
  | { kind: "payment_add"; customerId: string; projectId: string; id: string }
  /** 补画像卡（D2）：各项旧值 / 新值在确认时记进 ai_apply 留痕，凭据只带那条的号；撤前核对现值仍是写进去的值。写了自动推进的不给 */
  | { kind: "project_profile"; customerId: string; projectId: string; 号: string }
  | { kind: "next_step"; customerId: string; projectId: string; 号: string });

/**
 * 新线索卡确认后，名片原图该挂到哪（企业版联系人附件）：只用项目时建的是客户 + 主要联系人 → 挂联系人；
 * 其余走 saveLead 建线索 → 挂线索，转客户时再补上联系人。只有企业版、只有新线索卡才带
 */
export type 附件去处 = { contactId: string } | { leadId: string };

/** 项目：企业版新线索卡建成的项目 id，卡上「查看」直接打开它（10-30 交互审核） */
/** 回收站号：只在回收站里撞上的号码（客户 11-05），卡上给「从回收站捞回」（customers/number-actions.ts 从回收站捞回） */
/**
 * 首条附件票（11-18 员工反馈「录入的时候添加不了截图」）：新线索卡上勾了把对话里带的截图存成附件，确认时交 首条附件，
 * 建成项目照建档向导同一套签一张首条附件票给录入人（lib/enterprise/first-follow-ticket.ts），浏览器凭票把截图传到这条首条沟通上
 */
export type 首条附件票 = { followUpId: string; 票: string };
/**
 * 记到客户：新线索卡的客户名撞上自己名下的客户（12-15 第三批 E 件），卡上点「记到这位客户上」再确认时交那位客户的 id：
 * 不新建客户，卡上的项目和首条沟通走 给客户建项目 挂到这位客户上（限定层、同事只读、公海先领取、只读角色都在那里判）；
 * 卡上的联系人和号码不带过去（要加到这位客户的联系人里，去客户页加）
 */
export type 确认选项 = { /** 建客户卡画出来时系统补的几格（T-1672 出卡留底） */ 初稿?: Record<string, unknown>; /** 出卡时服务端算的原话段号（T-1431），确认时原样交回 */ 段号?: string; 行纹?: string[]; 段批?: string; /** 点了「还是再记一条」（T-1674） */ 再记?: boolean; /** 对话键 + 卡片编号（T-1361）：同一张卡只落一次库；老卡不传 */ 卡号?: string; /** 回款卡：点过「照记」时带看过的那几笔的 id（packs/finance/lib/payment-dup.ts） */ 照记回款?: string[]; 首条附件?: boolean; /** 同一批（合并确认 / 飞书记待办）里前面已写进项目下一步的客户：这张 add_plan 同客户的退回写客户计划，不覆盖（只会降级、不放宽权限） */ 同批已占客户?: string[]; /** 飞书记待办：这几张待办出自记在哪个项目上的沟通（T-1360）；卡上没选项目时挂它 */ 来源项目?: string; /** 这一批里同一客户不止一张跟进计划卡：项目下一步只让更近的进（T-1364） */ 同批多张?: boolean; /** 同批前面那张写进的项目：这张没指明项目就沿用它（同 projectId 一样由服务端核） */ 同批项目?: string; /** 来源沟通是售后回访：它挂的那个交付结清项目，计划卡只进客户跟进计划（T-1381） */ 回访项目?: string; 记到客户?: string; /** 客户名看着像人名、人确认是单位的那个名字（T-0724） */ 确认单位名?: 确认单位名; /** 记到已有客户时几位联系人认不出来、人在卡上点的那一下（T-0727） */ 首联?: { 联系人Id?: string; 记进程?: boolean }; /** 浏览器自报的标记，只进审计记录、不当权限依据；第二步（自动填入）在服务端另判直写开关 / 写前确认 / 切换视图（paste-autofill.ts） */ 来源?: "粘贴直写" | "飞书直写" };
/**
 * 同事号：市场成员撞上同事名下的客户（重复咨询第一步 · 出口 C），卡上给「在 X 名下新建线索」（customers/repeat-inquiry-actions.ts）；
 * 交销售 = 负责人接不了指定分配，键写「请上级指定销售」（直属上级手动指定、客户不动）
 * 在推个数：市场成员撞上本机客户时这位客户在推的项目个数（含 0，只给个数），卡上错误下面写一行（ai-lead-dedupe.ts）
 * 后售：带了在推个数的（同一道可见条件）、撞上的本机客户名下有订单阶段在途或交付结清的项目（11-25，P-界面-63），卡上「当前进程」的潜客培育那一项写后售培育；存的照旧潜客培育（ai-lead-dedupe.ts）
 */
export type 同事号 = { 类型: string; 值: string; 负责人名: string; 交销售?: true };
/** 我名下客户：新线索卡的客户名撞上自己名下的客户（建档向导回的 撞号.我名下），卡上给「记到这位客户上」（确认选项.记到客户） */
export type 我名下客户 = { id: string; 名: string };
/** 提示：这条沟通不算有效沟通的那句（E-259，已去掉「已保存。」），卡上落印下面一行；推进那句另走 推进，这里不带 */
/** 推进：写进去时顺带按必填把项目推了一格，推到哪（卡上落印下面那一行，不悄悄推，11-20） */
export type ApplyResult = { ok: true; message: string; 撤销?: 撤销凭据; /** 这张卡新记了一条挂项目的沟通（T-1355）：卡上确认后凭它请补画像建议 */ 画像待补?: { 项目: string; 跟进: string }; /** 补画像：这次写入的每一项（回执里逐项退回用） */ 画像项?: { 键: string; 名: string; 旧文: string; 新文: string }[]; 附件去处?: 附件去处; 项目?: string; /** add_plan 写到项目时，项目那一句（飞书合并提示取它，不截 message） */ 项目话?: string; /** add_plan：同批里同客户已有一张写进项目下一步，这张退回写了客户跟进计划 */ 退回?: true; /** add_plan 退回时认不准是不是改期：现有那件和日子 */ 点名?: string; 首条附件票?: 首条附件票; 推进?: string; 提示?: string; /** 不算有效沟通的原因（弹窗用，T-0460） */ 未计入?: string; /** 这条真排了 AI 复核（弹窗说「AI 正在复核」） */ AI复核中?: true; /** 服务端回话里的真实结果（项目卡：已送市场复核 / 已判无效…），卡上「已写入」那行取它 */ 结果话?: string;
  /** 卡上「查看」去的项目：项目 id → 项目页会跳去的最终地址（只放跳客户页的，跳转优化 PR-A；ProposalCard 查看去处 用） */
  直达?: Record<string, string>;
  /** 粘贴直写第二步自动补进项目画像的（E-1084）：每项旧文 → 新文；可撤 = 操作记录里能逐项退回（带推进的退不了） */
  /** 原话对不上、没自动填的项：卡上单独一行，链到项目画像 */
  没填?: { 话: string; 项目: string };
  自动填入?: { 项目: string; 画像项: { 键: string; 名: string; 旧文: string; 新文: string }[]; 可撤: boolean; 撤销?: 撤销凭据 } } | { ok: false; error: string; /** 这一段聊天记过了（T-1674）：卡上问要不要再记一次 */ 记过?: boolean; 回收站号?: { 类型: string; 值: string }; 公海号?: { 类型: string; 值: string }; 公海销售号?: { 类型: string; 值: string; 客户id: string }; 公海去?: string; 无效号?: { 类型: string; 值: string }; 同事号?: 同事号; 在推个数?: number; 后售?: true; 我名下客户?: 我名下客户; 挂靠?: 撞号露出; 名称确认?: string; /** add_followup 没联系人被总闸拦下（T-0727） */ 缺联系人?: import("@/lib/enterprise/follow-contact-gate-words").缺联系人; /** add_plan 改期对不上：没写，卡换上这份新标记再确认一次（T-1373） */ 改下一步?: import("@/lib/agent/plan-to-project").改下一步标记; 同款?: import("@/lib/project-core/payment-dup-type").同款回款 };

/**
 * 确认一张 AI 建议卡，把它真的写进去。
 *
 * 这是 AI 参与写入的唯一入口，也是唯一一处「模型的输出会落库」的地方，所以两条铁律：
 *   1. 传进来的东西一律不可信——卡片上的值人可以随便改，所以在这里用和生成时同一套
 *      校验（buildProposal）重新收一遍，而不是信前端说它合法
 *   2. 真正的写入仍然走原有的 server action，权限、查重、留痕、revalidate 全部复用，
 *      不给 AI 开任何旁路
 * 落库后额外记一条 ai_apply，和 ai_use 分开：一个是"调了模型"，一个是"人批准了模型的建议"。
 */
/**
 * 改档案。
 *
 * 关键是**不自己写库**，而是把改动合并进整份记录再交给 saveCustomer——
 * 手机号查重、推荐链成环检查、归属字段重算（resolveAttribution）、
 * 乐观锁、逐字段留痕、revalidate，全在那里面，一个都不能绕过去。
 * 绕过去的那一刻，AI 改出来的数据就和人改出来的不是一回事了。
 *
 * 注意**不做下游归属重算**：那是 attribution.ts 的既定设计（tests/attribution.test.ts
 * 「归属固化」那一组钉着），改上游推荐人不会追溯性改写下游已成交的业绩归属。
 */
async function 改档案(customerId: string, changes: 一处改动[], 确认?: 确认单位名): Promise<{ ok: true } | 名称挡> {
  const cur = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!cur) return { ok: false, error: "记录已被删除" };

  const 取值 = (f: string) => changes.find((c) => c.field === f)?.value;
  const 有 = (f: string) => changes.some((c) => c.field === f);
  // 企业版客户没有电话（E-260，11-24）：号码在联系人上，改客户卡不收电话（saveCustomer 编辑也不认这一格）
  if (有规矩("首页和外壳") && 有("phone")) return { ok: false, error: "客户本身没有电话，号码请到联系人上改" };

  // 关系字段：模型给的是名字，这里解析成 id。重名直接报错，绝不猜——
  // 猜错就是把客户挂到别人名下，而且没人会发现
  let salesOwnerId = cur.salesOwnerId;
  if (有("salesOwnerName")) {
    const n = (取值("salesOwnerName") ?? "").trim();
    if (!n) return { ok: false, error: "负责人不能留空" };
    const hit = await 按名字找负责人(n);
    if (hit.length === 0) return { ok: false, error: `没有叫「${n}」的在职销售` };
    if (hit.length > 1) return { ok: false, error: `有 ${hit.length} 位同事都叫「${n}」，请到档案页手动指定` };
    salesOwnerId = hit[0].id;
    if (salesOwnerId !== cur.salesOwnerId && 有规矩("首页和外壳")) return { ok: false, error: "换负责人要写原因，这张卡写不了；请到客户页点「客户转让」" };
    if (salesOwnerId !== cur.salesOwnerId) { const 跨线 = await 客户跨线问题(salesOwnerId, [customerId]); if (跨线) return { ok: false, error: 换成本人话(跨线, salesOwnerId === (await requireUser()).id) }; } // 1212A-70：首页 AI 改负责人不跨业务线
  }

  let channelId = cur.channelId;
  let referrerCustomerId = cur.referrerCustomerId;
  if (有("channelName")) {
    const n = (取值("channelName") ?? "").trim();
    if (!n) channelId = null;
    else {
      const hit = await prisma.channel.findMany({ where: { name: n }, select: { id: true } });
      if (hit.length === 0) return { ok: false, error: `没有叫「${n}」的渠道` };
      if (hit.length > 1) return { ok: false, error: `有 ${hit.length} 个渠道都叫「${n}」，请到档案页手动指定` };
      channelId = hit[0].id;
    }
  }
  if (有("referrerName")) {
    const n = (取值("referrerName") ?? "").trim();
    if (!n) referrerCustomerId = null;
    else {
      const hit = await prisma.customer.findMany({ where: { name: n, id: { not: customerId } }, select: { id: true } });
      if (hit.length === 0) return { ok: false, error: `没有叫「${n}」的记录` };
      if (hit.length > 1) return { ok: false, error: `有 ${hit.length} 位都叫「${n}」，请到档案页手动指定` };
      referrerCustomerId = hit[0].id;
    }
  }
  /*
    推荐人和渠道是两档，和表单一样互斥（lib/referrer-kind.ts）：
      改成某位推荐人 → 渠道交给推荐链去推（channelId 是链顶继承的派生值），不能带着原来的渠道一起交
      改成某个渠道   → 推荐人清空，算渠道直荐
    原来两个都原样带着：推荐人记成了 X，归属却还按原来的渠道算（2026-10-01 排查 A6）。两样都给了，以推荐人为准。
  */
  if (有("referrerName") && referrerCustomerId) channelId = null;
  else if (有("channelName") && channelId) referrerCustomerId = null;

  // 渠道负责人：给了名字就钉死为这个人；给空字符串 = 清掉手工值、恢复按推荐链；没提这个字段 = 不碰
  let channelOwnerId: string | null | undefined = undefined;
  if (有("channelOwnerName")) {
    const n = (取值("channelOwnerName") ?? "").trim();
    if (!n) channelOwnerId = null;
    else {
      const hit = await 按名字找负责人(n);
      if (hit.length === 0) return { ok: false, error: `没有叫「${n}」的在职销售` };
      if (hit.length > 1) return { ok: false, error: `有 ${hit.length} 位同事都叫「${n}」，请到档案页手动指定` };
      channelOwnerId = hit[0].id;
    }
  }

  const 文本 = (f: string, 原: string | null) => (有(f) ? (取值(f) || "").trim() || null : 原);
  const 快照 = {
    name: cur.name, phone: cur.phone, school: cur.school, grade: cur.grade, major: cur.major,
    followStatus: cur.followStatus, decisionStatus: cur.decisionStatus,
    expectedSignAt: scheduleValue(cur.expectedSignAt, cur.expectedSignOn), remark: cur.remark,
    salesOwnerId: cur.salesOwnerId, channelId: cur.channelId, referrerCustomerId: cur.referrerCustomerId,
    channelOwnerId: cur.channelOwnerId,
  };

  const r = await saveCustomer({
    id: cur.id,
    // 用库里当前的版本号：卡片不是一个"编辑会话"，人看到的就是此刻的值。
    // 真正的并发保护由 saveCustomer 内部的合并逻辑承担
    updatedAt: cur.updatedAt.toISOString(),
    base: 快照,
    name: 有("name") ? (取值("name") || "").trim() : cur.name,
    phone: 有("phone") ? (取值("phone") || "").trim() : cur.phone,
    school: 文本("school", cur.school),
    grade: 有("grade") ? 取值("grade") || null : cur.grade,
    major: 文本("major", cur.major),
    followStatus: 有("followStatus") ? 取值("followStatus")! : cur.followStatus,
    decisionStatus: 有("decisionStatus") ? 取值("decisionStatus")! : cur.decisionStatus,
    expectedSignAt: 有("expectedSignAt") ? 取值("expectedSignAt") ?? null : scheduleValue(cur.expectedSignAt, cur.expectedSignOn),
    remark: 文本("remark", cur.remark),
    salesOwnerId,
    channelId,
    referrerCustomerId,
    ...(channelOwnerId !== undefined ? { channelOwnerId } : {}),
    确认单位名: 确认,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error, ...(r.名称确认 ? { 名称确认: r.名称确认 } : {}) };
}

/**
 * 改渠道。走 saveChannel，重名检查和留痕都在那里面。
 *
 * 改渠道负责人**只影响之后新来的学员**，已有学员的归属不追溯改写（09 月拍板「归属固化」）。
 * 卡片抬头仍要说清改的是渠道而不是某一位学员。
 */
async function 改渠道(p: { channelName: string; ownerName: string; phone: string; remark: string }, 卡上有旧: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const hit = await prisma.channel.findMany({ where: { name: p.channelName.trim() }, select: { id: true, name: true, phone: true, remark: true, channelOwnerId: true } });
  if (hit.length === 0) return { ok: false, error: `没有叫「${p.channelName}」的渠道` };
  if (hit.length > 1) return { ok: false, error: `有 ${hit.length} 个渠道都叫「${p.channelName}」，请到渠道页手动指定` };
  const ch = hit[0];

  let channelOwnerId = ch.channelOwnerId;
  if (p.ownerName.trim()) {
    const us = await 按名字找负责人(p.ownerName);
    if (us.length === 0) return { ok: false, error: `没有叫「${p.ownerName}」的在职销售` };
    if (us.length > 1) return { ok: false, error: `有 ${us.length} 位同事都叫「${p.ownerName}」，请到渠道页手动指定` };
    channelOwnerId = us[0].id;
  }

  // 卡上看得见旧备注的，存的就是卡上那段；没带现值的（渠道名是人改对的、老存档）接在旧的后面，不盖掉（T-1497）
  const 旧注 = ch.remark ?? "", 新注 = p.remark.trim();
  const 注 = !新注 ? { 值: 旧注 } : 卡上有旧 ? { 值: 备注认回(新注, 旧注) } : 接备注(旧注, 新注);
  if ("错" in 注) return { ok: false, error: 注.错 };
  if ("值" in 注 && 注.值 === null) return { ok: false, error: 认不回话 };
  const r = await 渠道口.saveChannel({
    id: ch.id,
    name: ch.name,
    // 卡上的现值是打过码的（共享试用区）：交回来的若正是原号打码的样子，认回原号，不把星号写进库
    phone: 认回打码号(p.phone.trim(), ch.phone) || ch.phone,
    remark: ("值" in 注 && 注.值) || ch.remark,
    channelOwnerId,
  });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

/** 卡上「有用 / 没用」（T-0209）：只记一条操作日志，记不上不挡 */
export async function 记AI有用(kind: string, 有用: boolean, 卡id: string): Promise<{ ok: boolean }> {
  const me = await requireUser();
  return { ok: await 记有用(me, kind, 有用, 卡id) };
}

export async function applyProposal(input: Proposal, 选项?: 确认选项): Promise<ApplyResult> {
  const me = await requireUser();
  const 号 = 认卡号(选项?.卡号), 做 = () => 按卡号认(input, me, 选项, 确认一次);
  return 号 ? 本次卡号.run(号, 做) : 做();
}

async function 确认一次(input: Proposal, me: Awaited<ReturnType<typeof requireUser>>, 选项?: 确认选项): Promise<ApplyResult> {
  /*
    同一张卡确认第二次：不再做一遍（第二轮 AI）。原来只靠前端按钮变灰，网慢时连点、或者刷新后又点一次，
    记跟进卡就记成两条。按「谁 + 卡的内容」认（飞书消息写入的再带消息编号），10 分钟内同样的一张算同一张。
    **一进来就占位**（两次几乎同时到时，后到的那次也看得见），没做成就把位让出来
  */
  const 卡键 = (await import("@/packs/misc-server-steps")).服务端零散口.卡键of(me.id, input); // 从飞书消息写入的带上消息编号（1217e）
  const 上次 = 确认过的卡.get(卡键);
  if (!卡写记号.getStore() && 上次 && Date.now() - 上次 < 卡记多久) {
    const 前 = 改期结果.get(卡键);
    if (!前) return { ok: false, error: "这张卡刚刚已经确认过了，没有再做一次" };
    if (前.照 === (await 下一步样(前.项目))) return 前.r;
    // 变过了：只有带着原时刻的改期卡能重做（落库时还会拿原时刻核一次）；另记的、「已办完」的空标记没得核，重做会撤掉别人刚改的
    const 标 = input?.kind === "add_plan" ? input.改下一步 : undefined;
    if (!标?.时 || 标.另记) return { ok: false, error: "这张卡刚刚已经确认过了，没有再做一次" };
  }
  记下确认过(卡键);
  改期结果.delete(卡键);
  let r: ApplyResult | undefined;
  try {
    r = await 做这张卡(input, me, 选项?.首条附件 === true, typeof 选项?.记到客户 === "string" && 选项.记到客户 && 选项.记到客户.length <= 256 ? 选项.记到客户 : undefined, 选项?.来源 === "粘贴直写" || 选项?.来源 === "飞书直写" ? 选项.来源 : undefined, Array.isArray(选项?.同批已占客户) ? 选项.同批已占客户.filter((x) => typeof x === "string") : [], 选项?.确认单位名, 选项?.首联, Array.isArray(选项?.照记回款) ? 选项.照记回款 : undefined, typeof 选项?.来源项目 === "string" ? 选项.来源项目 : undefined, 选项?.同批多张 === true, typeof 选项?.同批项目 === "string" && 选项.同批项目.length <= 64 ? 选项.同批项目 : undefined, typeof 选项?.回访项目 === "string" && 选项.回访项目.length <= 64 ? 选项.回访项目 : undefined);
    // 粘贴直写第二步（E-1084）：跟进真写成了才跑；自己吞错，不影响已经写成的跟进
    if (r.ok && 选项?.来源 === "粘贴直写" && input?.kind === "add_followup" && r.撤销?.kind === "add_followup") r = await 带自动填入(r, me, r.撤销.id).catch(() => r as ApplyResult); // 补画像出任何错都不让已经写成的跟进显示失败
    // 算不出来不挡：写已经成了，「查看」照旧去项目页
    if (r.ok) r = { ...r, ...(r.撤销 ? { 撤销: 凭据带签(me, r.撤销, input) } : {}), ...(await 查看直达(me, input, r.项目).catch(() => ({}))) };
    // 改期卡同一次确认来两遍：第二遍回第一遍的结果（T-1373）
    if (r.ok && input?.kind === "add_plan" && input.改下一步) { if (改期结果.size > 2000) 改期结果.clear(); 改期结果.set(卡键, { r, 项目: r.项目, 照: await 下一步样(r.项目) }); }
    return r;
  } finally {
    if (!r?.ok) 确认过的卡.delete(卡键);
    else if (r.撤销) {
      if (凭据对应卡.size > 2000) 凭据对应卡.clear();
      凭据对应卡.set(凭据键(me.id, r.撤销), 卡键);
    }
  }
}

/**
 * 企业版只用项目时的新线索卡：走项目的建档向导，建一位客户、主要联系人和一个线索阶段的项目，首条跟进写明从对话来。
 * 不给撤销：向导一笔建了好几样，撤回去要删客户，交给人到项目页处理。
 * 建之前按全部联系方式查重（10-27 会议，ai-lead-dedupe.ts）：电话加备注里认得出的邮箱 / 微信 / 阿里国际站ID，撞了不建、提醒原负责人。
 * 不撞：创建人 = 录入人；负责人按分配方式（指定 → 那位销售，客户跟着走；自动 → 建在我名下再按业务线分；暂不分配 / 个人自持 → 自己）
 */
async function 建成项目(p: Extract<Proposal, { kind: "add_lead" }>, me: { id: string; name: string }, 要传附件 = false, 记到客户?: string, 确认?: 确认单位名, 首联?: 确认选项["首联"]): Promise<{ ok: true; 未计入?: string; 附件去处?: 附件去处; 项目?: string; 提示?: string; 首条附件票?: 首条附件票 } | { ok: false; error: string; 回收站号?: { 类型: string; 值: string }; 公海号?: { 类型: string; 值: string }; 公海销售号?: { 类型: string; 值: string; 客户id: string }; 无效号?: { 类型: string; 值: string }; 同事号?: 同事号; 在推个数?: number; 后售?: true; 我名下客户?: 我名下客户; 挂靠?: 撞号露出; 名称确认?: string; 缺联系人?: 缺联系人 }> {
  const meId = me.id;
  // T-0724：客户名先判三档，再查号（查号撞上会写进现有项目、记台账）；记到已有客户不新建，不判
  const 名挡 = 记到客户 ? null : 核客户名(p.name, [p.contact], 确认);
  if (名挡) return 名挡;
  const { 号们: 备注号们, 剩 } = 认出备注里的号码(p.remark || "");
  /*
    联系方式（11-17 员工反馈「只能填电话」）：卡上「类型 + 号码」几行（老卡按电话 / 微信 / 邮箱 / WhatsApp 几格算，电话当手机），
    备注里认出的邮箱 / 微信 / 阿里国际站ID 并在后面（同类同号只留一行）。按联系人表单同一套验（号码类型字典、格式、占位号）
  */
  const 验 = await 验联系人号码们([
    ...线索号码行(p),
    ...备注号们.map((h) => ({ kind: 号码库类型[h.类型 as keyof typeof 号码库类型] ?? "", value: h.值 })),
  ]);
  if (!验.ok) return { ok: false, error: 验.error };
  const 行们 = 验.行们;
  // 手机 / 邮箱 / 微信 / 阿里国际站ID 全公司查重（和建档同一套，ai-lead-dedupe.ts）；座机、WhatsApp 这些只记进联系人
  const 建档号 = (r: (typeof 行们)[number]) => {
    const 类型 = 库类型到号码类型[r.kind];
    return 类型 ? { 类型, 值: r.value, 键: r.numberKey } : null;
  };
  const 号们 = 行们.map(建档号).filter((h) => h !== null);
  const { 渠道, 触点, 渠道不行 } = await 认卡上渠道(p.source, meId);
  // 打码名认不回先拦，不让打码字样进库；空着、普通名字对不上的照旧先说已有客户，查完重再拦
  if (!渠道 && !触点 && 有打码样子(p.source)) return 渠道不行();
  // 记到已有客户：卡上的号不记进任何地方，不再查重（上一次确认已查过、没撞号，撞的是客户名）
  const 撞了 = 记到客户 ? null : await AI建档查重详(号们, me, { 入口: "AI建档", 来源: 渠道?.name ?? p.source, 内容: 剩 });
  if (撞了) return { ok: false, error: 撞了.话, ...(撞了.回收站 ? { 回收站号: { 类型: 撞了.回收站.类型, 值: 撞了.回收站.值 } } : {}), ...(撞了.无效 ? { 无效号: { 类型: 撞了.无效.类型, 值: 撞了.无效.值 } } : {}), ...(撞了.公海 ? { 公海号: { 类型: 撞了.公海.类型, 值: 撞了.公海.值 } } : {}), ...(撞了.公海销售 ? { 公海销售号: { 类型: 撞了.公海销售.类型, 值: 撞了.公海销售.值, 客户id: 撞了.公海销售.客户id } } : {}), ...(撞了.公海去 ? { 公海去: 撞了.公海去 } : {}), ...(撞了.同事 ? { 同事号: { 类型: 撞了.同事.类型, 值: 撞了.同事.值, 负责人名: 撞了.同事.负责人名, ...(撞了.同事.交销售 ? { 交销售: true as const } : {}) } } : {}), ...(撞了.在推 != null ? { 在推个数: 撞了.在推 } : {}), ...(撞了.后售 ? { 后售: true as const } : {}), ...(撞了.挂靠 ? { 挂靠: 撞了.挂靠 } : {}) };
  if (!渠道 && !触点) return 渠道不行();
  // 客户只有一格企业号码：有手机放手机；没手机按邮箱 → 微信 → 阿里国际站ID（类型值还叫旺旺ID）放第一个（新建客户企业号码不是手机号才免填电话）。
  // 全部几行都记进联系人的联系方式（建档向导 联系人.号码们）；一个都占不了企业号码的（只有座机、WhatsApp…）客户电话空着，联系人带着号
  const 企业号 = (["phone", "email", "wechat", "wangwang"] as const).map((k) => 行们.find((r) => r.kind === k)).map((r) => r && 建档号(r)).find(Boolean) ?? null;
  const 号 = 企业号?.类型 === "手机号" ? 企业号.值 : "";
  const 备注 = 剩;
  /*
    国家 / 省 / 城市填到哪（11-04 用户：「摩洛哥客户」这类分不清是项目地址还是联系人地址的，交给用户判断）：卡上勾了哪几格就填哪几格；
    老卡没这格（区域去处 undefined）只进客户地址。只有省 / 城市没国家的也照填，按国内存（11-18 加急：原来没国家就不填，
    写了城市哪都没落，市场自动分配按区域成了「未知」、两条线都算）。和卡上显示的「按客户区域自动定」同一个函数
  */
  const 地 = 线索卡地址(p);
  const 进客户 = 地.客户;
  const 进项目 = 地.项目;
  const 联系人地址 = 地.联系人.slice(0, 联系人地址上限);
  // 业务线（11-01 新建必填）：卡上没这格、项目建在我名下 → 跟我自己的内贸 / 外贸；我没设线就「暂不分配」，要改到项目页改
  const 我的线 = (await prisma.entMember.findUnique({ where: { userId: meId }, select: { line: true } }))?.line;
  // 指定分配给了别人：项目归那人；客户归谁由 建档向导 定（企业版客户留在我名下，市场给销售才转，P-转-03、X-18）。其余先建在我名下，建好再转
  const 项目负责人 = (p.分配方式 === 0 || p.分配方式 === undefined) && p.ownerId ? p.ownerId : meId;
  const 跟进 = {
    type: "OTHER", content: 渠道 ? `在首页对话里新建的线索，渠道：${名字号打码(渠道.name)}` : `在首页对话里新建的线索，渠道触点：${名字号打码(触点)}`, occurredAt: new Date().toISOString(),
    下一步时间: p.nextAt || null,
    ...(p.下一步?.trim() ? { 下一步: p.下一步.trim() } : {}),
    节点: p.节点 ?? 企业版字典.节点们.线索[0],
  };
  if (记到客户) return 记到已有客户(p, me, 记到客户, { 项目负责人, 业务线: p.业务线 ?? (是业务线(我的线) ? 我的线 : "暂不分配"), 渠道id: 渠道?.id ?? null, 进项目, 跟进, 要传附件, 首联 });
  const r = await 建档向导({
    客户: {
      name: p.name, 确认单位名: 确认, phone: 号, 企业号码: 企业号 ? { 类型: 企业号.类型, 值: 企业号.值 } : null,
      school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null,
      remark: 备注 || null, salesOwnerId: 项目负责人, channelId: 渠道?.id ?? null, referrerCustomerId: null, ...(触点 ? { touchpoint: 触点 } : {}),
      // 国家、省、城市、区县、详细地址进客户地址（和新建客户同一格，规整地址：没国家的按国内）
      ...(进客户 ? { 企业资料: 进客户 } : {}),
    },
    // 联系人姓名 11-17 起选填：没填存空串（显示「—」），不拿客户名称顶、不写占位（P-抬头-13、没填的都显示「—」）
    联系人: { name: p.contact.trim(), ...(p.position?.trim() ? { position: p.position.trim() } : {}), ...老三格(行们), 号码们: 行们.map((r) => ({ kind: r.kind, value: r.value })), ...(联系人地址 ? { address: 联系人地址 } : {}) },
    /*
      11-04 起卡上和新建项目同一套格：分配方式（指定 / 自动 / 暂不分配…）、指定时的负责人、业务线、节点（只到线索验证）、下一步（11-05 去掉明确回复）。
      分配和负责人的规矩全在 建档向导 里（定分配方式 / 建好再分）：不是指定分配一律先建在我名下，自动分配建好再转、暂不分配留在我名下（潜客培育，P-转-03）。
      老卡没这几格：不传分配方式（向导按负责人 = 我推成个人自持 / 默认），业务线跟我自己的线，节点线索第一步
    */
    项目: {
      // 客户名称选填（11-19）：没填的项目名跟客户起（全称或显名 = 全称 → 简称 → 客户编号，和潜客培育、向导同一口径），
      // 不拿联系人姓名、号码顶（P-抬头-13）。人到项目页可改
      name: p.name.trim(), 跟客户起名: true, amount: 0,
      ownerId: 项目负责人,
      ...(p.分配方式 !== undefined ? { 分配方式: p.分配方式 } : {}),
      业务线: p.业务线 ?? (是业务线(我的线) ? 我的线 : "暂不分配"),
      ...(进项目 ? { 所在地: 进项目 } : {}),
      // 指定回复时间（11-17，卡上选填）：照建档向导同一份规整
      指定回复开始: p.指定回复开始 ?? null, 指定回复结束: p.指定回复结束 ?? null,
      // 指定分配时间（11-17 PR3，卡上选填）：建档向导里认，选了 = 先留在我名下待分配、到点再分
      ...(p.定时分配 ? { 定时分配: p.定时分配 } : {}),
      // 分配方向（11-18）：市场成员卡上改过才有；建档向导只在市场成员选自动分配时认，没有按默认顺序算
      ...(p.分配方向 ? { 分配方向: p.分配方向 } : {}),
      // 市场判定（E-951）：开关开着、录入人是市场成员时建档向导要（合格 / 不合格 + 去向），别的人原样忽略
      ...(p.市场判定 !== undefined ? { 市场判定: p.市场判定 } : {}),
    },
    跟进,
    // 卡上勾了把对话里的截图存成附件：建档向导签首条附件票给录入人（只认他 + 这条首条沟通，15 分钟；附件的一般规矩不放宽）
    ...(要传附件 ? { 要传附件: true } : {}),
    // 卡上给了区域去处（人自己勾的）：项目所在地不勾就不继承客户国家（11-04）；老卡没这格照继承
    ...(p.区域去处 !== undefined ? { 卡上已选区域: true as const } : {}),
  });
  // 分给了别人（指定 / 自动分配转走）：项目不在我名下，不给「打开项目」，提示条说清分给了谁
  if (r.ok) {
    const 走了 = "转走" in r && r.转走 === true;
    const 提示 = "提示" in r && typeof r.提示 === "string" ? r.提示 : undefined;
    const 票 = "附件票" in r && r.附件票 ? r.附件票 : null;
    return { ok: true, ...(走了 ? {} : { 项目: r.projectId }), ...(提示 ? { 提示 } : {}), ...(r.contactId ? { 附件去处: { contactId: r.contactId } } : {}), ...(票 ? { 首条附件票: 票 } : {}), ...("未计入" in r && typeof r.未计入 === "string" ? { 未计入: r.未计入 } : {}), ...("AI复核中" in r && r.AI复核中 ? { AI复核中: true as const } : {}) };
  }
  // 开了超时回收：首条跟进要填下一步时间（卡上「下一步」那格）
  if (r.error === 要下一步时间) return { ok: false, error: "开了超时回收，新线索要填「下一步」时间" };
  // 客户名撞上自己名下的客户（saveCustomer 按名字挡，12-15 第三批 E 件）：带上这位，卡上给「记到这位客户上」
  const 名撞 = "撞号" in r ? (r.撞号 as 名撞结论 | undefined) : undefined;
  if (名撞 && "我名下" in 名撞) return { ok: false, ...撞我名下的(名撞.我名下, r.error) };
  // 同事名下同名：草稿卡上不摆确认卡，不叫人去那里选（T-0757）
  if (名撞 && "撞" in 名撞 && (名撞.撞.键类型 === "客户名" || 名撞.撞.键类型 === "公司名")) return { ok: false, error: 名撞说法(名撞, undefined, false) };
  // 撞的是号码（AI 建档查重没先拦住：号只在客户电话格上、两人同时建）：话里叫人在确认卡里选，把 撞 当 挂靠 带回去，卡上摆 AttachEntry（T-0758）
  return { ok: false, error: r.error, ...(名撞 && "撞" in 名撞 ? { 挂靠: 名撞.撞 } : {}) };
}

/** 名下同名只有一位才给「记到这位客户上」；有几位时卡上认不出是哪位，不替人指到最早那位，请人去客户页记 */
const 撞我名下的 = (我: Extract<名撞结论, { 我名下: unknown }>["我名下"], 话: string) =>
  我.同名们 ? { error: `${话}。要记到其中一位，请打开那位客户的页面记` } : { error: 话, 我名下客户: { id: 我.客户id, 名: 我.客户名 } };

/**
 * 新线索卡「记到这位客户上」（12-15 第三批 E 件）：卡上的项目和首条沟通走 给客户建项目（同建档弹窗挑了老客户、客户页「新增项目」），不新建客户。
 * 权限都在 给客户建项目 里判：看不到的客户查不到、同事 / 虚线下属的只读、公海里的先领取、管理员和销售教练只读；切换视图期间整个服务端只读。
 * 渠道照卡上认出的落（只有主渠道的占位先落成真渠道，同建档向导）；只认出触点 = 项目来源跟客户。
 * 开头先核交来的这位（审查 3）：要是我自己负责的、客户名按查重的名键和卡上的客户名对得上（同 客户名查重 的同名判法），
 * 不然不记（销售管理交下属的客户、卡上改了名）：照新建时那样按卡上的名再查一次重，回那句撞名提示（撞上我名下另一位的照旧带 我名下客户）；
 * 一位都没撞上说对不上。看不到的（乱给的 id、同事的）照 给客户建项目 那句「不在了（或你看不到）」
 */
async function 记到已有客户(
  p: Extract<Proposal, { kind: "add_lead" }>, me: { id: string; name: string }, customerId: string,
  卡: { 项目负责人: string; 业务线: string; 渠道id: string | null; 进项目: ReturnType<typeof 线索卡地址>["项目"]; 跟进: 给客户建项目输入["跟进"]; 要传附件: boolean; 首联?: 确认选项["首联"] },
): Promise<{ ok: true; 项目?: string; 提示?: string; 首条附件票?: 首条附件票; 未计入?: string; AI复核中?: true } | { ok: false; error: string; 我名下客户?: 我名下客户; 缺联系人?: 缺联系人 }> {
  const 客 = await prisma.customer.findFirst({ where: { id: customerId }, select: { name: true, salesOwnerId: true } });
  const 卡名键 = 名键(p.name ?? "");
  // 看不到的（限定层查不到）照 给客户建项目 那句说，不露是谁
  if (!客) return { ok: false, error: "这位客户已经不在了（或你看不到），刷新看看" };
  if (客.salesOwnerId !== me.id || 卡名键.length < 2 || 名键(客.name) !== 卡名键) {
    const 撞 = await 客户名查重(me.id, await 读的我(defaultClient), p.name ?? "");
    if (!撞) return { ok: false, error: "卡上的客户名对不上你名下的这位客户，没记上：请在卡上重新确认" };
    const 话 = 名撞说法(撞, undefined, false);
    return { ok: false, ...("我名下" in 撞 ? 撞我名下的(撞.我名下, 话) : { error: 话 }) };
  }
  const 落 = await 落到渠道(卡.渠道id, me);
  if (!落.ok) return { ok: false, error: 落.error };
  const r = await 给客户建项目({
    customerId,
    项目: {
      name: p.name.trim(), ownerId: 卡.项目负责人,
      ...(p.分配方式 !== undefined ? { 分配方式: p.分配方式 } : {}),
      业务线: 卡.业务线,
      ...(落.id ? { channelId: 落.id } : {}),
      ...(卡.进项目 ? { 所在地: 卡.进项目 } : {}),
      指定回复开始: p.指定回复开始 ?? null, 指定回复结束: p.指定回复结束 ?? null,
      ...(p.定时分配 ? { 定时分配: p.定时分配 } : {}),
      ...(p.分配方向 ? { 分配方向: p.分配方向 } : {}),
      // 市场判定（E-951）：给已有客户建项目也算建线索，同一份判定原样交给 给客户建项目
      ...(p.市场判定 !== undefined ? { 市场判定: p.市场判定 } : {}),
    },
    跟进: 卡.跟进,
    ...(卡.首联?.联系人Id ? { 联系人Id: String(卡.首联.联系人Id) } : {}), ...(卡.首联?.记进程 ? { 记进程: true } : {}),
    ...(卡.要传附件 ? { 要传附件: true } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error === 要下一步时间 ? "开了超时回收，新线索要填「下一步」时间" : r.error, ...(r.缺联系人 ? { 缺联系人: r.缺联系人 } : {}) };
  const 走了 = !!r.转走 || !!r.看不到客户了;
  const 提示 = ["记到了已有客户上，没新建客户；卡上的联系人和号码没带过去，要加请到客户页", r.提示].filter(Boolean).join("；");
  return { ok: true, ...(走了 ? {} : { 项目: r.projectId }), 提示, ...(r.附件票 ? { 首条附件票: r.附件票 } : {}), ...(r.未计入 ? { 未计入: r.未计入 } : {}), ...(r.AI复核中 ? { AI复核中: true as const } : {}) };
}

/** 粘贴直写第二步（lib/agent/paste-autofill.ts）：把自动补的话接在回执后面；没补 / 失败 = 原样返回 */
async function 带自动填入(r: Extract<ApplyResult, { ok: true }>, me: Awaited<ReturnType<typeof requireUser>>, 跟进id: string): Promise<ApplyResult> {
  const 后 = await 粘贴直写后续(me, { 跟进id, 业务: await getBusiness() });
  if (!后.话) return r;
  return {
    ...r,
    message: `${r.message}；${后.话}`,
    // 第一步（记沟通）和第二步（补画像）各推了就各说，两次都露出来
    ...(后.推进 || r.推进 ? { 推进: [r.推进, 后.推进].filter(Boolean).join("；") } : {}),
    ...(后.没填 ? { 没填: { 话: 后.没填, 项目: 后.项目 ?? "" } } : {}),
    // 只有话、没写进任何项（原话对不上）时不带填入明细
    ...(后.画像项?.length ? { 自动填入: { 项目: 后.项目 ?? "", 画像项: 后.画像项, 可撤: 后.可撤 === true, ...(后.撤销 ? { 撤销: 后.撤销 } : {}) } } : {}),
  };
}

const 卡上来源 = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 60) : "");

async function 做这张卡(input: Proposal, me: Awaited<ReturnType<typeof requireUser>>, 要传附件 = false, 记到客户?: string, 来源?: "粘贴直写" | "飞书直写", 同批已占客户: string[] = [], 确认?: 确认单位名, 首联?: 确认选项["首联"], 照记回款?: string[], 来源项目?: string, 同批多张 = false, 同批项目?: string, 回访项目?: string): Promise<ApplyResult> {
  const b = await getBusiness();
  // 全页面 AI 的项目类卡（推进节点、卡点、回款、验证、联系人、删客户）：在 lib/agent/apply-project.ts，同样只转给页面上的 server action
  if (是项目卡(input?.kind)) {
    if (!(有规矩("首页和外壳") && b.projectMode === true)) return { ok: false, error: "这张卡只在企业版只用项目时能用" };
    return 做项目卡(input as 项目卡, me, b, 照记回款 ? { 照记回款 } : undefined);
  }

  // 新建线索不挂在任何客户下，其余三种都必须指到一个还在的客户
  let c = { id: "", name: "" };
  if (input?.kind !== "add_lead" && input?.kind !== "update_channel") {
    const found = await prisma.customer.findUnique({ where: { id: String(input?.customerId ?? "") }, select: 显名列 });
    // 只负责项目、看不到客户的人（T-0808）：记沟通卡挂到自己负责的项目上照样能确认，叫项目名、不带客户名；出卡时签了项目的只认那一个；能不能写仍由 saveFollowUp 再核
    const 自己的 = input.kind === "add_followup" && b.projectMode === true ? await 记沟通卡的项目(me, { ...input, customerId: String(input.customerId ?? "") }, !!found) : null;
    if (自己的 && "错" in 自己的) return { ok: false, error: await 沟通卡没认上话(me, input, 自己的.错) };
    if (自己的) input = { ...input, projectId: 自己的.projectId } as typeof input;
    const 对象id = found?.id ?? (自己的 ? input.customerId : "");
    if (!对象id) return { ok: false, error: (await 客户卡转走话(me, input)) ?? `这条${b.customer}已被删除` };
    const 换错 = await 换人核对(input.换自, 对象id); // T-0392：卡上换过人，换的这位必须还在最初那位的候选里
    if (换错) return { ok: false, error: 换错 };
    // 换人后的改档案 / 改状态必须带着新这位的现值（取换人现值 给的），否则下面「出卡后被同事改过」那一核就被绕开了
    if (input.换自 && input.换自 !== 对象id && (input.kind === "update_customer" || input.kind === "set_status") && !input.现值) return { ok: false, error: "换人后没取到这位客户的现值，没法核对有没有被改过：请重新点一次换人，或重新问一次再确认" };
    // 操作日志里叫这位：全称或显名（11-19 口径：有全称照旧写全称，没全称兜简称 → 客户编号）；卡上照旧叫显名
    c = { id: 对象id, name: found ? 全称或显名(found) : 自己的!.name };
  }

  // 人改过的值和模型给的值一样不可信，重新校验一遍
  const checked = buildProposal(input.id, input.kind, c, input as unknown as Record<string, unknown>, b);
  if (!checked.ok) return { ok: false, error: checked.error };
  // 企业版只用项目：商机是项目的一个阶段，不再单独建；新线索 = 线索阶段的项目（10-26 用户：「记得把线索，商机，订单都放到项目里，是三大阶段」）
  const 只用项目 = 有规矩("首页和外壳") && b.projectMode === true;
  /*
    只用项目的新线索卡，来源是渠道名：照卡上原样拿（buildProposal 认不出就填「其他」，那样空着也看不出来），
    空着就算缺，和卡上「还差来源（渠道）」同一句
  */
  const p: Proposal = 只用项目 && checked.proposal.kind === "add_lead"
    ? { ...checked.proposal, source: 卡上来源((input as { source?: unknown }).source) }
    : checked.proposal;

  // 前端禁用按钮不算防线：必填项没填齐就不写
  const 建档格 = 只用项目 && p.kind === "add_lead"
    ? { 只用项目, 要下一步: (await 生效组织规则()).超时回收.开 && !(await 终止免下一步(me, p.市场判定)), ...(有规矩("首页和外壳") ? { 企业: await (async () => { const 数 = await 新建分配方式数据(me); return { 有分配方式: 数.分配方式们.length > 0, 节点们: 企业版字典.节点们.线索, 按区域: 数.按区域 }; })() } : {}) }
    : 只用项目 ? { 只用项目, 要下一步: (await 生效组织规则()).超时回收.开 } : undefined;
  const miss = missingFields(p, b, 建档格);
  if (miss.length) return { ok: false, error: `还差${miss.join("、")}，填好再确认` };

  /*
    卡片出来之后，要改的那几格有没有被同事改过（2026-10-01 排查 D4）。
    卡上记着生成那一刻的值（现值）；原来落库时拿「此刻库里的值」当基准，于是卡上建议「→ 意向较高」，
    期间同事已经改成「已签约」，一点确认就被改回去，不报冲突。现在比一下：动过就不落库，说清是哪一格。
    现值是前端交回来的，可能被人改过——只用来判断「是不是过时了」，不拿它写库。
  */
  if ((p.kind === "update_customer" || p.kind === "set_status") && input.现值) {
    const 此刻原样 = await 读现值(c.id);
    // 卡上的现值电话是打过码的（共享试用区），比对时这边也按同样的打码比
    const 号 = (await 号码脱敏器按客户([c.id]))(c.id); // 同出卡时按客户的口径
    const 此刻: Record<string, string> | null = 此刻原样 ? { ...此刻原样, phone: 号(此刻原样.phone) } : null;
    const 要改 = p.kind === "set_status" ? [p.field] : p.changes.map((x) => x.field);
    const 动过 = 要改.filter((f) => f in input.现值! && 此刻 && 此刻[f] !== input.现值![f]);
    if (此刻 && 动过.length) {
      const 说 = 动过.map((f) => `「${字段名(f, b)}」已经是「${显示值(f, 此刻[f], b) || "空"}」`).join("，");
      // 不说「有人改过」：桌面端一个人也会撞上（同一轮两张卡都动了同一格，或出卡后自己去档案页改了）
      return { ok: false, error: `这张卡出来之后，${说}。为了不盖掉，这次没保存——重新问一次再确认` };
    }
  }

  /*
    改渠道卡也核对（第二轮 AI A3）：卡上记着电话 / 备注的「现在」，期间人在渠道页刚改过要改的那一格，就不拿卡上的旧判断盖回去
  */
  if (p.kind === "update_channel" && input.现值) {
    const 渠道们 = await prisma.channel.findMany({ where: { name: p.channelName.trim() }, select: { phone: true, remark: true }, take: 2 });
    if (渠道们.length === 1) {
      const 号 = await 号码脱敏器();
      const 此刻 = { phone: 号(渠道们[0].phone ?? ""), remark: 渠道们[0].remark ?? "" };
      const 动过 = (["phone", "remark"] as const).filter((f) => p[f].trim() && f in input.现值! && 此刻[f] !== input.现值![f]);
      if (动过.length) {
        const 说 = 动过.map((f) => `「${f === "phone" ? "电话" : "备注"}」已经是「${此刻[f] || "空"}」`).join("，");
        return { ok: false, error: `这张卡出来之后，${说}。为了不盖掉，这次没保存——重新问一次再确认` };
      }
    }
  }

  // 商机卡（add_opportunity）：建议工具 propose_opportunity 2026-11-11 已删，老对话存档里的卡点确认也一律走这句（原来 只用项目 才拦，企业版恒真）
  if (p.kind === "add_opportunity") return { ok: false, error: "这里商机是项目的一个阶段：请到项目页把它推到商机阶段" };
  if (只用项目 && p.kind === "add_contract") return { ok: false, error: "这里成交记在项目上：请到项目页把它推到成交" };

  /** 提示 进 message（推话 + 短话）；短话 单独给卡上落印那一行（推话卡上走 推进） */
  let done: { ok: true; 附件去处?: 附件去处; 项目?: string; 提示?: string; 首条附件票?: 首条附件票; 推进?: string; 短话?: string; 未计入?: string; AI复核中?: true } | { ok: false; error: string; 回收站号?: { 类型: string; 值: string }; 公海号?: { 类型: string; 值: string }; 公海销售号?: { 类型: string; 值: string; 客户id: string }; 无效号?: { 类型: string; 值: string }; 同事号?: 同事号; 在推个数?: number; 后售?: true; 我名下客户?: 我名下客户; 挂靠?: 撞号露出; 名称确认?: string; 缺联系人?: 缺联系人 };
  let 撤销: 撤销凭据 | undefined;
  let 下步: 下一步撤记 | undefined; // 写进项目下一步的撤回（T-1463）：改前值记在下面那条留痕里
  let 写了: Proposal = p; // 回执、日志按它说：改档案只留真变了的格（T-1497）
  if (只用项目 && p.kind === "add_lead") {
    done = await 建成项目(p, me, 要传附件, 记到客户, 确认, 首联);
  } else if (p.kind === "update_customer") {
    const 前 = await 库里值(p.customerId), 认 = p.changes.map((x) => (x.field === "remark" ? { ...x, value: 备注认回(x.value, 前.remark ?? "") } : x));
    if (认.some((x) => x.value === null)) return { ok: false, error: 认不回话 };
    done = await 改档案(p.customerId, 认 as typeof p.changes, 确认);
    if (done.ok) 写了 = { ...p, changes: 真变了的(p.changes, 前, await 库里值(p.customerId)) };
    if (写了.kind === "update_customer" && done.ok && !写了.changes.length) return { ok: false, error: 没变话 };
  } else if (p.kind === "add_contract") {
    const r = await saveContract({
      customerId: p.customerId,
      amount: p.amount,
      currency: p.currency || undefined,
      signedAt: new Date(p.signedAt),
      remark: p.remark || null,
    });
    done = r.ok ? { ok: true } : { ok: false, error: "error" in r ? r.error : "签约没能保存" };
  } else if (p.kind === "update_channel") {
    done = await 改渠道(p, input.kind === "update_channel" && input.现值?.remark !== undefined);
  } else if (p.kind === "set_status") {
    // 改之前记下原值：撤销就是把它改回去
    const 原 = await prisma.customer.findUnique({ where: { id: p.customerId }, select: { followStatus: true, decisionStatus: true } });
    done = await patchCustomer(p.customerId, p.field, p.to);
    if (done.ok && 原) 撤销 = { kind: "set_status", customerId: p.customerId, field: p.field, to: 原[p.field], 改成: p.to };
  } else if (p.kind === "add_followup") {
    /*
      企业版沟通必须挂项目（11-17 客户定，同客户页记沟通）：卡上选了项目就挂它；没选时我能记的在推项目只有一个就挂它，
      几个就让人在卡上选（不猜），一个都没有就拦下、说先建项目。规矩全在 saveFollowUp（lib/project/follow-needs-project.ts），这里只把卡上选的交过去
    */
    const r = await saveFollowUp({
      ...(只用项目 && p.projectId ? { projectId: p.projectId } : {}), ...(p.售后回访 ? { 售后回访: true } : {}),
      customerId: p.customerId,
      type: p.type,
      ...(p.method ? { method: p.method } : {}),
      title: p.title || null,
      content: p.content,
      status: "已完成",
      occurredAt: p.occurredAt, 不在客户页: true, ...(来源 ? { 直写: true } : {}), ...(p.contactId ? { contactId: p.contactId } : {}),
    });
    // 记上了、顺带把项目按必填推了一格：卡上落印那句带上推到哪（不悄悄推，11-20）；撤销只删这条沟通、推回不去，照实说
    const 推话 = r.ok ? 自动推进话of(r) : null;
    // 这条不算有效沟通（超时未跟进计时中的线索 E-259 / 客户三态 C12）：卡上落印那句一起说（「已保存」那半句卡上已经有了）
    const 短话 = r.ok ? 短沟通话of(r)?.replace(/^已保存。/u, "") : null;
    const 提示 = [推话, 短话].filter(Boolean).join("；");
    done = r.ok ? { ok: true, ...(提示 ? { 提示 } : {}), ...(推话 ? { 推进: `${推话}（撤销这条沟通不会把进程退回去）` } : {}), ...(短话 ? { 短话 } : {}), ...(未计入of(r) ? { 未计入: 未计入of(r) as string } : {}), ...(r.AI复核中 ? { AI复核中: true as const } : {}), ...(r.挂到 && !来源 ? { 画像待补: { 项目: r.挂到, 跟进: r.id } } : {}) } : { ok: false, error: r.error, ...(缺联系人of(r) ? { 缺联系人: 缺联系人of(r)! } : {}) };
    if (r.ok) 撤销 = { kind: "add_followup", customerId: p.customerId, id: r.id };
  } else if (p.kind === "add_plan") {
    const 挂 = p.projectId || 同批项目 || 来源项目, 默认钟点 = (input as { 默认钟点?: string }).默认钟点; /* 重新校验会去掉这个记号 */ // T-1360：客户计划上记出自哪个项目；说不清是哪个就不带，对不上不拦
    done = 回访项目 ? await 拦同刻(me, { 客户: p.customerId, 方式: p.method, 刻: 计划时间转下一步(p.plannedAt), 挂: 回访项目, 标题: 要核标题({ ...p, 默认钟点 }), 不拦: 同批多张 || 同批已占客户.includes(p.customerId) }, () => 记回访计划(me, p, 回访项目)) : await 落计划卡(me, { ...p, 默认钟点, projectId: p.projectId || 同批项目, 挂 }, 只用项目, (另) => 第二笔(另, () => savePlan({ customerId: p.customerId, subject: 另?.subject ?? p.subject, plannedAt: 另?.plannedAt ?? p.plannedAt, method: 另?.方式 ?? p.method, ...(另?.项目 ?? 挂 ? { tagProjectId: 另?.项目 ?? 挂, 项目带的: true } : {}) })), new Date(), 同批已占客户, 同批多张); if (done.ok && "撤记" in done) 下步 = done.撤记 as 下一步撤记; // 项目模式有进行中项目写项目下一步，否则照旧写客户计划（T-0563）；原来那件另记时挂它自己的项目
  } else if (p.kind === "add_lead") {
    const r = await saveLead({ name: p.name, contact: p.contact || null, phone: p.phone || null, source: p.source, status: p.status, remark: p.remark || null });
    done = !r.ok ? { ok: false, error: r.error } : { ok: true, ...(有规矩("首页和外壳") && r.id ? { 附件去处: { leadId: r.id } } : {}) };
  } else {
    // 项目类卡在函数开头已转走，到这里说明种类对不上
    done = { ok: false, error: "这张卡的种类不认识" };
  }
  if (!done.ok) return done;

  const summary = summarizeApplied(c.name ? { ...写了, customerName: c.name } : 写了, b.customer, b);
  // 记跟进卡：把建出来的那条跟进 id 记进留痕，撤销时凭它认「这条是 AI 卡建的」（凭据是前端带回来的，多进程下内存里那张表也认不全）
  const 留号 = await recordAudit({ user: me, action: "ai_apply", entity: "Ai", entityId: p.kind, summary, detail: { 对象: c.name || p.customerName, 理由: p.reason, 卡: p.id, ...留痕带号(撤销), ...(来源 ? { 来源 } : {}), ...(撤销?.kind === "add_followup" ? { 跟进: 撤销.id } : {}), ...(下步 ? { 下一步撤销: { ...下步, 时: Date.now(), 卡键: 卡写记号.getStore()?.key } } : {}) } });
  if (下步 && 留号 && p.kind === "add_plan") 撤销 = { kind: "next_step", customerId: p.customerId, projectId: 下步.项目, 号: 留号 };
  if (留号 && 撤销?.kind === "set_status") 撤销 = { ...撤销, 号: 留号 }; // 两次改成同一个值时认得出撤的是哪次（T-1559）；下面回给卡上的那句按看的人打码；上面留痕照存原名（T-1099）
  const 打 = await 名字打码器(me.id);
  const 回话 = 打.要打 && c.name ? summarizeApplied({ ...写了, customerName: 打.名(c.name, c.id) }, b.customer, b) : summary;
  const 话 = 回话.replace("确认 AI 建议：", "已") + (done.提示 ? `；${done.提示}` : "");
  return { ok: true, message: 话, 撤销, ...(p.kind === "update_customer" ? { 结果话: 回话.replace("确认 AI 建议：", "") } : {}), ...(done.附件去处 ? { 附件去处: done.附件去处 } : {}), ...("画像待补" in done && done.画像待补 ? { 画像待补: done.画像待补 as { 项目: string; 跟进: string } } : {}), ...(done.项目 ? { 项目: done.项目 } : {}), ...(done.项目 && p.kind === "add_plan" && done.提示 ? { 项目话: done.提示 } : {}), ...("退回" in done && done.退回 ? { 退回: true as const } : {}), ...("点名" in done && done.点名 ? { 点名: done.点名 as string } : {}), ...(done.首条附件票 ? { 首条附件票: done.首条附件票 } : {}), ...(done.推进 ? { 推进: done.推进 } : {}), ...(done.短话 ? { 提示: done.短话 } : {}), ...(done.未计入 ? { 未计入: done.未计入 } : {}), ...(done.AI复核中 ? { AI复核中: true as const } : {}) };
}

/**
 * 撤回刚确认的那张卡。凭据是前端带回来的，和卡片一样不可信：
 * 只认上面两种形状，而且照样走原有的删除 / 改状态动作——权限、留痕、「最近跟进」重算都在那里面。
 */
/** 这条跟进是不是这个人确认 AI 记跟进卡时建的：认 ai_apply 留痕里记下的跟进 id（时间只往建它之后一会儿找，走 at 索引） */
async function AI卡建的跟进(userId: string, f: { id: string; createdAt: Date }): Promise<boolean> {
  const 有 = await prisma.auditLog.findFirst({
    where: { action: "ai_apply", entity: "Ai", entityId: "add_followup", userId, at: { gte: new Date(f.createdAt.getTime() - 60_000) }, detail: { contains: `"跟进":${JSON.stringify(f.id)}` } },
    select: { id: true },
  });
  return !!有;
}

/** 补画像撤销的结果：退了哪几项、哪几项写入后又改过没退、是不是整张都回到旧值了（卡才回到「等你确认」） */
export type 撤销结果 = { ok: true; /** 撤沟通时连带退自动填入的那句 */ 另说?: string; 退了?: string[]; 没退?: { 键: string; 名: string; 说明?: string }[]; 全退?: boolean } | { ok: false; error: string; /** 补画像逐项退：结构化原因，卡按它标这一项的去向 */ 原因?: "改过" | "已退"; 说明?: Record<string, string> };

/** 项们：只给补画像卡——只退这几项（键）；不传 = 整卡撤销 */
export async function undoProposal(u: 撤销凭据, 项们?: string[]): Promise<撤销结果> {
  const me = await requireUser();
  if (u?.kind === "payment_add") {
    // 只删这个项目下的那一笔：凭据里的 id 对不上项目就不动；删走 删回款（权限、留痕都在里面）
    const 笔 = await prisma.entProjectPayment.findFirst({ where: { id: String(u.id), projectId: String(u.projectId ?? "") }, select: { id: true, project: { select: { name: true } } } });
    if (!笔) return { ok: false, error: (await 撤销转走话(me, u)) ?? "那笔回款已经不在了，可能已被删掉" };
    const 删 = await 项目动作口.删回款(笔.id);
    if (!删.ok) return { ok: false, error: (await 撤销转走话(me, u)) ?? ("error" in 删 && typeof 删.error === "string" ? 删.error : "没删成") };
    await 删卡记号(me.id, 笔.id);
    放掉凭据(me.id, u);
    await recordAudit({ user: me, action: "ai_undo", entity: "Ai", entityId: u.kind, summary: `撤销 AI 建议：项目「${笔.project?.name ?? ""}」的一笔回款`, detail: { 撤: 撤键(u) } });
    return { ok: true };
  }
  if (u?.kind === "project_profile") {
    // 留痕（谁撤的、什么时候、哪几项从什么退回什么）已经在改回去的同一个事务里写了，这里不再另记
    const 撤 = await 撤回画像卡(me, u, 项们);
    if (!撤.ok) return 撤;
    if (撤.全退) { 放掉凭据(me.id, u); await 画像卡撤了(me.id, u); }
    return { ok: true, 退了: 撤.退了.map((x) => x.键), 没退: 撤.没退, 全退: 撤.全退 };
  }
  if (u?.kind === "next_step") {
    const 撤 = await 撤下一步(me, u);
    if (撤.ok) 放掉凭据(me.id, u);
    return 撤;
  }
  const 名行 = await prisma.customer.findUnique({ where: { id: String(u?.customerId ?? "") }, select: 显名列 });
  // 看不到客户、记在自己负责的项目上的那条（T-0808）：叫项目名；本人、10 分钟内、AI 卡建的下面照核
  const 自己的 = !名行 && u?.kind === "add_followup" ? await 自己项目上我记的(me, String(u.customerId ?? ""), String(u.id ?? "")) : null;
  const 名 = 名行 ? { name: 全称或显名(名行) } : 自己的;
  const 取 = <T,>(f: () => Promise<T>) => (自己的 ? 看全部(f) : f()); let 另说: string | undefined;
  if (!名) return { ok: false, error: (u?.kind === "add_followup" && (await 撤不了的话(me, String(u.customerId ?? ""), String(u.id ?? "")))) || (await 撤销转走话(me, u)) || "这条记录已被删除，没法撤销" };

  if (u.kind === "add_followup") {
    // 只删这位客户名下的那一条：凭据里的 id 对不上客户就不动
    const f = await 取(() => prisma.followUp.findFirst({ where: { id: String(u.id), customerId: u.customerId }, select: { id: true, ownerId: true, createdAt: true } }));
    if (!f) return { ok: false, error: "那条跟进已经不在了，可能已被删掉" };
    // 企业版 P-沟通-01（11-09）：本人撤销沟通去掉了，AI 卡片撤销单独判定——本人记的、10 分钟内；放行只给这一条
    if (有规矩("首页和外壳") && !卡片刚记的能撤(me, f)) return { ok: false, error: 卡片撤销过时话 };
    // 企业版：只撤 AI 卡确认时建的那条（审核 11-18 权限 P2-8）。凭据里的 id 换成自己 10 分钟内手记的那条，绕不过 P-沟通-01「删沟通只给管理」
    if (有规矩("首页和外壳") && !(await AI卡建的跟进(me.id, f))) return { ok: false, error: "这条跟进不是 AI 卡片记的，撤不了；要删请找管理" };
    // 企业版（P9）删跟进是软删、进回收站（10-29 起撤销也一样，不再真删）：点错了撤销，30 天内老板还能在回收站恢复
    const 删 = await 取(() => 卡片撤销放行(f.id, () => deleteFollowUp(f.id, u.customerId)));
    if (!删.ok) return 删;
    await 删卡记号(me.id, f.id); 另说 = await 退这条自动填的(me, f.id);
  } else if (u.kind === "set_status" && (u.field === "followStatus" || u.field === "decisionStatus")) {
    /*
      2026-10-04 J-172：先核对现在还是不是卡片改成的那个值。原来直接写回原值——确认之后同事改成了「已签约」，
      点撤销会悄悄盖回去。凭据里没有「改成」（老凭据 / 被人改过）也一样不动：核对不了就不撤。
    */
    const 现在 = await prisma.customer.findUnique({ where: { id: u.customerId }, select: { followStatus: true, decisionStatus: true } });
    if (typeof u.改成 !== "string" || 现在?.[u.field] !== u.改成) {
      return { ok: false, error: "确认之后又改过，没撤（撤回去会盖掉后来那次改动）" };
    }
    const r = await patchCustomer(u.customerId, u.field, String(u.to ?? "")); if (r.ok) await 删卡记号(me.id, 状态记录(u.customerId, u.field), u.号);
    if (!r.ok) return r;
  } else {
    return { ok: false, error: "这张卡不支持撤销" };
  }
  放掉凭据(me.id, u);
  await recordAudit({ user: me, action: "ai_undo", entity: "Ai", entityId: u.kind, summary: `撤销 AI 建议：${名.name}的${u.kind === "add_followup" ? "一条跟进" : "状态改动"}`, detail: { 撤: 撤键(u) } });
  return { ok: true, ...(另说 ? { 另说 } : {}) };
}
