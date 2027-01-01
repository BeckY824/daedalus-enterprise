/**
 * 项目详情「发票」卡 + 回款每笔「凭证 / 财务确认」的取数（金额第二刀 B2 单，服务端）：只在 凭证开着() 时由 load.ts 调，关着不调、不多查一句。
 * 看不到金额的人（遮角色 / 金额遮 / 创建人只读视图 / 市场管理 / 渠道运营）= null，整块不给。
 * 「能写 / 能传 / 能确认」全部在这里按三处口径算好再给界面，界面只认旗。
 */
import { 读附件, 读人员 } from "@/lib/pack-read";
import { 发票补充们, 重号话们 } from "@/packs/finance/lib/board/proof-extra";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 原件拿得到 } from "@/packs/finance/lib/board/invoice-file";
import { 原因填写开着, 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { businessDayjs } from "@/lib/business-clock";
import type { 组织 } from "@/lib/project-core/org-core";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 能看凭证, 能写发票, 能传回款凭证, 能确认回款, 能撤销回款确认, 口径 } from "@/packs/finance/lib/proof-db";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 已开票合计of, 回款已确认, 还欠凭证, 确认后能改发票, 结算确认后不能改发票话 } from "@/lib/project-core/proof-rules";
import { 核对话of, type 凭证卡数据, type 发票卡条, type 回款凭证项 } from "@/lib/project/proof-card";
import type { 合同项目 } from "@/lib/project/contracts-db";
import { 发票识别开着 } from "@/lib/project-core/invoice-ocr-switch";
import { 外贸项目 } from "@/lib/project/foreign-line";
import { 到账截图开着 } from "@/lib/project/receipt-ocr-switch";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 最近改金额们 } from "@/packs/finance/lib/invoice-change";

const prisma = 包库("财务");

type 项目 = 合同项目 & { id: string; currency: string; contractCurrency: string | null; invoicedAmount: number | null; settleStatus?: string | null };

const 日 = (d: Date | null): string | null => (d ? businessDayjs(d).format("YYYY-MM-DD") : null);

export async function 凭证卡数据of(me: 谁 & { id: string }, org: 组织 | null, p: 项目, 能改项目 = false): Promise<凭证卡数据 | null> {
  if (!凭证开着() || !org || !能看凭证(me, org, p) || p.deletedAt) return null;
  const [发票行们, 回款行们, 个数们, 退回们] = await Promise.all([
    prisma.entProjectInvoice.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    prisma.entProjectPayment.findMany({ where: { projectId: p.id }, select: { id: true, confirmedById: true, confirmedAt: true, noProofKind: true } }),
    // 凭证附件写的时候带 projectId：一句按项目分组，不逐笔查
    读附件("财务").attachment.groupBy({ by: ["paymentId", "invoiceId"], where: { projectId: p.id, OR: [{ paymentId: { not: null } }, { invoiceId: { not: null } }] }, _count: { _all: true } }),
    // 被退回的回款凭证个数（不算有效凭证）
    读附件("财务").attachment.groupBy({ by: ["paymentId"], where: { projectId: p.id, paymentId: { not: null }, returnedAt: { not: null } }, _count: { _all: true } }),
  ]);
  const 个数 = new Map<string, number>();
  for (const g of 个数们) { const k = g.paymentId ?? g.invoiceId; if (k) 个数.set(k, (个数.get(k) ?? 0) + g._count._all); }
  const 退回数 = new Map<string, number>();
  for (const g of 退回们) if (g.paymentId) 退回数.set(g.paymentId, g._count._all);
  const 人ids = [...new Set([...发票行们.flatMap((i) => [i.createdById, i.voidedById]), ...回款行们.map((r) => r.confirmedById)].filter((x): x is string => !!x))];
  const 人名 = new Map<string, string>();
  if (人ids.length) for (const u of await 分段查(人ids, (s) => 读人员("财务").user.findMany({ where: { id: { in: s } }, select: { id: true, name: true } }))) 人名.set(u.id, u.name);
  const 名 = (id: string | null) => (id ? 人名.get(id) ?? "已不在的成员" : null);

  const 系管 = 是系统管理员(me, org);
  const 能写权 = 能写发票(me, org, p);
  const 改过 = 口径.发票录金额 && 发票行们.some((i) => !i.voidedAt) ? await 最近改金额们(prisma, p.id, 能写权) : null;
  const 补 = await 发票补充们(发票行们, 能写权);
  const 重号 = await 重号话们(回款行们.map((r) => r.id));
  const 发票们: 发票卡条[] = 发票行们.map((i) => ({
    ...补.get(i.id),
    id: i.id, amount: i.amount, currency: i.currency, invoiceDate: 日(i.invoiceDate), 登记人: 名(i.createdById), 附件数: 个数.get(i.id) ?? 0,
    已作废: i.voidedAt != null, 作废人: 名(i.voidedById), 作废原因: i.voidReason, 作废时刻: i.voidedAt?.toISOString() ?? null, 发票号码: i.invoiceNo, 含订单数: i.orderCount,
    // 整张票金额减去自己这一行 = 别的订单的金额：只给能写的人，其余 null（含几单可以留）
    整张票金额: 能写权 ? i.invoiceTotal : null,
    ...(改过?.has(i.id) ? { 改金额: 改过.get(i.id) } : {}),
  }));
  // 拿不到原件的人不给「看附件」
  for (const i of 发票们) if (i.附件数 && !(await 原件拿得到(me, org, i.id))) { i.附件数 = 0; i.原件找财务 = true; }
  const 有效 = 发票行们.filter((i) => !i.voidedAt);
  const 默认币 = p.contractCurrency || p.currency;
  const 合 = 已开票合计of(p.invoicedAmount, 有效, 默认币, 口径.发票录金额, 发票行们.length - 有效.length);
  const 确认后放 = 确认后能改发票({ 结算已确认: p.settleStatus === "已确认", 系统管理员: 系管 }, 口径.确认后财务能改已开票);
  const 项: Record<string, 回款凭证项> = {};
  for (const r of 回款行们) {
    const 数 = 个数.get(r.id) ?? 0;
    const 有效数 = 数 - (退回数.get(r.id) ?? 0);
    项[r.id] = { 已确认: 回款已确认(r), 确认人: 名(r.confirmedById), 确认时刻: r.confirmedAt?.toISOString() ?? null, 凭证数: 数, 有效凭证数: 有效数, 没凭证: r.noProofKind, 欠凭证: 还欠凭证(r, 有效数), ...(重号.has(r.id) ? { 重号话: 重号.get(r.id) } : {}) };
  }
  const 平台单 = 财务板块开着() && !!(await prisma.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true } }))?.platformOrder;
  const 截图开 = 到账截图开着() && !(await 正在切换视图());
  return {
    发票卡: {
      ...(原因填写开着() ? { 原因门槛: await 读原因门槛() } : {}),
      projectId: p.id, 发票们, 合计: 合.分币种, 核对话: 核对话of(合.手填, 合.需核对), 录金额: 口径.发票录金额, ...(财务板块开着() ? { 红字: true } : {}),
      能写: 能写权 && 确认后放, 锁话: 能写权 && !确认后放 ? 结算确认后不能改发票话 : null,
      默认币, 识别开: 发票识别开着() && !(await 外贸项目(prisma, p.id)), 有有效发票: 口径.发票录金额 && 合.来源 === "发票", 结算已确认: p.settleStatus === "已确认", 我: { id: me.id, 系统管理员: 系管 },
    },
    回款: { ...(原因填写开着() ? { 原因门槛: await 读原因门槛() } : {}), 各笔: 项, 能确认: 能确认回款(me, org, p), 能撤销: 能撤销回款确认(me, org, p), 能传: 能传回款凭证(me, org, p), 能管回款: 能改项目 || 能确认回款(me, org, p), 我: { id: me.id, 系统管理员: 系管 }, ...(平台单 ? { 平台单: true as const } : {}), ...(财务板块开着() ? { 板块: true as const } : {}), ...(截图开 ? { 到账截图: true as const } : {}) },
  };
}

/**
 * 凭证开关关着时，系统管理员在回款行上的「撤销确认」最小入口（12-14 补验证二）：服务端早就允许（撤销头），界面原先没入口。
 * 只在三个条件都满足时给：凭证开关关着、财务管理开着、我是系统管理员、项目没删没进公海、能看合同金额；给的是「已确认的回款 id」。
 * 凭证开着时走回款卡自带的撤销（凭证卡数据of），这里一律不给、不多查一句；条件不满足也不查库。
 */
export async function 撤销确认入口of(me: 谁 & { id: string }, org: 组织 | null, p: 项目): Promise<string[] | null> {
  if (凭证开着() || !结算开着() || !org || !是系统管理员(me, org) || p.deletedAt || p.pooledAt || !能看凭证(me, org, p)) return null;
  const 行们 = await prisma.entProjectPayment.findMany({ where: { projectId: p.id, confirmedAt: { not: null } }, select: { id: true } });
  return 行们.length ? 行们.map((r) => r.id) : null;
}
