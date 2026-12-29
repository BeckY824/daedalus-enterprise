/**
 * 超时该转、可挑不到人接（同组都请假、都满额……）：线索会一直留在现负责人手上，原来只写服务器日志，没人知道（T-1538）。
 * 卡住满 30 分钟还没转出去，提醒能指派的那位（谁能转别人名下的，见 permissions.ts 能转让名下）：直属上级 → 条线总管理 → 系统管理员，前一级办不了、今天在请假才找下一级。
 * 一轮里按收件人合成一条；同一条线索同一位持有人这一次接手只提醒一次（操作日志留痕，服务重启、通知清理后也不重发）。
 * 负责人已停用的不在这里：超时提醒已经改发上级了（reply-overdue-stopped.ts）。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 看全部 } from "@/lib/team-scope";
import type { 组织 } from "./org";
import { 直属上级of } from "./org-core";
import { notify } from "./notify";
import { 能转让客户 } from "./permissions";
import { 北京日 } from "./cn-workday";
import { 分段查 } from "./tri-state-db";
import { 找条线总管理, 系统管理员们 } from "./tri-state-people";

export const 没人接留痕动作 = "overdue-no-taker";
/** 午休、临时停表这类一会儿就能转出去的不打扰人 */
export const 卡满分钟 = 30;

type 卡住条 = { id: string; 名: string; ownerId: string; since: Date; 为什么: string };
const 记号of = (x: 卡住条) => `${x.ownerId}|${x.since.toISOString()}`;
const 首见 = new Map<string, number>();
const 已提醒 = new Set<string>();
let 这遍: 卡住条[] = [];

/** 测试用：等于服务重启 */
export function 忘掉没人接(): void { 首见.clear(); 已提醒.clear(); 这遍 = []; }

export function 记没人接(x: 卡住条): void { 这遍.push(x); }

async function 收件人(org: 组织, x: 卡住条, 现在: Date): Promise<string[]> {
  const 能办 = async (ids: readonly string[]) => {
    const 出: string[] = [], 假 = await (await import("./stop-clock-settings")).读请假(ids), 今天 = 北京日(现在);
    for (const id of ids) {
      if (假.get(id)?.some((d) => d.起 <= 今天 && 今天 <= d.止)) continue;
      const 人 = await prisma.user.findFirst({ where: { id, active: true }, select: { id: true, name: true, role: true } });
      if (人 && id !== x.ownerId && 能转让客户(人, { salesOwnerId: x.ownerId, 在公海: false }, org) && (await 打得开的(org, [人], x.id)).length) 出.push(id);
    }
    return 出;
  };
  const 上 = 直属上级of(org, x.ownerId);
  for (const 们 of [上 ? [上] : [], 找条线总管理(org, null, x.ownerId)]) {
    const 能 = await 能办(们);
    if (能.length) return 能;
  }
  return 系统管理员们(org);
}

const 留过痕 = async (x: 卡住条): Promise<boolean> =>
  (await 看全部(() => prisma.auditLog.count({ where: { action: 没人接留痕动作, entity: "Project", entityId: x.id, detail: { contains: 记号of(x) } } }))) > 0;

/** 整遍扫完发。没发成的不留痕，下一遍再试 */
export async function 发没人接(org: 组织, 谁: SessionUser, kind: string, 现在: Date): Promise<void> {
  const 们 = 这遍;
  这遍 = [];
  // 这一遍没再卡住的（转出去了、跟进了）忘掉，下次卡住重新数
  const 在 = new Set(们.map((x) => `${x.id}|${记号of(x)}`));
  for (const k of [...首见.keys()]) if (!在.has(k)) 首见.delete(k);
  const 按人 = new Map<string, 卡住条[]>();
  for (const x of 们) {
    const k = `${x.id}|${记号of(x)}`;
    if (!首见.has(k)) 首见.set(k, 现在.getTime());
    if (!org.成员.has(x.ownerId) || 已提醒.has(k) || 现在.getTime() - 首见.get(k)! < 卡满分钟 * 60_000) continue;
    if (await 留过痕(x)) { 已提醒.add(k); continue; }
    for (const u of await 收件人(org, x, 现在)) 按人.set(u, [...(按人.get(u) ?? []), x]);
  }
  if (!按人.size) return;
  const 主们 = [...new Set([...按人.values()].flat().map((x) => x.ownerId))];
  const 名 = new Map((await 分段查(主们, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  for (const [u, 条们] of 按人) {
    const 一条 = 条们.length === 1;
    const key = `overdue-no-taker:${createHash("sha1").update(条们.map((x) => `${x.id}|${记号of(x)}`).sort().join()).digest("hex")}`;
    const 发 = await notify([u], {
      kind,
      title: 一条 ? `线索超时没人能接：${条们[0].名}` : `线索超时没人能接：${条们.length} 条`,
      body: [
        `下面 ${条们.length} 条线索超时没跟进，系统想转给别人，但现在没有能接的人，还留在原负责人手上，请指派一位：`,
        ...条们.slice(0, 5).map((x) => `${名.get(x.ownerId) ?? "负责人"}的「${x.名}」：${x.为什么.split("。")[0]}`),
        ...(条们.length > 5 ? [`等 ${条们.length} 条`] : []),
      ].join("\n"),
      link: 一条 ? `/projects/${encodeURIComponent(条们[0].id)}` : "/projects",
      key,
    });
    if (!发 && !(await prisma.entNotice.findFirst({ where: { userId: u, dedupeKey: key }, select: { id: true } }))) continue;
    for (const x of 条们) {
      const k = `${x.id}|${记号of(x)}`;
      if (已提醒.has(k)) continue;
      已提醒.add(k);
      await recordAudit({ user: 谁, action: 没人接留痕动作, entity: "Project", entityId: x.id, summary: "线索超时没人能接，已提醒能指派的人", detail: { to: u, 轮: 记号of(x) } });
    }
  }
}
