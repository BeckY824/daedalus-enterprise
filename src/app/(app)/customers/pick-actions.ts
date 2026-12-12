"use server";
/**
 * 1212A-70c：转让 / 分配框的同线候选人（只读）。客户列表转让框、公海分配框打开时取一次；
 * 服务端按选中对象的业务线算好能接的人（同 owner-same-line-pick.ts），前端只在自己的名单上取交集。
 * 点了也没有写入：真转 / 真分时服务端各入口仍然各自拦跨线。
 */
import { requireUser } from "@/lib/auth";
import { 同线可选人, type 同线可选 } from "@/lib/enterprise/owner-same-line-pick";

const 最多 = 2000;
const 串们 = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string").slice(0, 最多) : []);

export async function 取同线可选人(范围: { 客户?: string[]; 项目?: string[] }): Promise<同线可选> {
  await requireUser();
  return 同线可选人({ 客户: 串们(范围?.客户), 项目: 串们(范围?.项目) });
}
