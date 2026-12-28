"use server";

import { 风格要求, 话术上限, type 起草风格 } from "@/lib/draft-style";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { recordAiUse } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { getBusiness } from "@/lib/business";
import { statusLabel } from "@/lib/business-config";
import { formatTimeline } from "@/lib/ai-context";
import { 带额度 } from "@/lib/tenant/ai-allowance";
import { AI客户输入错误, AI文本输入错误 } from "@/lib/ai-input";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 名字打码器, 备注打码, 沟通打码 } from "@/lib/enterprise/name-mask";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { AI可读沟通 } from "@/lib/enterprise/pool-line-ai";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 抹金额 } from "@/lib/ai-card-money";

/**
 * 盯盘清单的「起草跟进」：给一条唤醒话术草稿。
 * AI 只起草——消息由销售自己复制到微信发出，系统不做任何触达。
 * 托管版要占一次 AI 次数（带额度，见 lib/tenant/ai-allowance.ts）。
 */
export async function draftWakeup(input: { customerId: string; reason: string; 风格?: 起草风格 }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const error = AI客户输入错误(input) ?? AI文本输入错误(input?.reason, 1, 1000, "请填写本次跟进原因");
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 带额度("wakeup", () => 计量回执(计量调用({ 入口: "ai-wakeup", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-wakeup") }, () => 起草唤醒话术(input))));
}

async function 起草唤醒话术(input: {
  customerId: string;
  reason: string;
  风格?: 起草风格;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireUser();
  const b = await getBusiness();
  // 别线公海客户（公海按业务线开着）：只给名，不读记录、不进话术；被拒的这一问不扣 AI 次数，所以放在扣次数之前（同客户页简报，P-公海-21）
  if (await 别线公海只读(user, input.customerId)) return { ok: false, error: `${b.customer}不存在` };
  const wait = consumeUserAiQuota(user);
  if (wait !== null) return { ok: false, error: `AI 调用太频繁，请 ${wait} 秒后再试` };

  // 企业版：挂在我看不到 / 被遮的项目上的沟通不进起草的上文（同客户页沟通记录，P-看-12、P-看-20）；不是企业版只用项目 = 不滤
  const 可见跟进 = await 客户跟进可见条件(user, input.customerId);
  const 口 = await 开AI口(user); // 同事写在别线公海项目上的先排掉再取最近几条（T-0803）
  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
    select: {
      // 提示词里叫这位：全称或显名（11-19 客户名称选填）
      ...显名列,
      grade: true,
      followStatus: true,
      decisionStatus: true,
      remark: true,
      followUps: {
        where: 口.沟通({}, 可见跟进),
        orderBy: { occurredAt: "desc" },
        take: 8,
        select: { id: true, ownerId: true, type: true, content: true, occurredAt: true, source: { select: { text: true } } },
      },
    },
  });
  if (!customer) return { ok: false, error: `${b.customer}不存在` };
  // 留下的别线行是自己写的：打码。一条都没剩时分清是真没跟进过，还是都在别线公海项目上
  customer.followUps = await AI可读沟通(user, customer.followUps, input.customerId);
  const 别线话 = await 口.沟通空话(input.customerId, 可见跟进, customer.followUps.length);
  // 公海里的客户（看得到的）：沟通正文、原文、备注里写的号码 / 微信号也打公海码再喂模型（同客户页简报）
  const 公 = (await 在公海的客户们([input.customerId])).has(input.customerId);
  const 金额遮 = await 客户材料金额遮(user, input.customerId, customer.followUps.map((f) => f.id)); // 看不到金额的人抹钱数（同智能总结）
  const 打 = <T extends string | null | undefined>(x: T): T => 公海文字打码(金额遮 ? 抹金额(x) : x, 公);
  const 名打 = await 名字打码器(user.id);
  const 跟进们 = 名打.深(customer.followUps.map((g) => 沟通打码(名打, g, input.customerId)), input.customerId).map((f) => ({ ...f, content: 打(f.content), source: f.source ? { ...f.source, text: 打(f.source.text) } : f.source }));

  // 有原文就带上：唤醒话术要"从上次聊到的具体话题切入"，原话比整理后的要点准得多
  const timeline = 跟进们.length
    ? formatTimeline(跟进们, { eachMax: 600, budget: 2000 })
    : 别线话 ? `（${别线话}；不要写成第一次联系，也不要编聊过什么）` : "（从未跟进过）";

  const prompt = `你替销售「${user.name}」起草一条发给${b.customer}的消息（会从微信、WhatsApp 或邮件发出），用来重新接上中断的沟通。落款或自称一律用「${user.name}」，不要编别的名字或机构名。

${b.customer}：${名打.名(公海名打码(全称或显名(customer), 公), input.customerId)}${customer.grade ? `（${customer.grade}）` : ""}，跟进状态「${statusLabel(b, customer.followStatus)}」，决策状态「${statusLabel(b, customer.decisionStatus)}」
唤醒原因：${input.reason.slice(0, 100)}
备注：${(备注打码(名打, 打(customer.remark), input.customerId) || "无").slice(0, 100)}
最近的跟进记录（新→旧；带「原文」的是当时的聊天记录原话）：
${timeline}

要求：${风格要求(input.风格)}；自然、像人写的，不像群发；从上次聊到的具体话题切入（有记录就必须用）；给一个轻量的由头（发资料、问近况、约个时间），不硬推销、不催单；称呼里不要带号码，名字中间带星号（如 138****）的那段是遮住的号码，一个字都不要写进消息；禁止编造没聊过的内容。
输出严格 JSON：{"message": "..."}`;

  try {
    const raw = (await chatJSON(prompt, { feature: "wakeup" })) as { message?: unknown };
    const message = typeof raw.message === "string" ? raw.message.trim().slice(0, 话术上限) : "";
    if (!message) return { ok: false, error: "AI 未能生成话术，请重试" };
    await recordAiUse(user, "wakeup", `AI 起草唤醒话术（${b.customer}「${全称或显名(customer)}」：${input.reason.slice(0, 50)}）`, input.customerId);
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "生成失败，请稍后重试" };
  }
}
