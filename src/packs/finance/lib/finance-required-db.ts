/**
 * 推进必填里的财务项（T-0573）：读数据、拦、提醒财务。规则在 finance-required.ts。
 * 关着（凭证开着 = false）时第一行就返回，不查库、不提醒。
 */
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 能进开票名单, 可标已开票的人 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org";
import { 凭证开着, 口径 } from "@/lib/project/proof-switch";
import { 已开票合计of } from "@/lib/project/proof-rules";
import { 回款分母of } from "@/packs/finance/lib/payment-pct";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 默认币种 } from "@/lib/currency";
import { 节点推进管 } from "@/lib/project/required";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 没发出去话 } from "@/lib/project/finance-board/price-words";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 同名们 } from "@/lib/project/stage-dict";
import { 读财务必填, type 免查读库 } from "@/packs/finance/lib/board/gate-db";
import { 外贸项目 } from "@/lib/project/foreign-line";
import { 两道拦怎么拦 } from "@/packs/finance/lib/board/settings";
import { 两道拦老单 } from "@/packs/finance/lib/board/order-age-db";
import { 告管理员没财务, 发到了, 能看的财务 } from "@/packs/finance/lib/board/finance-send";
import { 到卡, 回款落点, 金额总览落点 } from "@/lib/project/proof-card";
import { 建议价落点 } from "@/lib/project/finance-board/price-words";
import { 底价情况, 结清要底价 } from "@/packs/finance/lib/board/price-relief";
import { 缺项叫法, 财务还差, 财务拦话, 财务提醒话, 是首款节点, type 财务步, type 财务数据 } from "@/packs/finance/lib/finance-required";

const prisma = 包库("财务");

type 项目行 = { id: string; name: string; createdAt: Date | string; ownerId?: string | null; node: string; settleStatus: string | null; settleAmount: number | null; settleCurrency: string | null; contractAmount: number | null; contractCurrency: string | null; invoicedAmount: number | null };

/** 这次离开 / 点结局算哪一步：往前离开首款到账 = 首款到账；点交付结清（结局还没有）= 交付结清；其它 = 不是财务步 */
export function 哪一步(规则: 组织规则, p: { createdAt: Date | string; node: string }, 去向: { 往前: boolean; 点交付结清: boolean }): 财务步 | null {
  // 凭证开着 已含企业版（新功能开着：企业版 + 授权 + 显式开）
  if (!凭证开着() || !节点推进管(规则, p)) return null;
  if (去向.点交付结清) return "交付结清";
  if (去向.往前 && 是首款节点(p.node)) return "首款到账";
  return null;
}

type 读库 = Pick<包库型<"财务">, "entProjectPayment" | "entProjectInvoice" | "entProjectFx" | "entProjectContract" | "entRefund" | "projectNodeLog" | "project" | "auditLog" | "entLegacyTransfer" | "entCommission"> & 免查读库;

export async function 读财务数据(tx: 读库, p: 项目行): Promise<财务数据> {
  // 合同金额：多合同开着时和总览卡同一份（改写合同列）；关着原样
  const [行] = await 换合同合计([p], tx);
  const 汇率开 = 回款汇率开着(); // 关着：已存的汇率一律忽略（回款 fxRate 当没有、分母率不查）
  const 合同币种数 = 行.别币?.length ? 行.别币.length + 1 : undefined;
  const 回款们 = (await tx.entProjectPayment.findMany({ where: { projectId: p.id }, select: { id: true, amount: true, currency: true, confirmedAt: true, fxRate: true, bankFee: true } })).map((r) => ({ id: r.id, amount: r.amount, currency: r.currency, confirmed: r.confirmedAt != null, fxRate: 汇率开 ? r.fxRate : null, ...(r.bankFee ? { fee: r.bankFee } : {}) }));
  // 已开票：和全站同一把尺（已开票合计of）：录过发票又全作废 = 未开，从没录过发票才看手填数
  const 发票们 = await tx.entProjectInvoice.findMany({ where: { projectId: p.id }, select: { amount: true, currency: true, voidedAt: true } });
  const 有效 = 发票们.filter((i) => !i.voidedAt);
  const 合 = 已开票合计of(p.invoicedAmount, 有效, 行.contractCurrency || null, 口径.发票录金额, 发票们.length - 有效.length);
  const 已开票 = 合.来源 === "发票" ? 合.有效发票数 > 0 : (合.数 ?? 0) > 0;
  const 结算 = { 状态: p.settleStatus, 金额: p.settleAmount, 币种: p.settleCurrency };
  const 合同 = { 数: 行.contractAmount, 币: 行.contractCurrency };
  // 分母币种和某笔已确认回款币种不同才需要分母的汇率（赢单日那套）
  let 分母率: number | null = null;
  const 母 = 回款分母of({ 结算: { 订单: true, ...结算 }, 合同 });
  if (汇率开 && 母.币 && 母.币 !== 默认币种 && 回款们.some((x) => x.confirmed && x.currency !== 母.币)) {
    分母率 = (await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: 母.币 } }, select: { rate: true } }))?.rate ?? null;
  }
  return { 回款们, 结算, 合同, 已开票, 分母率, 汇率开着: 汇率开, 合同币种数, ...(await 读退款(tx, p)) };
}

/** 已确认的退款。财务板块关着一行不查。取消单不例外：取消退过钱再点交付结清，也按净收到的判 */
async function 读退款(tx: 读库, p: 项目行): Promise<Pick<财务数据, "已退">> {
  if (!财务板块开着()) return {};
  const 已退 = await tx.entRefund.findMany({ where: { projectId: p.id, status: "已确认" }, select: { paymentId: true, currency: true, amount: true } });
  return 已退.length ? { 已退 } : {};
}

/** 这一步还差哪几项（空 = 齐了 / 这次不是财务步）。只读，自动推也用它。只提醒（设置，或老单，T-1056）= 还差也放行，调用方要自己看这一格；总开关关着恒 false */
export async function 财务步还差(tx: 读库, 规则: 组织规则, p: 项目行, 去向: { 往前: boolean; 点交付结清: boolean }): Promise<{ 步: 财务步; 缺: string[]; 只提醒: boolean; 老单?: true } | null> {
  const 步 = 哪一步(规则, p, 去向);
  if (!步) return null;
  const 数 = await 读财务数据(tx, p), 免 = (await 读财务必填(tx, p.id)).财务;
  // 财务板块关着没有开票意向可选：外贸单结清直接不查已开票（T-1239）；开着的由 gate-rules 的 不查开票 认
  if (步 === "交付结清" && !免 && await 外贸项目(tx, p.id)) 数.已开票 = true;
  const 缺 = 财务还差(步, 数, 免);
  // 历史项目：首款只提醒；交付结清缺哪样都硬拦，不看「两道拦」设置（E-1718「必须要财务把该填的填、该审的审好」，T-1683）
  const 情 = 财务板块开着() && (缺.length || 步 === "交付结清") ? await 底价情况(p.id, tx) : null;
  // 填了结算底价就等于有参考底价，不用写两遍（E-1718「参考底价就等于结算底价」）
  const 缺价 = 步 === "交付结清" && !!情 && 结清要底价(情) && !免?.有建议价 && (await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { basePrice: true } }))?.basePrice == null;
  if (缺价) 缺.push(情?.类 === "没选" ? 缺项叫法.参考底价没选 : 缺项叫法.参考底价);
  if (!缺.length) return null;
  if (情?.历史) return 步 === "首款到账" ? { 步, 缺, 只提醒: true, 老单: true } : { 步, 缺, 只提醒: false };
  // 老单（打开前就到了这一步的）设置选哪个都不拦
  if (await 两道拦老单(p.id, tx)) return { 步, 缺, 只提醒: true, 老单: true };
  return { 步, 缺, 只提醒: (await 两道拦怎么拦(步)) === "提醒" };
}

/** 财务名单里的人（设置「可标已开票」名单里当下还能进开票名单的），带名字（名字从账号表取；名字为空的只在显示时滤，收件人照发） */
export async function 财务名单们(db: { user: Pick<Prisma.TransactionClient["user"], "findMany"> }, org: 组织 | null): Promise<{ id: string; name: string }[]> {
  const ids = 可标已开票的人(org).filter((id) => 能进开票名单(id, org));
  if (!ids.length) return [];
  const 们 = await 分段查(ids, (段) => 事务里读("财务", "人员", db).user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  return ids.map((id) => ({ id, name: 们.find((u) => u.id === id)?.name ?? "" }));
}

/**
 * 被拦下：提醒财务名单里的人（同一项目、同一步、同样的缺项只提醒一次，key 里不放时间），回给销售的那句话带上「在等谁」。
 * 提醒出错不影响拦；通知在事务外发（调用方先收好，事务回滚后再调 发提醒）
 */
export async function 拦的话与提醒(db: Pick<包库型<"财务">, "user" | "project" | "projectNodeLog">, org: 组织 | null, p: { id: string; name: string }, 步: 财务步, 缺: readonly string[], 只提醒 = false, 老单 = false): Promise<{ 话: string; 发提醒: () => Promise<string | null> }> {
  // 只提醒、点名打得开这个项目的财务（通知里带项目名；板块关着不筛）
  const 全 = await 财务名单们(db, org);
  const 能收 = new Set(await 能看的财务(org, 全.map((x) => x.id), p.id, db));
  const 名单 = 全.filter((x) => 能收.has(x.id));
  const 说 = (没发成?: string) => 财务拦话(步, 缺, 名单.map((x) => x.name).filter(Boolean), 全.length > 0 && !名单.length, 没发成);
  return {
    话: 说(),
    // 回 null = 上面那句话照说；回字 = 没提醒到（看别人时拒写、没记上），改用这句
    发提醒: async () => {
      if (老单) return null; // 打开前的旧单不催财务补（告诉过 Even：打开前登记的不进待办也不催）；待确认结算照旧另发
      if (!名单.length) return await 告管理员没财务(org, p.id, undefined, !全.length), null;
      const 拒 = await 视图外部拒();
      if (拒) return 说(拒.error);
      return await 发到了(名单.map((x) => x.id), {
      kind: "财务待办",
      title: 只提醒 ? `项目「${p.name}」已过${步}，财务还差：${缺.join("、")}` : `项目「${p.name}」${步 === "首款到账" ? "首款到账" : "交付结清"}在等财务：${缺.join("、")}`,
      body: 只提醒 ? "没有拦，项目已经往下走了，请到项目页补上。" : "这一步要财务处理完才能往下走，请到项目页处理。",
      link: 到卡(p.id, 缺.some((x) => x.includes("回款")) ? 回款落点 : 缺.length === 1 && 缺[0].startsWith(缺项叫法.参考底价) ? 建议价落点 : 金额总览落点),
      key: `${只提醒 ? "fin-remind" : "fin-req"}:${p.id}:${步}:${缺.join("|")}`,
      }) ? null : 说(`通知${没发出去话}`);
    },
  };
}

/** 页面用：现在这个项目等不等财务、等谁（不发提醒） */
export async function 页面财务等待(规则: 组织规则, org: 组织 | null, p: 项目行 & { result?: string | null }): Promise<{ 步: 财务步; 缺: string[]; 只提醒: boolean; 老单?: true; 等谁: string[]; 没人能打开?: true } | null> {
  if (p.result) return null;
  const 去向 = 是首款节点(p.node) ? { 往前: true, 点交付结清: false } : 同名们("尾款结算").includes(p.node) ? { 往前: false, 点交付结清: true } : null;
  if (!去向) return null;
  const r = await 财务步还差(包库("财务"), 规则, p, 去向);
  return r ? { ...r, ...(await 在等谁(org, p.id)) } : null;
}

async function 在等谁(org: 组织 | null, projectId: string): Promise<{ 等谁: string[]; 没人能打开?: true }> {
  const 全 = await 财务名单们(prisma, org);
  const 能收 = new Set(await 能看的财务(org, 全.map((x) => x.id), projectId));
  const 能 = 全.filter((x) => 能收.has(x.id));
  return { 等谁: 能.map((x) => x.name).filter(Boolean), ...(全.length && !能.length ? { 没人能打开: true as const } : {}) };
}

/** 只提醒放行时确认框里那句：和项目页同一句（项目有结局时页面不算，从「改回进程」直接点交付结清靠它） */
export async function 只提醒话(org: 组织 | null, projectId: string, r: { 步: 财务步; 缺: string[]; 老单?: true }): Promise<string> {
  return 财务提醒话({ ...r, ...(await 在等谁(org, projectId)) });
}

/**
 * 返回 只提醒 = true 时调用方放行，推成了再调 发提醒。
 * 各入口共用的一个判断（改节点、看板拖动预检）：这次要走的一步财务项没齐 → 回话和「发提醒」（事务外调），齐了 / 不是财务步 / 开关关着 → null。
 * 关着时 哪一步 第一行返回，不读库。
 */
export async function 财务拦下(tx: 读库 & Pick<包库型<"财务">, "user">, 规则: 组织规则, org: 组织 | null, p: 项目行, 去向: { 往前: boolean; 点交付结清: boolean }): Promise<{ 步: 财务步; 缺: string[]; 只提醒: boolean; 老单?: true; 话: string; 发提醒: () => Promise<string | null> } | null> {
  const 财 = await 财务步还差(tx, 规则, p, 去向);
  if (!财) return null;
  return { ...财, ...(await 拦的话与提醒(tx, org, p, 财.步, 财.缺, 财.只提醒, 财.老单)) };
}
