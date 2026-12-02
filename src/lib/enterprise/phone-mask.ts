import { 分片 } from "@/lib/sql-chunk";
/**
 * 号码出口的打码：企业版字段权限里电话设成「看不到」（藏）的角色，号码打码；其余原样返回。
 *
 * 页面、导出、AI 助手、MCP 出号码都过这一个出口。返回的是函数而不是布尔值，调用点就不必各写一遍三元表达式，
 * 也不会出现「这一页记得打码、那一页忘了」的漂移。
 *
 * 规则「字段权限」没开时 字段权限of 不读库、全是「改」，这里就原样返回。
 * 不走 cookie 的入口（MCP 令牌）必须传 userId：不传就按 cookie 认人，认不到 = 全能改 = 不打码。
 *
 * （原在 lib/shared-ws/current.ts，连同网页共享试用区那一半打码；企业版没有共享区，那一半随之去掉。）
 */
import { 字段权限of } from "./field-perm";
import { maskPhone } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { 公海打码号, 公海打码文字, 号码类种类 } from "@/lib/pool-phone-mask";
import { 逐个号码 } from "./notice-mask";

/**
 * 记录：这条号码属于谁的记录，交给「教练叠加」的人判（12-03）：负责人在他自己别的角色看得到的范围里（自己、下属、虚线下属）= 照别的角色显示；
 * 其余（只因教练看得到的）照教练规则打码。没传记录（还没接上的出口）、不是叠加的人：不影响，照原来。
 * 注意 `list.map(号)` 会把下标当第二个参数传进来：只认 { 负责人 } 这种对象
 */
export type 号码记录 = { 负责人?: string | null; /** 记录挂在哪位客户下：我进了这位客户某个项目的组（JOINED）= 照别的角色（项目组员）显示 */ 客户?: string | null };
export type 号码脱敏函数 = <T extends string | null>(p: T, 记录?: 号码记录) => T;

/** 教练叠加的人「别的角色看得到的负责人」判断；不是叠加的人 = null */
async function 叠加范围(userId?: string): Promise<((记录: 号码记录) => boolean) | null> {
  const { 读组织 } = await import("./org");
  let id: string | null | undefined = userId;
  if (id === undefined) {
    try {
      id = (await (await import("@/lib/auth")).getCurrentUser())?.id ?? null;
    } catch {
      return null;
    }
  }
  if (!id) return null;
  const org = await 读组织();
  const { 是教练叠加 } = await import("./permissions");
  if (!是教练叠加({ id }, org)) return null;
  const { 组织范围of } = await import("./visibility");
  const 范围 = 组织范围of(org, null, id);
  if (!范围) return () => true;
  const 圈 = new Set(范围.读 ?? 范围.写);
  // 进了组的项目挂着的客户：别的角色（项目组员）本来看得到明文（一人一次查，只给叠加的人）
  const { prisma } = await import("@/lib/prisma");
  const { 看全部 } = await import("@/lib/team-scope");
  const 进组客户 = new Set((await 看全部(() => prisma.projectMember.findMany({ where: { userId: id!, inviteStatus: "JOINED", project: { deletedAt: null } }, select: { project: { select: { customerId: true } } } }))).map((m) => m.project.customerId));
  return (r) => (!!r.负责人 && 圈.has(r.负责人)) || (!!r.客户 && 进组客户.has(r.客户));
}

export async function 号码脱敏器(userId?: string): Promise<号码脱敏函数> {
  const 藏 = (await 字段权限of(userId))("电话") === "藏";
  const 叠 = 藏 ? null : await 叠加范围(userId);
  return <T extends string | null>(p: T, 记录?: 号码记录): T => {
    if (!p) return p;
    if (藏) return maskPhone(p) as T;
    if (叠 && !(记录 && typeof 记录 === "object" && 叠(记录))) return maskPhone(p) as T;
    return p;
  };
}

/** 一串号码都属于同一位负责人的记录（客户页历史、联系人预览）：把负责人先绑进去，下游照旧 `号(p)` 调（12-03 教练叠加） */
export function 绑负责人(号: 号码脱敏函数, 负责人: string | null | undefined, 客户?: string | null): <T extends string | null>(p: T) => T {
  return <T extends string | null>(p: T): T => 号(p, { 负责人, 客户 });
}

// ———— 公海客户的号码（E-628 三）————
export type 号码出口 = <T extends string | null>(p: T, 记录?: 号码记录) => T;

/**
 * 公海里的客户号码在服务端打码：前 3 后 4 / 座机只留区号（规则见 lib/pool-phone-mask.ts），领回或分到自己名下（不在公海了）才看全。
 * 「看不到」的角色照旧先走 号码脱敏器（藏优先，比公海码更严也不变）：藏过的值和原值不一样，原样用藏的结果；没藏才按公海码。
 * 在公海为 false 时原样返回传进来的出口。管理角色没有例外：总管理、系统管理员在公海里一样打码，领回才看全。
 * 所有出口（详情、联系人卡片、列表、搜索、选客户、导出、AI、复制、拨号）都过这一个函数，不各写一份。
 */
export function 公海脱敏(号: (p: string | null, 记录?: 号码记录) => string | null, 在公海: boolean, 种类?: string): 号码出口 {
  if (!在公海) return 号 as 号码出口;
  return <T extends string | null>(p: T, 记录?: 号码记录): T => {
    if (!p) return p;
    const 藏后 = 号(p, 记录);
    if (藏后 !== p) return 藏后 as T;
    return 公海打码号(p, 种类) as T;
  };
}

/** 微信、邮箱、旺旺这类非电话的联系方式：公海里只留前 2 位，其余原样 */
export function 公海脱敏文字(在公海: boolean): <T extends string | null | undefined>(p: T) => T {
  return <T extends string | null | undefined>(p: T): T => (在公海 && p ? (公海打码文字(p) as T) : p);
}

/** 联系方式子表一行（kind + value）出口：号码类走 号（含藏，公海里再打公海码），非号码类公海里打前 2 位 */
export function 联系方式脱敏(号: (p: string | null, 记录?: 号码记录) => string | null, 在公海: boolean): (kind: string, value: string, 记录?: 号码记录) => string {
  return (kind, value, 记录) => (号码类种类.has(kind) ? 公海脱敏(号, 在公海, kind)(value, 记录) : 在公海 ? 公海打码文字(value) : value);
}

/** 这些客户里哪几位在公海里（有 CustomerPool 那一行）；按批点名，不拉全表 */
export async function 在公海的客户们(ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 去重 = [...new Set(ids.filter(Boolean))];
  for (const 段 of 分片(去重, 500)) {
    const 行 = await prisma.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } });
    for (const r of 行) 出.add(r.customerId);
  }
  return 出;
}

/**
 * 公海客户的自由文本（备注、沟通内容、历史变更理由、导出备注列、AI 读到的备注）里写的号码也打公海码（E-628 三 审查必改 1）。
 * 认号码复用 notice-mask 的 逐个号码（通知文字打码那一套），打码样子用 公海打码号；不在公海原样返回。客户名、项目名不过这里。
 */
export function 公海文字打码<T extends string | null | undefined>(s: T, 在公海: boolean): T {
  if (!在公海 || !s || !/\d|[０-９]/.test(s)) return s;
  let 换了 = false;
  const 出 = 逐个号码(s, (m) => { const 码 = 公海打码号(m); if (码 !== m) 换了 = true; return 码; });
  // 一个号码都没换（文字里没有像号码的）原样返回，不做全角转半角之类的顺手改动
  return (换了 ? 出 : s) as T;
}
