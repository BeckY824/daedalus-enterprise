/**
 * 待认领两个沟通起点的测试注入（12-05 起产品代码不再写死，存 Setting；见 src/lib/project/pending-claim-start.ts）。
 * 用 beforeEach 调 注入待认领起点()：进程里那份是内存值，resetDb 清 Setting 不影响它，所以每个用到 待认领条件 的文件自己注入。
 * 值只是夹具（和线上原值同数，测试里的建档时刻、边界用例都按它排），不是「到某日生效」。
 */
import { 设待认领起点 } from "@/lib/project/pending-claim-start";

export const 测试补建起点 = new Date("2026-11-16T16:00:00.000Z");
export const 测试卡着起点 = new Date("2026-11-30T09:30:00.000Z");

export function 注入待认领起点(v: { 补建?: Date | null; 卡着?: Date | null } = {}): void {
  设待认领起点({ 补建: v.补建 === undefined ? 测试补建起点 : v.补建, 卡着: v.卡着 === undefined ? 测试卡着起点 : v.卡着 });
}
