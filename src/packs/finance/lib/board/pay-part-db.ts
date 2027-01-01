/**
 * 老单启用后又加了新的：每笔回款收的是「原来的」还是「新加的」（EntProjectPayment.part，空 = 原来的）。
 * 总开关关着、新单、没加过钱的老单：这里一律回 null，登记回款和以前一样、part 不写。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 读项目 } from "@/lib/pack-read";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 权限组织, type 组织 } from "@/lib/biz-core/org";
import { 字段权限of, 改不了的话 } from "@/lib/biz-core/field-perm";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 财务能管回款 } from "@/packs/finance/lib/proof-db";
import { 回款已确认, 已确认锁住话 } from "@/lib/project-core/proof-rules";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 两份欠款, 老单吗 } from "@/packs/finance/lib/board/stage-db";
import type { 归哪份 } from "@/packs/finance/lib/board/money";

const prisma = 包库("财务");

type 谁 = { id: string; role: string; name?: string };
/** 默认 null = 两样都还欠，要人选 */
export type 归份选法 = { 欠原: boolean; 欠新: boolean; 默认: 归哪份 | null };
export type 归份卡数据 = 归份选法 & { 归: Record<string, 归哪份>; 可改: string[] };

export const 要选话 = "这一单原来的和新加的都还没收齐，请到项目页的回款卡里记，选这笔收原来的还是收新加的";
const 进批话 = "这一单已经进了平台结算批次，不能再改收哪一样";

/** 事务外取（和付款阶段同一个判法）；总开关关着不查 */
export const 归份要看老单 = async (projectId: string): Promise<boolean> => 财务板块开着() && 看全部(() => 老单吗(projectId));

export async function 归份选法of(tx: 包库型<"财务">, projectId: string, 老: boolean): Promise<归份选法 | null> {
  const x = await 看全部(() => 两份欠款(tx, projectId, 老));
  if (!x) return null;
  // 只有一样欠就默认那样；两样都收够了默认新加的
  const 默认 = x.欠新 && x.欠原 ? null : x.欠原 ? "原来的" : "新加的";
  return { ...x, 默认 };
}

/** 提交上来的选择：认不出当没选 */
export const 认归份 = (v: unknown): 归哪份 | null => (v === "原来的" || v === "新加的" ? v : null);

const 进批了 = async (db: 包库型<"财务">, projectId: string) =>
  (await 看全部(() => db.entPlatformSettleItem.count({ where: { projectId, settle: { voidedAt: null } } }))) > 0;

async function 能记(db: 包库型<"财务">, me: 谁, org: 组织 | null, p: Parameters<typeof 能管项目>[1] & { id: string }) {
  return 能管项目(me, p, org) || (await 财务能管回款(db, me, org, p.id));
}

/** 回款卡要的东西：能记回款的人才给 */
export async function 读回款归份(me: 谁, projectId: string): Promise<归份卡数据 | null> {
  const 老 = await 归份要看老单(projectId);
  if (!老) return null;
  const org = await 权限组织();
  if (改不了的话(await 字段权限of(me.id), ["商机金额"])) return null;
  const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId } }));
  if (!p || p.deletedAt || !(await 能记(包库("财务"), me, org, p))) return null;
  const 选法 = await 归份选法of(包库("财务"), projectId, 老);
  if (!选法) return null;
  const 款 = await 看全部(() => prisma.entProjectPayment.findMany({ where: { projectId }, select: { id: true, part: true, confirmedAt: true } }));
  const 批 = await 进批了(包库("财务"), projectId);
  return { ...选法, 归: Object.fromEntries(款.map((r) => [r.id, 认归份(r.part) ?? "原来的"])), 可改: 批 ? [] : 款.filter((r) => !回款已确认(r)).map((r) => r.id) };
}

/** 改一笔回款收哪一样：权限同记回款；财务确认过的、进了结算批次的不许改；随事务留日志 */
export async function 改回款归属(me: 谁 & { name: string }, paymentId: string, 改成: unknown): Promise<{ ok: true; projectId: string } | { ok: false; error: string }> {
  if (!财务板块开着()) return { ok: false, error: "财务板块没打开" };
  const 份 = 认归份(改成);
  if (!份) return { ok: false, error: "要选收原来的还是收新加的" };
  const org = await 权限组织();
  const 挡 = 改不了的话(await 字段权限of(me.id), ["商机金额"]);
  if (挡) return { ok: false, error: 挡 };
  const 先 = await 看全部(() => prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, select: { projectId: true } }));
  if (!先) return { ok: false, error: "这笔回款已经不在了，刷新看看" };
  const 老 = await 归份要看老单(先.projectId);
  return 凭证写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: String(paymentId) }, include: { project: true } });
    if (!r || r.project.deletedAt) return { ok: false as const, error: "这笔回款已经不在了，刷新看看" };
    const p = r.project;
    if (!(await 能记(tx, me, org, p))) return { ok: false as const, error: "只有项目负责人、系统管理员或财务能改" };
    if (回款已确认(r)) return { ok: false as const, error: 已确认锁住话 };
    if (await 进批了(tx, p.id)) return { ok: false as const, error: 进批话 };
    if (!(await 归份选法of(tx, p.id, 老))) return { ok: false as const, error: "这一单不分原来的和新加的" };
    const 原 = 认归份(r.part) ?? "原来的";
    if (原 === 份) return { ok: true as const, projectId: p.id };
    if ((await tx.entProjectPayment.updateMany({ where: { id: r.id, part: r.part, confirmedAt: null }, data: { part: 份 } })).count !== 1) return { ok: false as const, error: "刚有人改过这笔回款，刷新看看" };
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "update", entity: "Project", entityId: p.id, summary: `项目「${p.name}」一笔回款从收${原}改成收${份}`, detail: JSON.stringify({ 回款: r.id, 改前: 原, 改后: 份 }) });
    return { ok: true as const, projectId: p.id };
  }));
}
