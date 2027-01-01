/**
 * 回款重复记（T-1215）：同一项目前后 3 天内（北京日子差），或同一客户另一个项目同样前后 3 天内，已经有一笔同币种同金额的 → 先不写，回给人看「已有哪一笔」，人点「照记」才存，不硬拦（T-1390）。
 * 看不见那个项目的人只被告知「另一个项目也有一笔」，不带项目名、记的人和日子。
 * 和写入在同一个事务里判（查完再写）：两个人同时记、换页重记，后到的那个一定查得到先到的。
 * 「照记」带回的是看过的那几笔的 id：之后又多出一笔（连点两下「照记」、别人也照记了）就再问一次。
 */
import { dayjs } from "@/lib/utils"; import { 事务里读 } from "@/lib/pack-read";
import { 金额 } from "@/lib/currency";
import { 分段查 } from "@/lib/sql-chunk";
import { 日字 } from "@/packs/finance/lib/payment-fx-db";
import { 看全部 } from "@/lib/team-scope";
import { 能看项目, 创建人只读看, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org";

import type { 同款回款 } from "@/lib/project-core/payment-dup-type";
import type { 包库型 } from "@/lib/pack-db";
export type { 同款回款 };

export const 同款话 = (x: 同款回款) => `同样金额的回款可能已经记过：${x.笔.join("；")}。`;
export const 看不见的同款话 = "这位客户的另一个项目也有一笔同样金额的到账";

const 前后天数 = 3;

export async function 查同款回款(tx: 包库型<"财务">, me: 谁, org: 组织 | null, 这个: { id: string; customerId: string }, 好: { paidAt: Date; currency: string; amount: number }, 见过: unknown): Promise<同款回款 | null> {
  const 天 = 日字(好.paidAt);
  const 近 = (d: Date) => Math.abs(Date.parse(日字(d)) - Date.parse(天)) <= 前后天数 * 86_400_000;
  // 看全部：别的项目里的那一笔，记的人看不见那个项目也要问到
  const 同 = (await 看全部(async () => await tx.entProjectPayment.findMany({ where: { currency: 好.currency, amount: 好.amount, project: { customerId: 这个.customerId, deletedAt: null } }, orderBy: { createdAt: "asc" } }))).filter((r) => 近(r.paidAt));
  const 看过 = new Set(Array.isArray(见过) ? 见过 : []);
  if (同.every((r) => 看过.has(r.id))) return null;
  const 别ids = [...new Set(同.map((r) => r.projectId).filter((id) => id !== 这个.id))];
  const 项目们 = 别ids.length ? await 看全部(async () => await 分段查(别ids, (段) => 事务里读("财务", "项目", tx).project.findMany({ where: { id: { in: 段 } }, select: { ...权限项目选, id: true, name: true } }))) : [];
  const 看得见 = new Map(项目们.filter((p) => { const q = 带已加入(p); return !p.pooledAt && 能看项目(me, q, org) && !创建人只读看(me, q, org); }).map((p) => [p.id, p.name]));
  const 人 = await 分段查(同.flatMap((r) => (r.userId ? [r.userId] : [])), (段) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 一句 = (r: (typeof 同)[number]) => {
    const 尾 = `回款时间 ${日字(r.paidAt)}，${金额(r.amount, r.currency)}`;
    if (r.projectId === 这个.id) return `${人.find((u) => u.id === r.userId)?.name || "（记的人已不在）"} ${dayjs(r.createdAt).format("YYYY-MM-DD HH:mm")} 记的，${尾}`;
    const 名 = 看得见.get(r.projectId);
    return 名 === undefined ? 看不见的同款话 : `这位客户的项目「${名}」，${尾}`;
  };
  return { ids: 同.map((r) => r.id), 笔: [...new Set(同.map(一句))] };
}
