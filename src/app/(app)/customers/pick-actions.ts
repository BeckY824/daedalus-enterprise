"use server";
/**
 * 1212A-70c：转让 / 分配框的同线候选人（只读）。客户列表转让框、公海分配框打开时取一次；
 * 服务端按选中对象的业务线算好能接的人（同 owner-same-line-pick.ts），前端只在自己的名单上取交集。
 * 点了也没有写入：真转 / 真分时服务端各入口仍然各自拦跨线。
 */
import { requireUser } from "@/lib/auth";
import { 刚放回过 } from "@/lib/enterprise/pool-just-released";
import { 批客户标签线数 } from "@/lib/enterprise/owner-same-line";
import { 同线可选人, type 同线可选 } from "@/lib/enterprise/owner-same-line-pick";

const 最多 = 2000;
const 串们 = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string").slice(0, 最多) : []);

export async function 取同线可选人(范围: { 客户?: string[]; 项目?: string[]; 公海?: boolean }): Promise<同线可选 & { 放回过?: Record<string, string> }> {
  const me = await requireUser();
  const 客户 = 串们(范围?.客户), 项目 = 串们(范围?.项目);
  const 出 = await 同线可选人({ 客户, 项目 });
  // T-1269：公海分配框另带「谁名下刚收回过哪几位」
  return 范围?.公海 === true ? { ...出, 放回过: await 刚放回过(me, 客户, 项目).catch((e) => { console.warn("[公海分配] 刚收回提示没查到：", e instanceof Error ? e.message : e); return {}; }) } : 出;
}

/** 1212A-70g：转让框跨页全选时，打开取一次选中客户自己标的业务线各几位（只读、只返回两个数）；手选方向和标签相反的限制按它算 */
export async function 取标签线数(客户ids: string[]): Promise<{ 内贸: number; 外贸: number }> {
  await requireUser();
  return 批客户标签线数(串们(客户ids));
}
