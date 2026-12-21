/**
 * 首页 AI 问数的「合计」由工具算好交给模型（T-0703，3703 实操：表各行合计 320.1 万，模型心算写成「合计约 213.6 万」；
 * 另把「直接带来客户数」说成「签约笔数」）。从 tools.ts 拆出来：tools.ts 在文件行数基线里只减不增。
 * 合计只加工具这次交出的行，不换汇：金额按币种分开合，一种币一个数。
 */
import { 按币种合计, 合计文字 } from "../currency";

/** 交给模型的话：合计照抄，指标名照工具口径名。系统提示词和最终回答那一步都带这一句。只管带「合计」字段的 query_metric / list_channels，别的工具和百分比问法不受限 */
export const 合计照抄规则 =
  "query_metric、list_channels 的结果里带「合计」「合计行」字段的，合计一律照抄，不许自己加减、心算；这两个工具没给合计的（只有一行、转化率等），不要自己报合计，只能逐行引用；别的工具的数不受这条限制。指标名照工具给的口径名，不许改名（「直接带来」是客户数，不是签约笔数；「签约金额」是金额，不是单数）";

const 凑整 = (n: number) => Math.round(n * 100) / 100;

/** query_metric 的合计。只对「各行相加就是总数」的指标（金额、笔数、人数、次数）给；转化率、只有一行的不给 */
export function 指标合计(metric: string, rows: { value: number; currency?: string }[], 总行数: number, 只列行数: number): Record<string, unknown> | null {
  if (metric === "lead_conversion" || rows.length < 2) return null;
  const 话 = `系统按全部 ${rows.length} 行加好的，回答里的合计照抄，不要自己加${总行数 > 只列行数 ? `（上面只列了 ${只列行数} 行，合计是全部 ${总行数} 行的）` : ""}`;
  if (metric === "contract_amount") {
    const 各币 = 按币种合计(rows, (r) => r.value, (r) => r.currency).map((x) => ({ 币种: x.币种, 合计: 凑整(x.合计) }));
    return { 合计: 合计文字(各币), 分币种合计: 各币, 合计说明: 话 };
  }
  return { 合计: 凑整(rows.reduce((s, r) => s + r.value, 0)), 合计说明: 话 };
}

type 渠道行 = { 直接带来: number; 连转介绍一共: number; 币种合计: { 币种: string; 合计: number }[] };

/** list_channels 末尾的合计行：两个及以上有数的渠道才给；直接带来、连转介绍一共是客户数（人），签约额按币种分开合 */
export function 渠道合计行(行们: 渠道行[], 截断: { 前: number; 历史: number } | null): Record<string, unknown> | null {
  if (行们.length < 2) return null;
  const 各币 = 按币种合计(行们.flatMap((r) => r.币种合计), (x) => x.合计, (x) => x.币种);
  return {
    名称: "【合计行】",
    合计行: true,
    直接带来: 行们.reduce((s, r) => s + r.直接带来, 0),
    连转介绍一共: 行们.reduce((s, r) => s + r.连转介绍一共, 0),
    这条链的签约额: 合计文字(各币),
    合计说明: `系统按上面 ${行们.length} 个渠道（不含历史专用）加好的，回答里的合计照抄，不要自己加；「直接带来」「连转介绍一共」是客户数（人），不是签约笔数；这是客户数和金额，工具没给签约笔数${截断 ? `；渠道多于 ${截断.前} 个，只列了前 ${截断.前} 个${截断.历史 ? `（其中历史专用 ${截断.历史} 个不计）` : ""}，合计只是这 ${行们.length} 个的` : ""}`,
  };
}
