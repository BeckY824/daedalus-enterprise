"use server";
/**
 * 1212A-70c：转让 / 分配框的同线候选人（只读）。客户列表转让框、公海分配框打开时取一次；
 * 服务端按选中对象的业务线算好能接的人（同 owner-same-line-pick.ts），前端只在自己的名单上取交集。
 * 点了也没有写入：真转 / 真分时服务端各入口仍然各自拦跨线。
 */
import { requireUser } from "@/lib/auth";
import { 刚放回过 } from "@/lib/enterprise/pool-just-released";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 批客户标签线数 } from "@/lib/enterprise/owner-same-line";
import { 离职交接中的客户 } from "@/lib/enterprise/handover-db";
import { 有规矩 } from "@/lib/house-rules";
import { 同线可选人, 两线可选人, type 同线可选, type 两线可选 } from "@/lib/enterprise/owner-same-line-pick";

const 最多 = 2000;
const 串们 = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string").slice(0, 最多) : []);

export async function 取同线可选人(范围: { 客户?: string[]; 项目?: string[]; 公海?: boolean; 换人?: boolean; 两线?: boolean }): Promise<同线可选 & { 放回过?: Record<string, string>; 线?: 两线可选["线"] }> {
  const me = await requireUser();
  // 「换人」（T-1330）编号是浏览器传来的：不收项目（项目走 项目分配线，那边进门已查可见），客户只留自己看得到的。过不了的当没传，不回「没权限」
  const 换人 = 范围?.换人 === true;
  const 项目 = 换人 ? [] : 串们(范围?.项目);
  const 客户 = 换人 ? (await 分段查(串们(范围?.客户), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).map((c) => c.id) : 串们(范围?.客户);
  // T-1752：两条线都列只给客户转让框（换人）；别的入口传了也不认
  const 出 = 换人 && 范围?.两线 === true ? await 两线可选人({ 客户 }) : await 同线可选人({ 客户, 项目 });
  // T-1269：公海分配框另带「谁名下刚收回过哪几位」；T-1330：客户列表转让框（换人）同样带
  if (范围?.公海 !== true && !换人) return 出;
  const 放回过 = await 刚放回过(me, 客户, 项目, new Date(), 换人).catch((e) => { console.warn("[分配名单] 刚收回提示没查到：", e instanceof Error ? e.message : e); return {}; });
  return { ...出, 放回过 };
}

/** 1212A-70g：转让框跨页全选时，打开取一次选中客户自己标的业务线各几位（只读、只返回两个数）；手选方向和标签相反的限制按它算 */
export async function 取标签线数(客户ids: string[]): Promise<{ 内贸: number; 外贸: number }> {
  await requireUser();
  return 批客户标签线数(串们(客户ids));
}

/** T-1277：批量转让框打开时问一次——选中的里有几位正在离职交接中（只读、只回位数）；看不见的编号不算 */
export async function 取离职交接数(客户ids: string[]): Promise<number> {
  await requireUser();
  if (!有规矩("客户")) return 0;
  const 客户 = await 分段查(串们(客户ids), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }));
  return (await 离职交接中的客户(客户)).size;
}
