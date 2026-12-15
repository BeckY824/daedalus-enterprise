/**
 * 重名 / 很像的客户（T-0392）：首页 AI 确认卡给「另外几位」做候选、写入前服务端再核一次「换的这位还在候选里」。
 * 走调用人带范围的 prisma：看不见的客户查不出来（候选必须过可见范围）。
 * 很像 = 规整后名字一样，或一个名字整个包含在另一个里（至少 2 个字）。
 */
import { prisma } from "@/lib/prisma";
import { 规整键 } from "@/lib/agent/direct-write";
import { 在公海的客户们 } from "./phone-mask";

export const 候选最多 = 5;
const 最短 = 2;

export function 名字很像(甲: string, 乙: string): boolean {
  const a = 规整键(甲);
  const b = 规整键(乙);
  if (!a || !b) return false;
  if (a === b) return true;
  const [短, 长] = a.length <= b.length ? [a, b] : [b, a];
  return [...短].length >= 最短 && 长.includes(短);
}

/**
 * 除了这位之外、我看得见的重名 / 很像的客户 id（最多 5 位）。
 * 先单独精确查同名（不被「前两个字相同」的几百位挤掉），再补很像的；排序：我能写的在前、公海的在后，各自同名在前、再按建档先后。
 * 这位自己看不见 / 不在 = 空
 */
export async function 像的客户们(客户id: string): Promise<string[]> {
  const 本 = await prisma.customer.findUnique({ where: { id: 客户id }, select: { name: true } });
  if (!本) return [];
  const 键 = 规整键(本.name);
  if (!键) return [];
  const 选 = { id: true, name: true, createdAt: true } as const;
  // 同名：精确等于，单独查（不受下面「前两个字相同」那 300 位上限影响）；公海同名要多取一些，才排得出「自己能写的在前」
  const 同名 = await prisma.customer.findMany({ where: { id: { not: 客户id }, name: 本.name }, select: 选, orderBy: { createdAt: "asc" }, take: 200 });
  const 同名ids = new Set(同名.map((r) => r.id));
  let 像: typeof 同名 = [];
  const 先 = 同名.length >= 候选最多 ? await 在公海的客户们(同名.map((r) => r.id)) : null;
  // 能写的同名已经够 5 位：不用再补很像的
  if (!先 || 同名.filter((r) => !先.has(r.id)).length < 候选最多) {
    const 头 = [...本.name.trim()].slice(0, 最短).join("");
    const 行们 = await prisma.customer.findMany({
      where: { id: { not: 客户id }, name: { contains: 头 } },
      select: 选,
      orderBy: { createdAt: "asc" },
      take: 300,
    });
    像 = 行们.filter((r) => !同名ids.has(r.id) && 名字很像(本.name, r.name));
  }
  const 全 = [...同名.map((r) => ({ ...r, 同: 规整键(r.name) === 键 ? 0 : 1 })), ...像.map((r) => ({ ...r, 同: 规整键(r.name) === 键 ? 0 : 1 }))];
  const 公海 = await 在公海的客户们(全.map((r) => r.id));
  全.sort((x, y) => Number(公海.has(x.id)) - Number(公海.has(y.id)) || x.同 - y.同 || x.createdAt.getTime() - y.createdAt.getTime());
  return 全.slice(0, 候选最多).map((r) => r.id);
}

/** 换人写入前再核一次：换的这位必须还在最初那位的候选里（走调用人范围，看不见的不在）。返回 null = 可以；否则一句原因 */
export async function 换人核对(最初: unknown, 现在: string): Promise<string | null> {
  if (typeof 最初 !== "string" || !最初 || 最初 === 现在) return null;
  const 候选 = await 像的客户们(最初).catch(() => [] as string[]);
  return 候选.includes(现在) ? null : "换的这位已不在候选里（可能被改名、转走或删除）：请重新问一次再确认";
}
