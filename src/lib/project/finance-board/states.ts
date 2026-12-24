/** 财务板块的取值（T-1056）：库里存的就是这些字，写入口只许写这里有的。纯数据，界面和服务端共用 */
export const 开票意向们 = ["要票", "不要票", "还没定"] as const;
export const 票种们 = ["普票", "专票"] as const;
export const 变更种类们 = ["改金额", "作废", "补充协议"] as const;
export const 变更状态们 = ["待审", "已同意", "待重审", "已拒绝", "已生效", "已撤回"] as const;
export const 阶段触发们 = ["签约", "发货", "验收", "开票", "指定日期", "其他"] as const;
export const 天数算法们 = ["自然日", "工作日"] as const;
export const 阶段来源们 = ["识别", "手填"] as const;
export const 开票申请状态们 = ["待开", "已开", "已退回", "已撤回"] as const;
export const 抬头种类们 = ["抬头", "付款方"] as const;
export const 结算批次状态们 = ["待核", "已结清", "已作废"] as const;
export const 建议价记录种类们 = ["改价", "低价"] as const;
export const 低价时点们 = ["填预计金额", "签合同"] as const;
export const 取消金额状态们 = ["待核", "已核"] as const;
/** 老单一笔到账收的是哪份；期初差额的两个选项。算法在 money.ts */
export const 到账归哪份们 = ["新加的", "原来的"] as const;
export const 期初选项们 = ["少付了", "多付了"] as const;
export const 退款种类们 = ["减合同", "取消订单", "退多付"] as const;
export const 退款状态们 = ["待确认", "已确认", "已退回", "已撤回"] as const;
export const 发货状态们 = ["待备货", "已备好", "待放行", "已放行", "不同意", "已安排", "已发货", "已签收", "已取消"] as const;
export const 提货方式们 = ["自提", "叫车"] as const;
export const 放行结论们 = ["同意", "先发", "不同意"] as const;
export type 开票意向 = (typeof 开票意向们)[number];
export type 变更状态 = (typeof 变更状态们)[number];
export type 开票申请状态 = (typeof 开票申请状态们)[number];
export type 退款状态 = (typeof 退款状态们)[number];
export type 发货状态 = (typeof 发货状态们)[number];

/** 每个状态能去哪几个；没列到的一律不许。写库时 where 里带上原状态，防两个人同时点 */
export const 变更走向: Record<变更状态, readonly 变更状态[]> = { 待审: ["已同意", "已拒绝", "已撤回"], 已同意: ["已生效", "待重审", "已撤回"], 待重审: ["已同意", "已拒绝", "已撤回"], 已拒绝: [], 已生效: [], 已撤回: [] };
/** 已开 → 待开：关联的那张发票作废了 */
export const 开票申请走向: Record<开票申请状态, readonly 开票申请状态[]> = { 待开: ["已开", "已退回", "已撤回"], 已开: ["待开"], 已退回: [], 已撤回: [] };
export const 退款走向: Record<退款状态, readonly 退款状态[]> = { 待确认: ["已确认", "已退回", "已撤回"], 已确认: [], 已退回: [], 已撤回: [] };
/** 待放行 / 已放行 / 已安排 → 已备好 = 出车前撤回；不同意 → 待放行 = 再提 */
export const 发货走向: Record<发货状态, readonly 发货状态[]> = {
  待备货: ["已备好", "已取消"], 已备好: ["待放行", "已取消"], 待放行: ["已放行", "不同意", "已备好", "已取消"], 不同意: ["待放行", "已取消"],
  已放行: ["已安排", "已发货", "已备好", "已取消"], 已安排: ["已发货", "已备好", "已取消"], 已发货: ["已签收"], 已签收: [], 已取消: [],
};
export const 能走 = <T extends string>(走向: Record<T, readonly T[]>, 从: string, 到: T): boolean => ((走向 as Record<string, readonly T[] | undefined>)[从] ?? []).includes(到);

/** 作废批次上确认到账被库里拦下（迁移 20261224103500）时页面说的话；Prisma 读不到触发器原文，页面要自己判批次状态后说这句 */
export const 批次作废不能确认话 = "这一批已经作废，不能再确认到账";
