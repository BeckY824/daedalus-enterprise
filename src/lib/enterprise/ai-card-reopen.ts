/** 重开对话：建客户卡按库里的记号认写没写成（T-1449），别的卡再加上 ai_apply 留痕（T-1559）。记号整段对话一次查回来，只查本人的 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 分段查 } from "@/lib/sql-chunk";
import type { 带卡记 } from "@/lib/ai-card-refs";
import { 认卡号, type 记下的卡 } from "@/lib/biz-core/ai-card-once";
import { 记的还在, 项目在我名下, 记过改了话 } from "./ai-card-after";

/** 话 = 写成过、后来删了并了进公海了（和再点时同一句），不带链接 */
export type 已建 = { href?: string; 话?: string };

/** 逐条消息回：写成了哪几张（没有的不带），以及是不是整轮的卡都写成了 */
export async function 认已建卡(userId: string, 各条: unknown[], 时们: Date[] = []): Promise<({ 已写入: 已建[]; 全写了: boolean } | undefined)[]> {
  const 键们 = 各条.map((r) => {
    const 号们 = (r as 带卡记 | null)?.建客卡;
    return Array.isArray(号们) ? 号们.flatMap((v) => (认卡号(v) ? [`${v}:1`] : [])) : [];
  });
  const 别们 = 各条.map((r) => { const 号们 = (r as 带卡记 | null)?.别卡; return Array.isArray(号们) ? 号们.filter((v) => !!认卡号(v)) : []; });
  const 全部 = [...new Set(键们.flat())];
  const 别成 = await 认别的卡(userId, [...new Set(别们.flat())], 时们.filter((_, i) => 别们[i].length));
  if (!全部.length && !别成.size) return 各条.map(() => undefined);
  const 行 = await 分段查(全部, (段) => prisma.entAiCardOnce.findMany({ where: { userId, key: { in: 段 } }, select: { key: true, result: true } }));
  const 成 = new Map<string, 已建>();
  for (const x of 行) {
    const 上 = JSON.parse(x.result) as 记下的卡;
    if (!(await 记的还在(上))) { 成.set(x.key, { 话: 记过改了话 }); continue; }
    const href = 上.种类 === "线索" ? "/leads" : 上.项目 && (await 项目在我名下(userId, 上.项目)) ? `/projects/${上.项目}` : undefined;
    成.set(x.key, href ? { href } : {});
  }
  return 各条.map((r, i) => {
    const 已写入 = [...键们[i].flatMap((k) => 成.get(k) ?? []), ...别们[i].flatMap((k) => 别成.get(k) ?? [])];
    return 已写入.length ? { 已写入, 全写了: 已写入.length === (r as 带卡记).卡数 } : undefined;
  });
}

/** 一轮几张卡只写了其中几张时，得看得出是哪张 */
const 卡名: Record<string, string> = {
  add_followup: "沟通", project_followup: "沟通", add_plan: "跟进计划", update_customer: "客户资料", set_status: "状态", update_channel: "渠道资料", contact_update: "联系人",
  project_node: "推进", project_profile: "项目资料", payment_add: "回款", payment_delete: "删回款", customer_delete: "删客户", blocker_resolve: "卡点", add_contract: "合同", add_opportunity: "商机", lead_verify: "线索验证",
};
const 写了话 = (kind: string | null) => `${卡名[kind ?? ""] ?? ""}已写入`;

type 留痕 = { 卡号?: string; 撤?: string; 号?: string; 全退?: boolean; 删除只是申请?: boolean; targetId?: string };
const 读 = (v: string | null): 留痕 => { try { return (JSON.parse(v ?? "null") as 留痕 | null) ?? {}; } catch { return {}; } };

/** 建客户以外的卡：有没撤销的 ai_apply 留痕，或有记号（「记成进程」只有记号）就是写成了；撤销会删记号、留 ai_undo */
async function 认别的卡(userId: string, 号们: string[], 时们: Date[]): Promise<Map<string, 已建>> {
  const 成 = new Map<string, 已建>();
  if (!号们.length || !时们.length) return 成;
  // 落库可能比确认晚（重试、续答），往前多看一天
  const 起 = new Date(Math.min(...时们.map((t) => t.getTime())) - 86_400_000);
  const 本人 = { userId, entity: "Ai", at: { gte: 起 } };
  const 记号 = await 分段查(号们.map((v) => `${v}:1`), (段) => prisma.entAiCardOnce.findMany({ where: { userId, key: { in: 段 } }, select: { key: true, result: true } }));
  const 写了 = await 分段查(号们, (段) => prisma.auditLog.findMany({ where: 段.length ? { ...本人, action: "ai_apply", OR: 段.map((v) => ({ detail: { contains: `"卡号":${JSON.stringify(v)}` } })) } : { id: { in: [] } }, select: { id: true, at: true, detail: true, entityId: true } }));
  const 撤了 = 写了.length ? (await prisma.auditLog.findMany({ where: { ...本人, action: "ai_undo" }, select: { at: true, detail: true } })).map((x) => ({ at: x.at, ...读(x.detail) })) : [];
  const 项目of = new Map<string, string | undefined>();
  for (const x of 写了) {
    const d = 读(x.detail);
    const 撤过 = 撤了.some((u) => { const 键 = u.撤 ?? (u.全退 ? u.号 : undefined); return !!键 && u.at >= x.at && (键 === x.id || 键 === d.撤); });
    if (d.卡号 && !撤过) { 成.set(d.卡号, { 话: d.删除只是申请 ? "已申请删客户，等系统管理员同意" : 写了话(x.entityId) }); 项目of.set(d.卡号, d.targetId); }
  }
  for (const x of 记号) {
    const 号 = x.key.slice(0, -2), 上 = JSON.parse(x.result) as 记下的卡;
    const 在 = await 记的还在(上);
    成.set(号, { 话: 在 ? (成.get(号)?.话 ?? "已写入") : 记过改了话 });
    项目of.set(号, 在 ? (上.项目 ?? 项目of.get(号)) : undefined);
  }
  // 「查看」只给还在我名下、客户也没删的项目
  const 项目们 = [...new Set([...项目of.values()].filter((v): v is string => !!v))];
  const 能看 = new Set((await 看全部(() => 分段查(项目们, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ownerId: userId, deletedAt: null, customer: { deletedAt: null }, ...项目不在公海 }, select: { id: true } })))).map((p) => p.id));
  for (const [号, 项目] of 项目of) if (项目 && 能看.has(项目)) 成.set(号, { ...成.get(号), href: `/projects/${项目}` });
  return 成;
}
