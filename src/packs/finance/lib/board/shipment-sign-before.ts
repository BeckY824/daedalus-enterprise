/** 点「已签收」时改了项目的物流状态（T-1879）：记下原值，撤签收照它退。记在操作日志里，写法同 shipment-ship-before */
import { 记操作, 查操作 } from "@/lib/pack-write/notice";
import { 改项目 } from "@/lib/pack-write/project";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import type { 包库型 } from "@/lib/pack-db";

/** 签于 = 这次点的时刻（毫秒）；次 = 同一次签收又补的第几条；猜 = 「原」没有记录、按发货时的算，退了要请人核对 */
export type 签前 = { 单号: string; 签于: number; 次?: number; 原: string | null; 写: string; 猜?: true };
const 记号 = "shipment-signed-before";
type 事务 = 包库型<"财务">;

export async function 签收写物流(tx: 事务, me: { id: string; name: string }, projectId: string, 单号: string, 签于: Date, 写: string) {
  const { logisticsStatus: 原 } = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true } }));
  await 改项目("财务", tx, projectId, { logisticsStatus: 写 });
  if (原 !== 写) await 记签前(tx, me, projectId, { 单号, 签于: 签于.getTime(), 原, 写 });
}

/** 同一次签收可以记好几条（撤了又补记）：第几条在这里统一数，不然新记的会跟用掉的那条同号、一写下就算用过 */
export async function 记签前(tx: 事务, me: { id: string; name: string }, projectId: string, x: Omit<签前, "次">) {
  const 次 = (await 签前们(tx, projectId)).filter((r) => r.单号 === x.单号 && r.签于 === x.签于).length;
  return 记操作("财务", tx, { userId: me.id, userName: me.name, action: 记号, entity: "Project", entityId: projectId, summary: "记下点「已签收」之前的物流状态", detail: JSON.stringify({ ...x, 次 }) });
}

/** 新的在前 */
export async function 签前们(tx: 事务, projectId: string): Promise<签前[]> {
  const 行 = await 看全部(() => 查操作("财务", tx, { where: { action: 记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } }));
  return 行.map((x) => JSON.parse(x.detail!) as 签前);
}

/** 一条签收记录：单号＋点的时刻＋第几条 */
export type 签号 = { 单号: string; 签于: number; 次?: number };
export const 同签 = (a: 签号, b: 签号) => a.单号 === b.单号 && a.签于 === b.签于 && (a.次 ?? 0) === (b.次 ?? 0);
const 用过记号 = "shipment-signed-used";

/** 物流真的照这条记录退回了：这条就用掉了，以后再看到「已签收」不算它写的 */
export const 记用过 = (tx: 事务, me: { id: string; name: string }, projectId: string, { 单号, 签于, 次 }: 签号) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action: 用过记号, entity: "Project", entityId: projectId, summary: "物流状态退回了签收之前", detail: JSON.stringify({ 单号, 签于, 次 }) });

/** 还没用掉的签收记录，新的在前 */
export async function 没用过的(tx: 事务, projectId: string, 全: readonly 签前[]): Promise<签前[]> {
  const 行 = await 看全部(() => 查操作("财务", tx, { where: { action: 用过记号, entity: "Project", entityId: projectId }, select: { detail: true } }));
  const 用了 = 行.map((x) => JSON.parse(x.detail!) as 签号);
  return 全.filter((r) => !用了.some((u) => 同签(u, r)));
}

/**
 * 眼下项目上的「已签收」是哪次签收写的：null = 没有哪次，是人手选的；undefined = 有没记录的签收，说不准。
 * 发们 = 眼下还算数的发货时刻：签收之后又发过货，就不是那次写的了
 */
export async function 谁写的(tx: 事务, projectId: string, 现: string | null, 发们: readonly number[]): Promise<签号 | null | undefined> {
  const 全 = await 签前们(tx, projectId), 末发 = Math.max(0, ...发们);
  const 这 = (await 没用过的(tx, projectId, 全)).find((r) => r.写 === 现 && r.签于 >= 末发);
  if (这) return { 单号: 这.单号, 签于: 这.签于, 次: 这.次 };
  const 签了 = await 看全部(() => tx.entShipment.findMany({ where: { projectId, signedAt: { not: null } }, select: { id: true } }));
  return 签了.some((x) => !全.some((r) => r.单号 === x.id)) ? undefined : null;
}

/** 没经过「点签收」又变回「已签收」的：给最后签的那批补一条记录（有没用掉的就不补；原来记过签收前是什么的照用，没记过的算猜） */
export async function 补签前(tx: 事务, me: { id: string; name: string }, projectId: string, 批们: readonly { id: string; signedAt: Date | null }[], x: { 原: string | null; 写: string }) {
  const 末 = 批们.filter((b) => b.signedAt).sort((a, b) => b.signedAt!.getTime() - a.signedAt!.getTime())[0];
  if (!末) return;
  const 全 = await 签前们(tx, projectId), 号 = { 单号: 末.id, 签于: 末.signedAt!.getTime() };
  const 这次 = (rs: readonly 签前[]) => rs.filter((r) => r.单号 === 号.单号 && r.签于 === 号.签于), 记过 = 这次(全);
  if (这次(await 没用过的(tx, projectId, 全)).length) return;
  const 真 = 记过.find((r) => !r.猜);
  await 记签前(tx, me, projectId, { ...号, ...x, ...(真 ? { 原: 真.原 } : { 猜: true as const }) });
}
