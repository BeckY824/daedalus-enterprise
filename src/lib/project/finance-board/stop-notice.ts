/** 发货待办页顶上的「取消了，先停下」（T-1506）：岗位账号没有铃铛，在这页看、在这页点知道了。只读、只标自己的 */
import { prisma } from "@/lib/prisma";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 名字打码器, 认不出也打, 链接编号 } from "@/lib/enterprise/name-mask";

const 停下头 = "ship-stop:";

/** 自己还没读、项目现在也还取消着的；还算不算和铃铛「要处理」同一个判法 */
export async function 我的停下通知(me: { id: string; role: string }): Promise<{ id: string; title: string }[]> {
  const 行们 = await prisma.entNotice.findMany({
    where: { userId: me.id, readAt: null, dedupeKey: { startsWith: 停下头 } },
    select: { id: true, title: true, link: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!行们.length) return [];
  const [现况, 打] = await Promise.all([消息现况们(me, 行们), 名字打码器(me.id)]);
  return 行们.filter((r) => 现况[r.id]?.态 === "要办").map((r) => ({ id: r.id, title: 认不出也打(打, r.title, 链接编号(r.link)) }));
}

/** 只标自己的「先停下」；已经读过的再点也算成 */
export async function 知道停下了(userId: string, id: string): Promise<void> {
  await prisma.entNotice.updateMany({ where: { id: String(id), userId, readAt: null, dedupeKey: { startsWith: 停下头 } }, data: { readAt: new Date() } });
}
