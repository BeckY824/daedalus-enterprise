"use server";

import { 改写粘贴聊天 } from "@/lib/ask-chat-file";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { recordAiUse } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { sanitizeFollowUpDraft, type FollowUpDraft } from "@/lib/ai-draft";
import { 现在带周几 } from "@/lib/utils";
import { FOLLOW_TYPE_MAP, FOLLOW_STATUSES, DECISION_STATUSES } from "@/lib/constants";
import { getBusiness } from "@/lib/business";
import { statusLabel, type BusinessConfig } from "@/lib/business-config";
import { AI客户输入错误, AI文本输入错误 } from "@/lib/ai-input";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/biz-core/credit-meter";
import { 留草稿 } from "@/lib/enterprise/ai-draft-keep";

/**
 * AI 只起草、不落库：不写业务表。
 * 速记解析的结果回到表单由人核对后走原有的 saveFollowUp / saveTask / savePlan，
 * 保证 AI 辅助的写入和手工写入走完全相同的校验与留痕路径。
 */

/**
 * 状态取值写给模型时带上显示名：`已演示（值：已试听）`。
 * 库里存的是值、界面上写的是显示名——只给一边，模型要么用错词说话，要么写回来的值落不了库。
 */
function 取值表(b: Pick<BusinessConfig, "statusLabels">, 值们: readonly string[]): string {
  return 值们.map((v) => (statusLabel(b, v) === v ? v : `${statusLabel(b, v)}（值：${v}）`)).join("/");
}

export async function parseFollowUpDraft(input: {
  customerId: string;
  text: string;
}): Promise<{ ok: true; draft: FollowUpDraft; 卡号?: string } | { ok: false; error: string }> {
  const error = AI客户输入错误(input) ?? AI文本输入错误(input?.text, 5, 5000, "内容太短，AI 没有可整理的信息");
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 计量回执(计量调用({ 入口: "ai-parse", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-parse") }, () => 解析速记(input)));
}

async function 解析速记(input: {
  customerId: string;
  text: string;
}): Promise<{ ok: true; draft: FollowUpDraft; 卡号?: string } | { ok: false; error: string }> {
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
    // 原稿留底（T-1830）：记上了才带卡号回去，表单保存时交回来比对
    const { 卡号 } = await 留草稿<{ kind: string; content: string; 卡号?: string }>(user, { kind: "followup_form", content: draft.followUp.content });
    return { ok: true, draft, ...(卡号 ? { 卡号 } : {}) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "AI 解析失败，请稍后重试" };
  }
}
