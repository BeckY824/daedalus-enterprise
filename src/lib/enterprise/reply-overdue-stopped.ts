/**
 * 停用负责人的超时提醒改发给能打开这位客户的上级（T-1452）：收件人规矩同三态提醒（tri-state-stopped.ts 停用收件人）。
 * 一轮里按收件人合成一条（站内、飞书同一条），几位停用的人合着发。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { 组织 } from "@/lib/biz-core/org";
import { notify } from "./notify";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 找直属上级, 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 停用收件人, 能办交接的 } from "./tri-state-stopped";
import { 离职交接链接 } from "./offboard-notice-link";

type 线索 = { id: string; name: string; ownerId: string; customerId: string };
type 项 = { p: 线索; 键: string; 去向: string };
export type 停用收法 = (键: string, 去向: string) => void;

/** 没发成的把这一遍记的提醒记号撤掉，下一遍按同一步再发（照 发转满汇总：没记上就不记「已提醒」） */
async function 撤记号(条们: readonly 项[], 现在: Date): Promise<void> {
  for (const { p } of 条们) {
    const 这条 = { projectId: p.id, holderId: p.ownerId };
    await prisma.entReplyOverdue.updateMany({ where: { ...这条, overdue2At: 现在, overdueAt: { not: 现在 } }, data: { overdue2At: null } });
    await prisma.entReplyOverdue.updateMany({ where: { ...这条, overdueAt: 现在 }, data: { overdueAt: null, overdue2At: null } });
  }
}

export async function 停用超时账(org: 组织, 们: readonly { ownerId: string }[], kind: string, 现在: Date) {
  const ids = [...new Set(们.map((p) => p.ownerId))];
  const 名 = new Map((await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: false }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 账: 项[] = [];

  async function 发一批(批: readonly 项[], 漏: Set<项>): Promise<void> {
    const 线 = new Map((await 分段查([...new Set(批.map((x) => x.p.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, bizLine: true } }))).map((c) => [c.id, c.bizLine]));
    const 收 = await 停用收件人(org, 批.map((x) => ({ id: x.p.customerId, 人们: 找直属上级(org, 线.get(x.p.customerId), x.p.ownerId) })));
    // 只发给办得了离职交接的（手填的直属上级、系统管理员）：条线总管理打得开、却转不了停用的人名下的，不发给他
    const 收的人 = [...new Set([...收.values()].flat())], 能办of = new Map<string, Set<string>>();
    for (const 主 of new Set(批.map((x) => x.p.ownerId))) 能办of.set(主, await 能办交接的(主, 收的人));
    const 按人 = new Map<string, 项[]>();
    for (const x of 批) {
      const 能 = (收.get(x.p.customerId) ?? []).filter((u) => 能办of.get(x.p.ownerId)!.has(u));
      for (const u of 能.length ? 能 : 系统管理员们(org)) 按人.set(u, [...(按人.get(u) ?? []), x]);
    }
    for (const [u, 条们] of 按人) {
      const 主们 = [...new Set(条们.map((x) => x.p.ownerId))];
      const 一条 = 条们.length === 1;
      const key = 一条 ? 条们[0].键 : `reply-overdue:停用:${createHash("sha1").update(条们.map((x) => x.键).sort().join()).digest("hex")}`;
      const 发成 = await notify([u], {
        kind,
        title: `超时未跟进（负责人已停用）：${一条 ? 条们[0].p.name : `${条们.length} 条线索`}`,
        body: [
          `负责人已停用，下面 ${条们.length} 条线索超时、还没记有效沟通：`,
          ...条们.slice(0, 5).map((x) => `${名.get(x.p.ownerId)}的「${x.p.name}」：${x.去向}`),
          ...(条们.length > 5 ? [`等 ${条们.length} 条`] : []),
          "请到离职交接处理，交给接手人。",
        ].join("\n"),
        link: 离职交接链接(主们.length === 1 ? 主们[0] : null),
        key,
      });
      // notify 吞错返回 0：0 且这条通知不存在 = 没发出去（0 但存在 = 去重键挡掉的）
      if (!发成 && !(await prisma.entNotice.findFirst({ where: { userId: u, dedupeKey: key }, select: { id: true } }))) 条们.forEach((x) => 漏.add(x));
    }
  }

  return {
    /** 这条的负责人停用了才给：发超时提醒 见到它就只记账、不发本人 */
    收法: (p: 线索): 停用收法 | undefined => (名.has(p.ownerId) ? (键, 去向) => void 账.push({ p, 键, 去向 }) : undefined),
    发: async () => {
      const 批 = 账.splice(0), 漏 = new Set<项>();
      if (!批.length) return;
      try {
        await 发一批(批, 漏);
      } catch (e) {
        批.forEach((x) => 漏.add(x));
        console.error("[超时自动转] 停用负责人的超时提醒没发出去，下一遍再试", e);
      }
      await 撤记号([...漏], 现在).catch((e) => console.error("[超时自动转] 停用负责人的超时提醒记号没撤掉", e));
    },
  };
}
