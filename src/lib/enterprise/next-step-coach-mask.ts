import { 教练文字打码法 } from "@/lib/biz-core/name-mask";

/** 教练（含兼教练）看别人客户的项目：下一步文字里的号码、微信号打码，按项目自己的客户判。能改下一步的是负责人本人，拿到的是原文 */
export async function 下一步教练打码<T extends { id: string; 下一步文字?: string | null }>(看的人: string, 去处: T[], 项目们: { 行: { id: string; customerId: string; nextStepText: string | null } }[]): Promise<T[]> {
  const 码 = await 教练文字打码法(项目们.map(({ 行 }) => 行.nextStepText), 看的人);
  const 客户of = new Map(项目们.map(({ 行 }) => [行.id, 行.customerId]));
  return 去处.map((x) => (x.下一步文字 ? { ...x, 下一步文字: 码(x.下一步文字, 客户of.get(x.id) ?? "") } : x));
}
