import { prisma } from "@/lib/prisma";
import { 可选渠道条件, 主渠道入口们, 来源选项列, 带主属性 } from "@/lib/enterprise/channel-main";
import { 有规矩 } from "@/lib/house-rules";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 渠道清单打过码 } from "@/lib/enterprise/channel-mask";

/**
 * 表单下拉里「选一个渠道 / 选一个客户」的候选。几张页面都要，口径放在一处：
 * 渠道只列在用的、不是「历史渠道」组的（P-渠道-06：只承载历史客户，新数据不选）、主渠道没停用的（P-渠道-13），按名字排；企业版里只有主渠道、没有子渠道的也各列一行；客户全列（排除自己，给「谁介绍来的」那种自引用用）。
 * 负责人候选规则多，单独在 owners.ts。
 */

async function 可选渠道未打码() {
  // 子渠道自己没填属性的带主渠道的（P-渠道-11，带主属性）
  const 们 = 带主属性(await prisma.channel.findMany({ where: 可选渠道条件, select: 来源选项列, orderBy: { name: "asc" } }));
  // 企业版：只有主渠道（没有子渠道）的也能选，摆一行占位、存的时候才落成渠道（channel-main.ts 落到渠道）；一起按名字排
  if (!有规矩("部署")) return 们;
  return [...们, ...(await 主渠道入口们())].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export async function 可选渠道(): ReturnType<typeof 可选渠道未打码> {
  return 渠道清单打过码(await 可选渠道未打码()); // 渠道名、主渠道里的号按看的人打（T-1200）
}

async function 可选客户未打码(除了?: string): Promise<{ id: string; name: string }[]> {
  const 们 = await prisma.customer.findMany({
    where: 除了 ? { id: { not: 除了 } } : undefined,
    select: { ...显名列, pool: { select: { customerId: true } } },
    orderBy: { name: "asc" },
  });
  // 全称选填（11-19）：没全称的叫显名（简称 → 客户编号），下拉里不出空白项。公海里号码型名字打码。
  return 们.map((c) => ({ id: c.id, name: 公海名打码(客户显名(c), !!c.pool) }));
}

/**
 * 地址栏 `?customer=<id>` 带过来的那一位（跟进 / 计划页「新建」时预填）。
 * 查不到就当没带：id 是地址栏里的，可能过期、可能被人改过，不能原样信
 */
async function 带过来的客户未打码(id: string | undefined): Promise<{ id: string; name: string } | null> {
  if (!id) return null;
  const c = await prisma.customer.findUnique({ where: { id }, select: { ...显名列, pool: { select: { customerId: true } } } });
  return c ? { id: c.id, name: 公海名打码(客户显名(c), !!c.pool) } : null;
}

export async function 可选客户(...a: Parameters<typeof 可选客户未打码>): ReturnType<typeof 可选客户未打码> {
  return 名字打过码(await 可选客户未打码(...a));
}

export async function 带过来的客户(...a: Parameters<typeof 带过来的客户未打码>): ReturnType<typeof 带过来的客户未打码> {
  return 名字打过码(await 带过来的客户未打码(...a));
}
