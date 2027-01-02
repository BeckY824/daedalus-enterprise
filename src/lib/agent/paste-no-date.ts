/** 粘进输入框的聊天一个日期都没有、卡上按今天记的，提醒核对（T-1899） */
import dayjs from "dayjs";
import { beijingDay } from "@/lib/business-clock";
import { 按收到日换算 } from "@/lib/enterprise/feishu-paste-day";

export const 没写日期话 = "聊天没写日期，按今天记，请核对";

export function 没日期提示(原话: string, 卡们: readonly object[]): string {
  // 按收到日换算只在「像粘贴的聊天、一个日期都没写」时改原话：判法和它共用一份
  if (按收到日换算(原话, dayjs(0).toDate()) === 原话) return "";
  const 今天 = beijingDay(dayjs().toDate());
  const 按今天 = 卡们.some((卡) => {
    const c = 卡 as { kind?: string; occurredAt?: string };
    return (c.kind === "add_followup" || c.kind === "project_followup") && (!c.occurredAt || beijingDay(new Date(c.occurredAt)) === 今天);
  });
  return 按今天 ? 没写日期话 : "";
}
