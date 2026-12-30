"use server";

import { 风格要求, 话术上限, type 起草风格 } from "@/lib/draft-style"; import { 名字打码器, 名字打过码, 备注打码 } from "@/lib/enterprise/name-mask";
import { 包库 } from "@/lib/pack-db";
import { 读客户 } from "@/lib/pack-read";
import { requireUser } from "@/lib/auth";
import { consumeUserAiQuota } from "@/lib/ai-quota";
import { recordAiUse } from "@/lib/ai-usage";
import { chatJSON } from "@/lib/llm";
import { dayjs } from "@/lib/utils";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import { getBusiness } from "@/lib/business";
import { 带额度 } from "@/lib/tenant/ai-allowance";
import { AI客户输入错误 } from "@/lib/ai-input";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { AI可读沟通 } from "@/lib/enterprise/pool-line-ai";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 计量回执, 计量调用, 当前用户id, 取预估点数 } from "@/lib/enterprise/credit-meter";
import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 抹金额 } from "@/lib/ai-card-money";
import { 包没装 } from "@/lib/packs-off";

const prisma = 包库("渠道");

/**
 * 转介绍雷达的「起草邀请」：给已签约学员写一条请求转介绍的微信草稿。
 * AI 只起草——由销售自己复制发出，系统不做任何触达。
 * 托管版要占一次 AI 次数（带额度，见 lib/tenant/ai-allowance.ts）。
 */
export async function draftInvite(input: { customerId: string; 风格?: 起草风格 }): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  if (包没装("渠道")) return { ok: false, error: "这个版本没有开通渠道" };
  const error = AI客户输入错误(input);
  if (error) return { ok: false, error };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  return 带额度("invite", () => 计量回执(计量调用({ 入口: "ai-invite", 用户: 当前用户id, 预估点数: () => 取预估点数("ai-invite") }, () => 起草邀请(input))));
}

async function 起草邀请(input: {
  customerId: string;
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
  const customer = await 读客户("渠道").customer.findUnique({
    where: { id: input.customerId },
    select: {
      // 提示词里叫这位：全称或显名（11-19 客户名称选填）
      ...显名列,
      grade: true,
      remark: true,
      referrerCustomer: { select: { id: true, name: true } },
      channel: { select: { name: true } },
      contracts: { select: { amount: true }, orderBy: { signedAt: "desc" }, take: 1 },
      followUps: {
        where: 口.沟通({}, 可见跟进),
        orderBy: { occurredAt: "desc" },
        take: 6,
        select: { id: true, ownerId: true, type: true, content: true, occurredAt: true },
      },
    },
  });
  if (!customer) return { ok: false, error: `${b.customer}不存在` };
  // 留下的别线行是自己写的：打码。一条都没剩时分清是真没跟进过，还是都在别线公海项目上
  customer.followUps = await AI可读沟通(user, customer.followUps, input.customerId);
  const 别线话 = await 口.沟通空话(input.customerId, 可见跟进, customer.followUps.length);
  // 公海里的客户（看得到的）：沟通正文、备注里写的号码 / 微信号也打公海码再喂模型（同客户页简报）
  const 公 = (await 在公海的客户们([input.customerId])).has(input.customerId);
  const 金额遮 = await 客户材料金额遮(user, input.customerId, customer.followUps.map((f) => f.id)); // 看不到金额的人抹钱数（同智能总结）
  const 打 = <T extends string | null | undefined>(x: T): T => 公海文字打码(金额遮 ? 抹金额(x) : x, 公);

  // 推荐人在公海：名字整串是号码的按公海码打（E-628）
  const 推荐人在公海 = customer.referrerCustomer ? (await 在公海的客户们([customer.referrerCustomer.id])).has(customer.referrerCustomer.id) : false;
  const origin = customer.referrerCustomer ? (await 名字打码器()).名(公海名打码(customer.referrerCustomer.name, 推荐人在公海), customer.referrerCustomer.id) : (customer.channel ? (await 名字打过码([customer.channel]))[0].name : null); // 渠道名里可能带整个手机号（T-1258）
  customer.followUps = (await 名字打码器(user.id)).深(customer.followUps.map((f) => ({ ...f, customerId: input.customerId }))); // 同号留痕首行的整号按人打码（T-1406）
  const timeline = customer.followUps.length
    ? customer.followUps
        .map((f) => `- ${dayjs(f.occurredAt).format("MM-DD")} ${FOLLOW_TYPE_MAP[f.type]?.label ?? f.type}：${打(f.content).slice(0, 200)}`)
        .join("\n")
    : 别线话 ? `（${别线话}；不要写成第一次联系，也不要编聊过什么）` : "（无跟进记录）";

  const prompt = `你替销售「${user.name}」起草一条发给已签约${b.customer}的消息（会从微信、WhatsApp 或邮件发出），礼貌地请对方帮忙介绍身边有同样需要的人。落款或自称一律用「${user.name}」，不要编别的名字或机构名。

${b.customer}：${(await 名字打码器()).名(公海名打码(全称或显名(customer), 公), input.customerId)}${customer.grade ? `（${customer.grade}）` : ""}，已签约
${origin ? `TA 自己当初也是「${origin}」介绍来的，可以自然地借这一点开口` : "TA 是自己找来的，没有推荐人"}
备注：${(备注打码(await 名字打码器(), 打(customer.remark) ?? "", input.customerId) || "无").slice(0, 100)}
最近的跟进记录（新→旧）：
${timeline}

要求：${风格要求(input.风格)}；先真诚关心近况（有记录就从具体话题切入），再顺势提一句"身边如果有人需要，欢迎介绍"；语气自然不市侩，不承诺任何返利或好处；禁止编造没聊过的内容。
输出严格 JSON：{"message": "..."}`;

  try {
    const raw = (await chatJSON(prompt, { feature: "invite" })) as { message?: unknown };
    const message = typeof raw.message === "string" ? raw.message.trim().slice(0, 话术上限) : "";
    if (!message) return { ok: false, error: "AI 未能生成话术，请重试" };
    await recordAiUse(user, "invite", `AI 起草转介绍邀请（${b.customer}「${全称或显名(customer)}」）`, input.customerId);
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "生成失败，请稍后重试" };
  }
}
