/** 飞书卡片「按勾选更新」动手前的权限 / 时限核对（只读不动） */
import { 读附件, 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import type { SessionUser } from "@/lib/auth";
import { 能改这条沟通, 本人限时改挡, 看不到客户改不了, 看不到客户改不了话, 不能改沟通话 } from "@/lib/enterprise/follow-perm";

const prisma = 包库("飞书");

export async function 真能删附件(附件id: string, 跟进id: string): Promise<string | null> {
  const { 认附件父记录 } = await import("@/lib/biz-core/attach-parent-enroll");
  const a = await 读附件("飞书").attachment.findFirst({ where: { id: 附件id, followUpId: 跟进id } });
  if (!a) return null; // 已经不在了，不算拦
  const 父 = await 认附件父记录(a, "删");
  return "错" in 父 ? 父.错 : null;
}

export async function 真能改内容(我: SessionUser, f: { id: string; customerId: string; ownerId: string; createdAt: Date; type: string; title: string }, 现在: Date): Promise<string | null> {
  // 限定层不给这条的（看不到客户），管理也只按本人 30 分钟判，同 saveFollowUp
  if ((await 能改这条沟通(我, { customerId: f.customerId, id: f.id })) && (await 读沟通原文("飞书").followUp.count({ where: { id: f.id } }))) return null;
  const 挡 = await 本人限时改挡(我, f, 现在);
  return 挡 === 不能改沟通话 && (await 看不到客户改不了(我, f.id)) ? 看不到客户改不了话 : 挡;
}
