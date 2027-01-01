/** 历史变更里的人名，从 history-data.ts 搬出 */
import { 分段查 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 无负责人占位名 } from "@/lib/pool";
import { 人名显示 } from "@/lib/project-core/system-created";

/** 人名：一次查齐；system 叫「系统」，查不到叫「已不在的成员」，公海占位账号叫「无负责人」。原名 = 账号现在的名字原样（认批量用），查不到 null */
export type 叫人 = ((id: string | null | undefined, 创建人?: boolean) => string | null) & { 原名: (id: string | null | undefined) => string | null };
export async function 人名们(ids: Iterable<string | null | undefined>): Promise<叫人> {
  const 要 = [...new Set([...ids].filter((x): x is string => !!x))];
  const 名 = new Map(要.length ? (await 看全部(() => 分段查(要, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((u) => [u.id, u.name]) : []);
  const 叫 = (id: string | null | undefined, 创建人?: boolean) => {
    if (!id) return null;
    const n = 人名显示(id, 名, { 创建人, 不在: "已不在的成员" });
    return n === 无负责人占位名 ? "无负责人" : n;
  };
  return Object.assign(叫, { 原名: (id: string | null | undefined) => (id ? 名.get(id) ?? null : null) });
}
