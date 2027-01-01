/**
 * 财务包的「叫车」「接着办」两类通知（T-1592 甲、T-1617；T-1704 甲三从 enterprise/notice-live-ship.ts 原样搬来），由 notice-judge.ts 调
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import type { 消息现况, 判料, 现况条 } from "@/lib/pack-slots";
import { 只看, 要办, 已办 } from "@/lib/enterprise/notice-live-base";
import { 本次读组织 } from "@/lib/enterprise/notice-live-org";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 是系统管理员of } from "@/lib/project-core/org-core";
import { 已取消项目, 还没发出 } from "@/lib/project/finance-board/states";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

const prisma = 包库("财务");

export async function 叫车接着办现况(me: { id: string; role: string }, 条们: 判料["条们"]): Promise<Map<string, 消息现况>> {
  const 出 = new Map<string, 消息现况>();
  const [车, 续] = [条们("叫车"), 条们("接着办")];
  if (!车.length && !续.length) return 出;
  const org = await 本次读组织(条们);
  const 件们 = (们: 现况条[]) => [...new Set(们.map((x) => x.件))];

  if (车.length) {
    const 单们 = new Map((await 看全部(() => 分段查(件们(车), (段) => prisma.entShipment.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, method: true, verdictAt: true, project: { select: { result: true, exceptionCategoryId: true, deletedAt: true } } } })))).map((r) => [r.id, r]));
    // 发给谁同 shipment-notify.ts 岗位人：发运名单里办得了的；一个都没有由系统管理员代收。生产也收这条，但不用动手
    const 发运 = 指定人们("发运", org).filter((id) => 能办("发运", { id, role: "" }, org));
    const 我管 = 发运.length ? 发运.includes(me.id) : 是系统管理员of(org, me.id);
    for (const x of 车) {
      const r = 单们.get(x.件);
      if (!r || r.project.deletedAt || 已取消项目(r.project)) 出.set(x.id, 已办("已处理"));
      // 撤回放行后又放行的，只有最后一次那条算
      else if (r.status !== "已放行" || r.verdictAt?.getTime() !== Number(x.二)) 出.set(x.id, 已办("已处理"));
      else 出.set(x.id, 我管 && r.method === "叫车" && 财务板块开着() ? 要办 : 只看);
    }
  }

  // 改回进行中的「接着办」（T-1617）：原来那条请备货 / 请叫车还在的，恢复那条，这条只看；没收过原来那条的（名单换了人），这条算要办
  if (续.length) {
    const 单们 = new Map((await 看全部(() => 分段查(件们(续), (段) => prisma.entShipment.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, method: true, verdictAt: true, project: { select: { result: true, exceptionCategoryId: true, deletedAt: true } } } })))).map((r) => [r.id, r]));
    const 原 = (await 查通知("财务", prisma, { where: { userId: me.id, OR: [{ dedupeKey: { startsWith: "ship-ready-ask:" } }, { dedupeKey: { startsWith: "ship-goods:" } }, { dedupeKey: { startsWith: "ship-reready:" } }, { dedupeKey: { startsWith: "ship-verdict:" }, AND: { dedupeKey: { endsWith: ":岗" } } }] }, select: { dedupeKey: true } })).map((n) => n.dedupeKey);
    const 归我 = (岗: "生产" | "发运") => { const x = 指定人们(岗, org).filter((id) => 能办(岗, { id, role: "" }, org)); return x.length ? x.includes(me.id) : 是系统管理员of(org, me.id); };
    for (const x of 续) {
      const r = 单们.get(x.件);
      if (!r || r.project.deletedAt || 已取消项目(r.project) || 还没发出.notIn.includes(r.status)) { 出.set(x.id, 已办("已处理")); continue; }
      const 备 = r.status === "待备货" && 归我("生产") && !原.some((k) => ["ship-ready-ask", "ship-goods", "ship-reready"].some((h) => k === `${h}:${x.件}` || k.startsWith(`${h}:${x.件}:`)));
      const 叫 = r.status === "已放行" && r.method === "叫车" && 归我("发运") && !原.includes(`ship-verdict:${x.件}:${r.verdictAt?.getTime()}:岗`);
      出.set(x.id, (备 || 叫) && 财务板块开着() ? 要办 : 只看);
    }
  }
  return 出;
}
