/** 重开对话：建客户卡按库里的记号认写没写成（T-1449）。记号整段对话一次查回来，只查本人的 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import type { 带卡记 } from "@/lib/ai-card-refs";
import { 认卡号, type 记下的卡 } from "./ai-card-once";
import { 记的还在, 项目在我名下, 记过改了话 } from "./ai-card-after";

/** 话 = 写成过、后来删了并了进公海了（和再点时同一句），不带链接 */
export type 已建 = { href?: string; 话?: string };

/** 逐条消息回：写成了哪几张（没有的不带），以及是不是整轮的卡都写成了 */
export async function 认已建卡(userId: string, 各条: unknown[]): Promise<({ 已写入: 已建[]; 全写了: boolean } | undefined)[]> {
  const 键们 = 各条.map((r) => {
    const 号们 = (r as 带卡记 | null)?.建客卡;
    return Array.isArray(号们) ? 号们.flatMap((v) => (认卡号(v) ? [`${v}:1`] : [])) : [];
  });
  const 全部 = [...new Set(键们.flat())];
  if (!全部.length) return 各条.map(() => undefined);
  const 行 = await 分段查(全部, (段) => prisma.entAiCardOnce.findMany({ where: { userId, key: { in: 段 } }, select: { key: true, result: true } }));
  const 成 = new Map<string, 已建>();
  for (const x of 行) {
    const 上 = JSON.parse(x.result) as 记下的卡;
    if (!(await 记的还在(上))) { 成.set(x.key, { 话: 记过改了话 }); continue; }
    const href = 上.种类 === "线索" ? "/leads" : 上.项目 && (await 项目在我名下(userId, 上.项目)) ? `/projects/${上.项目}` : undefined;
    成.set(x.key, href ? { href } : {});
  }
  return 各条.map((r, i) => {
    const 已写入 = 键们[i].flatMap((k) => 成.get(k) ?? []);
    return 已写入.length ? { 已写入, 全写了: 已写入.length === (r as 带卡记).卡数 } : undefined;
  });
}
