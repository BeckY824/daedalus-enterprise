/** 销售订单号（T-1056，定稿二-11）：负责人或财务都能填、不必填，最长 50 字，空 = 清掉 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按单办, 按身份写, 接拒 } from "@/packs/finance/lib/board/write";

const prisma = 包库("财务");

export const 订单号上限 = 50;
const 拒 = (error: string) => ({ ok: false as const, error });

/** 看到的 = 打开框时页面上的旧号（空串 = 原来没填）；和库里对不上就拒，免得盖掉别人刚填的 */
export async function 存销售订单号(me: 谁 & { name: string }, projectId: unknown, 号: unknown, 看到的?: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const org = await 读组织();
  const 找 = (db: Pick<typeof prisma, "project">) => 看全部(() => 事务里读("财务", "项目", db).project.findFirst({ where: { id: String(projectId ?? ""), deletedAt: null }, select: { id: true, name: true, ownerId: true, pooledAt: true } }));
  const p = await 找(prisma);
  if (!p) return 拒("项目不在了，或者你看不到它");
  const 财 = 能办("财务", me, org) || (!!org && 是系统管理员(me, org));
  const 归他 = (x: { ownerId: string; pooledAt: Date | null } | null) => !!x && !x.pooledAt && x.ownerId === me.id;
  if (!财 && !归他(p)) return 拒("只有项目负责人和财务能填销售订单号");
  if (typeof 号 !== "string") return 拒("订单号不认得");
  const 新 = 号.trim();
  if (新.length > 订单号上限) return 拒(`订单号最长 ${订单号上限} 字`);
  const 写 = () => 查完再写(async (tx) => {
    if (!财 && !归他(await 找(tx))) return 拒("内容刚改过，刷新再看");
    const 现 = (await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { salesOrderNo: true } }))?.salesOrderNo ?? "";
    if (typeof 看到的 === "string" && 现 !== 看到的) return 拒("订单号刚被别人改过，刷新再看");
    if (现 === 新) return { ok: true as const };
    const 值 = { salesOrderNo: 新 || null };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, ...值 }, update: 值 });
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: "update", entity: "Project", entityId: p.id, summary: `${新 ? "填了" : "清掉了"}销售订单号（${p.name}）` });
    return { ok: true as const };
  });
  if (!财) return 写();
  // 总览列着所有单，看不到客户的财务也要填得了；公海里的照旧要自己看得到
  return (p.pooledAt ? 按身份写("财务", me, org, 写, [p.id]) : 按单办(me, org, p.id, 写)).catch(接拒);
}
