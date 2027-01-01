/**
 * T-1115：同一批里同一位客户的几条线索超时自动转，前几条发通知时客户还在原负责人名下，后几条转完客户跟走了。
 * 所以通知里客户那句话等原负责人这几条都走完再定：客户已不在他名下的，回去改掉「客户还在你名下」和接手人那条的「该客户在 原负责人 名下」。
 * 客户跟走了的，只有这条线索的接手人就是客户现负责人时才说「客户一起给了接手人」，否则写明给了谁。
 * 要在他这一轮的飞书发出去之前改（飞书照通知行发）
 */
import { prisma } from "@/lib/prisma";
import { 客户在谁名下话 } from "@/lib/project-core/time-fields";

/** 转的那一刻客户还在原负责人名下的一条：原话 = 原负责人那条通知里客户那半句；收回 / 接手 = 两条通知的行 id */
export type 客户话条 = { customerId: string; 原: string; 原名: string; 接手人: string; 原话: string; 收回?: string; 接手?: string };

export function 客户话账本() {
  const 账: 客户话条[] = [];
  return {
    记: (x: 客户话条) => void 账.push(x),
    async 改(原: string): Promise<void> {
      for (const x of 账.filter((y) => y.原 === 原)) {
        try {
          const c = await prisma.customer.findUnique({ where: { id: x.customerId }, select: { salesOwnerId: true, salesOwner: { select: { name: true } }, pool: { select: { customerId: true } } } });
          if (!c || (!c.pool && c.salesOwnerId === x.原)) continue;
          const 现名 = c.pool ? null : c.salesOwner?.name ?? null;
          if (x.原话) await 换(x.收回, x.原话, !现名 ? "" : x.接手人 === c.salesOwnerId ? "；客户一起给了接手人" : `；客户给了 ${现名}`);
          await 换(x.接手, `；${客户在谁名下话(x.原名)}`, 现名 && x.接手人 !== c.salesOwnerId ? `；${客户在谁名下话(现名)}` : "");
        } catch (e) {
          console.error(`[超时自动转] 客户 ${x.customerId} 的通知没改成，原话照旧`, e);
        }
      }
    },
  };
}

async function 换(id: string | undefined, 旧: string, 新: string): Promise<void> {
  const n = id ? await prisma.entNotice.findUnique({ where: { id }, select: { body: true } }) : null;
  if (n?.body.includes(旧)) await prisma.entNotice.update({ where: { id }, data: { body: n.body.replace(旧, () => 新) } });
}
