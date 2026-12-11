/**
 * 接收设置（receive-self.ts）判「今天是不是休息日」用的时钟。没人注入 = 真实时钟。
 * 只有测试注入：本人开关默认「周末、假日不接收」，不钉时钟的话，周末跑的全套用例里「分配给某人」会因为今天是休息日而红（时间炸弹）。
 * tests/setup-receive-clock.ts 全局钉在「一个工作日」（用日历函数现算，不写日期），要测休息日的用例自己传 现在。
 */
let 钟: (() => Date) | null = null;
export const 设接收时钟 = (f: (() => Date) | null): void => { 钟 = f; };
export const 接收现在 = (): Date => (钟 ? 钟() : new Date());
