/**
 * 撞上的号码是不是这位客户已有的号（某位联系人的，或就是客户电话）。是 → 确认卡点「是」时联系人姓名免填（T-1266）。
 * 只回是 / 否：联系人姓名不露给录入人。按客户名 / 公司名撞上的没有号码可对，一律否
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 号键 } from "@/lib/phone";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 撞上的联系人 } from "./dedupe-claim";

const 号码对应联系人话 = "号码对应的联系人";

export async function 号码对得上客户(customerId: string, 键类型: string, 键值: string): Promise<boolean> {
  if (!["手机号", "邮箱", "微信", "旺旺ID"].includes(键类型)) return false;
  const 验 = 验号码(键类型, 键值);
  if (!验.ok) return false;
  if (await 撞上的联系人(prisma, customerId, 验, true)) return true;
  if (键类型 !== "手机号") return false;
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { phone: true } }));
  const 去区号 = (p: string) => 号键(p).replace(/^\+?86(?=\d{11}$)/, "");
  return !!c?.phone && 去区号(c.phone) === 去区号(验.值);
}

/** 点「是」时没填联系人姓名、号码又对得上：推给负责人的正文里写「联系人：号码对应的联系人」 */
export async function 补联系人<T extends { 联系人?: string | null }>(料: T, customerId: string, 键类型: string, 键值: string): Promise<T> {
  return !料.联系人 && (await 号码对得上客户(customerId, 键类型, 键值)) ? { ...料, 联系人: 号码对应联系人话 } : 料;
}
