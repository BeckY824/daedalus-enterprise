/** 发货待办页顶上的「取消了，先停下」（T-1506）、「又改回进行中，接着办」（T-1617）、「客户把货退回来了」和记错的更正（T-1717）：岗位账号没有铃铛，在这页看、在这页点知道了。只读、只标自己的 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 名字打码器, 认不出也打, 链接编号 } from "@/lib/enterprise/name-mask";

const prisma = 包库("财务");

const 停下头 = "ship-stop:", 接着头 = "ship-resume:", 退回头 = "ship-returned:", 记错头 = "ship-return-undone:";
const 头是 = (头: string) => ({ dedupeKey: { startsWith: 头 } });
const 这几种 = { OR: [头是(停下头), 头是(接着头), 头是(退回头), 头是(记错头)] };

/** 和这一批现在的样子对得上的：退回要还是记着的那次（飞书推过的旧条不删）；更正要现在没记着退回（去掉后又重记，旧更正不能接着说不用收货） */
async function 对得上的(键们: string[]): Promise<Set<string>> {
  if (!键们.length) return new Set();
  const 单们 = await 看全部(() => 分段查([...new Set(键们.map((k) => k.split(":")[1]))], (段) => prisma.entShipment.findMany({ where: { id: { in: 段 } }, select: { id: true, returnedAt: true } })));
  const 记着 = new Map(单们.map((x) => [x.id, x.returnedAt?.getTime()]));
  return new Set(键们.filter((k) => { const [, id, 时] = k.split(":"); const 现 = 记着.get(id); return k.startsWith(退回头) ? 现 != null && String(现) === 时 : 现 == null; }));
}

/** 自己还没读的：「先停下」要项目现在也还取消着；「接着办」没有作废（又取消了、进了回收站）就列，单子在下面的表里办。都和铃铛同一个判法。退回和更正是「只看」的，带上正文（第几批、原因） */
export async function 我的停下通知(me: { id: string; role: string }): Promise<{ id: string; title: string; 接着: boolean }[]> {
  const 行们 = await 查通知("财务", prisma, {
    where: { userId: me.id, readAt: null, ...这几种 },
    select: { id: true, title: true, body: true, link: true, dedupeKey: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  if (!行们.length) return [];
  const [现况, 打, 对得上] = await Promise.all([消息现况们(me, 行们), 名字打码器(me.id), 对得上的(行们.map((r) => r.dedupeKey).filter((k) => k.startsWith(退回头) || k.startsWith(记错头)))]);
  const 是 = (r: { dedupeKey: string }, 头: string) => r.dedupeKey.startsWith(头);
  const 列 = (r: (typeof 行们)[number]) => {
    const 态 = 现况[r.id]?.态;
    if (是(r, 退回头) || 是(r, 记错头)) return 对得上.has(r.dedupeKey);
    return 态 === "要办" || (态 === "只看" && 是(r, 接着头));
  };
  return 行们.filter(列).map((r) => {
    const 字 = 是(r, 退回头) || 是(r, 记错头) ? `${r.title}：${r.body}` : r.title;
    return { id: r.id, title: 认不出也打(打, 字, 链接编号(r.link)), 接着: 是(r, 接着头) };
  });
}

/** 只标自己的这几种；已经读过的再点也算成 */
export async function 知道停下了(userId: string, id: string): Promise<void> {
  await prisma.entNotice.updateMany({ where: { id: String(id), userId, readAt: null, ...这几种 }, data: { readAt: new Date() } });
}
