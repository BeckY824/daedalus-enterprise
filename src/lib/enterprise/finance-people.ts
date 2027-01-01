/**
 * 财务板块的指定人（T-1056）：财务、生产、发运三份名单的存取和判定。
 * 财务没设过 = permissions.ts 写死的两位；其余没设过 = 没有人（只有系统管理员能代办）。进名单不等于能打开项目。
 */
import { 包没装 } from "@/lib/packs-off";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 分段查 } from "@/lib/sql-chunk";
import { 财务板块开着, 财务板块库里开着 } from "@/lib/project-core/finance-board/switch";
import { 开票列表财务, 在财务名单, 财务的, 能填结算, 是系统管理员, 是教练, 只看的人, 没设业务角色, type 谁 } from "@/lib/biz-core/permissions";
import { 合名单, 缺业务角色话, 指定人键, 指定人原文of, type 指定人原文, type 指定人岗位 } from "@/lib/biz-core/finance-people-core";
import { 能力有效 } from "@/lib/capability";
import type { 组织 } from "@/lib/project-core/org-core";

/** 设置页用：三份原文（含停用的人）；财务没设过时给写死的两位 */
export async function 读指定人原文(): Promise<Record<指定人岗位, string[]>> {
  const 原 = 指定人原文of((await prisma.setting.findUnique({ where: { key: 指定人键 }, select: { value: true } }))?.value);
  return { 财务: 原.财务 ?? [...开票列表财务], 生产: 原.生产 ?? [], 发运: 原.发运 ?? [] };
}

/** 在职的那几位（发通知、列待办用）；开关关着时除财务外都是空 */
export function 指定人们(岗位: 指定人岗位, org: 组织 | null): string[] {
  if (!org) return [];
  if (岗位 === "财务") return [...org.成员.keys()].filter((id) => 在财务名单(id, org));
  return 财务板块开着() ? [...(org.指定人?.[岗位] ?? [])] : [];
}

/** 能不能办这个岗位的事：名单里的人或系统管理员。销售教练、设了「只看某人」的不算；财务沿用 能填结算（开着时「可标已开票」= 财务名单，permissions.ts 可标已开票的人） */
export function 能办(岗位: 指定人岗位, me: 谁, org: 组织 | null): boolean {
  if (!财务板块开着() || !org) return false;
  if (岗位 === "财务") return 能填结算(me, org);
  if (!org.成员.has(me.id) || 只看的人(org, me.id) || 是教练(me, org)) return false;
  return 是系统管理员(me, org) || !!org.指定人?.[岗位]?.has(me.id);
}

/** 改一份名单（带上打开时看到的那份，就只加减动过的人，回合出来的名单，T-1581）：只有系统管理员；新加的必须在职、不是教练、没设只看某人；财务还要有业务角色、至少留一位在职的。调用方存完要清组织缓存（同 org-actions.ts 改完了） */
export async function 存指定人(me: 谁 & { name: string }, org: 组织 | null, 岗位: 指定人岗位, ids: readonly string[], 看到的?: readonly string[]): Promise<{ ok: true; 名单?: string[] } | { ok: false; error: string }> {
  if (!org || !是系统管理员(me, org) || 只看的人(org, me.id)) return { ok: false, error: "只有系统管理员能改名单" };
  let 设 = [...new Set(ids)];
  let 新加: string[] = [], 去掉: string[] = [];
  // 原名单在写事务里读：两位管理员先后存时，加减到最新那份上；没带看到的那份才整份换，被盖掉的人也算得进「去掉了谁」
  const 错 = await prisma.$transaction(async (tx) => {
    const 现: 指定人原文 = 指定人原文of((await tx.setting.findUnique({ where: { key: 指定人键 }, select: { value: true } }))?.value);
    const 原 = 现[岗位] ?? (岗位 === "财务" ? [...开票列表财务] : []);
    if (看到的) 设 = 合名单(看到的, 设, 原);
    新加 = 设.filter((id) => !原.includes(id));
    去掉 = 原.filter((id) => !设.includes(id));
    if (新加.some((id) => !org.成员.has(id))) return "选的人有的已经不在组织里了，刷新再选";
    if (新加.some((id) => 只看的人(org, id) || 是教练({ id }, org))) return "销售教练、设了「只看某人」的人不能进名单，换一位";
    if (岗位 === "财务" && 新加.some((id) => !财务的(org, id) && !开票列表财务.has(id))) return "财务名单只能选财务身份的人（职位是财务，或在财务部门）";
    if (岗位 === "财务" && 新加.some((id) => 没设业务角色(org, id))) return 缺业务角色话;
    if (岗位 === "财务" && !设.some((id) => org.成员.has(id))) return "财务名单至少留一位在职的";
    // 拿掉的人记着：没有业务角色时照旧只当岗位账号（finance-people-fill.ts）
    const 记 = 岗位 === "财务" ? 去掉.filter((id) => 没设业务角色(org, id)) : 去掉;
    const 拿掉的 = [...new Set([...(现.拿掉的 ?? []), ...记])].filter((id) => !设.includes(id));
    const value = JSON.stringify({ ...现, [岗位]: 设, 拿掉的: 拿掉的.length ? 拿掉的 : undefined });
    await tx.setting.upsert({ where: { key: 指定人键 }, create: { key: 指定人键, value }, update: { value } });
    return null;
  });
  if (错) return { ok: false, error: 错 };
  // 日志写清加了谁、减了谁（含停用的人；账号已经删掉的只能写编号）
  const 名 = new Map((await 分段查([...新加, ...去掉], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 列 = (xs: string[]) => xs.map((id) => 名.get(id) ?? id).join("、") || "无";
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 指定人键, summary: `改${岗位}名单：加上 ${列(新加)}；去掉 ${列(去掉)}`, detail: { 岗位, 名单: 设, 加上: 新加, 去掉 } });
  return 看到的 ? { ok: true, 名单: 设 } : { ok: true };
}

/** 能不能进「发货待办」页、左栏有没有这一项：生产、发运名单里的人和系统管理员 */
export const 能看发货待办 = (me: 谁, org: 组织 | null): boolean => 能办("生产", me, org) || 能办("发运", me, org);

/**
 * 这个账号是不是岗位账号（只能进发货待办）。不是企业版、没被标上的一律不是，不多读库。
 * 标上了、开关缓存却说关着：再直接读一次库（缓存最多旧 3 秒、进程刚起时是空的），那一刻不能把他当普通账号放进来
 */
export async function 是岗位账号(id: string): Promise<boolean> {
  // 财务包没装：能力键全关，但标过的人仍是岗位账号，不能因此当普通账号放进来（T-1704）；登录处会说清
  if (包没装("财务")) return !!(await (await import("@/lib/biz-core/org")).读组织())?.岗位账号?.has(id);
  // 授权层不放（含不是企业版）就不用往下读库：下面两处开着的判断必然都是否
  if (!能力有效("finance-board", true)) return false;
  const { 读组织 } = await import("@/lib/biz-core/org");
  return !!(await 读组织()).岗位账号?.has(id) && (财务板块开着() || (await 财务板块库里开着(prisma)));
}
