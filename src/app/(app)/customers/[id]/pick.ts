"use server";

import { prisma } from "@/lib/prisma";
import { 客户关键词条件 } from "@/lib/search-keyword";
import { 按线找客户, 别线保底 } from "@/lib/enterprise/pool-line-search";
import type { Prisma } from "@/generated/prisma";
import { scheduleValue, scheduleOrder, earliestScheduled } from "@/lib/schedule-date";
import { requireUser } from "@/lib/auth";
import { 别线公海客户们, 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { AI可读沟通 } from "@/lib/enterprise/pool-line-ai";
import { 同事名下事项挡 } from "@/lib/enterprise/follow-perm";
import { 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 号码脱敏器按客户, 公海脱敏, 公海文字打码, 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
// 附注里的号：企业版客户没有电话（E-260），取主联系人的第一个号
import { 主联系人号码选, 客户电话 } from "@/lib/enterprise/primary-contact-phone";
import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 分段查 } from "@/lib/sql-chunk";

/**
 * 列表页上「新建计划 / 记录跟进」先挑人用的两个读取（2026-09-29）。
 *
 * 原来这两个按钮直接跳去客户列表，理由是「排计划要在记录页上做，那儿才知道上次谈到哪儿」。
 * 可按钮写着「新建」却把人带走了，用户当成 bug 报上来。现在就地弹框，
 * 第一格挑人，挑完把「上次谈到哪儿」那一行带进框里——原设计要的上下文还在，只是不用跳页。
 */

export type 可挑客户 = { id: string; name: string; 附注: string | null };

/**
 * 按名字 / 公司 / 电话搜，走服务端：客户可能上千，不能一打开就把全表拉进下拉。
 * 没输字时给最近跟进过的几位——多半就是要记的那一位。
 */
async function 搜客户未打码(关键词: string): Promise<可挑客户[]> {
  const me = await requireUser();
  if (typeof 关键词 !== "string") return [];
  const 词 = 关键词.trim().slice(0, 50);
  const 条件 = await 客户关键词条件(词, true), 最多 = 词 ? 20 : 8, 线 = await 按线找客户(me, 词);
  const 取 = (where: Prisma.CustomerWhereInput, take: number, 按名字 = false) => prisma.customer.findMany({
    where,
    orderBy: 按名字 ? [{ name: "asc" }, { id: "asc" }] : [{ lastFollowAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
    select: { ...显名列, school: true, phone: true, contacts: 主联系人号码选, pool: { select: { customerId: true } } },
  });
  // 开关「公海按业务线」开着：别线公海客户只认名字，排在后面按名字排，不按最近跟进混进来；没输字时不列（T-1153）
  const rows = await 取(线 ? { AND: [条件, 线.非别] } : 条件, 最多);
  if (线 && 词) rows.push(...(await 分段查(await 线.别线({}, Math.max(最多 - rows.length, 别线保底)), (段) => 取({ id: { in: 段 } }, 最多, true))));
  const 按 = await 号码脱敏器按客户(rows.map((c) => c.id));
  // 开关「公海按业务线」开着：别线公海客户只给 id 与名字（P-公海-21，E-881），附注（学校、号码）不出
  const 别线 = await 别线公海客户们(me, rows.filter((c) => c.pool).map((c) => c.id), new Set(rows.filter((c) => c.pool).map((c) => c.id)));
  // 同名的人靠公司和号码分；电话设成看不到的角色号码照样打码（lib/enterprise/phone-mask.ts）
  // 全称选填（11-19）：没全称的显示显名（简称 → 编号），下拉里不出空白项
  return rows.map((c) => ({ id: c.id, name: 公海名打码(客户显名(c), !!c.pool), 附注: 别线.has(c.id) ? null : [c.school, 公海脱敏(按(c.id), !!c.pool)(客户电话(c))].filter(Boolean).join(" · ") || null }));
}

/** 编辑已选客户时补回单个显示标签，仍经过租户/业务员限定及共享号码打码。 */
async function 取客户选项未打码(id: string): Promise<可挑客户 | null> {
  const me = await requireUser();
  if (typeof id !== "string" || !id || id.length > 256) return null;
  const c = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, school: true, phone: true, contacts: 主联系人号码选, pool: { select: { customerId: true } } } });
  if (!c) return null;
  const 号 = (await 号码脱敏器按客户([c.id]))(c.id);
  if (c.pool && (await 别线公海客户们(me, [c.id], new Set([c.id]))).has(c.id)) return { id: c.id, name: 公海名打码(客户显名(c), true), 附注: null };
  return { id: c.id, name: 公海名打码(客户显名(c), !!c.pool), 附注: [c.school, 公海脱敏(号, !!c.pool)(客户电话(c))].filter(Boolean).join(" · ") || null };
}

export type 客户近况 = {
  id: string;
  name: string;
  上次跟进: { occurredAt: string; type: string; method?: string | null; title: string; content: string } | null;
  /** 有跟进、但都记在别线公海项目上时的那句话；没有这一格 = 照上次跟进说（T-0803） */
  沟通说明?: string;
  /** 最早的那条没做完的计划——和记录页「下次跟进」那一块取的是同一条 */
  未完成计划: { id: string; subject: string; plannedAt: string; method: string } | null;
  /** 没做完的计划一共几条（记录页只摆最早那条，多出来的要在框里说一声） */
  未完成计划数: number;
  contacts: { id: string; name: string; position: string | null }[];
  opportunities: { id: string; name: string }[];
  /** 档案里填了 WhatsApp 号：跟进的类型、计划的方式默认 WhatsApp（2026-10-17 PR26 手测） */
  有WhatsApp: boolean;
};

/** 挑中一位之后取回来的东西：框里那行淡字，和跟进表单要的联系人、商机 */
async function 取客户近况未打码(id: string): Promise<客户近况 | null> {
  const me = await requireUser();
  // 企业版：上次跟进只取我看得到的项目上的（审核 11-18 权限 P1-5）
  const 可见 = typeof id === "string" && id ? await 客户跟进可见条件(me, id) : null;
  // 挂在别线公海项目上、同事写的先排掉再取最近一条，不然自己更早写的那条出不来（T-0803）
  const 口 = await 开AI口(me);
  const c = await prisma.customer.findUnique({
    where: { id },
    select: {
      ...显名列,
      followUps: { where: 口.沟通({}, 可见), orderBy: { occurredAt: "desc" }, take: 1, select: { id: true, ownerId: true, occurredAt: true, type: true, method: true, title: true, content: true } },
      plans: { where: { done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], select: { id: true, subject: true, ownerId: true, plannedAt: true, plannedOn: true, method: true } },
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, position: true } },
      opportunities: { orderBy: { createdAt: "desc" }, select: { id: true, name: true } },
      extra: { select: { whatsapp: true } },
    },
  });
  if (!c) return null;
  // 别线公海客户：只给 id 与名字（P-公海-21，E-881），跟进、计划、联系人、商机都不出
  if (await 别线公海只读(me, c.id)) return { id: c.id, name: 公海名打码(客户显名(c), true), 上次跟进: null, 未完成计划: null, 未完成计划数: 0, contacts: [], opportunities: [], 有WhatsApp: false };
  const f = (await AI可读沟通(me, c.followUps, c.id))[0]; // 留下的别线行是自己写的：号码打码
  const 沟通说明 = await 口.沟通空话(c.id, 可见, f ? 1 : 0);
  const 公 = (await 在公海的客户们([c.id])).has(c.id);
  // E-1011：「同时完成计划」默认只取我能动的（我自己名下的；同事名下的只能看，不能顺手完成）；口径同 同事名下事项挡，系统管理员、非企业版不拦
  const 挡过 = new Map<string, boolean>();
  for (const x of c.plans) if (!挡过.has(x.ownerId)) 挡过.set(x.ownerId, !!(await 同事名下事项挡(me, id, x.ownerId)));
  const 我的计划 = c.plans.filter((x) => !挡过.get(x.ownerId));
  const p = earliestScheduled(我的计划, p => scheduleOrder(p.plannedAt, p.plannedOn), 1)[0];
  return {
    id: c.id,
    name: 公海名打码(客户显名(c), 公),
    上次跟进: f ? { occurredAt: f.occurredAt.toISOString(), type: f.type, method: f.method, title: 公海文字打码(f.title, 公), content: 公海文字打码(f.content, 公) } : null,
    ...(沟通说明 ? { 沟通说明 } : {}),
    未完成计划: p ? { id: p.id, subject: 公海文字打码(p.subject, 公), plannedAt: scheduleValue(p.plannedAt, p.plannedOn)!, method: p.method } : null,
    未完成计划数: 我的计划.length,
    contacts: c.contacts,
    opportunities: c.opportunities,
    有WhatsApp: !!c.extra?.whatsapp?.trim(),
  };
}

export async function 搜客户(...a: Parameters<typeof 搜客户未打码>): ReturnType<typeof 搜客户未打码> {
  return 名字打过码(await 搜客户未打码(...a));
}

export async function 取客户选项(...a: Parameters<typeof 取客户选项未打码>): ReturnType<typeof 取客户选项未打码> {
  return 名字打过码(await 取客户选项未打码(...a));
}

export async function 取客户近况(...a: Parameters<typeof 取客户近况未打码>): ReturnType<typeof 取客户近况未打码> {
  return 名字打过码(await 取客户近况未打码(...a));
}
