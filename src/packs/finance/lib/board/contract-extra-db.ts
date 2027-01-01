/**
 * 项目页「合同补充」卡（T-1056）：无定金、没合同小单的订单确认（财务能退回）、首份合同请重传。服务端专用。
 * 无定金、订单确认认项目负责人（和系统管理员）；退回、请重传认财务。总开关关着读法回 null、动作全拒。
 * 页面看到的订单数（版）跟库里对不上就拒，别人改过的不盖。
 */
import { 查一条操作, 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读附件 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 是币种, 金额 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 在财务名单, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 字段权限of, 改不了的话 } from "@/lib/enterprise/field-perm";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格币种 } from "@/lib/project/order-amount";
import { 节点序号 } from "@/lib/project-core/nodes";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 合同附件后推进 } from "@/packs/finance/lib/payment-db";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按身份写, 按单办, 看不到, 看不到项目话 } from "@/packs/finance/lib/board/write";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { 项目选, 丢了, type 项目 } from "@/packs/finance/lib/board/contract-change-db";
import { 查低价, 单笔 } from "@/packs/finance/lib/board/price-db";
import { 调平付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 分, 元, 填了合同金额 } from "@/packs/finance/lib/board/money";
import { 写订单金额, 没确认, 已核取消话 } from "@/packs/finance/lib/board/order-write";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";
import { 到卡, 合同补充落点 } from "@/lib/project/proof-card";

const prisma = 包库("财务");

export type 合同补充卡数据 = {
  /** 页面看到的订单数，动订单确认时原样带回 */
  版: string;
  无定金: boolean;
  能设无定金: boolean;
  /** 不画订单确认块（有合同、平台单）= 没有这一项 */
  订单?: { 金额: number | null; 币: string; 已确认: boolean; 字?: string };
  /** 合同金额是 0、没有合同记录：负责人在卡上直接改（改成正数以后这一项就没了） */
  零合同?: { 币: string };
  /** 可以当订单确认件的项目附件名 */
  件们: string[];
  能确认: boolean;
  /** 离签合同还远的单先收成一个按钮 */
  展开: boolean;
  能退回: boolean;
  能请重传: boolean;
  /** 最近一次请重传的记号，请重传时原样带回 */
  重传版: string;
  /** 看的人是财务、不是负责人：退回那行写「已退回」 */
  财务看?: boolean;
  退回原因?: string;
  重传原因?: string;
};

type 操作人 = 谁 & { name: string; role: string };
type 结果 = { ok: true; 推到?: string[] } | { ok: false; error: string };
type 库 = Pick<包库型<"财务">, "project" | "entProjectFinance" | "entProjectContract" | "attachment">;
const 拒 = (error: string): { ok: false; error: string } => ({ ok: false, error });
const 别人改过话 = "这一单的订单确认刚被改过，请刷新再看";
const 有合同话 = "这一单已经有合同，以合同为准";
const 平台单话 = "平台单用平台订单记录，不用订单确认";
const 零合同话 = "合同金额是 0，先改合同金额";
const 刚请过话 = "刚有人请过重传，请刷新再看";

const 改不了金额 = async (userId: string) => 改不了的话(await 字段权限of(userId), ["商机金额"]);

const 订单列 = { platformOrder: true, noDeposit: true, orderAmount: true, orderCurrency: true, orderConfirmAt: true, cancelStatus: true } as const;
type 订单行 = Prisma.EntProjectFinanceGetPayload<{ select: typeof 订单列 }> | null;
const 版of = (f: 订单行) => JSON.stringify([f?.orderAmount ?? null, f?.orderCurrency ?? null, f?.orderConfirmAt?.getTime() ?? null]);

const 找项目 = (db: 库, id: unknown) => 看全部(() => 事务里读("财务", "项目", db).project.findFirst({ where: { id: String(id ?? ""), deletedAt: null }, select: { ...项目选, ...订单金额列 } }));
const 读订单 = (db: 库, projectId: string) => 看全部(() => db.entProjectFinance.findUnique({ where: { projectId }, select: 订单列 }));
const 是本单负责人 = (me: 谁, p: 项目, org: 组织 | null) => (!p.pooledAt && p.ownerId === me.id) || (!!org && 是系统管理员(me, org));
/** 订单确认件：项目附件里「其它」那一格（合同、方案、改价截图、回款和发票凭证都不算） */
const 件条件 = (projectId: string) => ({ projectId, OR: [{ tag: null }, { tag: "其它" }], contractChangeId: null, priceLogId: null, paymentId: null, invoiceId: null });
async function 有合同(db: 库, p: 项目): Promise<boolean> {
  return 填了合同金额(取项目合同金额(p).数) || (await 看全部(() => 事务里读("财务", "金额", db).entProjectContract.count({ where: { projectId: p.id, status: "生效" } }))) > 0;
}
const 有首份合同 = async (db: 库, p: 项目) => (await 有合同(db, p)) || (await 看全部(() => 事务里读("财务", "附件", db).attachment.count({ where: { projectId: p.id, tag: "合同" } }))) > 0;

const 最近一条 = (db: Pick<包库型<"财务">, "auditLog">, projectId: string, 动作: string[]) =>
  看全部(() => 查一条操作("财务", db, { where: { entity: "Project", entityId: projectId, ...(动作.length ? { OR: 动作.map((action) => ({ action })) } : { id: { in: [] } }) }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, detail: true, at: true } }));
/** 最近一次退回 / 请重传写的原因。盖过它的动作（重新确认）一起传进来：最近一条是那个就没有原因 */
async function 原因于(projectId: string, ...动作: string[]): Promise<{ id: string; 原因: string; at: Date } | null> {
  const r = await 最近一条(prisma, projectId, 动作);
  try {
    const 原因: unknown = r?.detail ? (JSON.parse(r.detail) as { 原因?: unknown }).原因 : null;
    return r && typeof 原因 === "string" ? { id: r.id, 原因, at: r.at } : null;
  } catch { return null; }
}

export async function 读合同补充卡(me: 谁, projectId: string): Promise<合同补充卡数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const p = await 找项目(prisma, projectId);
  if (!org || !p) return null;
  const 财 = 能办("财务", me, org);
  const 主 = 是本单负责人(me, p, org) && (await 打得开项目(me, org, p.id));
  if (!财 && !主) return null;
  const f = await 读订单(prisma, p.id);
  const 有 = await 有合同(prisma, p);
  const 件们 = (await 看全部(() => 读附件("财务").attachment.findMany({ where: 件条件(p.id), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 3, select: { name: true } }))).map((a) => a.name);
  const 画订单 = !有 && !f?.platformOrder;
  const 已确认 = !!f?.orderConfirmAt && f.orderAmount != null;
  const 币 = f?.orderCurrency || p.currency;
  const 能动 = 主 && !丢了(p);
  // 早期的单子用不上，不摆卡
  const 到了 = 节点序号(p, 企业版字典) >= 节点序号({ phase: "商机", node: "方案敲定" }, 企业版字典);
  const 能请重传 = 财 && (await 有首份合同(prisma, p));
  const 能设无定金 = 能动 && (到了 || !!f?.noDeposit);
  const 能确认 = 能动 && 画订单 && !已确认 && f?.cancelStatus !== "已核" && (到了 || f?.orderAmount != null);
  const 能退回 = 财 && 已确认;
  const 重传 = await 原因于(p.id, "contract-reupload");
  // 请重传以后又传过合同件 = 办过了，不再挂着
  const 传过了 = !!重传 && (await 看全部(() => 读附件("财务").attachment.count({ where: { projectId: p.id, tag: "合同", createdAt: { gt: 重传.at } } }))) > 0;
  const 退回 = 画订单 && !已确认 && f?.orderAmount != null ? await 原因于(p.id, "order-confirm-return", "order-confirm") : null;
  // 名单外的系统管理员虽能代办财务的事，「已退回」那行不多给
  const 看退回 = 财 && 在财务名单(me.id, org);
  const 零合同 = 能动 && !p.result && f?.cancelStatus !== "已核" && !f?.platformOrder && !f?.orderConfirmAt && p.contractAmount === 0 && !(await 改不了金额(me.id)) && !(await 看全部(() => 事务里读("财务", "金额", prisma).entProjectContract.count({ where: { projectId: p.id } }))) ? { 币: 合同格币种(p) } : undefined;
  if (!零合同 && !能设无定金 && !能确认 && !能退回 && !能请重传 && !(画订单 && 已确认) && !(主 && 重传 && !传过了) && !(看退回 && 退回)) return null;
  const 订单 = 画订单 && (能确认 || 已确认) ? {
    金额: f?.orderAmount ?? (p.amount > 0 ? p.amount : null), 币,
    已确认, ...(已确认 ? { 字: 金额(f!.orderAmount!, 币) } : {}),
  } : undefined;
  return {
    版: 版of(f), 零合同, 无定金: !!f?.noDeposit, 能设无定金, 订单, 件们, 能确认,
    展开: f?.orderAmount != null || 件们.length > 0 || (p.phase === "商机" && (p.node === "签约审批" || p.node === "签订合同")),
    能退回, 能请重传, 重传版: 重传?.id ?? "",
    退回原因: 退回?.原因, ...(退回 && 看退回 && !主 ? { 财务看: true } : {}), 重传原因: 传过了 ? undefined : 重传?.原因,
  };
}

async function 开头(me: 操作人, projectId: unknown, 谁能: "负责人" | "财务") {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const org = await 读组织();
  const p = await 找项目(prisma, projectId);
  if (!org || !p) return 拒("项目不在了，或者你看不到它");
  const 财 = 能办("财务", me, org);
  if (谁能 === "财务" ? !财 : !是本单负责人(me, p, org)) return 拒(谁能 === "财务" ? "只有财务能办这一步" : "只有项目负责人能填");
  const 写 = <T,>(fn: () => Promise<T>) => (财 ? 按身份写("财务", me, org, fn, [p.id]) : fn());
  return { ok: true as const, p, org, 写 };
}

const 记 = (tx: Pick<包库型<"财务">, "auditLog">, me: 操作人, p: 项目, action: string, 话: string, 原因?: string) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${话}（${p.name}）`, detail: JSON.stringify({ 金额: "已隐藏", ...(原因 ? { 原因 } : {}) }) });

/** 写完：付款阶段跟着调；必填齐了照传合同附件那样推一步 */
async function 之后(me: 操作人, projectId: string): Promise<{ ok: true; 推到?: string[] }> {
  await 调平付款阶段(me, projectId);
  const 推到 = await 合同附件后推进(me, projectId);
  return { ok: true, ...(推到.length ? { 推到 } : {}) };
}

export async function 设无定金(me: 操作人, projectId: string, 是: unknown): Promise<结果> {
  const 头 = await 开头(me, projectId, "负责人");
  if (!头.ok) return 头;
  const { p, org } = 头, noDeposit = 是 === true;
  const r = await 头.写(() => 查完再写(async (tx): Promise<结果> => {
    const 现 = await 找项目(tx, p.id);
    if (!现 || !是本单负责人(me, 现, org)) return 拒("这一单刚转走了，请刷新再看");
    if (丢了(现)) return 拒("项目已经丢单");
    if (!!(await 读订单(tx, p.id))?.noDeposit === noDeposit) return { ok: true };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, noDeposit }, update: { noDeposit } });
    await 记(tx, me, p, "finance-no-deposit", noDeposit ? "选了无定金" : "取消了无定金");
    return { ok: true };
  }));
  return r.ok ? 之后(me, p.id) : r;
}

export async function 确认订单(me: 操作人, projectId: string, x: { amount?: unknown; currency?: unknown; 看到的?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId, "负责人");
  if (!头.ok) return 头;
  const { p, org } = 头;
  const 挡 = await 改不了金额(me.id);
  if (挡) return 拒(挡);
  // 零金额（赠品样机）收；空着不当 0
  if (typeof x?.amount !== "number" || !Number.isFinite(x.amount) || x.amount < 0 || x.amount > 1e12) return 拒("订单金额要填 0 或更大的数");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const amount = 元(分(x.amount)), currency = x.currency;
  const r = await 头.写(() => 查完再写(async (tx): Promise<结果> => {
    const 现行 = await 找项目(tx, p.id);
    if (!现行 || !是本单负责人(me, 现行, org)) return 拒("这一单刚转走了，请刷新再看");
    if (丢了(现行)) return 拒("项目已经丢单");
    const f = await 读订单(tx, p.id);
    if (版of(f) !== x.看到的) return 拒(别人改过话);
    if (f?.cancelStatus === "已核") return 拒(已核取消话);
    if (f?.platformOrder) return 拒(平台单话);
    if (await 有合同(tx, 现行)) return 拒(取项目合同金额(现行).数 === 0 && !现行.result && !f?.orderConfirmAt ? 零合同话 : 有合同话);
    if (f?.orderConfirmAt) return 拒("已经确认过了，要改请财务退回");
    if (!(await 看全部(() => 事务里读("财务", "附件", tx).attachment.count({ where: 件条件(p.id) })))) return 拒("先传订单确认件");
    if (amount > 0) {
      const 低 = await 查低价(tx, p.id, 单笔(amount, currency), (f?.orderAmount ?? 0) > 0 ? 单笔(f!.orderAmount, f!.orderCurrency ?? currency) : null);
      if (低) return 拒(低);
    }
    await 写订单金额(tx, p.id, { orderAmount: amount, orderCurrency: currency }, { orderConfirmById: me.id, orderConfirmAt: 现在 });
    await 记(tx, me, p, "order-confirm", "以订单确认为准");
    return { ok: true };
  }));
  return r.ok ? 之后(me, p.id) : r;
}

const 原因字 = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 500) : "");
async function 告诉负责人(p: 项目, 话: string, 原因: string, key: string) {
  // 公海里的单不找原负责人；领走的人在卡上看原因
  if (p.pooledAt) return;
  try {
    await 发项目通知(p, [p.ownerId], { kind: "财务待办", title: `项目「${p.name}」${话}`, body: 原因, link: 到卡(p.id, 合同补充落点), key });
  } catch (e) {
    console.warn("[合同补充] 通知负责人没发出：", e);
  }
}

export async function 退回订单确认(me: 操作人, projectId: string, 原因: unknown, 看到的: unknown, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId, "财务");
  if (!头.ok) return 头;
  const { p } = 头, 因 = 原因字(原因);
  if (!因) return 拒("写一下为什么退回");
  // 看不到项目的财务按单办（公海、删了的单不办）；看得到的照原样
  const 盲 = await 看不到(p.id);
  const 写 = 盲 ? <T,>(fn: () => Promise<T>) => 按单办(me, 头.org, p.id, () => 看全部(fn)) : 头.写;
  const r = await 写(() => 查完再写(async (tx): Promise<结果> => {
    if (盲) {
      const 现 = await 找项目(tx, p.id);
      if (!现 || 现.pooledAt) return 拒(看不到项目话);
    }
    const f = await 读订单(tx, p.id);
    if (版of(f) !== 看到的 || !f?.orderConfirmAt) return 拒(别人改过话);
    // 金额留着，负责人改的时候带回框里
    const n = (await tx.entProjectFinance.updateMany({ where: { projectId: p.id, orderConfirmAt: f.orderConfirmAt }, data: 没确认 })).count;
    if (!n) return 拒(别人改过话);
    await 记(tx, me, p, "order-confirm-return", "退回了订单确认", 因);
    return { ok: true };
  }));
  if (!r.ok) return r;
  await 调平付款阶段(me, p.id);
  await 告诉负责人(p, "订单确认被财务退回", 因, `order-return:${p.id}:${现在.getTime()}`);
  return r;
}

/** 首份合同不设审批：只记日志、通知负责人，合同状态不动、不拦 */
export async function 请重传合同(me: 操作人, projectId: string, 原因: unknown, 看到的: unknown, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId, "财务");
  if (!头.ok) return 头;
  const { p } = 头, 因 = 原因字(原因);
  if (!因) return 拒("写一下为什么要重传");
  if (!(await 有首份合同(prisma, p))) return 拒("这一单还没有合同");
  const r = await 头.写(() => 查完再写(async (tx): Promise<结果> => {
    if (((await 最近一条(tx, p.id, ["contract-reupload"]))?.id ?? "") !== 看到的) return 拒(刚请过话);
    await 记(tx, me, p, "contract-reupload", "请重传合同", 因);
    return { ok: true };
  }));
  if (!r.ok) return r;
  await 告诉负责人(p, "的合同请重传", 因, `contract-reupload:${p.id}:${现在.getTime()}`);
  return { ok: true };
}
