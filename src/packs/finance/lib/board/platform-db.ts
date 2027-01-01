/**
 * 平台单和平台结算批次（T-1056，方案定稿「二之二」第 6 条）。负责人标平台单、填订单金额；财务建批次、记开票 / 优惠 / 到账 / 结清 / 作废。
 * 订单金额和退货按单记；开票、优惠、到账只记在批次上，不拆到单，不写项目的回款和发票。算钱全走 money.ts，币种分开列，不折人民币。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import { 包库, type 包库型 } from "@/lib/pack-db"; const prisma = 包库("财务");
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 是币种 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 字段权限of, 改不了的话 } from "@/lib/enterprise/field-perm";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 订单取消了, 平台取消对一下, 平台退货对一下 } from "@/packs/finance/lib/board/platform-todo";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按身份写, 接拒 } from "@/packs/finance/lib/board/write"; import { 办批次的单 } from "@/packs/finance/lib/board/platform-claim";
import { 平台到账待办, 平台批对一下, 取消对一下 } from "@/packs/finance/lib/board/todo-notice"; import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 批次作废不能确认话, 期初选项们 } from "@/lib/project/finance-board/states";
import { 分, 元, 批到账of, 期初分, 平台结转, 平台合计, type 平台批, type 平台单 } from "@/packs/finance/lib/board/money";
import { 取新老单时刻 } from "@/packs/finance/lib/board/order-age-db";
import { 是老单, 批次页列得出 } from "@/packs/finance/lib/board/order-age";
import { 算进了 } from "@/packs/finance/lib/board/cancel-revert";
import { beijingDay } from "@/lib/business-clock";
import { 写订单金额, 没确认, 已核取消话 } from "@/packs/finance/lib/board/order-write";
import { 过节点订单低价话, 订单金额带到预计 } from "@/packs/finance/lib/board/platform-amount";
import { 名字号打码 } from "@/lib/name-phone";
import { 有打码样子 } from "@/lib/enterprise/name-restore";
import { 只财务话, 作废批次话, 作废不能加单话, 进批锁话, 有到账不能作废话, 流水号重复话, 没开话, 批不在话, 到账不在话, 别人先点话, 到账多了话, 已结清话 } from "@/lib/project/finance-board/platform-words";

export { 只财务话, 作废批次话, 作废不能加单话, 进批锁话, 有到账不能作废话, 流水号重复话 };

type 操作人 = 谁 & { name: string };
type Tx = 包库型<"财务">;
export type 结果 = { ok: true } | { ok: false; error: string };
const 拒 = (error: string): { ok: false; error: string } => ({ ok: false, error });
const 好 = { ok: true as const };

/** 大于 0、到分；认不出 = null */
const 正数 = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && 分(v) > 0 ? 元(分(v)) : null);
/** 打开框时看到的数和库里还是不是一个；没带当空 */
const 还是那个数 = (看到: unknown, 库里: number | null) => (看到 == null ? 库里 == null : 库里 != null && typeof 看到 === "number" && 分(看到) === 分(库里));
const 字 = (v: unknown, 长 = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 长) : null);

const 记 = (tx: Pick<Tx, "auditLog">, me: 操作人, entity: "Project" | "PlatformSettle", entityId: string, action: string, summary: string) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action, entity, entityId, summary, detail: JSON.stringify({ 金额: "已隐藏" }) });

/* ───────── 订单：标平台单、订单金额 ───────── */

const 项目列 = { id: true, name: true, ownerId: true, pooledAt: true, result: true, exceptionCategoryId: true } as const;
export const 找项目 = (db: Pick<Tx, "project">, id: unknown) => 看全部(() => 事务里读("财务", "项目", db).project.findFirst({ where: { id: String(id ?? ""), deletedAt: null }, select: 项目列 }));
const 在批 = (db: Pick<Tx, "entPlatformSettleItem">, projectId: string) =>
  看全部(() => db.entPlatformSettleItem.findFirst({ where: { projectId, settle: { status: { not: "已作废" } } }, select: { id: true, settleId: true } }));

/** 标平台单、填订单金额、填退货只认这单负责人（和系统管理员），主管不能替下属动 */
export const 是本单负责人 = (me: 谁, p: { ownerId: string; pooledAt: Date | null }, org: 组织 | null) => (!p.pooledAt && p.ownerId === me.id) || (!!org && 是系统管理员(me, org));
/** 写之前在事务里重读：这中间转走了、进了公海就不写 */
const 还归他 = async (tx: Pick<Tx, "project">, me: 谁, id: string, org: 组织 | null) => { const p = await 找项目(tx, id); return !!p && 是本单负责人(me, p, org); };

/** 写这一单自己的格：能管项目的走平时的写权限；财务改别人的走 按身份写，批次页上也有的步骤走 办批次的单 */
async function 单开头(me: 操作人, projectId: unknown, 谁能: "负责人" | "财务" | "取消标记", 批次页 = false) {
  if (!财务板块开着()) return 拒(没开话);
  const org = await 读组织();
  const p = await 找项目(prisma, projectId);
  if (!p) return 拒("项目不在了，或者你看不到它");
  const 财 = 能办("财务", me, org);
  const 系管 = !!org && 是系统管理员(me, org);
  if (谁能 === "负责人" ? !是本单负责人(me, p, org) : !(财 || (谁能 === "取消标记" && 系管))) return 拒(谁能 === "负责人" ? "只有项目负责人能填" : 谁能 === "财务" ? 只财务话 : "只有财务能取消平台单标记");
  const 写 = <T,>(fn: () => Promise<T>) => (!财 ? fn() : (批次页 ? 办批次的单(me, org, [p.id], fn) : 按身份写("财务", me, org, fn, [p.id])).catch(接拒));
  return { ok: true as const, p, org, 写 };
}

/** 标 = 负责人；取消标记 = 财务。系统管理员两样都能 */
export async function 标平台单(me: 操作人, projectId: string, 是: boolean, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 单开头(me, projectId, 是 ? "负责人" : "取消标记");
  if (!头.ok) return 头;
  const { p, org } = 头;
  // 启用前的老单照旧归历史未核，不看回款
  const 新单 = !!是 && !是老单((await 取新老单时刻([p.id])).get(p.id)!);
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    if (是 && !(await 还归他(tx, me, p.id, org))) return 拒(别人先点话);
    if (!是 && (await 在批(tx, p.id))) return 拒(进批锁话);
    if (新单 && !(await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true } }))?.platformOrder) {
      const 款 = await 看全部(() => tx.entProjectPayment.findMany({ where: { projectId: p.id }, select: { confirmedAt: true } }));
      if (款.some((r) => r.confirmedAt)) return 拒("这单已有确认到账，先请系统管理员撤销确认再标");
      if (款.length) return 拒("这单还有没确认的回款，先处理掉再标");
    }
    // 标上、取消都清订单确认：平台单金额和订单确认是同一格
    const 值 = { platformOrder: !!是, platformById: me.id, platformAt: 现在, ...没确认 };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, ...值 }, update: 值 });
    await 记(tx, me, "Project", p.id, "platform-mark", `${是 ? "标为平台单" : "取消了平台单标记"}（${p.name}）`);
    return 好;
  }));
  if (果.ok && !是) await 平台取消对一下(p.id);
  return 果;
}

export async function 填订单金额(me: 操作人, projectId: string, x: { amount?: unknown; currency?: unknown; 看到金额?: unknown; 看到币种?: unknown }): Promise<结果> {
  const 头 = await 单开头(me, projectId, "负责人");
  if (!头.ok) return 头;
  const 挡 = 改不了的话(await 字段权限of(me.id), ["商机金额"]);
  if (挡) return 拒(挡);
  const amount = 正数(x?.amount);
  if (amount == null) return 拒("订单金额要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const currency = x.currency, { p, org } = 头;
  // 不套财务写那一段：能走到这里的是负责人或系统管理员，本来就写得动项目；套上反而写不了「预计成交金额」（兼财务名单的系统管理员会被拦）
  return 查完再写(async (tx) => {
    if (!(await 还归他(tx, me, p.id, org))) return 拒(别人先点话);
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true, cancelStatus: true, orderAmount: true, orderCurrency: true } });
    if (!f?.platformOrder) return 拒("先把这一单标成平台单");
    if (f.cancelStatus === "已核") return 拒(已核取消话);
    if (await 在批(tx, p.id)) return 拒(进批锁话);
    if (!还是那个数(x.看到金额, f.orderAmount) || (f.orderAmount != null && x.看到币种 !== f.orderCurrency)) return 拒(别人先点话);
    const 低 = await 过节点订单低价话(tx, p.id, amount, currency);
    if (低) return 拒(低);
    await 写订单金额(tx, p.id, { orderAmount: amount, orderCurrency: currency });
    await 订单金额带到预计(tx, me, p.id, amount, currency);
    await 记(tx, me, "Project", p.id, "platform-amount", `填了平台单订单金额（${p.name}）`);
    return 好;
  });
}

/** 留下的金额：空、0 = 没约定；认不出 = undefined */
const 留下 = (v: unknown): number | null | undefined => (v == null ? null : v === 0 ? 0 : (正数(v) ?? undefined));
const 留下不对话 = "留下的金额不能小于 0；没约定就空着";
const 零要确认话 = "留下 0 元等于这单一分不留，要清掉请再确认一次";
const 清掉要确认话 = "填一下留下多少；要清成没有点「清掉」";
const 留下超了话 = "留下的金额不能比订单金额大";
const 币种变了话 = "订单币种刚改过，刷新再看";
const 没填订单额话 = "平台单请先填平台订单金额";
/** 核过取消之后订单金额填不了，只能走回头路 */
const 取消时没填额话 = "这单取消时没填平台订单金额：先改回进行中，由负责人填上订单金额，再取消";

/** 整单退：负责人已把订单转成异常状态（纠纷取消 / 作废），财务确认留下多少（没约定 = 空）。确认后从批次里减 */
export async function 确认平台单取消(me: 操作人, projectId: string, x: { keep?: unknown; currency?: unknown; 清掉?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 单开头(me, projectId, "财务", true); // 打不开项目的财务从待办面板办
  if (!头.ok) return 头;
  const { p } = 头;
  const keep = 留下(x?.keep);
  if (keep === undefined) return 拒(留下不对话);
  if (x?.keep === 0 && x.清掉 !== true) return 拒(零要确认话);
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    // 在事务里读项目：负责人可能刚改回进行中
    const 现 = await 找项目(tx, p.id);
    if (!订单取消了(现)) return 拒("负责人先把订单转成「异常状态」里的纠纷取消或作废");
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true, orderAmount: true, orderCurrency: true, cancelStatus: true } });
    if (!f?.platformOrder) return 拒("这一单不是平台单");
    if (f.cancelStatus === "已核") return 拒(别人先点话);
    if (keep && f.orderAmount == null) return 拒(没填订单额话);
    if (keep && x.currency !== f.orderCurrency) return 拒(币种变了话);
    if (keep && 分(keep) > 分(f.orderAmount!)) return 拒(留下超了话);
    const n = (await tx.entProjectFinance.updateMany({ where: { projectId: p.id, cancelStatus: f.cancelStatus }, data: { cancelStatus: "已核", cancelKeepAmount: keep, cancelKeepCurrency: keep == null ? null : f.orderCurrency, cancelById: me.id, cancelAt: 现在 } })).count;
    if (n !== 1) return 拒(别人先点话);
    await 记(tx, me, "Project", p.id, "platform-cancel", `确认了平台单取消（${p.name}）`);
    return 好;
  }));
  if (果.ok) await 平台取消对一下(p.id).then(() => 取消对一下(p.id)).then(() => 取消后对一下(p.id, 现在));
  return 果;
}

/** 留下的金额填错了，财务改；已算进有确认到账的批次就不能改 */
export async function 改平台单留下金额(me: 操作人, projectId: string, x: { keep?: unknown; currency?: unknown; 清掉?: unknown; 看到留下?: unknown }): Promise<结果> {
  const 头 = await 单开头(me, projectId, "财务", true);
  if (!头.ok) return 头;
  const { p } = 头;
  const keep = 留下(x?.keep);
  if (keep === undefined) return 拒(留下不对话);
  // 清成没有、改成一分不留（0）都要明说
  if (!keep && x?.清掉 !== true) return 拒(清掉要确认话);
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { orderAmount: true, orderCurrency: true, cancelStatus: true, cancelKeepAmount: true } });
    if (f?.cancelStatus !== "已核") return 拒("这一单还没核过取消");
    if (await 看全部(() => 算进了(tx, p.id))) return 拒("这单已算进有确认到账的结算批次，要改请先撤到账");
    // 批次页（界面-07）的入参还没带币种：带了就核
    if (keep && f.orderAmount == null) return 拒(取消时没填额话);
    if (keep && x.currency !== undefined && x.currency !== f.orderCurrency) return 拒(币种变了话);
    if (keep && 分(keep) > 分(f.orderAmount!)) return 拒(留下超了话);
    if (!还是那个数(x.看到留下, f.cancelKeepAmount)) return 拒(别人先点话);
    const n = (await tx.entProjectFinance.updateMany({ where: { projectId: p.id, cancelStatus: "已核", cancelKeepAmount: f.cancelKeepAmount }, data: { cancelKeepAmount: keep, cancelKeepCurrency: keep == null ? null : f.orderCurrency, cancelById: me.id } })).count;
    if (n !== 1) return 拒(别人先点话);
    await 记(tx, me, "Project", p.id, "platform-cancel-keep", `改了平台单取消后留下的金额（${p.name}）`);
    return 好;
  }));
  if (果.ok) await 取消后对一下(p.id);
  return 果;
}

/* ───────── 批次（财务） ───────── */

async function 财务开头(me: 操作人) {
  if (!财务板块开着()) return 拒(没开话);
  const org = await 读组织();
  if (!能办("财务", me, org)) return 拒(只财务话);
  return { ok: true as const, org, 写: <T,>(fn: () => Promise<T>, 项目们: string[] = []) => 办批次的单(me, org, 项目们, fn).catch(接拒) };
}

const 读批 = (tx: Pick<Tx, "entPlatformSettle">, id: unknown) => tx.entPlatformSettle.findUnique({ where: { id: String(id ?? "") } });
type 批行 = NonNullable<Awaited<ReturnType<typeof 读批>>>;

/** 批次上的一步：批在、没作废（改批次表都带原状态，别人先作废了改到 0 行） */
async function 批上(me: 操作人, settleId: unknown, fn: (tx: Tx, b: 批行) => Promise<结果>): Promise<结果> {
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  return 头.写(() => 查完再写(async (tx) => {
    const b = await 读批(tx, settleId);
    if (!b) return 拒(批不在话);
    if (b.status === "已作废") return 拒(作废批次话);
    return fn(tx, b);
  }));
}
const 改批 = async (tx: Tx, b: 批行, data: Prisma.EntPlatformSettleUpdateManyMutationInput): Promise<boolean> =>
  (await tx.entPlatformSettle.updateMany({ where: { id: b.id, status: b.status }, data })).count === 1;

/** 挂单进批：平台单、填了订单金额、币种同批次、没在别的批里。返回要建的行，或拒绝话 */
async function 备单(tx: Tx, currency: string, projectIds: readonly string[]): Promise<{ 行: { projectId: string; orderAmount: number; name: string }[] } | { 话: string }> {
  const 行: { projectId: string; orderAmount: number; name: string }[] = [];
  for (const id of new Set(projectIds)) {
    const p = await 找项目(tx, id);
    const f = p && (await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true, orderAmount: true, orderCurrency: true, cancelStatus: true, cancelKeepAmount: true } }));
    if (!p) return { 话: "有订单不在了，刷新看看" };
    if (!f?.platformOrder) return { 话: `「${p.name}」不是平台单` };
    if (f.orderAmount == null) return { 话: `「${p.name}」还没填订单金额` };
    if (f.orderCurrency !== currency) return { 话: `「${p.name}」的币种和这一批不一样，一批只能一种币` };
    if (f.cancelStatus === "已核" && !f.cancelKeepAmount) return { 话: `「${p.name}」已经整单取消了` };
    if (await 在批(tx, p.id)) return { 话: `「${p.name}」已经在另一个批次里` };
    行.push({ projectId: p.id, orderAmount: f.orderAmount, name: p.name });
  }
  return { 行 };
}
const 挂 = async (tx: Tx, me: 操作人, settleId: string, 行: { projectId: string; orderAmount: number; name: string }[]) => {
  for (const r of 行) {
    await tx.entPlatformSettleItem.create({ data: { settleId, projectId: r.projectId, orderAmount: r.orderAmount } });
    await 记(tx, me, "Project", r.projectId, "platform-batch", `进了平台结算批次（${r.name}）`);
  }
};

export type 建批入参 = { platform?: unknown; batchNo?: unknown; currency?: unknown; projectIds?: unknown; note?: unknown; 期初?: { 选?: unknown; amount?: unknown } | null };
const 编号们 = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x) : []);

/** 开票或到账时建，哪个先来都行：建的时候只要平台、币种、订单。期初差额同平台同币种只记一次（第一批填错作废了，新建的批能补） */
export async function 建批次(me: 操作人, x: 建批入参): Promise<结果 & { id?: string }> {
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  let platform = 字(x?.platform, 50);
  if (!platform) return 拒("写一下是哪个平台");
  if (有打码样子(platform)) {
    // 下拉里选的是打过码的平台名（T-1200）：按已有批次换回原字，认不出或对上两个不写
    const 原 = (await prisma.entPlatformSettle.findMany({ distinct: ["platform"], select: { platform: true } })).map((r) => r.platform).filter((p) => 名字号打码(p) === platform);
    if (原.length !== 1) return 拒("平台名里的号码是打了码的（带 ****），认不出原号。请填完整名字");
    platform = 原[0];
  }
  if (!是币种(x.currency)) return 拒("币种不认得");
  const currency = x.currency, ids = 编号们(x.projectIds);
  if (!ids.length) return 拒("至少选一个订单");
  let openingBalance: number | null = null;
  if (x.期初 && (x.期初.选 != null || x.期初.amount != null)) {
    const 选 = 期初选项们.find((k) => k === x.期初!.选), 数 = 正数(x.期初.amount);
    if (!选 || 数 == null) return 拒("期初差额要选「少付了」或「多付了」，再填一个大于 0 的数");
    openingBalance = 元(期初分(选, 分(数)));
  }
  let id = "";
  const r = await 头.写(() => 查完再写(async (tx) => {
    if (openingBalance != null && (await tx.entPlatformSettle.count({ where: { platform, currency, status: { not: "已作废" }, openingBalance: { not: null } } }))) return 拒("这个平台这种币已经有批次填过期初差额（一般填在第一批），不能再填");
    const 备 = await 备单(tx, currency, ids);
    if ("话" in 备) return 拒(备.话);
    const b = await tx.entPlatformSettle.create({ data: { platform, currency, batchNo: 字(x.batchNo, 50), note: 字(x.note), openingBalance, createdById: me.id } });
    id = b.id;
    await 挂(tx, me, b.id, 备.行);
    await 记(tx, me, "PlatformSettle", b.id, "platform-batch-new", `建了平台结算批次（${platform}）`);
    return 好;
  }), ids);
  return r.ok ? { ok: true, id } : r;
}

export async function 加订单(me: 操作人, settleId: string, projectIds: string[]): Promise<结果> {
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  const ids = 编号们(projectIds);
  if (!ids.length) return 拒("至少选一个订单");
  return 头.写(() => 查完再写(async (tx) => {
    const b = await 读批(tx, settleId);
    if (!b) return 拒(批不在话);
    if (b.status === "已作废") return 拒(作废不能加单话);
    if (b.status === "已结清") return 拒("这一批已经结清，新订单请另建一批");
    const 备 = await 备单(tx, b.currency, ids);
    if ("话" in 备) return 拒(备.话);
    await 挂(tx, me, b.id, 备.行);
    return 好;
  }), ids);
}

/** null = 还没开。看到的 = 打开框时的开票数（还没开传 null），对不上不写 */
export async function 填开票(me: 操作人, settleId: string, amount: number | null, 看到的?: number | null): Promise<结果> {
  const 数 = amount == null ? null : 正数(amount);
  if (amount != null && 数 == null) return 拒("开票金额要大于 0");
  return 批上(me, settleId, async (tx, b) => {
    if (!还是那个数(看到的, b.invoicedAmount) || !(await 改批(tx, b, { invoicedAmount: 数 }))) return 拒(别人先点话);
    await 记(tx, me, "PlatformSettle", b.id, "platform-invoice", `记了批次开票额（${b.platform}）`);
    return 好;
  });
}

/**
 * 改优惠就要重新确认；0 = 没有优惠。只写传了的那格；带的旧值（页面打开框时看到的，缺省当 0 / 空）和库里不一样就整个不写，不盖掉别人刚改的
 */
export async function 填优惠(me: 操作人, settleId: string, x: { amount?: unknown; note?: unknown; 看到优惠?: unknown; 看到备注?: unknown }): Promise<结果> {
  const 有额 = x?.amount !== undefined, 有注 = x?.note !== undefined;
  const 数 = x?.amount === 0 ? 0 : 正数(x?.amount);
  if (有额 && 数 == null) return 拒("优惠金额要大于 0，没有就填 0");
  return 批上(me, settleId, async (tx, b) => {
    if (!有额 && !有注) return 好;
    if (有额 && 分(Number(x.看到优惠 ?? 0)) !== 分(b.discountAmount)) return 拒(别人先点话);
    if (有注 && 字(x.看到备注) !== (b.discountNote || null)) return 拒(别人先点话);
    if (!(await 改批(tx, b, { ...(有额 ? { discountAmount: 数! } : {}), ...(有注 ? { discountNote: 字(x.note) } : {}), discountConfirmedById: null, discountConfirmedAt: null }))) return 拒(别人先点话);
    await 记(tx, me, "PlatformSettle", b.id, "platform-discount", `填了批次优惠（${b.platform}）`);
    return 好;
  });
}
/** 看到的 = 财务页面上的数；和库里不一样就不确认 */
export async function 确认优惠(me: 操作人, settleId: string, 看到的: number, 现在: Date = new Date()): Promise<结果> {
  return 批上(me, settleId, async (tx, b) => {
    if (正数(看到的) !== b.discountAmount) return 拒(别人先点话);
    const n = (await tx.entPlatformSettle.updateMany({ where: { id: b.id, status: b.status, discountAmount: b.discountAmount, discountConfirmedAt: null }, data: { discountConfirmedById: me.id, discountConfirmedAt: 现在 } })).count;
    if (n !== 1 || !b.discountAmount) return 拒(别人先点话);
    await 记(tx, me, "PlatformSettle", b.id, "platform-discount-ok", `确认了批次优惠（${b.platform}）`);
    return 好;
  });
}

/* ───────── 退货：负责人或财务填，财务确认 ───────── */

/** amount 传 null = 撤掉退货。看到的 = 页面上的退货数（页面上没有传 null）：带了就比，和库里不一样不改；改财务确认过的必须带 */
export async function 填退货(me: 操作人, settleId: string, projectId: string, amount: number | null, 看到的?: number | null): Promise<结果> {
  if (!财务板块开着()) return 拒(没开话);
  const org = await 读组织();
  const p = await 找项目(prisma, projectId);
  const 财 = 能办("财务", me, org);
  if (!p || !(财 || 是本单负责人(me, p, org))) return 拒("只有项目负责人或财务能填退货");
  const 数 = amount == null ? null : 正数(amount);
  if (amount != null && 数 == null) return 拒("退货金额要大于 0");
  const 做 = () => 查完再写(async (tx) => {
    const it = await tx.entPlatformSettleItem.findUnique({ where: { settleId_projectId: { settleId: String(settleId ?? ""), projectId: p.id } }, include: { settle: { select: { status: true } } } });
    if (!it) return 拒("这一批里没有这个订单");
    if (!财 && !(await 还归他(tx, me, p.id, org))) return 拒(别人先点话);
    if (it.settle.status === "已作废") return 拒(作废批次话);
    if (it.returnConfirmedAt && !财) return 拒("退货财务已经确认过了，要改请找财务");
    if ((it.returnConfirmedAt || 看到的 !== undefined) && 正数(看到的) !== it.returnAmount) return 拒(别人先点话);
    if (数 != null && (it.orderAmount == null || 分(数) > 分(it.orderAmount))) return 拒("退货金额不能比订单金额大");
    const n = (await tx.entPlatformSettleItem.updateMany({ where: { id: it.id, returnConfirmedAt: it.returnConfirmedAt }, data: { returnAmount: 数, returnById: 数 == null ? null : me.id, returnConfirmedById: null, returnConfirmedAt: null } })).count;
    if (n !== 1) return 拒(别人先点话);
    await 记(tx, me, "Project", p.id, "platform-return", `填了平台单退货（${p.name}）`);
    return 好;
  });
  const 果 = await (财 ? 按身份写("财务", me, org, 做, [p.id]).catch(接拒) : 做());
  if (果.ok) await 平台退货对一下(String(settleId ?? ""), p.id, { byId: me.id, 现在: new Date() });
  return 果;
}

export async function 确认退货(me: 操作人, settleId: string, projectId: string, 看到的: number, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 单开头(me, projectId, "财务", true);
  if (!头.ok) return 头;
  const { p } = 头;
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    const it = await tx.entPlatformSettleItem.findUnique({ where: { settleId_projectId: { settleId: String(settleId ?? ""), projectId: p.id } }, include: { settle: { select: { status: true } } } });
    if (!it || it.returnAmount == null) return 拒("没有要确认的退货");
    if (it.settle.status === "已作废") return 拒(作废批次话);
    if (正数(看到的) !== it.returnAmount) return 拒(别人先点话);
    const n = (await tx.entPlatformSettleItem.updateMany({ where: { id: it.id, returnAmount: it.returnAmount, returnConfirmedAt: null }, data: { returnConfirmedById: me.id, returnConfirmedAt: 现在 } })).count;
    if (n !== 1) return 拒(别人先点话);
    await 记(tx, me, "Project", p.id, "platform-return-ok", `确认了平台单退货（${p.name}）`);
    return 好;
  }));
  if (果.ok) await 平台退货对一下(String(settleId ?? ""), p.id);
  return 果;
}

/* ───────── 到账：逐次登记、确认、作废 ───────── */

export async function 登记到账(me: 操作人, settleId: string, x: { amount?: unknown; currency?: unknown; paidAt?: unknown; receiptNo?: unknown; note?: unknown; 看到笔数?: unknown }, 现在: Date = new Date()): Promise<结果 & { id?: string }> {
  const amount = 正数(x?.amount);
  const 日 = typeof x?.paidAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.paidAt) ? new Date(x.paidAt) : null;
  if (amount == null) return 拒("到账金额要大于 0");
  // 2 月 31 日这类会被顺延成别的日子，对回原字串认出来
  if (!日 || Number.isNaN(日.getTime()) || 日.toISOString().slice(0, 10) !== x.paidAt) return 拒("到账那天没填对");
  if (x.paidAt > beijingDay(现在)) return 拒("到账那天不能是将来的日子");
  const receiptNo = 字(x.receiptNo, 80);
  let id = "";
  const r = await 批上(me, settleId, async (tx, b) => {
    if (b.status === "已结清") return 拒(已结清话);
    if (x.currency !== b.currency) return 拒("到账的币种要和这一批一样");
    if (receiptNo) {
      const 重 = (await tx.entPlatformReceipt.count({ where: { receiptNo, voidedAt: null } })) + (await 看全部(() => tx.entProjectPayment.count({ where: { receiptNo } })));
      if (重) return 拒(流水号重复话);
    }
    // 两个人各登一次、断网后再点一次，都靠这一比挡住
    if ((await tx.entPlatformReceipt.count({ where: { settleId: b.id } })) !== x.看到笔数) return 拒(到账多了话);
    id = (await tx.entPlatformReceipt.create({ data: { settleId: b.id, amount, currency: b.currency, paidAt: 日, receiptNo, note: 字(x.note), createdById: me.id } })).id;
    await 记(tx, me, "PlatformSettle", b.id, "platform-receipt", `登记了批次到账（${b.platform}）`);
    return 好;
  });
  if (r.ok) await 平台到账待办(me.id, id);
  return r.ok ? { ok: true, id } : r;
}

export async function 确认到账(me: 操作人, receiptId: string, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    const r = await tx.entPlatformReceipt.findUnique({ where: { id: String(receiptId ?? "") }, include: { settle: { select: { status: true, platform: true } } } });
    if (!r) return 拒(到账不在话);
    if (r.settle.status === "已作废") return 拒(批次作废不能确认话);
    if (r.voidedAt) return 拒("这笔到账已经作废了");
    if (r.settle.status === "已结清") return 拒(已结清话);
    const n = (await tx.entPlatformReceipt.updateMany({ where: { id: r.id, confirmedAt: null, voidedAt: null }, data: { confirmedById: me.id, confirmedAt: 现在 } })).count;
    if (n !== 1) return 拒(别人先点话);
    await 记(tx, me, "PlatformSettle", r.settleId, "platform-receipt-ok", `确认了批次到账（${r.settle.platform}）`);
    return 好;
  }));
  if (果.ok) await 平台到账待办(me.id, String(receiptId ?? ""));
  return 果;
}

export async function 作废到账(me: 操作人, receiptId: string, reason: string, 现在: Date = new Date()): Promise<结果> {
  const 因 = 字(reason);
  if (!因) return 拒("写一下为什么作废");
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  const 前 = await prisma.entPlatformReceipt.findUnique({ where: { id: String(receiptId ?? "") }, select: { settleId: true, settle: { select: { status: true } } } });
  if (!前) return 拒(到账不在话);
  const 单 = 前.settle.status === "已结清" ? await 批里活单(prisma, 前.settleId) : []; // 只有撤已结清批次的到账才写各单
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    const r = await tx.entPlatformReceipt.findUnique({ where: { id: String(receiptId ?? "") }, include: { settle: { select: { platform: true, status: true } } } });
    if (!r) return 拒(到账不在话);
    const 结过 = r.settle.status === "已结清";
    // 这三处拒都要在第一笔写之前：返回不回滚
    if (结过 && !同一批(await 批里活单(tx, r.settleId), 单)) return 拒(别人先点话);
    const n = (await tx.entPlatformReceipt.updateMany({ where: { id: r.id, voidedAt: null }, data: { voidedById: me.id, voidedAt: 现在, voidReason: 因 } })).count;
    if (n !== 1) return 拒(别人先点话);
    // 结清是按到账算的：撤了到账就退回待核，各单的结清标记一起撤
    if (结过) {
      await tx.entPlatformSettle.updateMany({ where: { id: r.settleId, status: "已结清" }, data: { status: "待核", settledById: null, settledAt: null } });
      for (const projectId of 单) await tx.entProjectFinance.updateMany({ where: { projectId }, data: { actualSettledById: null, actualSettledAt: null } });
    }
    await 记(tx, me, "PlatformSettle", r.settleId, "platform-receipt-void", `作废了批次到账（${r.settle.platform}）`);
    return 好;
  }), 单);
  if (果.ok) await 平台到账待办(me.id, String(receiptId ?? ""));
  return 果;
}

/* ───────── 结清、作废批次 ───────── */

const 批里活单 = async (tx: Tx, settleId: string): Promise<string[]> =>
  (await 看全部(() => tx.entPlatformSettleItem.findMany({ where: { settleId, project: { deletedAt: null } }, select: { projectId: true } }))).map((x) => x.projectId);

/** 事务外读的名单（按身份写要先报）和事务里重读的是不是同一批单 */
const 同一批 = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** 按实际到账结清：差额转到同平台下一批（现算，不存）。批里各单同时记上，结清那道拦认的是单上这一格 */
export type 结清看到 = { 单数?: unknown; 应收?: unknown; 已收?: unknown };
/** 事务里照批次页同一套算法重算这一批，和结清框里摆着的数比 */
async function 还是那几个数(tx: Tx, settleId: string, 看到: 结清看到 | undefined): Promise<boolean> {
  const b = await 看全部(() => 看已删(() => tx.entPlatformSettle.findUniqueOrThrow({ where: { id: settleId }, include: { items: true, receipts: true } })));
  const 钱 = await 读单钱(tx, b.items.map((i) => i.projectId));
  const 到 = 到账of(b);
  const [x] = 平台结转([批入(b, 钱, 到)]);
  return 看到?.单数 === b.items.length && 看到.应收 === 元(x.应收) && 看到.已收 === (到.到账分 == null ? null : 元(到.到账分));
}

export async function 结清批次(me: 操作人, settleId: string, 看到: 结清看到, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  const 单 = await 批里活单(prisma, String(settleId ?? ""));
  return 头.写(() => 查完再写(async (tx) => {
    const b = await 读批(tx, settleId);
    if (!b) return 拒(批不在话);
    if (b.status !== "待核") return 拒(b.status === "已作废" ? 作废批次话 : 别人先点话);
    if (!同一批(await 批里活单(tx, b.id), 单)) return 拒(别人先点话);
    const 款 = await tx.entPlatformReceipt.findMany({ where: { settleId: b.id, voidedAt: null }, select: { confirmedAt: true } });
    if (!款.some((r) => r.confirmedAt)) return 拒("还没有确认过的到账，不能结清");
    if (款.some((r) => !r.confirmedAt)) return 拒("还有没确认的到账，先确认或作废");
    if (!(await 还是那几个数(tx, b.id, 看到))) return 拒(别人先点话);
    if (!(await 改批(tx, b, { status: "已结清", settledById: me.id, settledAt: 现在 }))) return 拒(别人先点话);
    for (const projectId of 单) {
      await tx.entProjectFinance.updateMany({ where: { projectId }, data: { actualSettledById: me.id, actualSettledAt: 现在, actualSettledNote: null } });
    }
    await 记(tx, me, "PlatformSettle", b.id, "platform-settle", `按实际到账结清了批次（${b.platform}）`);
    return 好;
  }), 单);
}

export async function 作废批次(me: 操作人, settleId: string, reason: string, 现在: Date = new Date()): Promise<结果> {
  const 因 = 字(reason);
  if (!因) return 拒("写一下为什么作废");
  const 头 = await 财务开头(me);
  if (!头.ok) return 头;
  const 单 = await 批里活单(prisma, String(settleId ?? ""));
  const 果 = await 头.写(() => 查完再写(async (tx) => {
    const b = await 读批(tx, settleId);
    if (!b) return 拒(批不在话);
    if (b.status === "已作废") return 拒(作废批次话);
    if (!同一批(await 批里活单(tx, b.id), 单)) return 拒(别人先点话);
    if (await tx.entPlatformReceipt.count({ where: { settleId: b.id, confirmedAt: { not: null }, voidedAt: null } })) return 拒(有到账不能作废话);
    if (!(await 改批(tx, b, { status: "已作废", voidedById: me.id, voidedAt: 现在, voidReason: 因 }))) return 拒(别人先点话);
    if (b.status === "已结清") for (const projectId of 单) await tx.entProjectFinance.updateMany({ where: { projectId }, data: { actualSettledById: null, actualSettledAt: null } });
    await 记(tx, me, "PlatformSettle", b.id, "platform-batch-void", `作废了平台结算批次（${b.platform}）`);
    return 好;
  }), 单);
  if (果.ok) await 平台批对一下(String(settleId ?? ""));
  return 果;
}

/* ───────── 读 ───────── */

const 批全 = () => 看全部(() => 看已删(() => prisma.entPlatformSettle.findMany({
  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  include: {
    items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { project: { select: { id: true, name: true, deletedAt: true } } } },
    receipts: { orderBy: [{ paidAt: "asc" }, { id: "asc" }] },
  },
})));

const 单钱列 = { projectId: true, platformOrder: true, orderAmount: true, orderCurrency: true, cancelStatus: true, cancelKeepAmount: true } as const;
type 单钱 = { cancelStatus: string | null; cancelKeepAmount: number | null } | undefined;
const 取消的 = (f: 单钱) => (f?.cancelStatus === "已核" ? { 已取消: true, 留下分: f.cancelKeepAmount == null ? null : 分(f.cancelKeepAmount) } : {});

const 读单钱 = async (db: Pick<Tx, "entProjectFinance">, ids: readonly string[]) =>
  new Map((await 分段查([...new Set(ids)], (s) => 看全部(() => 看已删(() => db.entProjectFinance.findMany({ where: { projectId: { in: s } }, select: 单钱列 }))))).map((f) => [f.projectId, f]));

type 批连 = Awaited<ReturnType<typeof 批全>>[number];
type 算用批 = Omit<批连, "items"> & { items: Omit<批连["items"][number], "project">[] };
const 到账of = (b: Pick<算用批, "currency" | "receipts">) =>
  批到账of(b.currency, b.receipts.map((r) => ({ 金额分: 分(r.amount), 币种: r.currency, 时刻: r.paidAt.getTime(), 已确认: !!r.confirmedAt, 作废: !!r.voidedAt })));
/** 库里一批 → money.ts 的入参 */
const 批入 = (b: 算用批, 钱: Awaited<ReturnType<typeof 读单钱>>, 到: ReturnType<typeof 到账of>): 平台批 => ({
  id: b.id, 平台: b.platform, 币种: b.currency, 时刻: 到.时刻, 到账分: 到.到账分, 到账已确认: 到.到账已确认, 已结清: b.status === "已结清", 作废: b.status === "已作废",
  开票分: b.invoicedAmount == null ? null : 分(b.invoicedAmount), 优惠分: 分(b.discountAmount), 优惠已确认: !!b.discountConfirmedAt,
  期初差额分: b.openingBalance == null ? null : 分(b.openingBalance),
  单们: b.items.map((i): 平台单 => ({ 订单分: 分(i.orderAmount ?? 0), 退货分: 分(i.returnAmount ?? 0), 退货已确认: !!i.returnConfirmedAt, ...取消的(钱.get(i.projectId)) })),
});

/** 库里的批次 → money.ts 的入参和算出来的数。系统算账用（批次页、对账导出分表），谁能看由调用方判 */
export async function 算批次() {
  const 批们 = await 批全();
  const 钱 = await 读单钱(prisma, 批们.flatMap((b) => b.items.map((i) => i.projectId)));
  const 到 = new Map(批们.map((b) => [b.id, 到账of(b)]));
  const 入 = 批们.map((b) => 批入(b, 钱, 到.get(b.id)!));
  return { 批们, 入, 到, 钱, 算: new Map(平台结转(入).map((x) => [x.id, x])) };
}

/** 还没进批次的平台单：新单，加打开板块后才标的老单（带 老 标记，只列不算钱；打开前就标好的不列） */
async function 没进批的单(进了: ReadonlySet<string>) {
  const 全部 = await 看全部(() => prisma.entProjectFinance.findMany({ where: { platformOrder: true, project: { deletedAt: null } }, select: { ...单钱列, platformAt: true, project: { select: { name: true } } } }));
  const 剩 = 全部.filter((f) => !进了.has(f.projectId));
  const 时刻 = await 取新老单时刻(剩.map((f) => f.projectId));
  return 剩.filter((f) => 批次页列得出(时刻.get(f.projectId)!, f.platformAt)).map((f) => ({ ...f, 老: 是老单(时刻.get(f.projectId)!) }));
}

/** 批次页：只给财务、系统管理员。金额都是元，币种分开，不折人民币 */
export async function 读平台总账(me: 谁) {
  if (!财务板块开着()) return null;
  const org: 组织 | null = await 读组织();
  if (!org || !(能办("财务", me, org) || 是系统管理员(me, org))) return null;
  const { 批们, 入, 到, 钱, 算 } = await 算批次();
  // 和三个动作的判法一致：改留下、作废批次只认财务；单子算进了有确认到账的批次就不能改
  const 财 = 能办("财务", me, org);
  const 有到账 = new Set(批们.filter((b) => b.receipts.some((r) => r.confirmedAt && !r.voidedAt)).map((b) => b.id));
  const 锁 = new Set(批们.filter((b) => b.status !== "已作废" && 有到账.has(b.id)).flatMap((b) => b.items.map((i) => i.projectId)));
  const 两格 = (f: 单钱) => ({ 已取消: f?.cancelStatus === "已核", 留下: f?.cancelStatus === "已核" ? f.cancelKeepAmount : null });
  const 进了 = new Set(批们.filter((b) => b.status !== "已作废").flatMap((b) => b.items.map((i) => i.projectId)));
  const 没进 = await 没进批的单(进了);
  // 老单进批次前仍算在总览「历史未核」，这里只列出来能选、不加进合计，免得同一单算两遍
  const 有额 = 没进.filter((f) => !f.老 && f.orderAmount != null && f.orderCurrency);
  const 可元 = (n: number | null) => (n == null ? null : 元(n));
  return {
    批次: 批们.map((b) => {
      const x = 算.get(b.id);
      const 应收分 = x?.应收 ?? null, { 到账分, 待确认分 } = 到.get(b.id)!;
      return {
        id: b.id, platform: b.platform, batchNo: b.batchNo, currency: b.currency, status: b.status, note: b.note, voidReason: b.voidReason,
        期初: b.openingBalance, 开票: b.invoicedAmount, 优惠: b.discountAmount, 优惠备注: b.discountNote, 优惠已确认: !!b.discountConfirmedAt,
        已收: 可元(到账分), 待确认: 元(待确认分),
        // 登记到账框的默认数：应收减已收、再减已登记没确认的
        还没登记的: 元(Math.max(0, (应收分 ?? 0) - (到账分 ?? 0) - 待确认分)),
        能作废: 财 && b.status !== "已作废" && !有到账.has(b.id),
        应收: 可元(x?.应收 ?? null), 待结算: 可元(x?.待结算 ?? null), 多到待结转: 可元(x?.多到待结转 ?? null), 差额: 可元(x?.差额 ?? null), 累计: 可元(x?.累计 ?? null), 开票差: 可元(x?.开票差 ?? null),
        订单: b.items.map((i) => ({ projectId: i.projectId, name: i.project.name, 已删: !!i.project.deletedAt, 订单金额: i.orderAmount, 退货: i.returnAmount, 退货已确认: !!i.returnConfirmedAt, ...两格(钱.get(i.projectId)), 能改留下: 财 && !i.project.deletedAt && i.orderAmount != null && 钱.get(i.projectId)?.cancelStatus === "已核" && !锁.has(i.projectId) })),
        到账: b.receipts.map((r) => ({ id: r.id, amount: r.amount, currency: r.currency, paidAt: r.paidAt.toISOString().slice(0, 10), receiptNo: r.receiptNo, note: r.note, 已确认: !!r.confirmedAt, 已作废: !!r.voidedAt, voidReason: r.voidReason, 能删凭证: b.status !== "已作废" && (!r.confirmedAt || !!r.voidedAt) })),
      };
    }),
    合计: 平台合计(入, 有额.map((f) => ({ 平台: null, 币种: f.orderCurrency!, 订单分: 分(f.orderAmount!), 退货分: 0, 退货已确认: false, ...取消的(f) })))
      .map((v) => ({ 平台: v.平台, 币种: v.币种, 应收: 元(v.应收), 已收: 元(v.已收), 待结算: 元(v.待结算), 待结转: 元(v.待结转), 多到待结转: 元(v.多到待结转) })),
    // 整单取消又没留下的进不了批次，不列
    没进批次: 没进.filter((f) => !(f.cancelStatus === "已核" && !f.cancelKeepAmount)).map((f) => ({ projectId: f.projectId, name: f.project.name, 订单金额: f.orderAmount, currency: f.orderCurrency, ...两格(f) })),
  };
}
