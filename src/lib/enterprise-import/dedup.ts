/**
 * 客户页旧导入抽屉的查重索引（M-导入-29，企业版）：和迁移导入（report.ts 读本地索引）同一套号、同一个口径，
 * 交给 clean.ts 的 撞已有客户 去比。客户看全部（同事的、公海里的也算已有）；回收站里的不算（那条路另有 回收站里）。
 * 不给 客户号（整串比短号那一路）：电话那格和 WhatsApp / 座机 / 联系人 / 子表的号一样按 归档号键 比，不足 10 位的号不比
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 有规矩 } from "@/lib/house-rules";
import { 客户单, 单已合并 } from "@/lib/enterprise/merge-kinds";
import { 备注号, 备注号话 } from "./remark-phone";
import { 名键, 归档号键, 归档号索引, type 本地索引 } from "./clean";

export type 导入查重索引 = Pick<本地索引, "客户名" | "客户号" | "归档号">;

/** 导入记进客户备注的第二个号（T-1450）。库里先按固定话筛，查询次数不随名单行数走 */
export async function 读备注号(删了的 = false): Promise<{ v: string; customerId: string }[]> {
  const 客户们 = await prisma.customer.findMany({
    where: { ...(删了的 ? { deletedAt: { not: null } } : {}), OR: 备注号话.map((话) => ({ remark: { contains: 话 } })) },
    select: { id: true, remark: true },
  });
  return 客户们.flatMap((c) => 备注号(c.remark).map((v) => ({ v, customerId: c.id })));
}

/** 不算 = 这一批自己刚建的客户（分段导入后几趟别把前几趟建的当成「已有」） */
export async function 读导入查重索引(不算: ReadonlySet<string> = new Set()): Promise<导入查重索引> {
  const [客户们, 客户WA, 联系人们, 子表号, 备注里的] = await 看全部(async () =>
    Promise.all([
      prisma.customer.findMany({ select: { id: true, name: true, phone: true } }),
      prisma.customerExtra.findMany({ where: { whatsapp: { not: null } }, select: { customerId: true, whatsapp: true } }),
      prisma.contact.findMany({ select: { customerId: true, phone: true } }),
      prisma.contactMethod.findMany({ where: { kind: { in: ["phone", "landline", "whatsapp"] } }, select: { customerId: true, value: true } }),
      读备注号(),
    ]),
  );
  const 算的 = 客户们.filter((c) => !不算.has(c.id));
  const 客户名 = new Map<string, string[]>();
  for (const c of 算的) {
    const k = 名键(c.name);
    if (!k) continue;
    const a = 客户名.get(k);
    if (a) a.push(c.id);
    else 客户名.set(k, [c.id]);
  }
  const 归档号 = 归档号索引(new Set(算的.map((c) => c.id)), [
    // 企业版客户没有电话（E-260）：不比客户电话格，号都在联系人主表 / 子表上
    ...(有规矩("导入") ? [] : 算的.map((c) => ({ v: c.phone, customerId: c.id }))),
    ...客户WA.map((x) => ({ v: x.whatsapp, customerId: x.customerId })),
    ...联系人们.map((c) => ({ v: c.phone, customerId: c.customerId })),
    ...子表号.map((x) => ({ v: x.value, customerId: x.customerId })),
    ...备注里的,
  ]);
  return { 客户名, 客户号: new Map(), 归档号 };
}

/**
 * 回收站里的号（企业版，P-删-08 导入查重也算回收站里的号码；审核 11-18 P1-3：设置 → 企业版导入原来只比在用的）：
 * 删了的客户的电话 / WhatsApp / 名下联系人 / 子表号（没挂联系人的行也算），加上在用客户名下删了的联系人的电话和子表号，按 归档号键 规整（同 归档号索引 的口径）。
 * 企业版客户没有电话（E-260），但回收站里的客户没挪号（数据脚本只挪在用的），他们的客户电话格照旧算（审查单 A-4a）。
 * 客户页 Excel 导入（customers/import-actions.ts 导入匹配）、迁移导入试跑（report.ts）共用这一份
 * 回收站过了 30 天清掉的就不在了，自然不算。不是企业版 = 空
 */
export async function 读回收站号键(): Promise<Set<string>> {
  if (!有规矩("导入")) return new Set();
  const 删了的 = { deletedAt: { not: null } };
  const [客户们, 客户WA, 联系人们, 子表号, 备注里的] = await 看已删(() => 看全部(async () =>
    Promise.all([
      prisma.customer.findMany({ where: 删了的, select: { phone: true } }),
      prisma.customerExtra.findMany({ where: { whatsapp: { not: null }, customer: 删了的 }, select: { whatsapp: true } }),
      prisma.contact.findMany({ where: { OR: [删了的, { customer: 删了的 }] }, select: { phone: true } }),
      prisma.contactMethod.findMany({
        where: { kind: { in: ["phone", "landline", "whatsapp"] }, OR: [{ customer: 删了的 }, { contact: 删了的 }] },
        select: { value: true },
      }),
      读备注号(true),
    ]),
  ));
  const 键们 = new Set<string>();
  // 回收站里的客户电话照旧比（审查单 A-4a）：数据脚本只挪在用客户的号，删了的客户 Customer.phone 还留着；子表行 customer 删了的连没挂联系人的一起算
  for (const v of [...客户们.map((c) => c.phone), ...客户WA.map((x) => x.whatsapp), ...联系人们.map((c) => c.phone), ...子表号.map((x) => x.value), ...备注里的.map((x) => x.v)]) {
    const k = 归档号键(v);
    if (k) 键们.add(k);
  }
  return 键们;
}

/** 一格几个号分别撞了不同的客户（T-1448）：号和家数都说出来，不替人挑。不是这种情况 = null */
export function 撞几家话(索引: Pick<导入查重索引, "归档号">, phone: string | undefined, 同格号: readonly string[] | undefined): string | null {
  if (!同格号) return null;
  const 中 = [phone ?? "", ...同格号].filter((x) => 索引.归档号?.has(归档号键(x)));
  const 几家 = new Set(中.flatMap((x) => 索引.归档号?.get(归档号键(x)) ?? [])).size;
  return 中.length > 1 && 几家 > 1 ? `号码 ${中.join("、")} 和我们这边已有的 ${几家} 个客户撞了` : null;
}

/** 这个号只在回收站里有（在用客户身上没有） */
export function 只在回收站(v: string, 回收站号: ReadonlySet<string> | null, 在用: ReadonlyMap<string, unknown> | undefined): boolean {
  const k = 归档号键(v);
  return !!k && !!回收站号?.has(k) && !在用?.has(k);
}

/** 删了的客户 id → 已删（在回收站）/ 已并（并进了别的客户）：自家导出的表导回来时认得出，不另建一位（T-1519） */
export async function 读已删客户(): Promise<[string, "已删" | "已并"][]> {
  const [删了的, 并掉的] = await 看已删(() => 看全部(async () => Promise.all([
    prisma.customer.findMany({ where: { deletedAt: { not: null } }, select: { id: true } }),
    prisma.entCustomerMerge.findMany({ where: { kind: 客户单, status: 单已合并 }, select: { fromId: true } }),
  ])));
  const 并 = new Set(并掉的.map((x) => x.fromId));
  return 删了的.map((c) => [c.id, 并.has(c.id) ? "已并" : "已删"]);
}
