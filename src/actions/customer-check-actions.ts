"use server";

import { requireUser } from "@/lib/auth";
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 看得到, 读的我 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 验客户电话 } from "@/lib/biz-core/contact-format";
import { 全公司查号, 撞号结论 } from "@/lib/enterprise/contact-dedupe";
import { 规整手机号 } from "@/lib/phone";
import { 同号条件, 分机留存起 } from "@/lib/biz-core/phone-dedupe";
import { 撞到的字段 } from "@/lib/enterprise/dupe-say";
import { 全称或显名 } from "@/lib/biz-core/customer-title";
import { 离职负责人找谁 } from "@/lib/enterprise/departed-owner";
import { 负责人显示名 } from "@/lib/pool";
import { 可选客户 } from "@/lib/enterprise/options";

/**
 * 撞号时给界面的那位。业务员撞到同事名下、自己看不到的（团队版两档权限）：**只给负责人 + 客户名**，
 * id / 学校 / 录入时间都是 null——10-04 拍板只给负责人，10-19 跨成员查重时用户改成「只露同事名 + 客户名」，
 * 够他知道「这号是谁在跟、跟的是哪位」，打不开、也看不到客户的其它资料
 */
export type DuplicateHit = {
  id: string | null;
  name: string | null;
  customerNo?: number | null;
  school: string | null;
  salesOwnerName: string;
  createdAt: string | null;
  /** 企业版：负责人已离职（11-03 C4-5），该找谁（他在职的直属上级，没有就「系统管理员」） */
  负责人已离职找?: string;
  /** 别业务线的公海客户：只有客户名和业务线 */
  别线公海?: "内贸" | "外贸";
} | null;

/** 按手机号查重。手机号唯一性最可靠，姓名可能重名。和保存那一步一样先规整：「138 0000 1111」就是 13800001111 */
export async function checkDuplicate(phone: string, excludeId?: string): Promise<DuplicateHit> {
  const me = await requireUser();
  /*
    企业版客户没有电话（E-260）：客户电话格不再存号，新建弹窗电话失焦按联系人号码查（全公司查号：联系人电话格、号码几行、跨类型），
    撞到的说法同保存时（撞号结论：看得到的说是谁，看不到的只说负责人）。格式不对的不查（保存时会拦）。审查 6
  */
  if (有规矩("客户")) {
    const 验 = 验客户电话(phone);
    if (!验.ok || !验.值) return null;
    const ids = await 全公司查号(prisma, "手机号", 验.值, 验.键, excludeId);
    return (await 撞号结论(prisma, ids, me.id, await 读的我(defaultClient))).撞;
  }
  const 号 = 规整手机号(phone);
  if (!号) return null;
  const 起 = await 分机留存起();
  // 看全部：团队版业务员录到同事已有的号码，也要提醒「这号有人在跟」——但只给负责人，不露是哪位（见 DuplicateHit）
  const hit = await 看全部(async () => prisma.customer.findFirst({
    where: { AND: [await 同号条件(prisma, 号, 起), ...(excludeId ? [{ id: { not: excludeId } }] : [])] },
    select: { school: true, createdAt: true, ...撞到的字段 },
  }));
  if (!hit) return null;
  const 看得见 = 看得到(hit, await 读的我(defaultClient));
  const 找谁 = await 离职负责人找谁(hit.salesOwnerId);
  return {
    id: 看得见 ? hit.id : null,
    name: 全称或显名(hit),
    ...(看得见 && hit.customerNo != null ? { customerNo: hit.customerNo } : {}),
    school: 看得见 ? hit.school : null,
    salesOwnerName: 负责人显示名(hit.salesOwner?.name ?? "同事"),
    createdAt: 看得见 ? hit.createdAt.toISOString() : null,
    ...(找谁 ? { 负责人已离职找: 找谁 } : {}),
  };
}

/**
 * 客户表单里「推荐人 → 已有客户」的候选，表单打开时才来取（2026-10-20）。
 *
 * 原来客户列表页和详情页出页时就把全部客户的 id + 名字塞进页面数据：1 万客户时
 * 光这一项就几百 KB，每次进列表都要传、要解析，可大多数时候根本没人点开这个下拉。
 * 口径照旧（lib/enterprise/options.ts 的 可选客户：按名字排，团队里看不到的照旧看不到），
 * 排除自己由表单那边做（原来详情页传了 除了=自己，表单里也滤了一遍，两层是一回事）。
 */
export async function 推荐人候选(): Promise<{ id: string; name: string }[]> {
  await requireUser();
  return 可选客户();
}
