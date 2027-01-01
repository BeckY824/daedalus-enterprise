/**
 * 财务手改可开票金额（客户 E-628）：开票列表里财务发现公式算出来的数不对，可以手改，必须写原因，留操作记录。
 *
 *   - 谁能改：和勾已开票同一把尺（能标已开票：系统管理员 + 可标已开票名单里当下是财务的人）；服务端判，界面灰着只是提示
 *   - 范围：已成交的订单（已成交条件），不受可见范围限制（和开票列表同）；已经标了已开票的不让改（先取消标记再改，免得开出去的数和台账对不上）
 *   - 原因：必填，去首尾空白，最多 手改原因上限 个字；新值空 = 恢复按公式算，同样要写原因
 *   - 留痕：一条操作日志（AuditLog entity Project，action invoice-amount）：改前、改后、原因、操作人、时刻（at），同事务；
 *     客户详情「历史变更」项目块和项目详情「变更记录」按它列，销售管理看得到的项目就查得到；日志没写上整笔回滚
 *   - 写库：只改 Project.invoiceAmountOverride 一列，包在 开票写 里（只读管理员里的财务也放过这一笔，别的写照旧拦）
 */
import { 改项目们 } from "@/lib/pack-write/project";
import { 记操作 } from "@/lib/pack-write/notice";
import { 查完再写 } from "@/lib/check-then-write"; import { 事务里读 } from "@/lib/pack-read";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能标已开票, type 谁 } from "@/lib/enterprise/permissions";
import { 看全部, 开票写 } from "@/lib/team-scope";
import { 金额 } from "@/lib/currency";
import { 已成交条件 } from "@/packs/finance/lib/invoice-list";
import { 改可开票金额动作 } from "@/packs/finance/lib/invoiced";
import { 可开票币种, 可开票金额, 手改原因上限, 认手改金额 } from "@/lib/project-core/invoice-amount";
import { 读算法包, 带自定义费用 } from "@/packs/finance/lib/fee-algo";
import { 开票按金额开着, 已开票了, 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 发票已开票合计 } from "@/packs/finance/lib/proof-db";
import { 公式补齐补固定 } from "@/packs/finance/lib/commission-formula-autofix";

type 结果 = { ok: true; 变了: boolean } | { ok: false; error: string };

export async function 改可开票金额(me: 谁 & { name: string }, projectId: string, 新值: unknown, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!有规矩("财务")) return { ok: false, error: "可开票金额只在企业版有" };
  await 视图写拦("Project.invoice");
  const org = await 权限组织();
  if (!能标已开票(me, org)) return { ok: false, error: "只有系统管理员或被指定「可标已开票」的人能改可开票金额" };
  const 认 = 认手改金额(新值);
  const 按 = 开票按金额开着();
  if (!认.ok) return { ok: false, error: 认.error };
  if (typeof 原因 !== "string" || !原因.trim()) return { ok: false, error: "请填写手改的原因" };
  const 因 = 原因.trim();
  if ([...因].length > 手改原因上限) return { ok: false, error: `原因最多 ${手改原因上限} 个字` };
  return 查完再写(async (tx) => {
    const p0 = await 看全部(() => 事务里读("财务", "项目", tx).project.findUnique({
      where: { id: String(projectId ?? ""), ...已成交条件 },
      select: { id: true, name: true, ownerId: true, invoiced: true, invoicedAmount: true, currency: true, contractAmount: true, contractCurrency: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true },
    }));
    if (!p0) return { ok: false as const, error: "这个订单已经不在了，刷新看看" };
    // 可开票金额按合同合计算（多合同开着；关着原行原样），留痕里的改前 / 改后也是这一个数
    const p = (await 改写合同列([p0], tx))[0];
    // 有有效发票（凭证开着）：已开票金额是发票合计，等于「已开票」，不能再手改可开票金额（凭证开着才查，关着不多一句）
    // 发票合计的数 > 0 才拦：有发票但已经作废光了，合计是 0、手填数此时也不许改，这时可开票金额放行（不再被卡死）
    const 发 = 按 ? await 发票已开票合计(tx, p) : null;
    if (发 && (发.数 ?? 0) > 0) return { ok: false as const, error: "这个订单已有发票，可开票金额不能再手改；要改请先到发票里作废或调整发票" };
    if (按 ? (发 ? (发.数 ?? 0) > 0 : 已开票了(p, true)) : p.invoiced) return { ok: false as const, error: 按 ? "这个订单已有已开票金额，先把已开票金额清空再改可开票金额" : "这个订单已标为已开票，先取消已开票标记再改可开票金额" };
    const 扣 = 费用口径of();
    const 包 = await 读算法包([p.id], tx);
    const 底 = 带自定义费用(p, 包);
    const 前 = 可开票金额(底, 扣, 包?.算法);
    const 后 = 可开票金额({ ...底, invoiceAmountOverride: 认.值 }, 扣, 包?.算法);
    if (认.值 === p.invoiceAmountOverride) return { ok: true as const, 变了: false };
    if (认.值 === null && p.invoiceAmountOverride === null) return { ok: true as const, 变了: false };
    const 币 = 可开票币种(p);
    const 字 = (v: number | null) => (v === null ? "—" : 金额(v, 币));
    return 看全部(async () => {
      const 改 = await 开票写(() => 改项目们("财务", tx, { id: p.id, ...(按 ? { invoicedAmount: p.invoicedAmount } : { invoiced: false }), invoiceAmountOverride: p.invoiceAmountOverride }, { invoiceAmountOverride: 认.值 }));
      if (!改.count) return { ok: false as const, error: "这个订单刚被别人改过，刷新看看再改" };
      const 负责人 = (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: p.ownerId }, select: { name: true } }))?.name ?? "已不在的成员";
      await 记操作("财务", tx, {
          userId: me.id, userName: me.name, action: 改可开票金额动作, entity: "Project", entityId: p.id, at: 现在,
          summary: `项目「${p.name}」${认.值 === null ? "恢复按公式算可开票金额" : "手改可开票金额"}：${字(前.值)} → ${字(后.值)}（原因：${因}；负责人 ${负责人}）`,
          detail: JSON.stringify({
            改前: 前.值, 改后: 后.值, 改前已手改: 前.手改, 改后已手改: 后.手改, 币种: 币, 原因: 因,
            合同金额: p.contractAmount, 居间费: p.brokerFee, 其他费用: p.otherFee, 负责人: p.ownerId,
          }),
        });
      await 公式补齐补固定(tx, me, p.id, "改可开票金额", 现在);
      return { ok: true as const, 变了: true };
    });
  });
}
