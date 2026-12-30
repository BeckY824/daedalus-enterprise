"use server";

import { 改写粘贴聊天 } from "@/lib/ask-chat-file";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { AI可读沟通, 别线计划们 } from "@/lib/enterprise/pool-line-ai";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { 无负责人占位名 } from "@/lib/pool";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { 取AI项目下一步, 项目下一步合起来, 项目下一步提示段 } from "@/lib/project/next-step-ai";
import { recordAiUse, 简报名 } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { sanitizeFollowUpDraft, sanitizeBrief, type FollowUpDraft, type CustomerBrief } from "@/lib/ai-draft";
import { dayjs, 现在带周几 } from "@/lib/utils";
import { FOLLOW_TYPE_MAP, FOLLOW_STATUSES, DECISION_STATUSES } from "@/lib/constants";
import { getBusiness } from "@/lib/business";
import { statusLabel, 外贸精简, type BusinessConfig } from "@/lib/business-config";

/**
 * 状态取值写给模型时带上显示名：`已演示（值：已试听）`。
 * 库里存的是值、界面上写的是显示名——只给一边，模型要么用错词说话，要么写回来的值落不了库。
 */
function 取值表(b: Pick<BusinessConfig, "statusLabels">, 值们: readonly string[]): string {
  return 值们.map((v) => (statusLabel(b, v) === v ? v : `${statusLabel(b, v)}（值：${v}）`)).join("/");
}
import { formatTimeline } from "@/lib/ai-context";
import { stepStart, stepDone, type Emit } from "@/lib/ai-steps";
import type { BriefRecord } from "@/lib/ai-draft";
import { 带额度 } from "@/lib/tenant/ai-allowance";
import { 带币种, 签约合计 } from "@/lib/money-db";
import { 合计文字 } from "@/lib/currency";
import { AI客户输入错误, AI文本输入错误 } from "@/lib/ai-input";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 名字打码器, 备注打码 } from "@/lib/enterprise/name-mask";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 抹金额 } from "@/lib/ai-card-money";

/**
 * AI 只起草、不落库：这两个 action 都不写业务表。
 * 速记解析的结果回到表单由人核对后走原有的 saveFollowUp / saveTask / savePlan，
 * 保证 AI 辅助的写入和手工写入走完全相同的校验与留痕路径。
 *
 * 两个都套了 带额度（lib/tenant/ai-allowance.ts）：托管版各占一次 AI 次数，没给出结果的那次退回去。
 * 简报**只在这里扣**——/api/ai/stream 的 brief 那一支直接调它，路由那边不再另扣。
 */

/* ---------------- 跟进速记 ---------------- */
export async function parseFollowUpDraft(input: {
  customerId: string;
  text: string;
}): Promise<{ ok: true; draft: FollowUpDraft } | { ok: false; error: string }> {
  const error = AI客户输入错误(input) ?? AI文本输入错误(input?.text, 5, 5000, "内容太短，AI 没有可整理的信息");
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 带额度("parse", () => 计量回执(计量调用({ 入口: "ai-parse", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-parse") }, () => 解析速记(input))));
}

async function 解析速记(input: {
  customerId: string;
  text: string;
}): Promise<{ ok: true; draft: FollowUpDraft } | { ok: false; error: string }> {
  const user = await requireUser();
  const b = await getBusiness();
  // 别线公海客户（公海按业务线开着）：不读档案、不起草；被拒的这一问不占调用频率，放在扣次数之前（同 生成简报）
  if (await 别线公海只读(user, input.customerId)) return { ok: false, error: `${b.customer}不存在` };
  const wait = consumeUserAiQuota(user);
  if (wait !== null) return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再试` };

  const text = input.text.trim();
  if (text.length < 5) return { ok: false, error: "内容太短，AI 没有可整理的信息" };
  if (text.length > 5000) return { ok: false, error: "内容过长（超过 5000 字），请分段录入" };

  // WhatsApp 导出的消息头日期先换成年-月-日，按文件里写的读（T-1643）；原文照旧由页面留着
  const 进模型 = 改写粘贴聊天(text, undefined).问;

  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
    select: {
      // 提示词里叫这位：全称或显名（11-19 客户名称选填）
      ...显名列,
      school: true,
      grade: true,
      contacts: { select: { id: true, name: true, position: true } },
    },
  });
  if (!customer) return { ok: false, error: `${b.customer}不存在` };

  const 打名 = await 名字打码器();
  const contactLines = customer.contacts.length
    ? customer.contacts.map((c) => `  - ${c.id}：${打名.名(c.name, input.customerId)}${c.position ? `（${c.position}）` : ""}`).join("\n")
    : "  （无）";

  const prompt = `现在时间：${现在带周几()}
${b.customer}：${打名.名(全称或显名(customer), input.customerId)}${[customer.school, customer.grade].filter(Boolean).length ? `（${[customer.school, customer.grade].filter(Boolean).join(" · ")}）` : ""}
该${b.customer}的联系人（contactId：姓名）：
${contactLines}

【销售的原话】
"""
${进模型}
"""

原话有两种可能：销售自己的口头转述，或直接粘贴的微信聊天记录（含双方多条消息、
可能带昵称和时间戳）。是聊天记录时：分清哪些话是销售说的、哪些是${b.customer}一方说的，
提炼整段对话的要点作为 content，type 用 SMS，occurredAt 取对话中最后一条的时间。

请把原话整理成 CRM 跟进记录，输出严格 JSON，结构如下：
{
  "followUp": {
    "type": "PHONE",
    "title": "一句话概括（可为空字符串）",
    "content": "整理后的沟通要点",
    "status": "已完成",
    "durationMinutes": 20,
    "occurredAt": "YYYY-MM-DD HH:mm",
    "contactId": null
  },
  "tasks": [{ "title": "销售自己接下来要做的事", "dueAt": "YYYY-MM-DD HH:mm" }],
  "plan": { "subject": "下次沟通主题", "plannedAt": "YYYY-MM-DD HH:mm", "method": "电话沟通" },
  "followStatusSuggestion": null,
  "decisionStatusSuggestion": null
}

字段规则：
- type 取值：PHONE 电话 / MEETING 线上会议 / VISIT 上门拜访 / EMAIL 邮件 / WHATSAPP WhatsApp 上的聊天（含语音消息） / WECHAT 微信或企业微信上的聊天（含语音） / SMS 短信等别的文字消息 / TASK 跟进任务 / REMIND 跟进提醒 / OTHER 其他
- content：以销售第一人称整理沟通要点，只保留原话里的事实，禁止编造与发挥
- durationMinutes：原话明确提到时长才填（分钟数），否则 null
- 时间一律写成「YYYY-MM-DD HH:mm」；相对时间基于现在时间换算（"下周三晚上"→下周三 19:00；上午按 10:00、下午按 15:00、晚上按 19:00 估）
- occurredAt 是这次沟通发生的时间，原话没提就 null
- tasks：销售自己要做的事，最多 5 条；没有就 []
- plan：下一次与${b.customer}的沟通安排，没有就 null；method 取值：电话沟通/线上会议/上门拜访/邮件沟通/微信沟通
- followStatusSuggestion：仅当原话显示销售推进有明显变化时给，取值：${取值表(b, FOLLOW_STATUSES)}，否则 null
- decisionStatusSuggestion：仅当${b.customer}决策阶段有明显变化时给，取值：${取值表(b, DECISION_STATUSES)}，否则 null
- contactId：只在原话能明确对应到上面列表中的某一项时填其 id，否则 null`;

  try {
    // 速记要读联系人再换算时间，推理模型偶尔会超过 60 秒；且记录页打开时简报可能正在并发跑
    // feature 只进成本账（运营台「哪块烧得最凶」按它分组），不影响请求
    const raw = await chatJSON(prompt, { timeoutMs: 120_000, feature: "parse" });
    const draft = sanitizeFollowUpDraft(raw, {
      contactIds: customer.contacts.map((c) => c.id),
      // 企业版只用项目：跟进不挂商机（商机表由 legacy-cleanup 清空），模型给了也丢掉
      opportunityIds: [],
    });
    // 解析本身不写业务数据，但按「AI 动了什么都可追溯」的口径留一条使用痕迹
    await recordAiUse(user, "parse", `AI 解析跟进速记（${b.customer}「${全称或显名(customer)}」，识别为${FOLLOW_TYPE_MAP[draft.followUp.type]?.label ?? draft.followUp.type}）`, input.customerId);
    return { ok: true, draft };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "AI 解析失败，请稍后重试" };
  }
}

/* ---------------- 临战简报 ---------------- */

type 简报回执 = { ok: true; brief: CustomerBrief; records: BriefRecord[] } | { ok: false; error: string };

export async function generateBrief(input: {
  customerId: string;
  /** 销售此刻想问的具体问题（来自首页提问）。给了就让「这次建议谈」围绕它回答 */
  question?: string;
}, emit?: Emit): Promise<简报回执> {
  const error = AI客户输入错误(input) ?? (input?.question === undefined ? null : AI文本输入错误(input.question, 0, 200, ""));
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 带额度("brief", () => 计量回执(计量调用({ 入口: "ai-brief", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-brief") }, () => 生成简报(input, emit))));
}

async function 生成简报(input: {
  customerId: string;
  question?: string;
}, emit?: Emit): Promise<简报回执> {
  const user = await requireUser();
  const b = await getBusiness();
  // 别线公海客户（公海按业务线开着）：只给名，不读记录、不进简报；被拒的这一问不扣 AI 次数，所以放在扣次数之前
  if (await 别线公海只读(user, input.customerId)) return { ok: false, error: `${b.customer}不存在` };
  const wait = consumeUserAiQuota(user);
  if (wait !== null) return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再试` };
  stepStart(emit, "load", "读取记录");

  // 企业版：挂在我看不到的项目上的沟通不进简报（同客户页沟通记录，审核 11-18 权限 P1-5）
  const 可见跟进 = await 客户跟进可见条件(user, input.customerId);
  const 口 = await 开AI口(user); // 同事写在别线公海项目上的先排掉再取，不然占了名额、自己更早写的出不来（T-0803）
  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
    include: {
      salesOwner: { select: { name: true } },
      referrerCustomer: { select: { id: true, name: true } },
      channel: { select: { name: true } },
      contracts: { select: { amount: true, signedAt: true, ...带币种.签约 } },
      // 外贸档案（2026-10-05）：简报里写国家和来源
      extra: { select: { country: true, source: true } },
      tasks: { where: { done: false }, select: { title: true, dueAt: true, dueOn: true }, orderBy: { dueAt: { sort: "asc", nulls: "last" } } },
      plans: { where: { done: false }, select: { id: true, subject: true, plannedAt: true, plannedOn: true, method: true, ownerId: true } },
      followUps: {
        where: 口.沟通({}, 可见跟进),
        orderBy: { occurredAt: "desc" },
        take: 30,
        select: {
          id: true,
          ownerId: true,
          type: true,
          title: true,
          content: true,
          occurredAt: true,
          duration: true,
          owner: { select: { name: true } },
          source: { select: { text: true } },
        },
      },
    },
  });
  if (!customer) return { ok: false, error: `${b.customer}不存在` };
  // 挂在别线公海项目上的（T-0803）：同事的计划不进简报，留下的沟通是自己写的、打码
  customer.followUps = await AI可读沟通(user, customer.followUps, customer.id);
  const 别线计划 = await 别线计划们(user, customer.plans);
  customer.plans = customer.plans.filter((p) => !别线计划.has(p.id));
  if (customer.followUps.length === 0) {
    const 别线话 = await 口.沟通空话(customer.id, 可见跟进, 0);
    return { ok: false, error: `该${b.customer}${别线话 ?? "还没有任何沟通记录"}，暂时没有可提炼的内容` };
  }

  // 时间线倒序给太多没意义，取最近 30 条、每条内容截断，控制 prompt 体量。
  // 不携带电话号码等联系方式——简报用不上，最小上下文原则。
  // 公海客户：时间线、原文摘录、备注、待办、计划里写的号码也打公海码（E-628 三 审查必改 1）
  const 公 = (await 在公海的客户们([customer.id])).has(customer.id);
  // 企业版：这位客户名下「进行中有下一步」的项目（客户级计划之外的另一份下一步，联动-B）；看不到的项目由带限定的 prisma 挡掉
  const 下一步们 = 项目下一步合起来(await 取AI项目下一步({ 我: { id: user.id, role: user.role }, now: new Date(), customerId: input.customerId }));
  // 看不到金额的人（E-1266，判断同战前速览）：送模型的材料、回界面的摘录里钱数都抹掉
  const 金额遮 = await 客户材料金额遮(user, customer.id, customer.followUps.map((f) => f.id), 下一步们.map((p) => p.projectId));
  const 抹 = <T extends string | null | undefined>(x: T): T => (金额遮 ? 抹金额(x) : x);
  const 打 = <T extends string | null | undefined>(x: T): T => 公海文字打码(抹(x), 公);
  // 推荐人在公海：名字整串是号码的按公海码打（E-628）
  const 推荐人 = customer.referrerCustomer;
  const 打名 = await 名字打码器();
  const 推荐人名 = 推荐人 ? 打名.名(公海名打码(推荐人.name, (await 在公海的客户们([推荐人.id])).has(推荐人.id)), 推荐人.id) : null;
  // 喂给模型和回给看的人的用打过码的这份；使用痕迹落库仍取 customer 原名
  const 看的 = 打名.深(customer, customer.id, 打名.全藏);
  const followUps = 看的.followUps.map((f) => ({ ...f, title: 打(f.title), content: 打(f.content), source: f.source ? { ...f.source, text: 打(打名.纯教练 && f.ownerId !== 打名.纯教练 ? 正文号打码(f.source.text) : f.source.text) } : f.source }));
  const timeline = formatTimeline(followUps, { numbered: true });
  const question = input.question?.trim().slice(0, 200);
  const records: BriefRecord[] = followUps.map((f, i) => ({
    n: i + 1,
    id: f.id,
    date: dayjs(f.occurredAt).format("MM-DD"),
    label: FOLLOW_TYPE_MAP[f.type]?.label ?? f.type,
    excerpt: (f.source?.text ?? f.content).slice(0, 160),
  }));
  const sourceCount = customer.followUps.filter((f) => f.source?.text).length;
  stepDone(
    emit,
    "load",
    "读取记录",
    [`${customer.followUps.length} 条跟进`, sourceCount ? `${sourceCount} 段原文` : null, customer.plans[0] ? "1 条计划" : null].filter(Boolean).join(" · "),
  );
  const 名 = 简报名();
  stepStart(emit, "think", question ? "围绕问题重读" : `生成${名}`);

  const taskLines = 看的.tasks.length
    ? 看的.tasks.map((t) => `- ${打(t.title)}${t.dueAt ? `（截止 ${dayjs(scheduleValue(t.dueAt, t.dueOn)).format(t.dueOn ? "MM-DD" : "MM-DD HH:mm")}）` : ""}`).join("\n")
    : "（无）";
  const 项目们 = 下一步们.map((p) => ({ ...p, 项目: 抹(p.项目), 下一步: 打(p.下一步) })); // 号码照公海同口径打码
  const 项目段 = 项目下一步提示段(项目们);
  const plan = earliestScheduled(看的.plans, p => scheduleOrder(p.plannedAt, p.plannedOn), 1)[0];
  // 按币种写（不换汇）：「US$ 3,200 · ¥ 19,800」
  const 已签 = 签约合计(customer.contracts).filter((x) => x.合计 > 0);
  const 已签话 = 金额遮 ? "[金额]" : 合计文字(已签);

  const prompt = `现在时间：${现在带周几()}
你要为${customer.salesOwner.name === 无负责人占位名 ? "接手的销售" : `销售「${customer.salesOwner.name}」`}生成联系${b.customer}前的一页简报。

【${b.customer}档案】
姓名：${全称或显名(看的)}
${b.fields.school}/${b.fields.grade}/${b.fields.major}：${[customer.school, customer.grade, customer.major].filter(Boolean).join(" / ") || "未填"}
跟进状态：${statusLabel(b, customer.followStatus)}；决策状态：${statusLabel(b, customer.decisionStatus)}
${外贸精简(b)
  // 外贸模版不摆推荐人、预计签约（2026-10-05）：给模型的也不写，免得简报里出现「预计签约未定」这种界面上没有的东西
  ? `国家：${customer.extra?.country ?? "未填"}；来源：${customer.extra?.source ?? "未填"}
已下单金额：${已签.length ? 已签话 : "还没有订单"}`
  : `推荐来源：${推荐人名 ?? 看的.channel?.name ?? "无记录"}
预计签约：${customer.expectedSignOn ?? (customer.expectedSignAt ? dayjs(customer.expectedSignAt).format("YYYY-MM-DD") : "未定")}；已签约金额：${已签.length ? 已签话 : "未签约"}`}
备注：${备注打码(打名, 打(看的.remark), input.customerId) || "（无）"}

【未完成的待办】
${taskLines}

【下次跟进计划】
${plan ? `${dayjs(scheduleValue(plan.plannedAt, plan.plannedOn)).format(plan.plannedOn ? "YYYY-MM-DD" : "YYYY-MM-DD HH:mm")} ${plan.method}：${打(plan.subject)}` : "（未安排）"}

${项目段}【跟进时间线（新→旧，最近 ${customer.followUps.length} 条，每条前面的 [编号] 是它的引用号；带「原文」的是当时的聊天记录原话）】
${timeline}
${question ? `\n【销售此刻的问题】\n${question}\n` : ""}
请输出严格 JSON：
{
  "story": "这个${b.customer}的完整故事线：怎么来的、聊过什么、态度如何演变，120 字以内",
  "current": "现在卡在哪、上次聊到哪，60 字以内",
  "talkingPoints": ["${question ? "针对销售的问题给出的具体建议" : "这次建议谈的要点"}，3~5 条，每条 40 字以内，具体可执行"],
  "risks": ["风险信号，0~3 条，每条 40 字以内；没有就给空数组"]
}

规则：只基于上面提供的记录提炼，禁止编造；用给销售看的口语化中文；结论要具体（有原文就引用${b.customer}的原话），不要空话套话。current、talkingPoints、risks 里每条说法都要在句末标出依据的记录编号，格式如 [2] 或 [2][5]，编号只能来自上面的时间线；story 不用标。${question ? `\n销售问了具体问题，talkingPoints 必须直接回答这个问题，story 与 current 照常。` : ""}`;

  try {
    // 简报要读整条时间线还要标引用，推理模型常常要想 60 秒以上；给到 120 秒
    const raw = await chatJSON(prompt, { timeoutMs: 120_000, feature: "brief" });
    stepDone(emit, "think", question ? "围绕问题重读" : `生成${名}`);
    await recordAiUse(user, "brief", `AI 生成${名}（${b.customer}「${全称或显名(customer)}」${question ? `，问题「${question.slice(0, 40)}」` : ""}）`, input.customerId);
    return { ok: true, brief: sanitizeBrief(raw), records };
  } catch (e) {
    // sanitizeBrief 的报错写死了「简报」，企业版换成这边的叫法
    return { ok: false, error: (e instanceof Error ? e.message : "简报生成失败，请稍后重试").replaceAll("简报", 名) };
  }
}
