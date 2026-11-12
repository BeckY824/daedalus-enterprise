/**
 * 企业版客户背调存哪、谁能发起（2026-11-12）。
 *
 * 存：EntCustomerResearch 一次一行（state = 整份背调状态 JSON、report = 同一份状态出的纯文本、发起人、用量摘要）。
 * 不再存成「背调｜」跟进（那会混进沟通记录），也不写客户任何资料字段。客户详情左栏取最新一行当「上次背调」。
 *
 * 谁能发起（客户页）：能编辑这位客户的人——同 改客户 那条（permissions.ts 能改客户：负责人本人且角色能按负责人编辑、系统管理员；
 * 公海里的先领），再加上限定层的只读（同事的客户 / 虚线下属 / 市场相关只读）、只读管理员、没设业务角色的都不行；切换视图时一律不行。
 * 页面上摆不摆「开始背调」（customers/[id]/page.tsx）和服务端发起、存（stream.ts、actions.ts）都走这里，一处判定
 */
import { prisma, defaultClient } from "../prisma";
import { 同事的客户, 只读话 } from "../team-scope";
import { 权限组织 } from "../enterprise/org";
import { 能改客户, 没设业务角色, 只读角色, 只读角色话 } from "../enterprise/permissions";
import type { 组织 } from "../enterprise/org-core";
import { 正在切换视图 } from "../enterprise/view-as";
import { 视图外部话 } from "../enterprise/view-as-words";
import { 认背调状态, type 背调状态 } from "./state";
import { 报告文本 } from "./report";

type 我 = { id: string; name: string };

export const 背调权限话 = {
  不在: "这位客户已经不在了（或你看不到），刷新看看",
  没角色: "你还没有业务角色，不能发起背调，请找总管理设置",
  公海: "公海里的客户先领取或分配，再背调",
  不能改: "只有能编辑这位客户的人（负责人或系统管理员）能发起背调；已有的背调可以看",
} as const;

/** 纯判定（页面摆按钮用）：组织里这个人能不能对这位客户发起背调 */
export function 能发起客户背调(me: 我, c: { salesOwnerId: string | null; 在公海: boolean }, org: 组织 | null): boolean {
  return !!org && !没设业务角色(org, me.id) && !只读角色(me, org) && 能改客户(me, c, org);
}

/** 服务端：这个人现在能不能对这位客户发起背调 / 存背调。能 = null，不能 = 给人看的那句 */
export async function 客户背调挡(me: 我, customerId: string): Promise<string | null> {
  if (await 正在切换视图()) return 视图外部话;
  // prisma 按当前用户限定：看不到的就是查不到
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c) return 背调权限话.不在;
  if (await 同事的客户(defaultClient, customerId)) return await 只读话(defaultClient);
  const org = await 权限组织();
  if (!org || 没设业务角色(org, me.id)) return 背调权限话.没角色;
  if (只读角色(me, org)) return 只读角色话;
  if (c.pool) return 背调权限话.公海;
  return 能改客户(me, { salesOwnerId: c.salesOwnerId, 在公海: false }, org) ? null : 背调权限话.不能改;
}

/** 公司 = 这次按哪个公司名查的（客户页弹窗里人确认的，可能和客户资料上的不一样，卡和报告上据此写「按『X』背调」） */
export type 用量摘要 = { searches: number; pages: number; 通道?: string; 不完整?: boolean; 公司?: string };

/** 存一次背调（跑完自动存、首页「存进客户」）。只收认得出的状态，报告正文按状态重新生成 */
export async function 存企业背调(me: 我, customerId: string, 状态: 背调状态, 通道?: string, 公司?: string): Promise<{ id: string }> {
  const 按 = (公司 ?? 状态.目标.name)?.trim();
  const 用量: 用量摘要 = { searches: 状态.usage.searches, pages: 状态.usage.pages, ...(通道 ? { 通道 } : {}), ...(状态.done?.不完整 ? { 不完整: true } : {}), ...(按 ? { 公司: 按.slice(0, 120) } : {}) };
  const row = await defaultClient.entCustomerResearch.create({
    data: { customerId, state: JSON.stringify(状态), report: 报告文本(状态), createdById: me.id, createdByName: me.name, usage: JSON.stringify(用量) },
    select: { id: true },
  });
  return row;
}

export type 企业上次背调 = { id: string; at: string; 谁: string; 状态: 背调状态; 用量: 用量摘要 };

/** 这位客户最新一次背调。看不到这位客户的查不到（先按限定过的 prisma 认一遍客户） */
export async function 最近企业背调(customerId: string): Promise<企业上次背调 | null> {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!c) return null;
  const r = await defaultClient.entCustomerResearch.findFirst({ where: { customerId }, orderBy: { createdAt: "desc" } });
  if (!r) return null;
  let 状态: 背调状态 | null = null;
  let 用量: 用量摘要 = { searches: 0, pages: 0 };
  try {
    状态 = 认背调状态(JSON.parse(r.state));
    用量 = { ...用量, ...(JSON.parse(r.usage) as Partial<用量摘要>) };
  } catch {
    /* 存坏了：当没有 */
  }
  return 状态 ? { id: r.id, at: r.createdAt.toISOString(), 谁: r.createdByName, 状态, 用量 } : null;
}
