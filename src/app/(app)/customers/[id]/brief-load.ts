/**
 * 智能总结的取数段（T-1151 从 ai.ts 原样搬出）：可见范围、别线公海、打码、金额遮都在这里，智能总结和找卡点共用。
 * 不带 "use server"：导出的函数不能变成浏览器可直接调的动作。调用方先认人、先过 别线公海只读。
 */
import { AI可读沟通, 别线计划们 } from "@/lib/enterprise/pool-line-ai";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { prisma } from "@/lib/prisma";
import type { requireUser } from "@/lib/auth";
import { 取AI项目下一步, 项目下一步合起来 } from "@/lib/project/next-step-ai";
import { 带币种 } from "@/lib/money-db";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { 客户材料金额遮 } from "@/lib/agent/customer-money-mask";
import { 抹金额 } from "@/lib/ai-card-money";

export async function 取简报材料(user: Awaited<ReturnType<typeof requireUser>>, customerId: string) {
  // 企业版：挂在我看不到的项目上的沟通不进简报（同客户页沟通记录，审核 11-18 权限 P1-5）
  const 可见跟进 = await 客户跟进可见条件(user, customerId);
  const 口 = await 开AI口(user); // 同事写在别线公海项目上的先排掉再取，不然占了名额、自己更早写的出不来（T-0803）
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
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
  if (!customer) return { 状: "无客户" as const };
  // 挂在别线公海项目上的（T-0803）：同事的计划不进简报，留下的沟通是自己写的、打码
  customer.followUps = await AI可读沟通(user, customer.followUps, customer.id);
  const 别线计划 = await 别线计划们(user, customer.plans);
  customer.plans = customer.plans.filter((p) => !别线计划.has(p.id));
  if (customer.followUps.length === 0) return { 状: "无沟通" as const, customerId: customer.id, 口, 可见跟进 };

  // 时间线倒序给太多没意义，取最近 30 条、每条内容截断，控制 prompt 体量。
  // 不携带电话号码等联系方式——简报用不上，最小上下文原则。
  // 公海客户：时间线、原文摘录、备注、待办、计划里写的号码也打公海码（E-628 三 审查必改 1）
  const 公 = (await 在公海的客户们([customer.id])).has(customer.id);
  // 企业版：这位客户名下「进行中有下一步」的项目（客户级计划之外的另一份下一步，联动-B）；看不到的项目由带限定的 prisma 挡掉
  const 下一步们 = 项目下一步合起来(await 取AI项目下一步({ 我: { id: user.id, role: user.role }, now: new Date(), customerId: customerId }));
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
  return { 状: "有" as const, customer, 看的, followUps, 打名, 打, 抹, 金额遮, 下一步们, 推荐人名, 口, 可见跟进 };
}
