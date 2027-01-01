/**
 * 消息「要处理」里底座这边要本人动手的三类（T-1592 甲）：二次新建审批、跨负责人合并确认、回收次数满请确认恢复。
 * 叫车、接着办归财务包（project/finance-board/notice-ship.ts，经装配表登记）。
 * 只读；这一页真有哪类才查哪类。结果类的键（:结束、-done、不带「:岗」的）不进来，照旧只看。
 * 会回头引到 notify 的几个文件用到时才载，免得和 notify → notice-live 成环
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 到期了 } from "@/lib/biz-core/merge-expiry";
import { 本次读组织 } from "./notice-live-org";
import { 只看, 要办, 已办 } from "./notice-live-base";
import type { 消息现况 } from "./notice-live";

export type 现况条 = { id: string; 读: boolean; 件: string; 二: string; 建: Date; 键: string };
/** 键 → [事, 编号, 第二段]，接在 notice-live.ts 的 键式 后面 */
export const 审批发运键式: readonly (readonly [string, RegExp])[] = [
  ["二次新建", /^repeat-create-gate(?:-up)?:([^:]+)(?::[^:]+)?$/],
  ["跨并", /^xmerge:([^:]+):发起$/],
  ["回收满", /^recap-full:([^:]+):(.+):confirm$/], // 二 = 第几轮；不带尾的告诉本人、:fyi 抄送
];

export async function 审批发运现况(me: { id: string; role: string }, 条们: (事: string) => 现况条[], 现在: Date): Promise<Map<string, 消息现况>> {
  const 出 = new Map<string, 消息现况>();
  const [建, 并, 满] = [条们("二次新建"), 条们("跨并"), 条们("回收满")];
  if (!建.length && !并.length && !满.length) return 出;
  const org = await 本次读组织(条们);
  const 件们 = (们: 现况条[]) => [...new Set(们.map((x) => x.件))];

  if (建.length) {
    const 申 = new Map((await 分段查(件们(建), (段) => prisma.entRepeatCreateGate.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, approverId: true } }))).map((r) => [r.id, r]));
    for (const x of 建) {
      const r = 申.get(x.件);
      出.set(x.id, r?.status !== "待审批" ? 已办("已处理") : r.approverId === me.id ? 要办 : 已办("已转给别人"));
    }
  }

  if (并.length) {
    const { 是确认人of } = await import("./project-merge-request");
    const { 跨并状态 } = await import("@/lib/biz-core/merge-restart");
    const 申 = new Map((await 分段查(件们(并), (段) => prisma.entProjectMergeRequest.findMany({ where: { id: { in: 段 } }, select: { id: true, status: true, expiresAt: true, confirmerIds: true, fromOwnerId: true, fromProjectId: true } }))).map((r) => [r.id, r]));
    const 线 = new Map((await 看全部(() => 分段查([...new Set([...申.values()].map((r) => r.fromProjectId))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, bizLine: true } })))).map((p) => [p.id, p.bizLine]));
    for (const x of 并) {
      const r = 申.get(x.件);
      if (r?.status === 跨并状态.执行中) 出.set(x.id, 只看); // 没并成会退回待确认
      else if (r?.status !== 跨并状态.待确认) 出.set(x.id, 已办("已处理"));
      else if (到期了(r, 现在)) 出.set(x.id, 已办("已过期"));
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
