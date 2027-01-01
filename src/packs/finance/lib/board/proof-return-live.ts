/**
 * 「回款凭证被退回，请重传」进不进「要处理」（T-1590）：那笔回款还没确认、手里一张有效凭证都没有，而且我还能补（负责人本人、财务、系统管理员）才算要办。
 * 补传、确认、删回款、进公海、转给别人后自动退出；退回消息只发给上传人，所以同一笔我传的退过几张时，只有最后被别人退的那条算；别人传的、自己退自己的不拿来比。
 * 只读。「退回没补」和催补用同一份判断（proof-returned.ts）。
 */
import { 读附件 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/enterprise/org";
import { 能填结算 } from "@/lib/enterprise/permissions";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 退回过的回款 } from "@/packs/finance/lib/board/proof-returned";

const prisma = 包库("财务");

/** 附件编号 → "要办" 或了结的话；「财务确认」关着判不了，回空的（照原来只看） */
export async function 退回凭证现况(me: { id: string; role: string }, 附件ids: readonly string[]): Promise<Map<string, string>> {
  const 出 = new Map(附件ids.map((id) => [id, "已处理"]));
  if (!附件ids.length || !凭证开着()) return new Map();
  const [证, org] = await Promise.all([
    看全部(() => 分段查([...附件ids], (段) => 读附件("财务").attachment.findMany({ where: { id: { in: 段 } }, select: { id: true, paymentId: true } }))),
    读组织(),
  ]);
  const 款ids = [...new Set(证.flatMap((a) => (a.paymentId ? [a.paymentId] : [])))];
  const [款们, 退们] = await 看全部(() => Promise.all([
    分段查(款ids, (段) => prisma.entProjectPayment.findMany({ where: { id: { in: 段 } }, select: { id: true, confirmedAt: true, project: { select: { ownerId: true, pooledAt: true, deletedAt: true } } } })),
    分段查(款ids, (段) => 读附件("财务").attachment.findMany({ where: { paymentId: { in: 段 }, returnedAt: { not: null }, userId: me.id }, select: { id: true, paymentId: true, returnedAt: true, returnedById: true } })),
  ]));
  const 况 = await 看全部(() => 退回过的回款(款们));
  // 同「谁能传凭证」（proof-perm.ts）：不看财务板块开没开
  const 管钱 = 能填结算(me, org);
  for (const a of 证) {
    const r = 款们.find((x) => x.id === a.paymentId);
    if (!r || r.project.deletedAt || r.confirmedAt) continue;
    if (r.project.pooledAt || (r.project.ownerId !== me.id && !管钱)) { 出.set(a.id, "已转走"); continue; }
    const 种 = 况.get(r.id)?.种;
    if (种 !== "退回") { if (种 === "补传") 出.set(a.id, "已补传"); continue; }
    const 我的 = 退们.filter((x) => x.paymentId === r.id && x.returnedById !== me.id);
    const 末 = 我的.reduce<(typeof 我的)[number] | null>((x, y) => (!x || y.returnedAt! > x.returnedAt! ? y : x), null);
    if (!末 || 末.id === a.id) 出.set(a.id, "要办");
  }
  return 出;
}
