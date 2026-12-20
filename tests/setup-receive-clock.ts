/** 全局把「接收设置」的时钟钉在一个工作日（按公司日历现算，不写日期）：本人关了周末假日接收的人休息日不接收，不钉的话周末跑全套会红。要测休息日的用例自己传 现在 */
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 北京日, 是工作日 } from "@/lib/enterprise/cn-workday";

const 日 = 24 * 3600 * 1000;
const 起 = Date.now();
let 钉 = new Date(起);
for (let i = 0; i < 400; i++) {
  const d = new Date(起 + i * 日);
  // 钉在那天北京 10:00：分配时段（assign-slot.ts）也读这个钟，不钉钟点的话北京夜里跑全套，分配记成夜间、排序走非日常轮次（时间炸弹）
  if (是工作日(北京日(d))) { 钉 = new Date(`${北京日(d)}T10:00:00+08:00`); break; }
}
设接收时钟(() => new Date(钉));
