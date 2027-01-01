/**
 * E-821（12-04）：教练兼别的角色（兼教练）的电话打码——「教练电话藏」只在别的角色没给看这位客户时生效。
 * 别的角色给得到的客户 = 把教练摘掉后他能看的：组织范围（自己 + 实线下属 + 虚线下属等）名下的、自己参与（项目组员名单里，
 * 同 visibility.ts 组员客户编号）的项目挂着的、自己负责的项目挂着的客户。这些客户的号码（客户、联系人、WhatsApp、联系方式子表）进放行集合，
 * 号码脱敏器 对集合内的号码照别的角色的字段权限走，集合外的照教练打码。纯教练、没兼教练的人返回 null（不走这里）。
 * 另补齐别的角色「能看号码」的几路：市场管理 / 市场成员相关客户（负责的 + 建的且不在公海）、创建人只读客户（E-602）、
 * 「按组织看客户」规则关着时（别的角色不限定）= 全部号码放行。
 * 已知偏严：市场成员建的客户被合并走后并入留下的那家（市场并入）、按线管理员那一路不在放行集合里（兼教练不含管理员，不适用）。
 * 按号码值放行（不是按客户行）：同号码挂在别的客户上也会放行（他本来就在自己的客户上见过这个号）。
 * 按人缓存 3 秒（同 team-scope 范围缓存）：每次出号码都会问一次，不能每次都跑全量查询。
 */
import { 分片 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 是兼教练们 } from "@/lib/role-policy";
import { 管理员类别们of, type 组织 } from "@/lib/project-core/org-core";
import { 市场部门key, 市场成员key, 市场相关客户 } from "@/lib/biz-core/market";

/** 放行集合：Set 或「全放行」（规则关着时别的角色不限定） */
export type 放行号码 = { has(p: string): boolean; /** 这位客户（或这个项目）别的角色看得到：名字里的号不打（T-1099） */ 客户(id: string): boolean; /** 名单算好之后才建的联系人补认进来（缓存 3 秒内刚建的不当成别家的） */ 补联系人?: () => Promise<void> };
const 全放行: 放行号码 = { has: () => true, 客户: () => true };
const gg = globalThis as unknown as { __兼教练号码缓存?: Map<string, { 到: number; 值: Promise<放行号码 | null> }> };
/** 放挂在 globalThis 上，visibility.ts 清范围缓存时一并清（组织、规则、人员改了） */
const 缓存 = (gg.__兼教练号码缓存 ??= new Map());
/** 测试 / 组织改了想立刻重算时清 */
export function 忘掉兼教练号码缓存() { 缓存.clear(); }

/** 把教练摘掉的组织（只改这个人的角色们） */
export function 去教练(org: 组织, id: string): 组织 {
  const m = org.成员.get(id);
  if (!m) return org;
  const 成员 = new Map(org.成员);
  成员.set(id, { ...m, 角色们: m.角色们.filter((r) => r !== "coach") });
  return { ...org, 成员 };
}

export async function 兼教练可见号码(id: string | null | undefined): Promise<放行号码 | null> {
  if (!id) return null;
  const 旧 = 缓存.get(id);
  if (旧 && 旧.到 > Date.now()) return 旧.值;
  const 值 = 算放行(id);
  缓存.set(id, { 到: Date.now() + 3000, 值 });
  值.catch(() => { if (缓存.get(id)?.值 === 值) 缓存.delete(id); });
  return 值;
}

async function 算放行(id: string): Promise<放行号码 | null> {
  const { 读组织 } = await import("@/lib/biz-core/org");
  const 起 = new Date();
  const org = await 读组织();
  const 们 = org.成员.get(id)?.角色们;
  if (!们 || !是兼教练们(们)) return null;
  // 「按组织看客户」规则关着：别的角色不限定，号码全放行
  if (!(await (await import("@/lib/biz-core/rules")).规则开着("按组织看客户"))) return 全放行;
  const { 组织范围of, 组员客户编号, 市场的人, 创建人客户编号 } = await import("@/lib/biz-core/visibility");
  const 摘 = 去教练(org, id);
  const 范围 = 组织范围of(摘, null, id);
  const 人们 = 范围 ? (范围.读 ?? 范围.写) : [...org.成员.keys()];
  const 写 = 范围 ? 范围.写 : 人们;
  const 编号 = new Set<string>(await 组员客户编号(prisma as never, [id]));
  for (const 段 of 分片(人们)) {
    for (const c of await prisma.customer.findMany({ where: { salesOwnerId: { in: 段 } }, select: { id: true } })) 编号.add(c.id);
  }
  for (const 段 of 分片(写)) {
    for (const p of await prisma.project.findMany({ where: { ownerId: { in: 段 }, deletedAt: null }, select: { customerId: true } })) 编号.add(p.customerId);
  }
  // 市场管理 / 市场成员相关客户（负责的 + 建的且不在公海）
  const [部门, 市场人] = await Promise.all([
    prisma.setting.findUnique({ where: { key: 市场部门key }, select: { value: true } }),
    prisma.setting.findUnique({ where: { key: 市场成员key }, select: { value: true } }),
  ]);
  const 市场们 = 市场的人(摘, id, 管理员类别们of(摘, id).has("市场管理"), 部门?.value, 市场人?.value);
  if (市场们.length) {
    for (const 段 of 分片(市场们)) for (const c of await prisma.customer.findMany({ where: 市场相关客户(段), select: { id: true } })) 编号.add(c.id);
  }
  // 创建人只读客户（E-602）：自己创建、现由别人负责、不在公海
  for (const cid of (await 创建人客户编号(prisma as never, id, 范围 ? (范围.读 ?? 范围.写) : 人们)).名单) 编号.add(cid);
  const 号 = new Set<string>();
  const 加 = (v: string | null | undefined) => { if (v) 号.add(v); };
  const 联系人号 = new Set<string>();
  for (const 段 of 分片([...编号])) {
    for (const c of await prisma.customer.findMany({ where: { id: { in: 段 } }, select: { phone: true } })) 加(c.phone);
    for (const c of await prisma.contact.findMany({ where: { customerId: { in: 段 } }, select: { id: true, phone: true } })) { 联系人号.add(c.id); 加(c.phone); }
    for (const c of await prisma.customerExtra.findMany({ where: { customerId: { in: 段 } }, select: { whatsapp: true } })) 加(c.whatsapp);
    for (const c of await prisma.contactMethod.findMany({ where: { customerId: { in: 段 } }, select: { value: true } })) 加(c.value);
  }
  const 项目号 = new Set<string>();
  for (const 段 of 分片([...编号])) for (const p of await prisma.project.findMany({ where: { customerId: { in: 段 } }, select: { id: true } })) 项目号.add(p.id);
  const 补联系人 = async () => {
    for (const c of await prisma.contact.findMany({ where: { createdAt: { gte: 起 } }, select: { id: true, customerId: true } })) if (c.customerId && 编号.has(c.customerId)) 联系人号.add(c.id);
  };
  return { has: (p) => 号.has(p), 客户: (id) => 编号.has(id) || 项目号.has(id) || 联系人号.has(id), 补联系人 };
}
