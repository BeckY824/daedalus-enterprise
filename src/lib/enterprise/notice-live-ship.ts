/**
 * 消息「要处理」里要本人动手的四类（T-1592 甲）：叫车、二次新建审批、跨负责人合并确认、回收次数满请确认恢复。
 * 只读；这一页真有哪类才查哪类。结果类的键（:结束、-done、不带「:岗」的）不进来，照旧只看。
 * 会回头引到 notify 的几个文件用到时才载，免得和 notify → notice-live 成环
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 已取消项目, 还没发出 } from "@/lib/project/finance-board/states";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 能办, 指定人们 } from "./finance-people";
import { 是系统管理员of } from "./org-core";
import { 读组织 } from "./org";
import type { 消息现况 } from "./notice-live";

export type 现况条 = { id: string; 读: boolean; 件: string; 二: string; 建: Date; 键: string };
/** 键 → [事, 编号, 第二段]，接在 notice-live.ts 的 键式 后面 */
export const 审批发运键式: readonly (readonly [string, RegExp])[] = [
  ["叫车", /^ship-verdict:([^:]+):(\d+):岗$/], // 不带「:岗」的是告诉负责人的结果
  ["接着办", /^ship-resume:([^:]+):\d+$/],
  ["二次新建", /^repeat-create-gate(?:-up)?:([^:]+)(?::[^:]+)?$/],
  ["跨并", /^xmerge:([^:]+):发起$/],
  ["回收满", /^recap-full:([^:]+):(.+):confirm$/], // 二 = 第几轮；不带尾的告诉本人、:fyi 抄送
];

const 只看: 消息现况 = { 态: "只看" };
const 要办: 消息现况 = { 态: "要办" };
const 已办 = (话: string): 消息现况 => ({ 态: "已办", 话 });

export async function 审批发运现况(me: { id: string; role: string }, 条们: (事: string) => 现况条[], 现在: Date): Promise<Map<string, 消息现况>> {
  const 出 = new Map<string, 消息现况>();
  const [车, 建, 并, 满, 续] = [条们("叫车"), 条们("二次新建"), 条们("跨并"), 条们("回收满"), 条们("接着办")];
  if (!续.length && !车.length && !建.length && !并.length && !满.length) return 出;
  const org = await 读组织();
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
    const 原 = (await prisma.entNotice.findMany({ where: { userId: me.id, OR: [{ dedupeKey: { startsWith: "ship-ready-ask:" } }, { dedupeKey: { startsWith: "ship-goods:" } }, { dedupeKey: { startsWith: "ship-reready:" } }, { dedupeKey: { startsWith: "ship-verdict:" }, AND: { dedupeKey: { endsWith: ":岗" } } }] }, select: { dedupeKey: true } })).map((n) => n.dedupeKey);
    const 归我 = (岗: "生产" | "发运") => { const x = 指定人们(岗, org).filter((id) => 能办(岗, { id, role: "" }, org)); return x.length ? x.includes(me.id) : 是系统管理员of(org, me.id); };
    for (const x of 续) {
      const r = 单们.get(x.件);
      if (!r || r.project.deletedAt || 已取消项目(r.project) || 还没发出.notIn.includes(r.status)) { 出.set(x.id, 已办("已处理")); continue; }
      const 备 = r.status === "待备货" && 归我("生产") && !原.some((k) => ["ship-ready-ask", "ship-goods", "ship-reready"].some((h) => k === `${h}:${x.件}` || k.startsWith(`${h}:${x.件}:`)));
      const 叫 = r.status === "已放行" && r.method === "叫车" && 归我("发运") && !原.includes(`ship-verdict:${x.件}:${r.verdictAt?.getTime()}:岗`);
      出.set(x.id, (备 || 叫) && 财务板块开着() ? 要办 : 只看);
    }
  }

  if (建.length) {
    const 申 = new Map((await 分段查(件们(建), (段) => prisma.entRepeatCreateGate.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, approverId: true } }))).map((r) => [r.id, r]));
    for (const x of 建) {
      const r = 申.get(x.件);
      出.set(x.id, r?.status !== "待审批" ? 已办("已处理") : r.approverId === me.id ? 要办 : 已办("已转给别人"));
    }
  }

  if (并.length) {
    const { 是确认人of, 跨并状态 } = await import("./project-merge-request");
    const 申 = new Map((await 分段查(件们(并), (段) => prisma.entProjectMergeRequest.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, expiresAt: true, confirmerIds: true, fromOwnerId: true, fromProjectId: true } }))).map((r) => [r.id, r]));
    const 线 = new Map((await 看全部(() => 分段查([...new Set([...申.values()].map((r) => r.fromProjectId))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, bizLine: true } })))).map((p) => [p.id, p.bizLine]));
    for (const x of 并) {
      const r = 申.get(x.件);
      if (r?.status === 跨并状态.执行中) 出.set(x.id, 只看); // 没并成会退回待确认
      else if (r?.status !== 跨并状态.待确认) 出.set(x.id, 已办("已处理"));
      else if (r.expiresAt <= 现在) 出.set(x.id, 已办("已过期"));
      else 出.set(x.id, 是确认人of(org, r, 线.get(r.fromProjectId), me.id) ? 要办 : 只看);
    }
  }

  if (满.length) {
    const { 回收暂停们, 能解除回收暂停 } = await import("./recycle-cap");
    const 停着 = await 回收暂停们(现在);
    // 恢复后又满了一轮：只有最新那条算
    const 新 = new Map<string, string>();
    for (const n of await prisma.entNotice.findMany({ where: { userId: me.id, dedupeKey: { startsWith: "recap-full:", endsWith: ":confirm" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, dedupeKey: true } })) 新.set(n.dedupeKey.split(":")[1], n.id);
    for (const x of 满) {
      if (!停着.has(x.件)) 出.set(x.id, 已办("已恢复"));
      else if ((新.get(x.件) ?? x.id) !== x.id) 出.set(x.id, 已办("已处理"));
      else 出.set(x.id, org && 能解除回收暂停(org, me.id, x.件) ? 要办 : 只看);
    }
  }
  return 出;
}
