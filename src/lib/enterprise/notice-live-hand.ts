/**
 * 消息「要处理」里要上级、系统管理员动手的几类（T-1592 乙）：停用同事的客户等交接、重复咨询请指定销售、
 * 异议手工退回催办、定时分配出错、公海客户等分配。只读；这一页真有哪类才查哪类。
 * 会回头引到 notify 的几个文件用到时才载，免得和 notify → notice-live 成环
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { getBusiness } from "@/lib/business";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 是系统管理员of } from "@/lib/project-core/org-core";
import { 读组织 } from "@/lib/biz-core/org";
import { 异议待手工退回 } from "@/lib/biz-core/objection-core";
import { 未建条们, 待补建标 } from "@/lib/biz-core/unbuilt-record";
import type { 消息现况 } from "./notice-live";
import type { 现况条 } from "./notice-live-ship";

export const 交接指定键式: readonly (readonly [string, RegExp])[] = [
  ["停用待交接", /^停用待交接:([^:]+):(\d+|补)$/],
  ["交接挂起", /^tri-handover-stuck:([^:]+):([^:]+)$/], // 二 = 这几笔交接的 id，逗号分开
  ["停用待交接", /^tri-offboard-(?:stuck|half|first):([^:]+)$/],
  ["没人接", /^repeat-no-taker:([^:]+):([^:]+):(\d+)$/], // 「没写成」那种栏里没有，只看
  ["催补建", /^repeat-unbuilt-remind:([^:]+):(\d+)(?::汇总)?$/],
  ["催手退", /^objection-manual-return:(.+)$/],
  ["定时出错", /^sched-error:([^:]+):/],
  ["公海等分", /^repeat-v1-pool-assign:([^:]+):\d+$/],
];

const 只看: 消息现况 = { 态: "只看" };
const 要办: 消息现况 = { 态: "要办" };
const 已办 = (话: string): 消息现况 => ({ 态: "已办", 话 });

/** 停用的这位名下还有没有没交的：null = 已恢复启用或账号没了；等确认 = 剩下的都在等接手人确认（对方拒了还要再交，先不收掉） */
async function 还没交(id: string): Promise<"有" | "等确认" | "没了" | null> {
  const 人 = await prisma.user.findUnique({ where: { id }, select: { active: true } });
  if (!人 || 人.active) return null;
  const 项目开 = (await getBusiness()).projectMode;
  const [客户, 项目] = await 看全部(() => Promise.all([
    prisma.customer.findMany({ where: { salesOwnerId: id, pool: { is: null } }, select: { id: true, salesOwnerId: true } }),
    项目开 ? prisma.project.findMany({ where: { ownerId: id, ...项目不在公海, result: null }, select: { id: true, ownerId: true, customerId: true } }) : [],
  ]));
  if (!客户.length && !项目.length) return "没了";
  const { 离职交接中的客户, 离职交接中的项目 } = await import("@/lib/biz-core/handover-db");
  const [客, 项] = await 看全部(() => Promise.all([离职交接中的客户(客户), 离职交接中的项目(项目)]));
  return 客户.some((c) => !客.has(c.id)) || 项目.some((p) => !项.has(p.id)) ? "有" : "等确认";
}

export async function 交接指定现况(me: { id: string; role: string }, 条们: (事: string) => 现况条[]): Promise<Map<string, 消息现况>> {
  const 出 = new Map<string, 消息现况>();
  const [停, 挂, 接, 催, 退, 错, 海] = ["停用待交接", "交接挂起", "没人接", "催补建", "催手退", "定时出错", "公海等分"].map(条们);
  if (![停, 挂, 接, 催, 退, 错, 海].some((x) => x.length)) return 出;
  const org = await 读组织();
  const 我管理员 = 是系统管理员of(org, me.id);

  if (停.length) {
    const { 不能处理离职, 能办的总管理 } = await import("./offboard-void");
    const 总 = new Set(org ? 能办的总管理(org) : []);
    // 停用、恢复又停用：同一位只有最新那条「等交接」算
    const 新 = new Map<string, string>();
    for (const n of await prisma.entNotice.findMany({ where: { userId: me.id, dedupeKey: { startsWith: "停用待交接:" } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, dedupeKey: true } })) 新.set(n.dedupeKey.split(":")[1], n.id);
    for (const 谁 of new Set(停.map((x) => x.件))) {
      const 况 = await 还没交(谁);
      const 我办得了 = !!org && (总.has(me.id) || (org.离职上级?.get(谁) === me.id && org.成员.has(me.id) && !不能处理离职(me, org)));
      for (const x of 停.filter((y) => y.件 === 谁)) {
        const 旧的 = x.键.startsWith("停用待交接:") && 新.get(谁) !== x.id;
        出.set(x.id, 况 === null || 旧的 ? 已办("已处理") : 况 === "没了" ? 已办("已交接完") : 况 === "有" && 我办得了 ? 要办 : 只看);
      }
    }
  }

  if (挂.length) {
    const 等 = new Set((await 分段查([...new Set(挂.flatMap((x) => x.二.split(",")))], (段) => prisma.entHandover.findMany({ where: { id: { in: 段 }, status: "待确认" }, select: { id: true } }))).map((h) => h.id));
    for (const x of 挂) 出.set(x.id, !x.二.split(",").some((id) => 等.has(id)) ? 已办("已处理") : 我管理员 ? 要办 : 只看);
  }

  if (接.length || 催.length) {
    const { 能管待补建 } = await import("./repeat-unbuilt");
    const 行 = await prisma.entDupeHit.findMany({ where: { unbuilt: { contains: 待补建标 } }, select: { id: true, customerId: true, unbuilt: true } });
    const 主 = new Map((await 看全部(() => 分段查([...new Set(行.map((r) => r.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } })))).map((c) => [c.id, c.salesOwnerId]));
    const 等 = 行.flatMap((r) => 未建条们(r.unbuilt).filter((y) => y.记录.状态 === "待补建").map(({ 位, 记录 }) => ({
      键: `${r.id}:${位}`, 客户: r.customerId, 记录, 我管: !!org && 能管待补建(org, me.id, 主.has(r.customerId) ? 主.get(r.customerId) : 记录.客户负责人.id),
    })));
    const 判 = (们: typeof 等) => (!们.length ? 已办("已处理") : 们.some((y) => y.我管) ? 要办 : 只看);
    // 合并过的客户编号会变，同一人同一格时间交的也认
    const 格 = (t: string) => String(Math.floor(new Date(t).getTime() / 600_000));
    for (const x of 接) {
      const 段 = x.键.split(":").pop();
      出.set(x.id, 判(等.filter((y) => y.记录.交的人.id === x.二 && 格(y.记录.交的时间) === 段)));
    }
    for (const x of 催) {
      // 汇总那条的键只带第一条：早于它提醒过、还没处理的都算
      出.set(x.id, 判(x.键.endsWith(":汇总")
        ? 等.filter((y) => !y.记录.逐条提醒 && !!y.记录.提醒于 && new Date(y.记录.提醒于) <= x.建)
        : 等.filter((y) => y.键 === `${x.件}:${x.二}`)));
    }
  }

  if (退.length) {
    const 还有 = await prisma.entTransferObjection.count({ where: { status: 异议待手工退回 } });
    // 每天一条：只有最新那条算
    const 新 = await prisma.entNotice.findFirst({ where: { userId: me.id, dedupeKey: { startsWith: "objection-manual-return:" } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } });
    for (const x of 退) 出.set(x.id, !还有 || 新?.id !== x.id ? 已办("已处理") : 我管理员 ? 要办 : 只看);
  }

  if (错.length) {
    const 项 = new Map((await 看全部(() => 分段查([...new Set(错.map((x) => x.件))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, awaitAssignAt: true, scheduledAssignAt: true, result: true, pooledAt: true, deletedAt: true } })))).map((p) => [p.id, p]));
    for (const x of 错) {
      const p = 项.get(x.件);
      出.set(x.id, !p?.awaitAssignAt || p.scheduledAssignAt || p.result || p.pooledAt || p.deletedAt ? 已办("已处理") : 我管理员 ? 要办 : 只看);
    }
  }

  if (海.length) {
    const { 出口C没人接收件人 } = await import("./repeat-inquiry");
    const 能分 = org ? (await 出口C没人接收件人(org, null)).人们.includes(me.id) : false;
    const 在 = new Set((await 看全部(() => 分段查([...new Set(海.map((x) => x.件))], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { isNot: null } }, select: { id: true } })))).map((c) => c.id));
    for (const x of 海) 出.set(x.id, !在.has(x.件) ? 已办("已处理") : 能分 ? 要办 : 只看);
  }
  return 出;
}
