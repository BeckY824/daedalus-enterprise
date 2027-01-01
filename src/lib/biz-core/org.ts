/**
 * 企业版组织架构（2026-10-24）：部门、业务角色、直属 / 虚线上级、下属。
 *
 * 数据在租户库的 EntDept / EntMember（迁移 044）。团队版的同一套概念在控制库（lib/role-policy.ts），
 * 角色取值、部门层数沿用那边的，规则不另起一套。
 *
 * 纯函数在 org-core.ts（测试和 Prisma 那一层直接用），这里转出去；最下面几个 async 的从库里读——
 * 别的模块要「谁是他直属上级」只调那几个，别自己查表。
 * 只管「组织里谁是谁」；规则生不生效（企业版() && 规则开关）由调用方判断。
 */
import type { 只读库 } from "@/lib/pack-db";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 跨请求记住 } from "@/lib/request-memo";
import { 有规矩 } from "@/lib/house-rules";
import { 规则, 开关值开着 } from "@/lib/biz-core/rules-table";
import { 教练范围开关key, 教练范围名单key, 填教练范围, 要读已结项转手, 名单里的人们 } from "@/lib/biz-core/coach-scope";
import { 取已结项转手 } from "@/lib/biz-core/coach-scope-closed";
import { 在看已删 } from "@/lib/biz-core/soft-delete-core";
import { 看全部 } from "@/lib/team-scope";
import { 新建限角色开关key, 回收站副手键, 只看某人键, 系统管理员标记键, 无主线索复核人键, 可标已开票键, 填组织设置, 建组织, 管理员类别of, type 组织, type 管理员类别 as 类别 } from "@/lib/project-core/org-core";

export * from "@/lib/project-core/org-core";
import { 要读接任表 } from "@/lib/project-core/post-handover-core";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 填指定人 } from "@/lib/biz-core/finance-people-fill";
// 部门树在 org-tree.ts（客户端组件也用，不能带 prisma）；这里转出去，服务端照旧从 org 拿
export { 部门树, type 组织部门 } from "@/lib/project-core/org-tree";

export { 回收站副手键, 只看某人键 } from "@/lib/project-core/org-core";

/** entPostHandover 可不带（老调用方的窄 Pick 类型）：传进来的真是 prisma / tx 时照读，没有当没人接任 */
type 库 = 只读库<"user" | "entMember" | "entDept" | "setting"> & Partial<只读库<"entPostHandover">>;

/** 从给定的库（事务里传 tx）读整张组织表，不走缓存：写组织架构的事务里改完重查「还有没有系统管理员」用 */
export async function 读组织于(db: 库): Promise<组织> {
  // 事务只有一条连接，一条条读（并发读在交互式事务里没好处）
  const users = await db.user.findMany({ select: { id: true, role: true, active: true, title: true } });
  const members = await db.entMember.findMany();
  const depts = await db.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } });
  const 接任们 = 要读接任表(users, members) ? (await db.entPostHandover?.findMany({ select: { fromUserId: true, toUserId: true, snapshot: true } })) ?? [] : [];
  const 设 = async (key: string) => (await db.setting.findUnique({ where: { key }, select: { value: true } }))?.value ?? null;
  const org = 填组织设置(建组织(users, members, depts, 接任们), await 设(回收站副手键), await 设(只看某人键), await 设(系统管理员标记键), await 设(无主线索复核人键), await 设(可标已开票键));
  填指定人(org, await 设(指定人键));
  org.线索分配开着 = 开关值开着(await 设(规则.线索分配.key));
  org.新建限角色开着 = 开关值开着(await 设(新建限角色开关key));
  填教练范围(org, 开关值开着(await 设(教练范围开关key)), await 设(教练范围名单key));
  // 已结项转手要带上：点评进展提醒（review-progress-notice.ts）、写节点（node-write）都拿这份 org 判教练看不看得到已结项目。
  // 读用传进来的 db（事务里是 tx，不换全局 prisma：事务占着单连接）；事务内读到的若随后回滚，缓存最多 3 秒内被轻指纹复查纠正
  // 包 看全部（同下面 现读组织）：表是大家共用缓存的，按登录人的范围读会把缺行的表留给别人（指纹是裸 SQL，不套范围，认不出来）
  if (要读已结项转手(org)) org.已结项转手 = await 看全部(() => 取已结项转手(db as unknown as Parameters<typeof 取已结项转手>[0], 名单里的人们(org), undefined, undefined, !在看已删()));
  return org;
}

async function 现读组织(): Promise<组织> {
  // 几项组织设置一句读回（原来各一句 findUnique）：多读「线索分配」开关后条数不涨
  const [users, members, depts, 设们] = await Promise.all([
    prisma.user.findMany({ select: { id: true, role: true, active: true, title: true } }),
    prisma.entMember.findMany(),
    prisma.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } }),
    prisma.setting.findMany({ where: { key: { in: [回收站副手键, 只看某人键, 系统管理员标记键, 无主线索复核人键, 可标已开票键, 规则.线索分配.key, 新建限角色开关key, 教练范围开关key, 教练范围名单key, 指定人键] } }, select: { key: true, value: true } }),
  ]);
  const 设 = (key: string) => 设们.find((x) => x.key === key)?.value ?? null;
  const 接任们 = 要读接任表(users, members) ? await prisma.entPostHandover.findMany({ select: { fromUserId: true, toUserId: true, snapshot: true } }) : [];
  const org = 填组织设置(建组织(users, members, depts, 接任们), 设(回收站副手键), 设(只看某人键), 设(系统管理员标记键), 设(无主线索复核人键), 设(可标已开票键));
  // 不看开关：这份表跨请求缓存，开关的进程缓存最多滞后 3 秒，在这里判会把「没有名单」一直缓存下去。开没开由用的地方现判（permissions.ts 在财务名单、finance-people.ts）
  填指定人(org, 设(指定人键));
  // 「线索分配」开关：能看项目 的待分配本线放开按它判（同 visibility.ts 数据层，P-转-42）
  org.线索分配开着 = 开关值开着(设(规则.线索分配.key));
  org.新建限角色开着 = 开关值开着(设(新建限角色开关key));
  填教练范围(org, 开关值开着(设(教练范围开关key)), 设(教练范围名单key));
  // 已结束项目按结束时的负责人认（coach-scope-closed.ts）：只有开着且有教练设了人才读；项目是带限定的表，包 看全部 免得读组织时套范围（范围又要读组织）
  if (要读已结项转手(org)) org.已结项转手 = await 看全部(() => 取已结项转手(prisma, 名单里的人们(org), undefined, undefined, !在看已删()));
  return org;
}

/**
 * 从库里读整张组织表。二三十人的公司，一次全读比逐条查省事也更快。
 * 一次渲染里只读一遍（react cache()）；跨请求按库指纹记住（lib/request-memo 跨请求记住，11-28 F2）：
 * 任何进程提交过（改角色、停用、拖部门、改上下级、改设置键、飞书同步、脚本写库）指纹就变，下一次现读；
 * 拿不到指纹时不跨请求记，每次现读。返回的是共用的同一份对象，别改它。
 * 不缓存「当前用户」那一句（getSessionUser）：停用、改密要马上踢下线
 */
export const 读组织 = cache((): Promise<组织> => 跨请求记住("组织", 现读组织));

// 类型和读库的函数同名（老写法），类型在这里再转一次
export type 管理员类别 = 类别;
export const 管理员类别 = async (userId: string): Promise<类别 | null> => 管理员类别of(await 读组织(), userId);

/** 判权限用的组织（permissions.ts 的 org 参数）：企业版读整张组织表；不是企业版 = null（走老规矩）。事务里传 tx：用它现读，不走缓存 */
export async function 权限组织(事务?: 库): Promise<组织 | null> {
  return 有规矩("权限") ? (事务 ? 读组织于(事务) : 读组织()) : null;
}
