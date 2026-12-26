import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只读角色 } from "@/lib/enterprise/permissions";
import { 我的挂靠申请, 读只读卡天数 } from "@/lib/enterprise/attach-approval";
import { 读待补建栏 } from "@/lib/enterprise/repeat-unbuilt";
import { 读重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import AttachView from "./AttachView";

export const dynamic = "force-dynamic";

/**
 * 「重复客户处理」（P-看-13）：重复咨询待办 / 审批；我申请过查看的（有才显示），批准了、没过期的点开这家客户的只读卡。
 * 查看申请已取消（E-850），没有审批栏。只在企业版有；只读管理员没有这一页。
 * 再下面是「重复咨询待补建」（P-公海-15 后半，repeat-unbuilt.ts）：客户负责人的直属上级、系统管理员看全部内容、补建 / 不补建；
 * 交的市场同事只看自己交的几条和处理结果（只有客户编号）；别人这一栏不出现。出口 C 没建的那条通知点进来落在这一栏
 */
async function AttachPage() {
  const me = await requireUser();
  if (!企业版()) notFound();
  const org = await 权限组织();
  if (!org || 只读角色(me, org)) notFound();
  const [我的, 待补建, 重复咨询, 只读天数] = await Promise.all([我的挂靠申请(me), 读待补建栏(me), 读重复咨询栏(me), 读只读卡天数()]);
  return <AttachView 我的={我的} 待补建={待补建} 重复咨询={重复咨询} 只读天数={只读天数} />;
}

export default 名字打码页(AttachPage);
