/**
 * 重复咨询 v1 待办 / 审批栏的读取（E-850）：「重复客户处理」页上两张卡的数据。
 * - 二选一待办：给我的、没选的活跃支待办（自己继续跟 / 邀请项目组员协同）
 * - 二次新建审批：当前审批人是我、待审批的（批准 / 拒绝）
 * 邀请协同的候选 = 有业务角色的在职同事（不含我；触发人也在、排第一：E-849「把录入的市场成员拉进这条项目」），只给 id 和名字。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 挪出夜里 } from "@/lib/biz-core/repeat-todo-clock";
import { 通知里的客户名, 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 申请内容里的客户名 } from "./notice-named";
import { 规整号码值 } from "./repeat-inquiry-v1";
import { 待补建数 } from "./repeat-unbuilt";
import { 上次被拒话 } from "./repeat-reject";
import { 只读角色, type 谁 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";

export type 重复咨询待办行 = { id: string; 项目id: string; 客户名: string; 项目名: string; 收到时间: Date; 到期时间: Date; 触发人: string };
export type 二次新建审批行 = { id: string; 申请人: string; 号码: string; 上次新建: Date; 提交时间: Date; 转来的: boolean; 新客户名: string; 理由: string; 上次被拒: string };
export type 重复咨询栏 = { 待办: 重复咨询待办行[]; 候选: { id: string; name: string }[]; 待审: 二次新建审批行[] };

export const 空栏: 重复咨询栏 = { 待办: [], 候选: [], 待审: [] };

export async function 读重复咨询栏(me: { id: string }): Promise<重复咨询栏> {
  if (!有规矩("查重合并")) return 空栏;
  const [待们, 审们] = await Promise.all([
    prisma.entRepeatTodo.findMany({ where: { ownerId: me.id, status: "待选" }, orderBy: { createdAt: "asc" }, take: 100 }),
    prisma.entRepeatCreateGate.findMany({ where: { approverId: me.id, status: "待审批" }, orderBy: { createdAt: "asc" }, take: 100 }),
  ]);
  if (!待们.length && !审们.length) return 空栏;
  const 人ids = [...new Set([...待们.map((t) => t.triggerUserId), ...审们.map((g) => g.userId)])];
  const [人们, 客户们, 项目们] = await Promise.all([
    分段查(人ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
    看全部(() => 分段查([...new Set(待们.map((t) => t.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, shortName: true, customerNo: true } }))),
    看全部(() => 分段查(待们.map((t) => t.projectId), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))),
  ]);
  // 批的是谁：新客户名在申请内容里；「不是同一客户」的理由取同一人、同一号码、这张申请提交前最近一条（整页一次取）
  const 理由们 = await 看全部(() => 分段查([...new Set(审们.map((g) => g.userId))], (段) => prisma.entDupeHit.findMany({ where: { userId: { in: 段 }, keyType: "手机号", repeatChoice: "填理由新建" }, select: { userId: true, keyValue: true, repeatReason: true, createdAt: true } })));
  理由们.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const 理由of = (g: (typeof 审们)[number]) => 理由们.find((r) => r.userId === g.userId && r.createdAt <= g.createdAt && 规整号码值(r.keyValue) === 规整号码值(g.numberValue))?.repeatReason;
  const 新名of = (payload: string) => { const n = 申请内容里的客户名(payload); return n ? 通知里的客户名({ name: n }) : "没填"; };
  const 被拒们 = await 上次被拒话(审们);
  await 刷新公司自定日();
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  const 客 = new Map(客户们.map((c) => [c.id, 通知里的客户名(c)]));
  const 项 = new Map(项目们.map((p) => [p.id, p.name]));
  let 候选: 重复咨询栏["候选"] = [];
  if (待们.length) {
    const org = await 读组织();
    const 触发们 = new Set(待们.map((t) => t.triggerUserId));
    const ids = [...org.成员.values()].filter((m) => m.bizRole && m.userId !== me.id).map((m) => m.userId);
    const us = (await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true }, orderBy: { name: "asc" } }))).sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
    候选 = us.map((u) => ({ id: u.id, name: u.name })).sort((a, b) => Number(触发们.has(b.id)) - Number(触发们.has(a.id)));
  }
  return {
    待办: 待们.map((t) => ({ id: t.id, 项目id: t.projectId, 客户名: 客.get(t.customerId) ?? "", 项目名: 项.get(t.projectId) ?? "", 收到时间: t.createdAt, 到期时间: 挪出夜里(t).dueAt, 触发人: 名.get(t.triggerUserId) ?? "" })),
    候选,
    待审: 审们.map((g, i) => ({ id: g.id, 申请人: 名.get(g.userId) ?? "", 号码: g.numberValue, 上次新建: g.prevAt, 提交时间: g.createdAt, 转来的: !!g.escalatedAt, 新客户名: 新名of(g.payload), 理由: 通知文字打码(理由of(g)?.trim() || "没填"), 上次被拒: 被拒们[i] })),
  };
}

/**
 * 客户页页头「重复客户处理」按钮的数：只数 /projects/attach 页上等我动手的几类（count，不拉整表；可见范围判定同那一页的取数）——
 * 重复咨询待我选、重复咨询二次新建等我审批、待补建（只有这条线的管理人才有这一栏）。
 * 「我申请过的」「我交的」是结果，不算。不是企业版 / 只读管理员（那一页 404）= null；没有待办 = 0
 */
export async function 重复客户处理待办数(me: 谁, org: 组织 | null): Promise<number | null> {
  if (!org || 只读角色(me, org)) return null; // org 非空 = 企业版（权限组织 只在企业版给）
  const [待选, 待审, 补建] = await Promise.all([
    prisma.entRepeatTodo.count({ where: { ownerId: me.id, status: "待选" } }),
    prisma.entRepeatCreateGate.count({ where: { approverId: me.id, status: "待审批" } }),
    待补建数(me, org),
  ]);
  return 待选 + 待审 + 补建;
}
