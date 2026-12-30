/**
 * 消息联动里只有财务用的几个（开票、退款的办结和恢复）。公用的在 lib/enterprise/notice-settle.ts，规矩见那份开头。
 */
import { 包库 } from "@/lib/pack-db";
import { 不连累, 标这些已读, 恢复未读 } from "@/lib/enterprise/notice-settle";

const prisma = 包库("财务");

/** 撤销退款确认 / 撤销结算把单恢复成待确认 */
export const 退款恢复 = (ids: readonly string[]) => 恢复未读(ids.map((x) => `refund-new:${x}`));
/** 发票作废，开票申请回到待开 */
export const 开票恢复 = (ids: readonly string[]) => 恢复未读(ids.map((x) => `invoice-ask:${x}`));

export const 开票办结 = (id: string) => 标这些已读({ 键: [`invoice-ask:${id}`] });
/** 重提了：这个项目以前退回的那几条（T-1557） */
export const 退回开票办结 = (项目: string) => 不连累(async () => {
  const 们 = await prisma.entInvoiceRequest.findMany({ where: { projectId: 项目, status: "已退回" }, select: { id: true } });
  await 标这些已读({ 键: 们.map((x) => `invoice-ask-return:${x.id}`) });
});
export const 退款办结 = (id: string) => 标这些已读({ 键: [`refund-new:${id}`] });
