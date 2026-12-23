/**
 * X³ 数客户时算的是谁的（T-0924）：限定层「看得到的客户」含公海和同事负责的，不分开说，模型会把全部说成「您负责的」。
 * 企业版：
 *   - 人问的是自己的（「我现在有多少位客户」）：只数本人负责、不在公海的，和「我的客户」列表、search_customers 默认范围同一个条件；
 *   - 别的问法照旧数看得到的全部。两种都把 我负责的 / 同事负责的 / 公海 各几位交给模型。
 * 按人的原话认，不靠模型；认不准就不收（数全部，但分开列）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 企业版 } from "../enterprise/switch";
import type { QuerySpec } from "../report-query";
import { dateWhere } from "../report-run";
import { 统计起算客户条件 } from "../enterprise/stats-start";
import type { ToolContext } from "./tool-context";

const 不只本人 = /我们|咱们|团队|下属|手下|同事|部门|小组|我这?组|大家|别人|他人|其他人|所有人|全公司|公司|公海|每个|各|谁|看得?[到见]|能看|可见|权限|排名|对比|相比|建的|建档|创建|录的|录入|导入/;
const 我负责 = { 条件: (我: string) => ({ salesOwnerId: 我, pool: { is: null } }) satisfies Prisma.CustomerWhereInput };

/** 「我（名下 / 负责的 / 现在一共）有多少位客户」；「帮我查」「告诉我」「我想知道」里的我不算 */
export function 问的是我的客户(问题: string | undefined, 客户叫法 = "客户"): boolean {
  const s = (问题 ?? "").replace(/\s+/g, "");
  if (!s || 不只本人.test(s)) return false;
  const 剩 = s.replace(/(?:[帮给替让跟和对向]|告诉)我(?!的)|我(?=想|要)/g, "");
  return /我|本人/.test(剩) && [客户叫法, "客户"].some((w) => new RegExp(`(?:我|本人)[^，,。；;！!？?]{0,20}${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(剩));
}

type 本次 = { /** 并进客户的 where；不收 = undefined */ 条件?: Prisma.CustomerWhereInput; 说明: Record<string, unknown>; 话: string };

/** query_metric 数客户（别的指标、非企业版不管）。页面条件 = 人说了按本页：照页面那份数，只分开列 */
export async function 客户数口径(ctx: Pick<ToolContext, "userId" | "问题" | "b">, spec: QuerySpec, 页面条件?: Prisma.CustomerWhereInput): Promise<本次> {
  if (spec.metric !== "customers_count" || !企业版()) return { 说明: {}, 话: "" };
  const 起算 = await 统计起算客户条件();
  const 数 = (x: Prisma.CustomerWhereInput) => prisma.customer.count({ where: { AND: [dateWhere("createdAt", spec), ...(页面条件 ? [页面条件] : []), ...(起算 ? [起算] : []), x] } });
  const [我的, 同事, 公海] = await Promise.all([
    数(我负责.条件(ctx.userId)),
    数({ pool: { is: null }, salesOwnerId: { not: ctx.userId } }),
    数({ pool: { isNot: null } }),
  ]);
  // 本人名下一位都没有时不收：收了是空结果，会被换成「没找到」，另外看得到多少就说不出来了
  const 只我 = !页面条件 && spec.groupBy !== "sales" && 我的 > 0 && 问的是我的客户(ctx.问题, ctx.b.customer);
  return {
    ...(只我 ? { 条件: 我负责.条件(ctx.userId) } : {}),
    说明: {
      按归属: { 我负责的: 我的, "同事或下属负责的（我看得到）": 同事, 公海: 公海 },
      客户口径: 只我
        ? "rows 只算我负责的客户，不含公海和同事负责的，和客户列表里「我的客户」同一个范围。别的归属的数在「按归属」里，提到时要分开说"
        : "rows 是我看得到的全部客户，含同事负责的和公海里的，不能说成「我负责的」或「我的客户」。问自己有多少位时答「按归属」里 我负责的 那个数",
    },
    话: 只我 ? "（只算我负责的，不含公海）" : "（看得到的全部，含同事负责的和公海）",
  };
}

/** query_records 查「客户」表：没写负责人、问的是自己的，收到本人负责的 */
export const 查客户表口径 = (ctx: Pick<ToolContext, "userId" | "问题" | "b">, 表: string, 点了人: boolean): Prisma.CustomerWhereInput | undefined =>
  企业版() && 表 === "客户" && !点了人 && 问的是我的客户(ctx.问题, ctx.b.customer) ? 我负责.条件(ctx.userId) : undefined;
