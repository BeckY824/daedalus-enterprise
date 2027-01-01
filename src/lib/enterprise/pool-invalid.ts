/** 公海领取 / 分配：这批里标了无效的几位，和部分跳过时回执里那一句（customers/pool-actions.ts 用；不带 "use server"，不是可直接调用的动作） */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 无效跳过话 } from "@/lib/project-core/pool-rules";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 号码型名打码 } from "@/lib/pool-phone-mask";

/** 企业版统一公海（P7，迁移 079）：这几位里标了无效的（还在公海里的）。标了无效的不能领、不能分 */
export async function 无效的(ids: string[]): Promise<Set<string>> {
  if (!有规矩("公海") || !ids.length) return new Set();
  // 带否定条件 Prisma 不会自己拆批，过 999 个参数报 P2029（11-03 B2-3）：500 个一批查
  const 行 = await 分段查(ids, (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { isNot: null }, poolInvalidAt: { not: null } }, select: { id: true } })));
  return new Set(行.map((c) => c.id));
}
/** 部分跳过时回执里那一句：无效 = 这批里标了无效、没动的几位，逐个列客户名（按传进来的顺序，超过 10 个写「等 n 个」） */
export async function 无效回执(无效: Set<string>, ids: string[], 动作: "分" | "领") {
  if (!无效.size) return {};
  const 名 = new Map<string, string>();
  for (const c of await 分段查([...无效], (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: 显名列 })))) {
    名.set(c.id, 号码型名打码(客户显名(c))); // 这批都是公海里标了无效的；和公海列表同一个叫法，整串是号码的打码
  }
  const 序 = [...new Set(ids)].filter((x) => 无效.has(x)).map((x) => 名.get(x) ?? "（已删除）");
  return { 无效: 无效.size, 无效说明: 无效跳过话(序, 动作) };
}
