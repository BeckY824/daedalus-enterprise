/**
 * 个人回顾里「我做过的」照数（T-1507）：客户转给同事后本人看不到了，但沟通是 TA 记的、客户是 TA 建的，数不能跟着少。
 * 同签约（recap-sign.ts）：数在 看全部 里数（同数据页），条件由调用方写死本人；名单、姓名、明细照旧只取看得到的，差的只报几笔几位。
 * 谁能照数只认 可以照数的人：范围不限的、不是企业版的回空，原样查
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 可以照数的人 } from "@/lib/project/sign-stats-db";

export type 回顾数 = { 跟进笔数: number; 跟了几位: number; 新建数: number; 无效笔数: number };

export async function 回顾照数(我: string, 条: { 跟进: Prisma.FollowUpWhereInput; 无效: Prisma.FollowUpWhereInput; 新建: Prisma.CustomerWhereInput }): Promise<回顾数 & { 看不到: 回顾数 }> {
  const 数 = async (): Promise<回顾数> => {
    const [跟进笔数, 位们, 新建数, 无效笔数] = await Promise.all([
      prisma.followUp.count({ where: 条.跟进 }),
      prisma.followUp.groupBy({ by: ["customerId"], where: 条.跟进 }),
      prisma.customer.count({ where: 条.新建 }),
      prisma.followUp.count({ where: 条.无效 }),
    ]);
    return { 跟进笔数, 跟了几位: 位们.length, 新建数, 无效笔数 };
  };
  const 见 = await 数();
  const 全 = (await 可以照数的人([我])).length ? await 看全部(数) : 见;
  const 差 = (k: keyof 回顾数) => Math.max(0, 全[k] - 见[k]);
  return { ...全, 看不到: { 跟进笔数: 差("跟进笔数"), 跟了几位: 差("跟了几位"), 新建数: 差("新建数"), 无效笔数: 差("无效笔数") } };
}

/** 为什么看不到：转给了同事，或放回公海还在回避期。分不清是哪种，两种都说 */
export const 看不到的原因 = "客户已转给同事，或放回公海还在回避期";
/** 括号里的那一句，没有就是空串 */
export const 其中看不到 = (n: number, 量: "笔" | "位"): string => (n ? `（其中 ${n} ${量}您现在看不到明细：${看不到的原因}）` : "");

/** 问数里沟通条数补进来的那几笔（report-run.ts） */
export const 已转沟通说明 = (组成: { 看不到的沟通数?: number; 没算的已转沟通数?: number }): Record<string, string> => ({
  ...(组成.看不到的沟通数 ? { 看不到的沟通说明: `总数里有 ${组成.看不到的沟通数} 笔您现在看不到明细（${看不到的原因}）；已经算上，只报数，不要猜是哪几位客户` } : {}),
  ...(组成.没算的已转沟通数 ? { 没算进来的沟通: `另有 ${组成.没算的已转沟通数} 笔您现在看不到明细（${看不到的原因}），没算进来（带着客户筛选，看不到它们合不合条件）` } : {}),
});
