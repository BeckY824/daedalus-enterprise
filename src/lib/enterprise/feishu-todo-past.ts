/** T-1394：飞书点「记下这条待办」时日子已经过了（按北京日期）：不写，说清没记，给客户页链接去新建 */
import { beijingDay } from "@/lib/business-clock";
import { 完整链接 } from "./feishu-push";

export const 日子过了话 = "待办的日子已经过了，这条待办没有记；要记请到客户页新建";

export const 日子已过 = (plannedAt: unknown, 现在: number): boolean =>
  typeof plannedAt === "string" && !Number.isNaN(Date.parse(plannedAt)) && beijingDay(new Date(plannedAt)) < beijingDay(new Date(现在));

/** 提示里有这句话才加按钮；没配对外地址就只有话 */
export function 过期钮(话: string, 客户id: string | null | undefined) {
  const 链 = 话.includes(日子过了话) && 客户id ? 完整链接(`/customers/${客户id}`) : null;
  return 链 ? [{ tag: "button", type: "default", text: { tag: "plain_text", content: "去客户页" }, behaviors: [{ type: "open_url", default_url: 链 }] }] : [];
}
