/**
 * 项目单独在公海、被分给别人：告诉这位客户的负责人一声（T-1269）。客户跟着一起换了负责人的，负责人就是接手人，走「分给你」，这里不发。
 * 撤销分配时把还没读的这条收回。两个函数都不抛：通知出错不影响已提交的分配。
 * 只有企业版会调到（分配 / 撤销公海项目的入口先判过版本），这里不再判
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 撤销时限毫秒 } from "@/lib/biz-core/owner-log-db";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { notify } from "./notify";

const 键头 = "pool-assign-owner:";

export async function 项目分走知会客户负责人(me: { id: string; name: string }, 给: { id: string; name: string }, 项目ids: readonly string[]): Promise<void> {
  if (!项目ids.length) return;
  try {
    const 行 = await 看全部(() => 分段查([...项目ids], (段) => prisma.project.findMany({ where: { id: { in: 段 }, customer: { pool: { is: null } } },
      select: { id: true, name: true, customerId: true, customer: { select: { ...显名列, salesOwnerId: true } } },
    })));
    const 要发 = 行.filter((p) => p.customer.salesOwnerId && p.customer.salesOwnerId !== 给.id && p.customer.salesOwnerId !== me.id);
    if (!要发.length) return;
    const 在职 = await 分段查([...new Set(要发.map((p) => p.customer.salesOwnerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true, email: { not: 无负责人占位邮箱 } }, select: { id: true } }));
    for (const { id: 负责人 } of 在职) {
      const 们 = 要发.filter((p) => p.customer.salesOwnerId === 负责人);
      const 单条 = 们.length === 1;
      const 一位客户 = new Set(们.map((p) => p.customerId)).size === 1;
      await notify([负责人], {
        kind: "交接",
        title: 单条 ? `${me.name} 把公海里的项目分给了 ${给.name}：${们[0].name}` : `${me.name} 把你客户名下的 ${们.length} 个公海项目分给了 ${给.name}`,
        body: 单条
          ? `客户「${客户显名(们[0].customer)}」仍归你，这个项目由 ${给.name} 跟进。`
          : `${们.slice(0, 10).map((p) => `${客户显名(p.customer)} · ${p.name}`).join("、")}${们.length > 10 ? ` 等 ${们.length} 个` : ""}。客户仍归你。`,
        link: 一位客户 ? `/customers/${们[0].customerId}` : "/customers",
        key: `${键头}${给.id}:${负责人}:${Date.now()}:${们.map((p) => p.id).join(",")}`, // id 串不截：撤销按它核「列的项目全撤回了」，截掉的那几个就核不到了
      });
    }
  } catch (e) {
    console.warn("[通知] 公海项目分走知会客户负责人没发：", e instanceof Error ? e.message : e);
  }
}

/** 撤销公海项目分配后：这条通知里的项目全撤回了、且还没读的，删掉。撤了一部分的留着 */
export async function 收回分走知会(给: string, 撤了: readonly string[], 现在: Date = new Date()): Promise<void> {
  if (!给 || !撤了.length) return;
  try {
    const 近 = await prisma.entNotice.findMany({
      where: { kind: "交接", readAt: null, createdAt: { gte: new Date(现在.getTime() - 撤销时限毫秒) }, dedupeKey: { startsWith: `${键头}${给}:` } },
      select: { id: true, dedupeKey: true },
    });
    const 集 = new Set(撤了);
    const 删 = 近.filter((n) => n.dedupeKey!.slice(n.dedupeKey!.lastIndexOf(":") + 1).split(",").every((id) => 集.has(id))).map((n) => n.id);
    await 分段写(删, (段) => prisma.entNotice.deleteMany({ where: { id: { in: 段 } } }));
  } catch (e) {
    console.warn("[通知] 撤销后收回分走知会没成：", e instanceof Error ? e.message : e);
  }
}
