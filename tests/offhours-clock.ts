/** 测试用：按公司日历现扫「一个休息日 / 工作日」的某钟点（北京），不写死日期。给要测分配时段（assign-slot.ts）的用例用 */
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";

const 日 = 24 * 3600 * 1000;
export async function 找日(要工作日: boolean, 钟点: string, 跳过 = 0): Promise<Date> {
  await 刷新公司自定日();
  const 起 = Date.now();
  let 见 = 0;
  for (let i = 0; i < 800; i++) {
    const d = new Date(起 + i * 日);
    if (是工作日(北京日(d)) === 要工作日 && 见++ >= 跳过) return new Date(`${北京日(d)}T${钟点}:00+08:00`);
  }
  throw new Error("日历里找不到这种日子");
}
