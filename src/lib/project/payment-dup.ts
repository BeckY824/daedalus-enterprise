/**
 * 回款重复记（T-1215）：同一项目、同一天、同币种、同金额已经有一笔 → 不写，回给人看「已有哪一笔」，人点「照记」才存，不硬拦。
 * 和写入在同一个事务里判（查完再写）：两个人同时记、换页重记，后到的那个一定查得到先到的。
 * 「照记」带回的是看过的那几笔的 id：之后又多出一笔（连点两下「照记」、别人也照记了）就再问一次；改了金额或日期不算重复，不问。
 */
import type { Prisma } from "@/generated/prisma";
import { dayjs } from "../utils";
import { 金额 } from "../currency";
import { 分段查 } from "../sql-chunk";
import { 日字 } from "./payment-fx-db";

export type 同款回款 = { ids: string[]; 笔: string[] };

export const 同款话 = (x: 同款回款) => `这个项目同一天、同样金额的回款已经记过：${x.笔.join("；")}。`;

export async function 查同款回款(tx: Prisma.TransactionClient, projectId: string, 好: { paidAt: Date; currency: string; amount: number }, 见过: unknown): Promise<同款回款 | null> {
  const 天 = 日字(好.paidAt);
  const 同 = (await tx.entProjectPayment.findMany({ where: { projectId, currency: 好.currency, amount: 好.amount }, orderBy: { createdAt: "asc" } })).filter((r) => 日字(r.paidAt) === 天);
  const 看过 = new Set(Array.isArray(见过) ? 见过 : []);
  if (同.every((r) => 看过.has(r.id))) return null;
  const 人 = await 分段查(同.flatMap((r) => (r.userId ? [r.userId] : [])), (段) => tx.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  return {
    ids: 同.map((r) => r.id),
    笔: 同.map((r) => `${人.find((u) => u.id === r.userId)?.name || "（记的人已不在）"} ${dayjs(r.createdAt).format("YYYY-MM-DD HH:mm")} 记的，回款时间 ${天}，${金额(r.amount, r.currency)}`),
  };
}
