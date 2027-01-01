/**
 * 项目页「合同变更」卡的读（T-1056）。服务端专用：看不了合同的人回 null，金额在这里排好字再下发。
 */
import { 读项目, 读附件, 读人员, 事务里读 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 金额 } from "@/lib/currency";
import type { 卡上下文 } from "@/packs/finance/ui/projects/id/finance/load";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 合计合同, 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格币种 } from "@/lib/project/order-amount";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { 连带提示, 生效后提示, 改前合同们 } from "@/packs/finance/lib/board/change-guard";
import { 签订合同已完成 } from "@/lib/project-core/nodes";
import { 项目选, 看项目, 是负责人, 能发起, 发起人不在了, 丢了, 改后合同们 } from "@/packs/finance/lib/board/contract-change-db";
import { 算一份, 分, 元 } from "@/packs/finance/lib/board/money";
import { 看全部 } from "@/lib/team-scope";
import { 能看改价全部 } from "@/packs/finance/lib/board/price-read";
import { 能看建议价 } from "@/packs/finance/lib/board/price-rules";
import { 订单取消了, type 变更状态 } from "@/lib/project/finance-board/states";

const prisma = 包库("财务");

export type 变更条 = {
  id: string; kind: string; status: 变更状态; 合同名: string; 旧?: string; 新?: string; 差: string; 原因: string;
  发起人: string; 发起时间: number; 审人?: string; 审备注?: string;
  签件们: { id: string; name: string; 版: number | null; 谁: string; 时间: number }[];
  提示: string[]; 停?: string; /** 订单取消后同意过的那份：状态字不再写「等传签好件」 */ 作废了?: true; 能审: boolean; 能撤: boolean; 能传: boolean; 新数?: number; 新币?: string;
};
export type 变更卡数据 = {
  缺多合同?: true; 可发起: boolean; 不能发起话?: string; 币: string;
  /** 建议成交价：只给能看的人（负责人、财务、系统管理员），排好的字 */
  建议价?: string;
  /** 在走：这份已有变更没走完，不能再改金额或作废（补充协议不受限） */
  合同们: { id: string; 名: string; 币: string; 在走?: true }[];
  变更们: 变更条[];
  /** 没有在走的变更时，生效过的变更留下要跟着办的事 */
  提示: string[];
};

const 在走 = (s: string) => s === "待审" || s === "已同意" || s === "待重审";
const 钱 = (n: number | null, 币: string | null) => (n == null || !币 ? undefined : 金额(n, 币));

/** 差多少：加减只走 money.ts */
function 差话(c: { kind: string; oldAmount: number | null; oldCurrency: string | null; newAmount: number | null; newCurrency: string | null }): string {
  if (c.kind === "作废") return `减少 ${钱(c.oldAmount, c.oldCurrency) ?? ""}`;
  if (c.kind === "补充协议") return `${c.newAmount! < 0 ? "减少" : "增加"} ${金额(Math.abs(c.newAmount!), c.newCurrency!)}`;
  if (c.oldAmount == null || c.newAmount == null || c.oldCurrency !== c.newCurrency) return "币种变了";
  const r = 算一份({ 应收: [{ 币种: c.newCurrency!, 分: 分(c.newAmount) }], 到账们: [{ id: "旧", 币种: c.newCurrency!, 金额分: 分(c.oldAmount), 汇率: null, 已确认: true, 时刻: 0 }], 退款们: [], 赢单汇率: {} }).按币[0];
  return r.预收 > 0 ? `减少 ${金额(元(r.预收), c.newCurrency!)}` : `增加 ${金额(元(r.余额), c.newCurrency!)}`;
}

export async function 读合同变更卡({ me, org, p: 行 }: 卡上下文): Promise<变更卡数据 | null> {
  if (!org) return null;
  const p = await 读项目("财务").project.findUnique({ where: { id: 行.id }, select: 项目选 });
  if (!p || !(await 打得开项目(me, org, p.id)) || !能看合同(me, org, 看项目(p))) return null;
  const 变更 = await prisma.entContractChange.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  const 开了 = 多合同开着();
  const 有权发起 = 签订合同已完成(p) && 能发起(me, p, org) && !p.deletedAt;
  if (!变更.length && !有权发起) return null;
  const 不能话 = 丢了(p) ? "项目已经丢单，不能改合同" : p.settleStatus === "已确认" ? "这一单结算已经确认了，先请系统管理员撤销结算确认，再发起变更" : undefined;

  const 合同们 = await 事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 名of = (c: { kind: string; contractNo: string | null; amount: number; currency: string }) => `${c.kind}${c.contractNo ? ` ${c.contractNo}` : ""}（${金额(c.amount, c.currency)}）`;
  const 格 = 取项目合同金额(p).数;
  const 可选 = 合同们.length
    ? 合同们.filter((c) => c.status === "生效").map((c) => ({ id: c.id, 名: 名of(c), 币: c.currency, ...(变更.some((g) => g.contractId === c.id && 在走(g.status)) ? { 在走: true as const } : {}) }))
    : 格 != null && 格 > 0 ? [{ id: "", 名: `项目上的合同金额（${金额(格, 合同格币种(p))}）`, 币: 合同格币种(p) }] : [];

  const 件 = 变更.length ? await 读附件("财务").attachment.findMany({ where: { projectId: p.id, contractChangeId: { not: null } }, select: { id: true, name: true, userId: true, createdAt: true, contractChangeId: true, contractVersion: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : [];
  const 人号 = [...new Set([...变更.flatMap((c) => [c.byUserId, c.reviewedById]), ...件.map((a) => a.userId)].filter((x): x is string => !!x))];
  const 人 = new Map((await Promise.all(人号.map((id) => 读人员("财务").user.findUnique({ where: { id }, select: { name: true } })))).map((u, i) => [人号[i], u?.name ?? ""]));
  const 现 = 合计合同(合同们, p);
  const 财 = 能办("财务", me, org) || 是系统管理员(me, org);

  const 条: 变更条[] = [];
  for (const c of 变更) {
    const status = c.status as 变更状态;
    const 作废了 = status === "已同意" && !p.deletedAt && 订单取消了(p);
    const 停 = !在走(status) ? undefined : p.deletedAt ? "项目已删，先不处理" : 丢了(p) ? "项目已丢单，先不处理" : 作废了 ? "订单已取消，这份改合同不再生效" : 订单取消了(p) ? "订单已取消，先不处理" : undefined;
    const 合同 = 合同们.find((x) => x.id === c.contractId);
    const 能审 = 开了 && 财 && c.byUserId !== me.id && (status === "待审" || status === "待重审") && (!停 || (!p.deletedAt && (丢了(p) || 订单取消了(p))));
    条.push({
      id: c.id, kind: c.kind, status,
      // 丢单前就卡住的旧单：能审的人只给「不同意」（T-1395）
      停: 停 && 能审 ? (丢了(p) ? "项目已丢单，只能不同意" : "订单已取消，不能同意，点不同意结掉") : 停,
      合同名: 合同 ? `${合同.kind}${合同.contractNo ? ` ${合同.contractNo}` : ""}` : c.kind,
      旧: 钱(c.oldAmount, c.oldCurrency), 新: 钱(c.newAmount, c.newCurrency), 差: 差话(c), 原因: c.reason,
      发起人: 人.get(c.byUserId) ?? "", 发起时间: c.createdAt.getTime(),
      审人: c.reviewedById ? 人.get(c.reviewedById) : undefined, 审备注: c.reviewNote ?? undefined,
      签件们: 件.filter((a) => a.contractChangeId === c.id).map((a) => ({ id: a.id, name: a.name, 版: a.contractVersion, 谁: 人.get(a.userId ?? "") ?? "", 时间: a.createdAt.getTime() })),
      提示: 在走(status) && !停 ? await 连带提示(包库("财务"), p.id, 现, 合计合同(改后合同们(合同们, c), p)) : [],
      ...(作废了 ? { 作废了 } : {}),
      能审,
      能撤: 开了 && 在走(status) && !p.deletedAt && (me.id === c.byUserId || 是系统管理员(me, org) || (me.id === p.ownerId && (await 发起人不在了(包库("财务"), org, p, c.byUserId)))),
      能传: 开了 && status === "已同意" && !停 && p.settleStatus !== "已确认" && 能发起(me, p, org),
      新数: c.newAmount ?? undefined, 新币: c.newCurrency ?? undefined,
    });
  }
  // 生效以后还没办完的照旧写着（T-1569，生效通知点到这张卡）：拿最近生效的那份退回改前算，退了款、重开了票就自己没了；只改交期的 0 元补充协议不算，免得盖掉前一份
  const 末 = 条.some((c) => 在走(c.status)) ? undefined : 变更.filter((c) => c.status === "已生效" && !(c.kind === "补充协议" && c.newAmount === 0)).sort((a, b) => (b.effectiveAt?.getTime() ?? 0) - (a.effectiveAt?.getTime() ?? 0))[0];
  const 提示 = 末 ? await 生效后提示(包库("财务"), p.id, 合计合同(改前合同们(合同们, 末), p), 现, 末.effectiveAt) : [];
  const 价 = 能看建议价(me, p, org) && (await 能看改价全部(p.id, me, org))
    ? await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true, suggestedCurrency: true } }))
    : null;
  const 建议价 = 钱(价?.suggestedPrice ?? null, 价?.suggestedCurrency ?? null);
  return {
    ...(建议价 ? { 建议价 } : {}),
    ...(开了 ? {} : { 缺多合同: true as const }),
    可发起: 开了 && 有权发起 && !不能话, 不能发起话: 有权发起 ? 不能话 : undefined,
    币: p.contractCurrency || p.currency, 合同们: 可选, 变更们: 条, 提示,
  };
}
