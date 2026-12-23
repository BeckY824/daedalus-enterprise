import { 金额遮的项目ids } from "@/lib/project/amount-mask";

/** 客户页项目行带不带金额：页签里的项目，去掉 E-1266 遮金额的（公海里的、下级建别人负责的） */
export async function 能看钱的页签ids(me: { id: string }, ids: string[]): Promise<Set<string>> {
  const 遮 = await 金额遮的项目ids(me, ids);
  return new Set(ids.filter((id) => !遮.has(id)));
}
