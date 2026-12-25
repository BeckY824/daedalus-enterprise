import type { Prisma } from "@/generated/prisma";
import { 负责人显示名 } from "@/lib/pool";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { prisma } from "../prisma";
import { statusLabel, type BusinessConfig } from "../business-config";
import { 可改字段表 } from "./proposals";
import { dayjs } from "../utils";

/**
 * 建议卡上「改之前是什么」的那一份值（字段名 → 现在显示成什么）。
 *
 * 两处用：生成卡片时记下来给人看（tools.ts）；人点确认时再取一份和卡上的比（dashboard/apply.ts，排查 D4）——
 * 卡片出来之后同事改过同一格，就不能拿卡上的旧判断盖掉人家刚改的。两处必须是同一个算法，所以只写这一份。
 *
 * **phone 不打码**：这是预填值，人点确认之后会原样写回库，打了码就是把假号存进去
 * （tests/agent-phone-mask.test.ts 里那条具名例外说的就是它）。
 */
export const 现值选取 = {
  id: true, name: true, shortName: true, customerNo: true, phone: true, school: true, grade: true, major: true,
  followStatus: true, decisionStatus: true, expectedSignAt: true, expectedSignOn: true, remark: true,
  salesOwner: { select: { name: true } },
  channelOwner: { select: { name: true } },
  channel: { select: { name: true } },
  referrerCustomer: { select: { id: true, name: true } },
} satisfies Prisma.CustomerSelect;

export type 现值客户 = Prisma.CustomerGetPayload<{ select: typeof 现值选取 }>;

export function 现值表(found: 现值客户): Record<string, string> {
  return {
    name: found.name,
    phone: found.phone ?? "",
    school: found.school ?? "",
    grade: found.grade ?? "",
    major: found.major ?? "",
    followStatus: found.followStatus,
    decisionStatus: found.decisionStatus,
    expectedSignAt: found.expectedSignOn ?? (found.expectedSignAt ? dayjs(found.expectedSignAt).format("YYYY-MM-DD") : ""),
    remark: found.remark ?? "",
    salesOwnerName: 负责人显示名(found.salesOwner?.name ?? ""),
    channelOwnerName: found.channelOwner?.name ?? "",
    channelName: found.channel?.name ?? "",
    referrerName: found.referrerCustomer?.name ?? "",
  };
}

/** 交到卡上、拿来比「被改过没有」的现值：名字按看的人打码，两头走同一个出口才对得上（T-1099） */
export async function 现值打码(found: 现值客户, userId?: string): Promise<Record<string, string>> {
  const 表 = 现值表(found), 打 = await 名字打码器(userId);
  return { ...表, name: 打.名(表.name, found.id), referrerName: 打.名(表.referrerName, found.referrerCustomer?.id) };
}

export async function 读现值(customerId: string): Promise<Record<string, string> | null> {
  const found = await prisma.customer.findUnique({ where: { id: customerId }, select: 现值选取 });
  return found ? 现值打码(found) : null;
}

/** 「这张卡出来之后有人改过」那句话里用：字段怎么叫、值怎么显示（状态按设置里改过的显示名） */
export function 字段名(f: string, b: BusinessConfig): string {
  if (f === "followStatus") return "跟进状态";
  if (f === "decisionStatus") return "决策状态";
  return (可改字段表(b) as Record<string, { label: string }>)[f]?.label ?? f;
}
export function 显示值(f: string, v: string, b: BusinessConfig): string {
  return f === "followStatus" || f === "decisionStatus" ? statusLabel(b, v) : v;
}
