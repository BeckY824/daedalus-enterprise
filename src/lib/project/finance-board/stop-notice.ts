/** 发货待办页顶上的「取消了，先停下」（T-1506）和「又改回进行中，接着办」（T-1617）：岗位账号没有铃铛，在这页看、在这页点知道了。只读、只标自己的 */
import { prisma } from "@/lib/prisma";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 名字打码器, 认不出也打, 链接编号 } from "@/lib/enterprise/name-mask";

const 停下头 = "ship-stop:", 接着头 = "ship-resume:";
const 两种 = { OR: [{ dedupeKey: { startsWith: 停下头 } }, { dedupeKey: { startsWith: 接着头 } }] };

/** 自己还没读的：「先停下」要项目现在也还取消着；「接着办」没有作废（又取消了、进了回收站）就列，单子在下面的表里办。都和铃铛同一个判法 */
export async function 我的停下通知(me: { id: string; role: string }): Promise<{ id: string; title: string; 接着: boolean }[]> {
  const 行们 = await prisma.entNotice.findMany({
    where: { userId: me.id, readAt: null, ...两种 },
    select: { id: true, title: true, link: true, dedupeKey: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!行们.length) return [];
  const [现况, 打] = await Promise.all([消息现况们(me, 行们), 名字打码器(me.id)]);
  const 接着 = (r: { dedupeKey: string }) => r.dedupeKey.startsWith(接着头);
  return 行们.filter((r) => { const 态 = 现况[r.id]?.态; return 态 === "要办" || (接着(r) && 态 === "只看"); }).map((r) => ({ id: r.id, title: 认不出也打(打, r.title, 链接编号(r.link)), 接着: 接着(r) }));
}

/** 只标自己的这两种；已经读过的再点也算成 */
export async function 知道停下了(userId: string, id: string): Promise<void> {
  await prisma.entNotice.updateMany({ where: { id: String(id), userId, readAt: null, ...两种 }, data: { readAt: new Date() } });
}
