/**
 * query_metric 签约金额 / 单数的「口径 + 没登记签订日期笔数 + 组成明细」那一段（E-1302 / E-1303）。
 * 从 tools.ts 拆出来：tools.ts 在文件行数基线里只减不增。
 */
import { prisma } from "../prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看得到的客户 } from "../project/db";
import { 客户显名, 显名列 } from "../enterprise/customer-title";
import { 公海名打码 } from "../enterprise/phone-mask";
import { 签约口径说明 } from "../report-query";
import type { 签约组成 } from "../report-run";

export const 组成上限 = 30;

/** 按项目口径的签约指标多给模型的几格；想看 = 追问「怎么来的」时才列明细（listParts） */
export async function 签约组成回答(组成: 签约组成, 金额: boolean, 想看: boolean): Promise<Record<string, unknown>> {
  const 笔 = [...组成.笔们].sort((a, b) => (金额 ? (b.金额 ?? 0) - (a.金额 ?? 0) : 0) || b.进订单日.localeCompare(a.进订单日));
  const 列 = 笔.slice(0, 组成上限);
  const 看 = 想看 ? await 看得到的客户(列.map((x) => x.customerId)) : null;
  const 客户名们 = 想看 ? new Map((await 分段查([...new Set(列.map((x) => x.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } }))).map((c) => [c.id, c])) : null;
  const 人名们 = 想看 ? new Map((await 分段查([...new Set(列.map((x) => x.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name])) : null;
  return {
    口径: 签约口径说明(组成.金额口径 ?? "预计成交金额"),
    总笔数: 组成.总笔数,
    订单备注没登记签订日期的笔数: 组成.没登记签订日期,
    订单备注登记了签订日期的笔数: 组成.总笔数 - 组成.没登记签订日期,
    ...(金额 && 组成.不计金额笔数 ? { 进了订单但金额不计的笔数: 组成.不计金额笔数, 不计原因: "结局是异常状态，或只因创建人看得到（不给金额）" } : {}),
    ...(想看
      ? {
          组成: 列.map((x) => {
            const 客 = 客户名们!.get(x.customerId);
            const 露 = 看!.has(x.customerId) && !!客;
            return {
              项目: 露 ? x.项目名 : "（项目对你不可见）",
              客户: 露 && 客 ? 公海名打码(客户显名(客), !!客.pool) : "（客户对你不可见）",
              负责人: x.pooledAt ? "公海" : 人名们!.get(x.ownerId) ?? "已不在的成员",
              点进订单那天: x.进订单日,
              ...(金额 ? { 金额: x.金额, 币种: x.币种 } : {}),
              预计成交日期: x.预计成交,
              订单备注签订日期: x.签订日期 ?? "没登记",
            };
          }),
          已列出: 列.length,
          ...(笔.length > 列.length ? { 组成说明: `只列了${金额 ? "金额最大的" : "最近点进订单的"}${列.length}笔，共${笔.length}笔；其余没列，不要把这${列.length}笔说成全部` } : {}),
        }
      : { 怎么来的: "追问「这个数怎么来的」时，带 listParts: true 再查一次，列出组成这个数的那几笔" }),
  };
}

/** query_metric 一次最多列 12 行（按月是最近 12 个月）；列不全时写明只列了几行、共几行，不让模型拿一部分下全部结论 */
export function 只列一部分<R extends { label: string }>(rows: R[], 按月: boolean): { shown: R[]; truncation: string | null } {
  const 月们 = 按月 ? [...new Set(rows.map((r) => r.label.slice(0, 7)))] : [];
  const 近月 = 月们.slice(-12);
  const shown = 按月 ? rows.filter((r) => 近月.includes(r.label.slice(0, 7))) : rows.slice(0, 12);
  if (rows.length <= shown.length) return { shown, truncation: null };
  return {
    shown,
    truncation: 按月
      ? `只列了最近12个月（共${月们.length}个月），更早月份请指定起止日期查询；不要拿这部分下「全部」的结论`
      : `只列了数值最高的${shown.length}行，完整范围共${rows.length}行；其余${rows.length - shown.length}行没看，不要拿这${shown.length}行下「全部」的结论，回答里写明「只列了前${shown.length}行」`,
  };
}
