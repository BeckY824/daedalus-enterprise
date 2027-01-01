/**
 * 发票、回款凭证、财务确认回款的读写（金额第二刀 B1 单，只做后端；界面归后面的单）。服务端专用，纯规则在 proof-rules.ts。
 *
 * 通用规矩（每个入口都先过）：
 *   1. 凭证开着()（财务管理 + 新开关 finance-proof，默认关）；关着一律拒、不查库，已有数据留着不动；
 *   2. 视图写拦（切换视图只读预览不许写）；
 *   3. 身份在事务里判，不靠界面：能看 = 能看合同（不是金额遮、不是市场管理 / 渠道运营、不是创建人只读视图；看不到的人不返回任何金额和附件）；
 *      公海里的项目谁都不能写（系统管理员也要先领取）；回收站里的项目不能写、也读不到；
 *   4. 写库包在 凭证写（team-scope.ts）里，财务（业务角色是只读管理员）只放 发票 / 回款（确认列）/ 附件 三张表；留痕同一个事务，没写上整笔回滚。
 *
 * 谁能做什么：
 *   发票录 / 改 / 作废 = 财务名单 + 系统管理员（能填结算）；结算已确认之后按 确认后能改发票（③，默认财务能改）
 *   回款凭证上传 / 删 = 按 能传凭证口径（②，默认 项目负责人 + 财务；系统管理员兜底）；回款一旦确认，凭证不能再加删
 *   确认回款 = 财务名单 + 系统管理员；撤销确认 = 只有系统管理员，原因必填；确认后回款不能删、凭证不能动（金额 / 日期 / 汇率锁住）
 *
 * 作废发票 = 软作废（voidedAt / voidedById / voidReason 三列，行和附件都留着，不计入已开票合计，列表里灰显）；不做恢复。
 * 回款没有软删列：删回款 = 删行，凭证行留着、跟着藏；项目进回收站时发票、回款、凭证都原地留着、读不到，恢复项目就都回来。
 */
import { 金额改过话, type 看到的钱 } from "@/lib/project/finance-board/states";
import { 恢复未读 } from "@/lib/enterprise/notice-settle";
import { 附件名公海码, 附件客户在公海 } from "@/lib/enterprise/pool-attach-name";
import type { Prisma } from "@/generated/prisma";
import { 包库, type 包库型 } from "@/lib/pack-db"; const prisma = 包库("财务");
import { getCurrentUser } from "@/lib/auth";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 凭证写, 看全部 } from "@/lib/team-scope";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 给界面, 存附件, 删附件 } from "@/lib/attachments";
import { 不收说明, 每条最多, 规整文件名 } from "@/lib/attachment-rules";
import { 改写合同列, type 合同项目 } from "@/lib/project/contracts-db";
import { 能看凭证, 能写发票, 能传回款凭证, 能确认回款, 能撤销回款确认 } from "@/packs/finance/lib/proof-perm";
import { 凭证开着, 口径, 发票合计生效, 财务板块开着 } from "@/lib/project/proof-switch";
import { 重冲付款阶段, 记阶段事件, 重算开票事件, 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 原件拿得到 } from "@/packs/finance/lib/board/invoice-file";
import { 提醒撤了到账 } from "@/packs/finance/lib/board/shipment-unpaid";
import { 提醒结算后撤了回款 } from "@/packs/finance/lib/board/settle-unpaid";
import { 撤销后理退款, 有已确认退款, 退款话, 通知作废 } from "@/packs/finance/lib/board/refund-db";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 汇率待补 } from "@/packs/finance/lib/payment-fx";
import { 原因填写开着, 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 核手填原因, type 原因门槛 } from "@/lib/enterprise/reason-text";
import { 记原因待归, 请归原因 } from "@/lib/enterprise/reason-class-run";
import { 凭证不收说明, 发票作废原因选项, 退回原因选项, 到卡, 回款落点 } from "@/lib/project/proof-card";
import { 发票合计们, 超开提醒 } from "@/packs/finance/lib/proof-invoice-sum";
import { 旧金额过期, 判改金额 } from "@/packs/finance/lib/invoice-change";
import { 按身份写 } from "@/packs/finance/lib/board/write";
import { 对申请话, 对上申请, 退回待开, 通知开好了, 通知票作废了 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 读附言 } from "@/lib/enterprise/reject-reason";
import { 开票恢复 } from "@/packs/finance/lib/board/notice-settle-finance";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 通知到账, 发票附加, 同号别行们, 整张动不了话, 作废要报的项目 } from "@/packs/finance/lib/board/proof-extra"; import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 红字要问, 红字问话, 作废要问, 红冲过还作废话,
  规整发票, 已开票合计of, 回款已确认, 确认后能改发票, 撤销原因上限,
  规整原因, 其他原因前缀, 外币没汇率不能确认话, 凭证关着话, 不能看凭证话, 不能传凭证话, 只有财务传凭证话, 不能写发票话, 不能确认回款话, 不能撤销回款确认话, 撤销要原因话, 原因太长话, 作废要原因话, 发票已作废话,
  发票号码要填话, 同号声明不能改话, 已录说明, 同号币种不同话, 同号超整张话, 同号被引用话, 同号先到话, 确认后不能改话, 确认后发票附件不能删话,
  已确认锁住话, 没确认不能撤销话, 确认后还能补凭证, 还欠凭证, 是无凭证原因, 没凭证要选话, 退回要原因话, 凭证已退回话, 已确认不能退回话, 不能退回凭证话, 退回的不能删话, 结算确认后不能改发票话, 回款不在话, 发票不在话, 项目不在话, 公海里不能写话, 附件不在话,
  type 已开票合计结果, type 无凭证原因, type 已录项,
} from "@/lib/project/proof-rules";
import { 查号, 组首, 金额和, type 号三列, 判号, 撞同号, 声明不一致, 按订单清单, 是红字, 红字同号话 } from "@/packs/finance/lib/proof-number";
export { 同号指纹 } from "@/packs/finance/lib/proof-number";

export type 凭证操作人 = 谁 & { name: string };
type 错 = { ok: false; error: string; /** 问一句，带 照记 再交就存（T-1396） */ 要问?: true; /** 跨订单没超总额、要财务核对：已经录过这个号码的订单清单（带标记再提交才存） */ 需核对?: 已录项[]; /** 随清单下发的指纹（号码 + 已录发票 id 排序）：界面核对后原样带回，服务端保存时按现在的已录发票重算比对 */ 核对指纹?: string };
const 拒 = (error: string, 需核对?: 已录项[], 核对指纹?: string): 错 => ({ ok: false, error, ...(需核对 ? { 需核对, ...(核对指纹 ? { 核对指纹 } : {}) } : {}) });
const 核对标记of = (x: unknown): unknown => (x as { crossChecked?: unknown } | null | undefined)?.crossChecked;

export { 口径 };

export const 项目选 = { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, currency: true, contractCurrency: true, settleStatus: true, invoicedAmount: true, contractAmount: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } satisfies Prisma.ProjectSelect;
type 项目行 = Prisma.ProjectGetPayload<{ select: typeof 项目选 }>;
export const 项目权限 = (p: 项目行): 合同项目 => ({ ...p, 已加入: p.members.map((m) => m.userId) });

export async function 头(model: string): Promise<错 | { org: 组织 | null }> {
  if (!凭证开着()) return 拒(凭证关着话);
  await 视图写拦(model);
  return { org: await 权限组织() };
}

/**
 * 撤销确认的头：凭证开关关着时，系统管理员仍能撤销已确认的回款（关开关前已确认的回款会被锁住：删不了、改不了汇率，只有撤销能解锁）。
 * 条件：财务管理开着（关着连回款确认列都不给）+ 调用人是系统管理员；其他人仍是「凭证和确认还没打开」。开着时和别的动作同一个头。
 */
async function 撤销头(model: string, me: 谁): Promise<错 | { org: 组织 | null }> {
  if (凭证开着()) return 头(model);
  if (!结算开着()) return 拒(凭证关着话);
  const org = await 权限组织();
  if (!是系统管理员(me, org)) return 拒(凭证关着话);
  await 视图写拦(model);
  return { org };
}

export async function 记日志(tx: { auditLog: typeof prisma.auditLog }, me: 凭证操作人, action: string, p: { id: string; name: string }, 摘要: string, detail: unknown, at?: Date) {
  return tx.auditLog.create({ data: { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${摘要}（${p.name}）`, detail: JSON.stringify(detail), ...(at ? { at } : {}) } }).then((行) => 行.id);
}

export { 能看凭证, 能写发票, 能传回款凭证, 能确认回款, 能撤销回款确认 };

// ---------------------------------------------------------------- 发票

/**
 * 财务名单里的人（和系统管理员）能不能给这个项目记回款、删未确认的回款（E-1300③）：凭证开关开着 + 能确认回款（能看合同金额、项目不在公海 / 回收站、能填结算）。
 * 开关关着一律 false = 和以前一样只有负责人、老板、主管能记。负责人本来就能管的不走这条
 */
export async function 财务能管回款(db: { project: typeof prisma.project }, me: 谁, org: 组织 | null, projectId: string): Promise<boolean> {
  if (!凭证开着()) return false;
  const p = await db.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
  return !!p && 能确认回款(me, org, 项目权限(p));
}

export type 发票项 = { id: string; amount: number | null; currency: string; invoiceDate: string | null; confirmedById: string | null; confirmedAt: string | null; createdById: string | null; createdAt: string; 附件数: number; 已作废: boolean; voidedAt: string | null; voidedById: string | null; voidReason: string | null; invoiceNo: string | null; orderCount: number | null; invoiceTotal: number | null };
export type 发票列表结果 = { ok: true; 发票们: 发票项[]; 合计: 已开票合计结果; 能写: boolean } | 错;

const 发票转 = (i: { id: string; amount: number | null; currency: string; invoiceDate: Date | null; confirmedById: string | null; confirmedAt: Date | null; createdById: string | null; createdAt: Date; voidedAt: Date | null; voidedById: string | null; voidReason: string | null; invoiceNo: string | null; orderCount: number | null; invoiceTotal: number | null }, 附件数: number): 发票项 => ({
  id: i.id, amount: i.amount, currency: i.currency, invoiceDate: i.invoiceDate?.toISOString() ?? null, confirmedById: i.confirmedById, confirmedAt: i.confirmedAt?.toISOString() ?? null, createdById: i.createdById, createdAt: i.createdAt.toISOString(), 附件数,
  已作废: i.voidedAt != null, voidedAt: i.voidedAt?.toISOString() ?? null, voidedById: i.voidedById, voidReason: i.voidReason, invoiceNo: i.invoiceNo, orderCount: i.orderCount, invoiceTotal: i.invoiceTotal,
});

/** 列一个项目的发票 + 已开票合计。接口签名：(me, projectId) => { ok, 发票们, 合计, 能写 } | { ok: false, error }。看不到金额的人拿到 error，不带任何数 */
export async function 列发票(me: 谁, projectId: string): Promise<发票列表结果> {
  if (!凭证开着()) return 拒(凭证关着话);
  const org = await 权限组织();
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
  if (!p || p.deletedAt) return 拒(项目不在话);
  if (!能看凭证(me, org, 项目权限(p))) return 拒(不能看凭证话);
  const 们 = await prisma.entProjectInvoice.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 个数 = new Map<string, number>();
  if (们.length) for (const g of await 分段查(们.map((i) => i.id), (s) => prisma.attachment.groupBy({ by: ["invoiceId"], where: { invoiceId: { in: s } }, _count: { _all: true } }))) if (g.invoiceId) 个数.set(g.invoiceId, g._count._all);
  const 能写 = 能写发票(me, org, 项目权限(p));
  // 整张票金额减去自己这一行 = 别的订单的金额：只给能写的人，其余给 null（含几单可以留）
  const [项] = await 改写合同列([p]);
  return { ok: true, 发票们: 们.map((i) => 发票转(能写 ? i : { ...i, invoiceTotal: null }, 个数.get(i.id) ?? 0)), 合计: 已开票合计of(p.invoicedAmount, 们.filter((i) => !i.voidedAt), 项.contractCurrency || 项.currency, 口径.发票录金额, 们.filter((i) => i.voidedAt).length), 能写 };
}

type 发票写结果 = { ok: true; id: string; projectId: string; 合计: 已开票合计结果; /** 已开票合计超过可开票金额时的一句提醒（只提醒不拦） */ 提醒?: string } | 错;


function 发票权限(me: 谁, org: 组织 | null, p: 项目行): string | null {
  if (p.deletedAt) return 项目不在话;
  if (p.pooledAt) return 公海里不能写话;
  if (!能写发票(me, org, 项目权限(p))) return 不能写发票话;
  if (!确认后能改发票({ 结算已确认: p.settleStatus === "已确认", 系统管理员: 是系统管理员(me, org) }, 口径.确认后财务能改已开票)) return 结算确认后不能改发票话;
  return null;
}

const 只财务对话 = "对开票申请要财务来录";

/** 带 要问 的拒绝：界面问一次，带上照记再交一次就存（T-1396） */
const 问 = (话: string) => ({ ...拒(话), 要问: true as const });
const 照记过 = (x: unknown) => (x as { redChecked?: unknown } | null)?.redChecked === true;
const 本单票 = (tx: { entProjectInvoice: typeof prisma.entProjectInvoice }, projectId: string) => tx.entProjectInvoice.findMany({ where: { projectId }, select: { id: true, amount: true, currency: true, voidedAt: true } });

/** 建一张发票。接口签名：(me, projectId, { amount, currency, invoiceDate, invoiceNo, orderCount?, invoiceTotal? }) => { ok, id, projectId, 合计 } | { ok: false, error } */
export async function 建发票(me: 凭证操作人, projectId: string, x: unknown): Promise<发票写结果> {
  const h = await 头("EntProjectInvoice");
  if ("ok" in h) return h;
  // 对开票申请（T-1056）：总开关关着不认
  const 申请号 = 财务板块开着() ? String((x as { askId?: unknown } | null)?.askId ?? "") : "";
  let 说 = "";
  const 写 = () => 凭证写(() => 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
    if (!p) return 拒(项目不在话);
    const 挡 = 发票权限(me, h.org, p);
    if (挡) return 拒(挡);
    const 好 = 规整发票(x, p.contractCurrency || p.currency, 口径.发票录金额, 财务板块开着());
    const 附 = 发票附加(x);
    if ("error" in 好 || "error" in 附) return 拒("error" in 好 ? 好.error : (附 as { error: string }).error);
    const 号 = 判号(await 查号(tx, 好.invoiceNo, null), p.id, 好, 核对标记of(x));
    if ("error" in 号) return 拒(号.error, 号.需核对, 号.核对指纹);
    const 票们 = await 本单票(tx, p.id), 要问 = 红字要问(票们, null, 好.amount, 好.currency);
    if (要问 && !照记过(x)) return 问(红字问话(票们, null, 好.amount!, 好.currency));
    if (申请号) {
      if (是红字(好)) return 拒("红字发票不对开票申请");
      const 话 = await 对申请话(tx, 申请号, p.id);
      if (话) return 拒(话);
      // 处理开票申请时附的一句（T-1853）：权限判过才看它
      const 附 = 读附言((x as { 附言?: unknown }).附言);
      if (!附.ok) return 拒(附.error);
      说 = 附.附言;
    }
    const i = await tx.entProjectInvoice.create({ data: { projectId: p.id, amount: 好.amount, currency: 好.currency, invoiceDate: 好.invoiceDate, invoiceNo: 好.invoiceNo, ...号, createdById: me.id } });
    if (申请号) await 对上申请(tx, 申请号, p.id, i.id, me.id, new Date());
    // 对上申请先抄一份票种税点，表单里改过的以表单为准
    if (Object.keys(附.列).length) await tx.entProjectInvoice.update({ where: { id: i.id }, data: 附.列 });
    // 第一张发票：手填数不动（已开票合计里带着原值，标「手填 X，请财务核对」），留痕里记一笔手填原值
    await 记日志(tx, me, "invoice-create", p, 要问 ? "录了一张发票（提示过原票已作废，照记红字）" : "录了一张发票", { 发票: i.id, 号码: 好.invoiceNo, amount: 好.amount, currency: 好.currency, invoiceDate: 好.invoiceDate?.toISOString() ?? null, 含订单数: 号.orderCount, 整张票金额: 号.invoiceTotal, 手填: p.invoicedAmount, ...附.列, ...(说 ? { 附言: 说 } : {}) });
    // 合同金额 / 币种按合同合计算（多合同开着；关着原样），和开票页、结算卡同一把尺
    const 项 = (await 改写合同列([p], tx))[0];
    const 合 = await 发票合计们(tx, 项);
    return { ok: true as const, id: i.id, projectId: p.id, 合计: 合, ...(await 超开提醒(tx, 项, 合)) };
  })).catch((e) => { if (撞同号(e)) return 拒(同号先到话); throw e; });
  // 记开票事件：两条写路成了都记
  const 记事件 = async (r: 发票写结果) => { if (r.ok) await 取消后对一下(r.projectId); if (r.ok && !是红字({ amount: Number((x as { amount?: unknown } | null)?.amount) })) await 记阶段事件(me, r.projectId, "开票", 规整开票日(x) ?? new Date()); return r; };
  if (!申请号) return 记事件(await 写());
  if (!能办("财务", me, h.org)) return 拒(只财务对话);
  const r = await 按身份写("财务", me, h.org, 写, [String(projectId ?? "")]);
  if (r.ok) await 通知开好了(申请号, 说);
  return 记事件(r);
}

/** 记开票事件用的那一天：表单填的开票日，没填或不成日期就用当下 */
const 规整开票日 = (x: unknown): Date | null => { const d = (x as { invoiceDate?: unknown } | null)?.invoiceDate; const t = typeof d === "string" && d ? new Date(d) : null; return t && !Number.isNaN(t.getTime()) ? t : null; };

/** 改一张发票（金额 / 币种 / 开票日）。签名同 建发票，第二个参数换成 invoiceId；金额、币种或整张票金额变了要带 amountReason（T-0751），prevAmount / prevCurrency / prevInvoiceTotal = 打开表单时看到的旧金额 */
export async function 改发票(me: 凭证操作人, invoiceId: string, x: unknown, 界面 = false): Promise<发票写结果> {
  const h = await 头("EntProjectInvoice");
  if ("ok" in h) return h;
  // 原因填写开着时界面交来的是整句（T-1041）；对账那条路是固定写法，照旧
  const 手填 = 界面 && 原因填写开着() ? await 读原因门槛() : null;
  const 待归: string[] = [];
  let 改了开票日 = false;
  let 红蓝变了: "转红" | "转蓝" | null = null;
  let 蓝票日: Date | null = null;
  const r = await 凭证写(() => 查完再写(async (tx) => {
    const i = await tx.entProjectInvoice.findUnique({ where: { id: String(invoiceId ?? "") }, include: { project: { select: 项目选 } } });
    if (!i) return 拒(发票不在话);
    const p = i.project;
    const 挡 = 发票权限(me, h.org, p);
    if (挡) return 拒(挡);
    if (i.voidedAt) return 拒(发票已作废话);
    // 结算确认之后发票只能「作废 + 新增」，不能直接改；系统管理员也一样（E-1296 / E-1297）
    if (p.settleStatus === "已确认") return 拒(确认后不能改话);
    const 过期 = 旧金额过期(i, x);
    if (过期) return 拒(过期);
    const 好 = 规整发票(x, p.contractCurrency || p.currency, 口径.发票录金额, 财务板块开着());
    const 附 = 发票附加(x);
    if ("error" in 好 || "error" in 附) return 拒("error" in 好 ? 好.error : (附 as { error: string }).error);
    const 他们 = await 查号(tx, 好.invoiceNo, i.id);
    let 号列: Partial<号三列> = {};
    if (好.invoiceNo === i.invoiceNo) {
      // 号码没变：同号的别的订单行存在时，声明不能在这里改；只验币种和金额合计
      if (他们.length) {
        if (是红字(好)) return 拒(红字同号话);
        const 我是首 = i.noHead === 1;
        // 声明（含几单 / 整张金额）归首张管、各订单共用：这里提交的和首张不一样就拒，不假装成功
        if (声明不一致(好, 我是首 ? i : 组首(他们))) return 拒(同号声明不能改话 + 已录说明(按订单清单(他们)));
        if (!(我是首 ? 他们.every((o) => o.currency === 好.currency) : 组首(他们).currency === 好.currency)) return 拒(同号币种不同话);
        const 总 = 我是首 ? i.invoiceTotal : 组首(他们).invoiceTotal;
        if (好.amount != null && 总 != null && 金额和(他们) + 好.amount > 总 + 0.005) return 拒(同号超整张话);
      } else {
        // 这个号码现在只有它自己：可以重新声明
        号列 = { noHead: 1, orderCount: 好.orderCount, invoiceTotal: 好.invoiceTotal };
      }
    } else {
      // 换号码：这张票若是首张且别的订单正在引用，不让换（先作废再新增）；否则按「新录一个号码」重新判
      if (i.invoiceNo && i.noHead === 1 && (await 查号(tx, i.invoiceNo, i.id)).length) return 拒(同号被引用话);
      const 号 = 判号(他们, p.id, 好, 核对标记of(x));
      if ("error" in 号) return 拒(号.error, 号.需核对, 号.核对指纹);
      号列 = 号;
    }
    const 改额 = 判改金额(i, 好, 号列, x, 口径.发票录金额, 手填);
    if (改额.error !== undefined) return 拒(改额.error);
    // 改成红字、改红字金额或币种才问；只改日期、号码不问
    const 票们 = await 本单票(tx, p.id), 要问 = (好.amount !== i.amount || 好.currency !== i.currency) && 红字要问(票们, i.id, 好.amount, 好.currency);
    if (要问 && !照记过(x)) return 问(红字问话(票们, i.id, 好.amount!, 好.currency));
    await tx.entProjectInvoice.update({ where: { id: i.id }, data: { amount: 好.amount, currency: 好.currency, invoiceDate: 好.invoiceDate, invoiceNo: 好.invoiceNo, ...号列, ...附.列 } });
    改了开票日 = i.invoiceDate?.getTime() !== 好.invoiceDate?.getTime();
    红蓝变了 = 是红字(i) === 是红字(好) ? null : 是红字(好) ? "转红" : "转蓝";
    蓝票日 = 好.invoiceDate;
    const 志 = await 记日志(tx, me, "invoice-update", p, `${改额.摘要 ?? "改了一张发票"}${要问 ? "（提示过原票已作废，照记红字）" : ""}`, { 发票: i.id, 改前: { 号码: i.invoiceNo, amount: i.amount, currency: i.currency, invoiceDate: i.invoiceDate?.toISOString() ?? null }, 改后: { 号码: 好.invoiceNo, amount: 好.amount, currency: 好.currency, invoiceDate: 好.invoiceDate?.toISOString() ?? null, ...附.列 }, ...改额.留痕 });
    if (手填 && 改额.留痕) 待归.push(await 记原因待归(tx, { 来源: "改发票金额", sourceId: `${i.id}:${志}`, 原文: 改额.留痕.原因, authorId: me.id }));
    const 项 = (await 改写合同列([p], tx))[0];
    const 合 = await 发票合计们(tx, 项);
    return { ok: true as const, id: i.id, projectId: p.id, 合计: 合, ...(await 超开提醒(tx, 项, 合)) };
  })).catch((e) => { if (撞同号(e)) return 拒(同号先到话); throw e; });
  请归原因(待归);
  // 开票日变了、红蓝互改了，由开票起算的应收日跟着重算（和作废后同一个函数，手填的不动）；红改蓝等于这时才开了票
  if (r.ok && 红蓝变了 === "转蓝") await 记阶段事件(me, r.projectId, "开票", 蓝票日 ?? new Date());
  if (r.ok && (改了开票日 || 红蓝变了)) await 重算开票事件(me, r.projectId); if (r.ok) await 取消后对一下(r.projectId);
  return r;
}

/**
 * 作废一张发票（软作废，金额第二刀 M）：行和附件都留着，打上 voidedAt / voidedById / voidReason；作废原因必填（≤ 200 字）；不计入已开票合计，列表里仍能看到「已作废」。
 * 已经作废 = 当作成功、不重复留痕（两人同时点只算一次）；不做「恢复」。签名：(me, invoiceId, 原因) => { ok, id, projectId, 合计 } | { ok: false, error }
 */
export async function 作废发票(me: 凭证操作人, invoiceId: string, 原因: string, 现在: Date = new Date(), 界面 = false, 照记 = false): Promise<发票写结果> {
  const h = await 头("EntProjectInvoice");
  if ("ok" in h) return h;
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return 拒(作废要原因话);
  // 原因填写开着时界面交来的是整句（T-1041）；对账导入那条路是固定写法，照旧按名单认
  const 手填 = 界面 && 原因填写开着() ? await 读原因门槛() : null;
  const 判 = 手填 ? 核手填原因(说, 手填, "发票作废") : 规整原因(说, 发票作废原因选项); if (!判.ok) return 拒(判.error);
  const 待开回来了: string[] = [];
  const 待归: string[] = [];
  const 废了: { id: string; projectId: string; 名: string; 原因: string }[] = [];
  const 写 = () => 凭证写(() => 查完再写(async (tx) => {
    const i = await tx.entProjectInvoice.findUnique({ where: { id: String(invoiceId ?? "") }, include: { project: { select: 项目选 } } });
    if (!i) return 拒(发票不在话);
    const p = i.project;
    const 挡 = 发票权限(me, h.org, p);
    if (挡) return 拒(挡);
    // 财务板块：一张发票分给几单的整张一起作废，有一行动不了就整张不动
    const 别行 = 财务板块开着() && !i.voidedAt ? await 同号别行们(tx, i) : [];
    for (const o of 别行) {
      const 单 = (await 看已删(() => 看全部(() => tx.project.findUnique({ where: { id: o.projectId }, select: { ...项目选, customer: { select: { pool: { select: { customerId: true } } } } } }))))!;
      const 话 = 发票权限(me, h.org, 单);
      if (话) return 拒(整张动不了话(单, 单.deletedAt ? "在回收站" : 话));
    }
    // 已经有红字冲掉的先问；分给几单的按各单自己那一行比。要在动任何一行之前问完
    const 问过 = new Set<string>();
    if (!i.voidedAt) {
      for (const 行 of [{ id: i.id, projectId: p.id }, ...别行]) {
        const 们 = await 看全部(() => 本单票(tx, 行.projectId));
        const 本 = 们.find((o) => o.id === 行.id);
        if (本 && 作废要问(们, 本)) 问过.add(行.id);
      }
      if (问过.size && !照记) return 问(红冲过还作废话);
    }
    const 涉及: string[] = [], 申请话们: string[] = [];
    for (const 行 of [{ id: i.id, projectId: p.id }, ...别行]) {
      const 张 = 行.id === i.id ? i : (await 看全部(() => tx.entProjectInvoice.findUnique({ where: { id: 行.id }, include: { project: { select: 项目选 } } })))!;
      const 赢 = await 看全部(() => tx.entProjectInvoice.updateMany({ where: { id: 张.id, voidedAt: null }, data: { voidedAt: 现在, voidedById: me.id, voidReason: 判.值 } }));
      if (!赢.count) continue;
      // 整张一起作废时每一行各登一条，和每行各写一句作废原因对得上
      if (手填) 待归.push(await 记原因待归(tx, { 来源: "发票作废", sourceId: 张.id, 原文: 判.值, authorId: me.id }));
      // 首张作废、同号还有别的订单在用：把最早的一张提成新的首张（声明已抄在每一行上，不丢）
      if (!别行.length && 张.invoiceNo && 张.noHead === 1) {
        const 余 = await 查号(tx, 张.invoiceNo, 张.id);
        if (余.length) await tx.entProjectInvoice.update({ where: { id: 余[0].id }, data: { noHead: 1 } });
      }
      const 话 = 财务板块开着() ? await 退回待开(tx, 张.projectId, 张.id, 待开回来了) : null;
      if (话) 申请话们.push(话);
      涉及.push(张.projectId);
      废了.push({ id: 张.id, projectId: 张.projectId, 名: 张.project.name, 原因: 判.值 });
      await 记日志(tx, me, "invoice-void", 张.project, 问过.has(张.id) ? "作废了一张发票（提示过已有红字，照记作废）" : "作废了一张发票", { 发票: 张.id, 号码: 张.invoiceNo, amount: 张.amount, currency: 张.currency, invoiceDate: 张.invoiceDate?.toISOString() ?? null, 原因: 判.值 }, 现在);
    }
    return { ok: true as const, id: i.id, projectId: p.id, 涉及, 合计: await 发票合计们(tx, (await 改写合同列([p], tx))[0]), ...(申请话们.length ? { 提醒: 申请话们[0] } : {}) };
  }));
  const 做 = async () => { const r = await 写(); 请归原因(待归); return r; };
  // 由发票起算的应收日跟着清掉或改按剩下的发票
  const 重算 = async (r: 发票写结果 & { 涉及?: string[] }) => { if (r.ok) { await 开票恢复(待开回来了); await 通知票作废了(me.id, 废了); } if (r.ok) for (const id of r.涉及 ?? []) await 重算开票事件(me, id).then(() => 取消后对一下(id)); return r; };
  // 只读管理员身份的财务要在财务写段里才改得动开票申请
  if (!财务板块开着() || !能办("财务", me, h.org)) return 重算(await 做());
  // 财务写段里改删只认报上来的项目（分给几单的每一单都要报；回收站里的不报，里面会整张拒）
  const 要报 = await 作废要报的项目(String(invoiceId ?? ""));
  return 要报.length ? 重算(await 按身份写("财务", me, h.org, 做, 要报)) : 做();
}

export { 已开票合计们of, 换已开票合计, 发票已开票合计, 改写已开票列 } from "@/packs/finance/lib/proof-invoice-sum";

// ---------------------------------------------------------------- 回款凭证附件

export type 凭证挂在 = { paymentId: string } | { invoiceId: string };
export type 凭证文件 = { name: string; mime: string; 字节: Uint8Array; width?: number | null; height?: number | null };

type 凭证父 = { 回款?: { id: string; confirmedAt: Date | null; noProofKind: string | null }; 发票?: { id: string; 已作废: boolean }; p: 项目行 };

async function 找父(db: { entProjectPayment: typeof prisma.entProjectPayment; entProjectInvoice: typeof prisma.entProjectInvoice }, 挂: 凭证挂在): Promise<凭证父 | null> {
  if ("paymentId" in 挂) {
    const r = await db.entProjectPayment.findUnique({ where: { id: String(挂.paymentId ?? "") }, select: { id: true, confirmedAt: true, noProofKind: true, project: { select: 项目选 } } });
    return r ? { 回款: { id: r.id, confirmedAt: r.confirmedAt, noProofKind: r.noProofKind }, p: r.project } : null;
  }
  const i = await db.entProjectInvoice.findUnique({ where: { id: String(挂.invoiceId ?? "") }, select: { id: true, voidedAt: true, project: { select: 项目选 } } });
  return i ? { 发票: { id: i.id, 已作废: i.voidedAt != null }, p: i.project } : null;
}

/**
 * 这个项目在「我的数据范围」里看不看得到（和 列合同 / 列发票 / 列回款确认 靠 prisma.project 读取自带的范围同一把尺）：
 * 回款、发票、附件这几张表自己不带项目范围，只凭回款 / 附件号直接问的人（非负责人销售、没这个下属的销售管理、别线条线总管理）
 * 不能因为知道号就读到金额 / 下载凭证。读取入口（列凭证附件、下载鉴权）都过这一句；写入口本来就按角色拦。
 */
async function 项目看得到(projectId: string): Promise<boolean> {
  return !!(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }));
}

/** 这个父记录上，这个人能不能传 / 删凭证附件；null = 能，否则一句话 */
function 凭证写权限(me: 谁, org: 组织 | null, 父: 凭证父, 动作: "传" | "删" = "传"): string | null {
  const p = 父.p;
  if (p.deletedAt) return 项目不在话;
  if (p.pooledAt) return 公海里不能写话;
  if (父.回款) {
    if (!能传回款凭证(me, org, 项目权限(p))) return 口径.凭证谁能传 === "仅财务" ? 只有财务传凭证话 : 不能传凭证话;
    // 已确认的回款：只有「凭证后补」那一种能继续传凭证（金额照锁、删照锁）
    if (回款已确认(父.回款)) return 动作 === "传" && 确认后还能补凭证(父.回款) ? null : 已确认锁住话;
    return null;
  }
  if (父.发票?.已作废) return 发票已作废话;
  // 结算确认后发票附件只能传不能删（红字发票要传；删了就对不上留痕）：系统管理员也一样，要删先撤销结算确认
  if (动作 === "删" && p.settleStatus === "已确认") return 确认后发票附件不能删话;
  return 发票权限(me, org, p);
}

/**
 * 传一个凭证附件（回款凭证 { paymentId } 或发票附件 { invoiceId }）。文件规矩同项目附件（不收说明、每条最多 100 个）；同时写 projectId，项目级清理跟着走。
 * 签名：(me, 挂在, { name, mime, 字节, width?, height? }) => { ok: true, 附件: 附件 } | { ok: false, error }。已确认的回款传不进（先请系统管理员撤销确认）
 */
export async function 传凭证附件(me: 凭证操作人, 挂: 凭证挂在, 文件: 凭证文件): Promise<{ ok: true; 附件: ReturnType<typeof 给界面> } | 错> {
  const h = await 头("Attachment");
  if ("ok" in h) return h;
  const 名 = 规整文件名(文件.name);
  return 凭证写(() => 查完再写(async (tx) => {
    const 父 = await 找父(tx, 挂);
    if (!父) return 拒("paymentId" in 挂 ? 回款不在话 : 发票不在话);
    const 挡 = 凭证写权限(me, h.org, 父);
    if (挡) return 拒(挡);
    const 说明 = 凭证不收说明(名, 文件.mime) ?? 不收说明(名, 文件.mime, { projectId: 父.p.id });
    if (说明) return 拒(说明);
    const 键 = "paymentId" in 挂 ? { paymentId: 父.回款!.id } : { invoiceId: 父.发票!.id };
    if ((await tx.attachment.count({ where: 键 })) >= 每条最多) return 拒("附件太多了");
    const a = await 存附件(tx, { 挂在: { projectId: 父.p.id, ...键 } as unknown as { projectId: string }, name: 名, mime: 文件.mime, 字节: 文件.字节, width: 文件.width, height: 文件.height, userId: me.id });
    await 记日志(tx, me, "proof-upload", 父.p, "传了一个凭证附件", { 附件: a.id, ...键, name: 名 });
    return { ok: true as const, 附件: a };
  }));
}

/** 删一个凭证附件：上传的人本人或系统管理员，且父记录这边仍允许写（回款已确认 = 先撤销确认）。签名：(me, attachmentId) => { ok: true } | { ok: false, error } */
export async function 删凭证附件(me: 凭证操作人, attachmentId: string): Promise<{ ok: true } | 错> {
  const h = await 头("Attachment");
  if ("ok" in h) return h;
  const 结果 = await 凭证写(() => 查完再写(async (tx) => {
    const a = await tx.attachment.findUnique({ where: { id: String(attachmentId ?? "") }, select: { id: true, userId: true, paymentId: true, invoiceId: true, name: true, returnedAt: true } });
    if (!a || (!a.paymentId && !a.invoiceId)) return 拒(附件不在话);
    const 父 = await 找父(tx, a.paymentId ? { paymentId: a.paymentId } : { invoiceId: a.invoiceId! });
    if (!父) return 拒(附件不在话);
    const 挡 = 凭证写权限(me, h.org, 父, "删");
    if (挡) return 拒(挡);
    if (a.returnedAt) return 拒(退回的不能删话);
    if (a.userId !== me.id && !是系统管理员(me, h.org)) return 拒("只有上传的人或系统管理员能删凭证");
    await tx.attachment.deleteMany({ where: { id: a.id } });
    await 记日志(tx, me, "proof-delete", 父.p, "删了一个凭证附件", { 附件: a.id, name: a.name });
    return { ok: true as const };
  }));
  // 文件本体也在 凭证写 里删：财务（只读管理员）本人删自己传的凭证，不然这一步被「管理员只能看」拦成报错
  if (结果.ok) await 凭证写(() => 删附件(prisma, attachmentId));
  return 结果;
}

/**
 * 列一笔回款（或一张发票）的凭证附件。看不到金额的人、开关关着、父记录不在了（回款删了 / 发票作废了）、项目在回收站里：一律拒、不返回附件。
 * 签名：(me, 挂在) => { ok: true, 附件们, 能传 } | { ok: false, error }
 */
export async function 列凭证附件(me: 谁, 挂: 凭证挂在): Promise<{ ok: true; 附件们: (ReturnType<typeof 给界面> & { sha256?: string | null })[]; 能传: boolean; 能删: boolean; 能退回: boolean; 原因门槛?: 原因门槛 } | 错> {
  if (!凭证开着()) return 拒(凭证关着话);
  const org = await 权限组织();
  const 父 = await 找父(prisma, 挂);
  if (!父 || 父.p.deletedAt || !(await 项目看得到(父.p.id))) return 拒(附件不在话);
  if (!能看凭证(me, org, 项目权限(父.p))) return 拒(不能看凭证话);
  if (父.发票 && !(await 原件拿得到(me, org, 父.发票.id))) return 拒(附件不在话);
  const 键 = "paymentId" in 挂 ? { paymentId: 挂.paymentId } : { invoiceId: 挂.invoiceId };
  const 行们 = await prisma.attachment.findMany({ where: 键, orderBy: { createdAt: "asc" }, select: { id: true, name: true, mime: true, size: true, width: true, height: true, createdAt: true, sha256: true } });
  const 能退回 = !!父.回款 && !回款已确认(父.回款) && 能确认回款(me, org, 项目权限(父.p));
  return { ok: true, ...(能退回 && 原因填写开着() ? { 原因门槛: await 读原因门槛() } : {}), 附件们: 附件名公海码(行们, await 附件客户在公海({ projectId: 父.p.id })).map(({ sha256, ...r }) => ({ ...给界面(r), ...("paymentId" in 挂 ? { sha256 } : {}) })), 能传: 凭证写权限(me, org, 父) === null, 能删: 凭证写权限(me, org, 父, "删") === null, 能退回 };
}

/** 凭证附件只挂在回款 / 发票上：补上它的项目，好判客户在不在公海（pool-attach-name.ts）；别的附件原样 */
export async function 凭证所在<T extends { paymentId?: string | null; invoiceId?: string | null }>(a: T): Promise<T & { projectId?: string | null }> {
  const 父 = a.paymentId ? await 找父(prisma, { paymentId: a.paymentId }) : a.invoiceId ? await 找父(prisma, { invoiceId: a.invoiceId }) : null;
  return 父 ? { ...a, projectId: 父.p.id } : a;
}

/**
 * 附件鉴权接到现有 /api/attachments/[id]（GET 取文件、DELETE 删）里用：不是凭证附件回 null，走原来的 认附件父记录；
 * 是凭证附件就按这里判：开关关着 / 父记录不在 / 项目在回收站 / 看不到金额 → 404；改 / 删按 凭证写权限（删另要上传人本人或系统管理员）。
 * 所以凭证附件不会靠「项目附件」那条口被看到（项目附件列表也已排除凭证附件，见 lib/attachments.ts）
 */
export async function 认凭证挂件(a: { id: string; userId?: string | null; paymentId?: string | null; invoiceId?: string | null; returnedAt?: Date | null }, 要改: boolean | "删"): Promise<{ 叫法: string; 删依据?: string } | { 错: string; 状态: number } | null> {
  if (!a.paymentId && !a.invoiceId) return null;
  const 没有 = { 错: 附件不在话, 状态: 404 } as const;
  if (!凭证开着()) return 没有;
  const 我 = await getCurrentUser();
  if (!我) return { 错: "请先登录", 状态: 401 };
  const org = await 权限组织();
  const 父 = await 找父(prisma, a.paymentId ? { paymentId: a.paymentId } : { invoiceId: a.invoiceId! });
  if (!父 || 父.p.deletedAt || !(await 项目看得到(父.p.id))) return 没有;
  if (!能看凭证(我, org, 项目权限(父.p))) return 没有;
  if (父.发票 && !(await 原件拿得到(我, org, 父.发票.id))) return 没有;
  const 叫法 = 父.回款 ? "回款凭证" : "发票附件";
  if (!要改) return { 叫法 };
  const 挡 = 凭证写权限(我, org, 父, 要改 === "删" ? "删" : "传");
  if (挡) return { 错: 挡, 状态: 403 };
  if (要改 === "删" && a.returnedAt) return { 错: 退回的不能删话, 状态: 403 };
  if (要改 === "删" && a.userId !== 我.id && !是系统管理员(我, org)) return { 错: "只有上传的人或系统管理员能删凭证", 状态: 403 };
  return { 叫法 };
}

// ---------------------------------------------------------------- 退回凭证（E-1300②）

/**
 * 财务（和系统管理员）把一个回款凭证退回：必写原因（≤ 200 字），通知上传的人重传；退回的行留着作痕迹（原因、谁退的、什么时候），不再算有效凭证。
 * 已确认的回款不能退回（先请系统管理员撤销确认）。重传 = 上传人再传一个新的（走 传凭证附件）。
 * 并发：同一时刻确认和退回走同一把写锁，先到的算；已经退回过的再退回回「已经退回过了」。签名：(me, attachmentId, 原因, 现在?) => { ok: true, projectId, paymentId } | { ok: false, error }
 */
export async function 退回凭证(me: 凭证操作人, attachmentId: string, 原因: string, 现在: Date = new Date()): Promise<{ ok: true; projectId: string; paymentId: string } | 错> {
  const h = await 头("Attachment");
  if ("ok" in h) return h;
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return 拒(退回要原因话);
  const 手填 = 原因填写开着() ? await 读原因门槛() : null;
  const 判 = 手填 ? 核手填原因(说, 手填, "凭证退回") : 规整原因(说, 退回原因选项); if (!判.ok) return 拒(判.error);
  const 待归: string[] = [];
  const 结果 = await 凭证写(() => 查完再写(async (tx) => {
    const a = await tx.attachment.findUnique({ where: { id: String(attachmentId ?? "") }, select: { id: true, userId: true, paymentId: true, name: true, returnedAt: true } });
    if (!a || !a.paymentId) return 拒(附件不在话);
    const 父 = await 找父(tx, { paymentId: a.paymentId });
    if (!父?.回款) return 拒(附件不在话);
    const p = 父.p;
    if (p.deletedAt) return 拒(项目不在话);
    if (p.pooledAt) return 拒(公海里不能写话);
    if (!能确认回款(me, h.org, 项目权限(p))) return 拒(不能退回凭证话);
    if (回款已确认(父.回款)) return 拒(已确认不能退回话);
    if (a.returnedAt) return 拒(凭证已退回话);
    // 条件更新：只有「还没退回」的行会被改
    const n = (await tx.attachment.updateMany({ where: { id: a.id, returnedAt: null }, data: { returnedAt: 现在, returnedById: me.id, returnReason: 判.值 } })).count;
    if (n !== 1) return 拒(凭证已退回话);
    if (手填) 待归.push(await 记原因待归(tx, { 来源: "凭证退回", sourceId: a.id, 原文: 判.值, authorId: me.id }));
    await 记日志(tx, me, "proof-return", p, "退回了一个回款凭证", { 附件: a.id, name: a.name, 回款: 父.回款.id, 原因: 判.值, 上传人: a.userId }, 现在);
    return { ok: true as const, projectId: p.id, paymentId: 父.回款.id, projectName: p.name, 上传人: a.userId, 文件名: a.name };
  }));
  if (!结果.ok) return 结果;
  请归原因(待归);
  // 通知上传的人去重传（自己退自己的不用通知）；通知出错不连累退回
  if (结果.上传人 && 结果.上传人 !== me.id) {
    await notify([结果.上传人], {
      kind: "凭证退回",
      title: `项目「${结果.projectName}」的一个回款凭证被退回，请重传`,
      body: `${判.值.startsWith(其他原因前缀) ? "" : "原因："}${判.值}。请到项目页这笔回款上重新上传凭证。`,
      link: 到卡(结果.projectId, 回款落点),
      key: `proof-return:${attachmentId}`,
    });
  }
  return { ok: true, projectId: 结果.projectId, paymentId: 结果.paymentId };
}

// ---------------------------------------------------------------- 财务确认回款

/** 确认 / 撤销落库后重算冲到各付款阶段（T-1056）；重复确认重算结果一样，不会重复冲 */
export async function 冲完(me: 谁, 做: Promise<回款确认结果>): Promise<回款确认结果> {
  const r = await 做;
  if (r.ok) await 重冲付款阶段(me, r.projectId);
  return r;
}

/** 确认的原子一步：只有「还没确认」的行会被改，同时来两个只有一个 count = 1。db 可以是另开的连接（用例就这么测） */
export async function 条件确认(db: Pick<包库型<"财务">, "entProjectPayment">, paymentId: string, 确认人: string, 时刻: Date, 无凭证: 无凭证原因 | null = null): Promise<boolean> {
  return (await db.entProjectPayment.updateMany({ where: { id: paymentId, confirmedAt: null }, data: { confirmedById: 确认人, confirmedAt: 时刻, noProofKind: 无凭证 } })).count === 1;
}
/** 撤销的原子一步：只有「已确认」的行会被改 */
export async function 条件撤销(db: Pick<包库型<"财务">, "entProjectPayment">, paymentId: string, 清转抵 = false): Promise<boolean> {
  return (await db.entProjectPayment.updateMany({ where: { id: paymentId, confirmedAt: { not: null } }, data: { confirmedById: null, confirmedAt: null, noProofKind: null, bankFee: null, ...(清转抵 ? { offsetAmount: null } : {}) } })).count === 1;
}

export type 回款确认结果 = { ok: true; paymentId: string; projectId: string; 变了: boolean; 确认人: string | null; 确认时刻: string | null } | 错;

/**
 * 财务确认一笔回款。签名：(me, paymentId, 现在?: Date) => { ok, paymentId, projectId, 变了, 确认人, 确认时刻 } | { ok: false, error }。
 * 已经确认 = 当作成功、变了 = false、不重复留痕（两人同时点只算一次，先到的留痕）。确认后金额 / 日期 / 汇率锁住（见 proof-rules 的 回款已确认）。
 */
export async function 确认回款(me: 凭证操作人, paymentId: string, 现在: Date = new Date(), 无凭证选: unknown = undefined, 看到的钱?: 看到的钱, 附言?: unknown): Promise<回款确认结果> {
  const h = await 头("EntProjectPayment");
  if ("ok" in h) return h;
  let 说 = "", 登记人: string | null = null;
  const 果 = await 冲完(me, 凭证写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, include: { project: { select: 项目选 } } });
    if (!r) return 拒(回款不在话);
    const p = r.project;
    if (p.deletedAt) return 拒(项目不在话);
    if (p.pooledAt) return 拒(公海里不能写话);
    if (!能确认回款(me, h.org, 项目权限(p))) return 拒(不能确认回款话);
    const 附 = 读附言(附言);
    if (!附.ok) return 拒(附.error);
    说 = 附.附言; 登记人 = r.userId;
    // 外币回款没有汇率（款到日中间价没公布、没取到、没手填）不能确认：确认会锁汇率，确认前先补（回款汇率开着才有这条；关着不取汇率，和线上一样）
    if (回款汇率开着() && 汇率待补({ currency: r.currency, amount: r.amount, fxRate: r.fxRate })) return 拒(外币没汇率不能确认话);
    // 没有（有效的）凭证也能确认，但要选「现金，没有凭证」或「凭证后补」（E-1300④）；已经确认的再点一次当作成功，不要求选
    let 无凭证: 无凭证原因 | null = null;
    if (!回款已确认(r)) {
      // 面板和待办行带着点开时看到的数来确认：变了就拒（同合同待重审那一支）
      if (看到的钱 && (看到的钱.金额 !== r.amount || 看到的钱.币种 !== r.currency)) return 拒(金额改过话);
      const 有效 = await tx.attachment.count({ where: { paymentId: r.id, returnedAt: null } });
      if (有效 === 0) {
        // 「平台结算，已查账」只有平台单能选
        const 平台单 = 财务板块开着() && !!(await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true } }))?.platformOrder;
        if (!是无凭证原因(无凭证选, 平台单)) return 拒(没凭证要选话);
        无凭证 = 无凭证选;
      }
    }
    const 赢 = await 条件确认(tx, r.id, me.id, 现在, 无凭证);
    if (赢) await 记日志(tx, me, "payment-confirm", p, "确认了一笔回款", { 回款: r.id, amount: r.amount, currency: r.currency, paidAt: r.paidAt.toISOString(), 确认人: me.id, 确认时刻: 现在.toISOString(), ...(无凭证 ? { 没凭证: 无凭证 } : {}), ...(附.附言 ? { 附言: 附.附言 } : {}) }, 现在);
    const 现 = await tx.entProjectPayment.findUnique({ where: { id: r.id }, select: { confirmedById: true, confirmedAt: true } });
    return { ok: true as const, paymentId: r.id, projectId: p.id, 变了: 赢, 确认人: 现?.confirmedById ?? null, 确认时刻: 现?.confirmedAt?.toISOString() ?? null };
  })));
  if (果.ok && 果.变了) await 通知到账(me.id, 果.projectId, 果.paymentId, 说, 登记人).then(() => 取消后对一下(果.projectId, 现在));
  return 果;
}

/** 撤销回款确认：只有系统管理员，原因必填（≤ 200 字）；清掉确认人和确认时刻，旧的确认人 / 时刻 / 原因写进留痕。签名：(me, paymentId, 原因, 现在?) => 回款确认结果 */
export async function 撤销回款确认(me: 凭证操作人, paymentId: string, 原因: string, 现在: Date = new Date(), 界面 = false): Promise<回款确认结果> {
  const h = await 撤销头("EntProjectPayment", me);
  if ("ok" in h) return h;
  let 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return 拒(撤销要原因话);
  // 原因填写开着时界面交来的按手填核（T-1041）；对账那条路照旧
  const 手填 = 界面 && 原因填写开着() ? await 读原因门槛() : null;
  if (手填) {
    const 判 = 核手填原因(说, 手填, "撤销回款");
    if (!判.ok) return 拒(判.error);
    说 = 判.值;
  }
  if ([...说].length > 撤销原因上限) return 拒(原因太长话);
  const 待归: string[] = [];
  // 老单与否要在事务外读（单连接）
  const 板块 = 财务板块开着(), 哪单 = 板块 ? await prisma.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, select: { projectId: true } }) : null;
  const 老 = 哪单 ? await 老单吗(哪单.projectId) : false;
  let 盖不住: string[] = [];
  let 原确认: Date | null = null;
  const 果 = await 冲完(me, 凭证写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id: String(paymentId ?? "") }, include: { project: { select: 项目选 } } });
    if (!r) return 拒(回款不在话);
    const p = r.project;
    if (p.deletedAt) return 拒(项目不在话);
    if (p.pooledAt) return 拒(公海里不能写话);
    if (!能撤销回款确认(me, h.org, 项目权限(p))) return 拒(不能撤销回款确认话);
    if (!回款已确认(r)) return 拒(没确认不能撤销话);
    if (板块 && await 有已确认退款(tx, r.projectId, r.id)) return 拒(退款话.已退过);
    const 赢 = await 条件撤销(tx, r.id, 板块);
    if (!赢) return 拒(没确认不能撤销话);
    原确认 = r.confirmedAt;
    if (板块) 盖不住 = await 撤销后理退款(tx, me, p, r.id, 老, 现在);
    const 志 = await 记日志(tx, me, "payment-revoke", p, "撤销了一笔回款确认", { 回款: r.id, 原因: 说, 改前: { 确认人: r.confirmedById, 确认时刻: r.confirmedAt?.toISOString() ?? null, 没凭证: r.noProofKind, ...(r.bankFee ? { 手续费: r.bankFee } : {}) } }, 现在);
    if (手填) 待归.push(await 记原因待归(tx, { 来源: "撤销回款", sourceId: `${r.id}:${志}`, 原文: 说, authorId: me.id }));
    return { ok: true as const, paymentId: r.id, projectId: p.id, 变了: true, 确认人: null, 确认时刻: null };
  })));
  请归原因(待归);
  if (果.ok) await 恢复未读([`pay-confirm:${果.paymentId}`]);
  if (果.ok && 盖不住.length) await 通知作废(果.projectId, 盖不住);
  if (果.ok && 原确认) await 提醒撤了到账(me.id, 果.projectId, 果.paymentId, 原确认);
  if (果.ok && 原确认) await 提醒结算后撤了回款(me.id, 果.projectId, 果.paymentId, 原确认);
  return 果;
}

export type 回款确认项 = { paymentId: string; 已确认: boolean; 确认人: string | null; 确认时刻: string | null; 凭证数: number; 有效凭证数?: number; 没凭证?: string | null; 欠凭证?: boolean };
/** 一个项目各笔回款的确认状态和凭证个数。签名：(me, projectId) => { ok, 各笔: 回款确认项[], 能确认, 能撤销, 能传 } | { ok: false, error }；看不到金额 / 关着 = error */
export async function 列回款确认(me: 谁, projectId: string): Promise<{ ok: true; 各笔: 回款确认项[]; 能确认: boolean; 能撤销: boolean; 能传: boolean } | 错> {
  if (!凭证开着()) return 拒(凭证关着话);
  const org = await 权限组织();
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
  if (!p || p.deletedAt) return 拒(项目不在话);
  const 权 = 项目权限(p);
  if (!能看凭证(me, org, 权)) return 拒(不能看凭证话);
  const 们 = await prisma.entProjectPayment.findMany({ where: { projectId: p.id }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }], select: { id: true, confirmedById: true, confirmedAt: true, noProofKind: true } });
  const 个数 = new Map<string, number>();
  const 有效 = new Map<string, number>();
  if (们.length) for (const 段 of await 分段查(们.map((r) => r.id), (s) => prisma.attachment.groupBy({ by: ["paymentId", "returnedAt"], where: { paymentId: { in: s } }, _count: { _all: true } }))) if (段.paymentId) {
    个数.set(段.paymentId, (个数.get(段.paymentId) ?? 0) + 段._count._all);
    if (!段.returnedAt) 有效.set(段.paymentId, (有效.get(段.paymentId) ?? 0) + 段._count._all);
  }
  return { ok: true, 各笔: 们.map((r) => ({ paymentId: r.id, 已确认: 回款已确认(r), 确认人: r.confirmedById, 确认时刻: r.confirmedAt?.toISOString() ?? null, 凭证数: 个数.get(r.id) ?? 0, 有效凭证数: 有效.get(r.id) ?? 0, 没凭证: r.noProofKind, 欠凭证: 还欠凭证(r, 有效.get(r.id) ?? 0) })), 能确认: 能确认回款(me, org, 权), 能撤销: 能撤销回款确认(me, org, 权), 能传: 能传回款凭证(me, org, 权) };
}
