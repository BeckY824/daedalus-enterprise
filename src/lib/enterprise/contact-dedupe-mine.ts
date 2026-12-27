/** 撞号时我名下同号的全部（T-1279）：从 contact-dedupe.ts 拆出来，那边的 撞号结论 调它 */
import type { Prisma } from "@/generated/prisma";
import type { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 分段查 } from "@/lib/enterprise/tri-state-db";
import { 客户编号文字 } from "@/lib/customer-no";

/** 撞到的里头我名下、不在公海的全部，建档早的在前。附注 = 名字 · 客户编号（界面一位一行就靠它分辨） */
export async function 我名下同号(db: Prisma.TransactionClient | typeof prisma, ids: string[], 我: string, 打: { 名: (n: string | null, id: string) => string | null } | null) {
  const 们 = await 看全部(() => 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 我, pool: { is: null } }, select: { ...显名列, createdAt: true } })));
  们.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  return 们.map((c) => {
    const 名 = 全称或显名(c);
    const name = (打 ? 打.名(名, c.id) : 名) ?? "";
    return { id: c.id, name, 附注: [...new Set([name, 客户编号文字(c.customerNo)])].filter(Boolean).join(" · ") };
  });
}
