/**
 * 飞书消息页「撤销」钮还能出多久（T-0520 甲）：和飞书卡「撤销这条跟进」同一判定（卡片刚记的能撤：本人记的、10 分钟内），
 * 再加卡上那几条前提——行是已写入、卡片态还活着、跟进还在、正文还是我们写进去的那份、客户没变。算出来的是「离截止还剩多少毫秒」（服务器钟算好给页面倒计时，页面不比对两边时钟）。
 * 只读这几条跟进，不写库。时钟注入。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 卡片刚记的能撤, 卡片撤销窗口分钟 } from "@/lib/enterprise/follow-perm";

const prisma = 包库("飞书");

type 行 = { id: string; status: string; customerId: string | null; followUpId: string | null; draftJson: string | null };

/** 传入的行必须已经是「本人的」；返回每行的剩余毫秒，不能撤的不在表里 */
export async function 撤销剩余们(me: { id: string }, 行们: 行[], 现在: number): Promise<Map<string, number>> {
  const 出 = new Map<string, number>();
  const 已写 = 行们.filter((r) => r.status === "confirmed" && r.followUpId);
  if (!已写.length) return 出;
  const 跟进们 = await 分段查(已写.map((r) => r.followUpId!), (段) => 读沟通原文("飞书").followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, createdAt: true, deletedAt: true, content: true, customerId: true } }));
  const 表 = new Map(跟进们.map((f) => [f.id, f]));
  for (const r of 已写) {
    const 态 = 读卡片态(r.draftJson);
    const f = 表.get(r.followUpId!);
    if (!态 || 态.终 || !f || f.deletedAt || 态.写入内容 === undefined || f.content !== 态.写入内容 || f.customerId !== r.customerId) continue;
    if (!卡片刚记的能撤(me, f, new Date(现在))) continue;
    出.set(r.id, f.createdAt.getTime() + 卡片撤销窗口分钟 * 60_000 - 现在);
  }
  return 出;
}
