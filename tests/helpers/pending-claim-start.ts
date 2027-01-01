/**
 * 待认领两个沟通起点的测试注入（12-05 起产品代码不再写死，存 Setting；见 src/lib/project-core/pending-claim-start.ts）。
 * 用 beforeEach 调 注入待认领起点()：进程里那份是内存值，resetDb 清 Setting 不影响它，所以每个用到 待认领条件 的文件自己注入。
 * 值只是夹具（和线上原值同数，测试里的建档时刻、边界用例都按它排），不是「到某日生效」。
 */
import { 设待认领起点 } from "@/lib/project-core/pending-claim-start";

export const 测试补建起点 = new Date("2026-11-16T16:00:00.000Z");
export const 测试卡着起点 = new Date("2026-11-30T09:30:00.000Z");

/** 导入回填两个起点（第三批，同样存 Setting）：夹具值同线上原值 */
export const 测试卡着建于起点 = new Date("2026-10-30T16:00:00.000Z");
export const 测试小标上线时刻 = new Date("2026-12-01T07:39:00.000Z");

export function 注入待认领起点(v: { 补建?: Date | null; 卡着?: Date | null; 卡着建于?: Date | null; 小标上线?: Date | null } = {}): void {
  设待认领起点({
    补建: v.补建 === undefined ? 测试补建起点 : v.补建,
    卡着: v.卡着 === undefined ? 测试卡着起点 : v.卡着,
    卡着建于: v.卡着建于 === undefined ? 测试卡着建于起点 : v.卡着建于,
    小标上线: v.小标上线 === undefined ? 测试小标上线时刻 : v.小标上线,
  });
}
