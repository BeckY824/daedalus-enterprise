/**
 * 能力打分用例的统一注入时钟。所有「设置类」调用（开关 / 权重 / 占比）和读写都用它派生的时刻，不碰真实今天。
 * 默认取一个固定时刻；扫时钟时用环境变量 SCORE_TEST_NOW（毫秒数）换成别的月份，期望值都从输入算。
 */
const 天 = 24 * 3600 * 1000;
const 北京 = 8 * 3600 * 1000;
const 默认毫秒 = 4_000_000_000_000;
const 给的 = Number(process.env.SCORE_TEST_NOW);
export const 现在 = new Date(Number.isFinite(给的) && 给的 > 0 ? 给的 : 默认毫秒);
const 月初of = (t: Date, 月差: number) => { const b = new Date(t.getTime() + 北京); return new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 月差, 1) - 北京); };
/** 现在的上个月月底最后一天：用它改设置，占比 / 权重「从次月起」的起始月正好是现在这个月 */
export const 上月钟 = new Date(月初of(现在, 0).getTime() - 天);
/** 次月月初后第 5 天（北京）：一定落在次月里 */
export const 下月钟 = new Date(月初of(现在, 1).getTime() + 5 * 天);
/** 次月北京月初 00:00:00 */
export const 下月初 = 月初of(现在, 1);
