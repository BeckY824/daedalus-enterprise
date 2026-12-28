/** 回收、将回收的铃铛发给谁，从 db.ts 搬出 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 读组织, 负责人和上级, type 组织 } from "@/lib/enterprise/org";

export type 回收收件人查 = (ownerId: string) => Promise<{ 人们: string[]; 说明: string }>;

/**
 * 回收、将回收的铃铛发给谁（11-02）：负责人 + 他的直属上级（上级看得出是谁的：说明里写负责人）。
 * 一遍扫只读一次组织，没东西要发就不读；读出错只发负责人，通知不能连累回收。待办提醒还是只给负责人
 */
export function 回收通知收件人(): 回收收件人查 {
  let 底: Promise<{ org: 组织; 名: Map<string, string> } | null> | undefined;
  const 读 = async () => {
    const [org, 人们] = await Promise.all([读组织(), prisma.user.findMany({ select: { id: true, name: true } })]);
    return { org, 名: new Map(人们.map((u) => [u.id, u.name])) };
  };
  return async (ownerId) => {
    if (!企业版()) return { 人们: [ownerId], 说明: "" };
    底 ??= 读().catch((e) => {
      console.warn("[通知] 读组织失败，回收提醒只发负责人：", e instanceof Error ? e.message : e);
      return null;
    });
    const d = await 底;
    if (!d) return { 人们: [ownerId], 说明: "" };
    const 名 = d.名.get(ownerId);
    return { 人们: 负责人和上级(d.org, ownerId), 说明: 名 ? `负责人：${名}` : "" };
  };
}
