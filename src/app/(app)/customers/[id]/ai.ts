"use server";

import { 给AI日期 } from "@/lib/ai-date";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { 无负责人占位名 } from "@/lib/pool";
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { 项目下一步提示段 } from "@/lib/project/next-step-ai";
import { recordAiUse, 简报名 } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { sanitizeBrief, type CustomerBrief } from "@/lib/ai-draft";
import { dayjs, 现在带周几 } from "@/lib/utils";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import { getBusiness } from "@/lib/business";
import { statusLabel, 外贸精简 } from "@/lib/business-config";
import { formatTimeline } from "@/lib/ai-context";
import { stepStart, stepDone, type Emit } from "@/lib/ai-steps";
import type { BriefRecord } from "@/lib/ai-draft";
import { 签约合计 } from "@/lib/money-db";
import { 合计文字 } from "@/lib/currency";
import { AI客户输入错误, AI文本输入错误 } from "@/lib/ai-input";
import { 取简报材料 } from "./brief-load";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 全称或显名 } from "@/lib/biz-core/customer-title";
import { 备注打码 } from "@/lib/biz-core/name-mask";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/biz-core/credit-meter";

/**
 * AI 只起草、不落库：这个 action 不写业务表。跟进速记的解析在 actions/follow-draft-actions.ts。
 *
 * 简报**只在这里扣**——/api/ai/stream 的 brief 那一支直接调它，路由那边不再另扣。
 */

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
  return 计量回执(计量调用({ 入口: "ai-brief", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-brief") }, () => 生成简报(input, emit)));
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

  const 材料 = await 取简报材料(user, input.customerId);
  if (材料.状 === "无客户") return { ok: false, error: `${b.customer}不存在` };
  if (材料.状 === "无沟通") {
    const 别线话 = await 材料.口.沟通空话(材料.customerId, 材料.可见跟进, 0);
    return { ok: false, error: `该${b.customer}${别线话 ?? "还没有任何沟通记录"}，暂时没有可提炼的内容` };
  }
  const { customer, 看的, followUps, 打名, 打, 抹, 金额遮, 下一步们, 推荐人名 } = 材料;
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
    ? 看的.tasks.map((t) => `- ${打(t.title)}${t.dueAt ? `（截止 ${给AI日期(scheduleValue(t.dueAt, t.dueOn), { 钟点: !t.dueOn })}）` : ""}`).join("\n")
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
