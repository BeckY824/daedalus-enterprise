/**
 * 处理页每行带的几列（T-1025）：回款、合同、名下项目数、公海标记、「提交后并入过客户」。
 * - 读一律看全部（申请人的客户、同事的项目不受打开页面的人的范围影响），金额再按看的人逐个项目判：
 *   有一个项目的金额他看不到，这一行的 金额 就是 null（页面写打码），不给少算一截的合计。
 * - 类别（AI 归类）等 T-1041 那一单接，先留 null。
 */
import type { EntDeleteRequest } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 按币种合计, type 币种合计 } from "@/lib/currency";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 别币种们 } from "@/lib/project/contracts";
import { 合同金额们of, 能看合同 } from "@/lib/project/contracts-db";
import type { 组织 } from "./org-core";
import { 带已加入, 能看项目, 权限项目选, type 谁 } from "./permissions";

export type 处理页列 = {
  /** null = 看的人没有看这些金额的权限（打码），不是没有钱 */
  金额: { 回款: 币种合计[]; 合同: 币种合计[] } | null;
  /** 客户：名下没删的项目数（含公海里的、已结束的）；申请的是项目 = null */
  名下项目数: number | null;
  /** 现在在公海里（系统收回的才会还留在待处理） */
  公海: boolean;
  /** 提交以后有别的客户并进来过（没撤回的）：同意会连并进来的资料一起删 */
  并入过客户: boolean;
  /** AI 归的类别：T-1041 接 */
  类别: string | null;
};

export async function 处理页列们(me: 谁, org: 组织 | null, 行们: readonly EntDeleteRequest[]): Promise<Map<string, 处理页列>> {
  const 号 = (k: string) => [...new Set(行们.filter((r) => r.kind === k).map((r) => r.targetId))];
  const 客ids = 号("customer"), 项ids = 号("project");
  const 选 = { id: true, customerId: true, contractAmount: true, contractCurrency: true, currency: true, ...权限项目选 } as const;
  return 看全部(async () => {
    const 项目们 = [...new Map([
      ...(await 分段查(客ids, (段) => prisma.project.findMany({ where: { customerId: { in: 段 } }, select: 选 }))),
      ...(await 分段查(项ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 选 }))),
    ].map((p) => [p.id, p])).values()];
    const 公海客 = new Set((await 分段查(客ids, (段) => prisma.customerPool.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true } }))).map((x) => x.customerId));
    const 并 = await 分段查(客ids, (段) => prisma.entCustomerMerge.findMany({ where: { intoId: { in: 段 }, kind: "客户", status: "已合并" }, select: { intoId: true, at: true } }));
    const 看得到钱 = new Set(项目们.filter((p) => { const x = 带已加入(p); return 能看项目(me, x, org) && 能看合同(me, org, x); }).map((p) => p.id));
    const 合同 = await 合同金额们of(项目们);
    const 回款 = await 分段查(项目们.map((p) => p.id), (段) => prisma.entProjectPayment.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, amount: true, currency: true } }));
    return new Map(行们.map((r) => {
      const 是客户 = r.kind === "customer";
      const 们 = 项目们.filter((p) => (是客户 ? p.customerId : p.id) === r.targetId);
      const 内 = new Set(们.map((p) => p.id));
      const 合同行 = 们.flatMap((p) => { const c = 合同.get(p.id); return c && c.数 != null ? [{ 币种: c.币种, 数: c.数 }, ...别币种们(c)] : []; });
      return [r.id, {
        金额: 们.every((p) => 看得到钱.has(p.id))
          ? { 回款: 按币种合计(回款.filter((x) => 内.has(x.projectId)), (x) => x.amount, (x) => x.currency), 合同: 按币种合计(合同行, (x) => x.数, (x) => x.币种) }
          : null,
        名下项目数: 是客户 ? 们.length : null,
        公海: 是客户 ? 公海客.has(r.targetId) : !!们[0]?.pooledAt,
        并入过客户: 是客户 && 并.some((m) => m.intoId === r.targetId && m.at >= r.createdAt),
        类别: null,
      }];
    }));
  });
}
