/**
 * 改合同（T-1056 方案二之 4）：发起 → 财务审 → 上传签好件生效。服务端专用，权限在这里判。
 * 状态只按 states.ts 的 变更走向 走，写库一律 updateMany 带原状态：改到 0 行 = 别人先点了。等审时合同行不动，金额照旧用原来的。
 */
import { 事务里读, 读项目 } from "@/lib/pack-read";
import { 变更卡落点 } from "@/lib/project/contract-card";
import { 到卡 } from "@/lib/project/proof-card";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import type { Prisma } from "@/generated/prisma";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { 存附件 } from "@/lib/attachments";
import { 不收说明, 规整文件名, 超限说明, 每条最多 } from "@/lib/attachment-rules";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { notify } from "@/lib/enterprise/notify";
import { 读附言, 附言尾 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 能编辑项目, 是系统管理员 } from "@/lib/enterprise/permissions";
import { 合同写, 凭证写, 看全部 } from "@/lib/team-scope";
import { 记操作 } from "@/lib/pack-write/notice";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 已取消项目 } from "@/lib/project/finance-board/states";
import { 钱没变, 连带提示, 跟着办的事, 看不全提示, 丢单话 } from "@/packs/finance/lib/board/change-guard";
import { 签订合同已完成, 丢了 } from "@/lib/project-core/nodes";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 能看合同, type 合同操作人 } from "@/lib/project/contracts-db";
import { 规整合同, 合计合同, 取项目合同金额, 两位, 变成混币, 减款混币话 } from "@/lib/project-core/contracts";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 不能发起话, 先撤结算话 } from "@/lib/project-core/contract-words";
import { 调平付款阶段, 后来签过加款 } from "@/packs/finance/lib/board/stage-db";
import type { 加回标记 } from "@/lib/pack-slots";
import { 查低价 } from "@/packs/finance/lib/board/price-db";
import { 按身份写, 按单办, 看不到 } from "@/packs/finance/lib/board/write";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { 能走, 变更走向, 变更种类们, 金额改过话, type 变更状态 } from "@/lib/project/finance-board/states";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";

const prisma = 包库("财务");

export const 没开话 = "改合同还没打开";
export { 不能发起话, 先撤结算话 };
export const 不能审话 = "只有财务（财务发起的由另一位财务或系统管理员）能审";
export const 不能审自己话 = "自己发起的不能自己审";
export const 已有在走话 = "这份合同已经有一份变更在走，要改先撤回";
export const 没签完话 = "「签订合同」还没完成，直接改合同就行，不用发起变更";
export const 被抢话 = "刚有人处理过这一份，刷新看看";

type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });
type 结果 = { ok: true; id: string; status: 变更状态; 提示?: string[]; 作废?: true } | 错;

export { 签订合同已完成, 丢了, 丢单话 };

export const 项目选 = { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, result: true, exceptionCategoryId: true, phase: true, node: true, settleStatus: true, ...合同格列, currency: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } satisfies Prisma.ProjectSelect;
export type 项目 = Prisma.ProjectGetPayload<{ select: typeof 项目选 }>;
export const 看项目 = (p: 项目) => ({ ...p, 已加入: p.members.map((m) => m.userId) });

async function 开头(): Promise<错 | { org: 组织 }> {
  if (!财务板块开着()) return 拒(没开话);
  // 生效要写合同行；多合同没开时合同金额取项目那一格，这条路不接
  if (!多合同开着()) return 拒("要先打开「多合同」才能走改合同");
  await 视图写拦("EntContractChange");
  const org = await 权限组织();
  return org ? { org } : 拒(没开话);
}
/** 负责人走自己的写权限；财务、系统管理员写新表要放行 */
export const 是负责人 = (me: 合同操作人, p: 项目, org: 组织) => me.id === p.ownerId && 能编辑项目(me, p, org);
export const 能发起 = (me: 合同操作人, p: 项目, org: 组织) => 能看合同(me, org, 看项目(p)) && (是负责人(me, p, org) || 能办("财务", me, org) || 是系统管理员(me, org));
async function 写新表<T>(me: 合同操作人, org: 组织, 项目id: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  // 项目不在了的不包：里面自己回大白话，一行不写
  const 在 = 项目id && 能办("财务", me, org) && (await 读项目("财务").project.findFirst({ where: { id: 项目id, deletedAt: null }, select: { id: true } }));
  return 在 ? 按身份写("财务", me, org, fn, [在.id]) : fn();
}
/** 只带变更编号的入口：先认出是哪个项目 */
const 变更的项目 = async (id: string) => (await prisma.entContractChange.findUnique({ where: { id: String(id ?? "") }, select: { projectId: true } }))?.projectId;

/** 这份变更通过、生效以后的合同行长什么样（算连带提示、差多少用） */
export function 改后合同们<T extends { id: string; contractNo: string | null; kind: string; amount: number; currency: string; status: string; projectId: string }>(合同们: T[], c: { id: string; kind: string; contractId: string | null; projectId: string; newAmount: number | null; newCurrency: string | null }) {
  if (c.kind === "补充协议") return [...合同们, { id: c.id, contractNo: null, kind: "补充协议", status: "生效", projectId: c.projectId, amount: c.newAmount!, currency: c.newCurrency! }];
  return 合同们.map((x) => (x.id !== c.contractId ? x : c.kind === "作废" ? { ...x, status: "作废" } : { ...x, amount: c.newAmount!, currency: c.newCurrency! }));
}

type 知会 = { projectId: string; name: string; ownerId: string | null; byUserId: string };
/** 写完再发（事务外）。发起 → 财务；同意、拒绝 → 发起人和项目负责人；待重审 → 这两位加财务（该财务再审）。正文不带金额 */
async function 通知变更(org: 组织, id: string, 状态: 变更状态, 知: 知会, 现在: Date, 附言 = "") {
  const 发起 = 状态 === "待审";
  const 话 = 发起 ? "合同变更等财务审" : 状态 === "已同意" ? "合同变更财务同意了，签好后请上传" : 状态 === "已拒绝" ? "合同变更财务没同意" : "签好件金额和审过的不同，回财务重审";
  const 办的 = [知.byUserId, 知.ownerId];
  // 上一轮等审的那条办完了（T-1237）
  await 标这些已读({ 前缀: ["待审", "待重审"].filter((s) => s !== 状态).map((s) => `contract-change:${id}:${s}:`) });
  // 财务先过「能看项目」；办这件事的两位照旧不筛
  const 财 = 发起 || 状态 === "待重审" ? await 财务收件(org, 指定人们("财务", org), 知.projectId, 现在) : [];
  const 收 = 发起 ? 财.filter((u) => u !== 知.byUserId) : 状态 === "待重审" ? [...new Set([...财, ...办的])] : 办的;
  const n = { kind: "合同变更", title: `${话}：${知.name}`, link: 到卡(知.projectId, 变更卡落点), key: `contract-change:${id}:${状态}:${现在.getTime()}`, ...(附言 ? { body: 附言尾(通知文字打码(附言)).trim() } : {}) };
  // 等财务审的两态：进得了财务页的直达待办页签；结果类通知照旧去项目页
  if (!发起 && 状态 !== "待重审") return void (await 发项目通知({ id: 知.projectId, ownerId: 知.ownerId }, 收, n));
  for (const 组 of 按财务页分(org, 收.filter((x): x is string => !!x), n.link, "待办", `合同:${id}`)) await 发项目通知({ id: 知.projectId, ownerId: 知.ownerId }, 组.人们, { ...n, link: 组.link });
}
const 知of = (p: 项目, byUserId: string): 知会 => ({ projectId: p.id, name: p.name, ownerId: p.ownerId, byUserId });

async function 记日志(tx: 包库型<"财务">, me: 合同操作人, action: string, p: { id: string; name: string }, 摘要: string, detail: unknown) {
  await 记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${摘要}（${p.name}）`, detail: JSON.stringify(detail) });
}

export type 发起提交 = { kind?: string; contractId?: string | null; amount?: number; currency?: string; contractNo?: string | null; reason?: string };

/** 发起：改金额（可增可减）、补充协议（增减额）、作废。老单只在项目上填过金额的，先把那格补成一份主合同 */
export async function 发起变更(me: 合同操作人, projectId: string, x: 发起提交, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const kind = String(x?.kind ?? "");
  if (!(变更种类们 as readonly string[]).includes(kind)) return 拒("变更种类要选一个");
  const reason = String(x.reason ?? "").trim().slice(0, 500);
  if (!reason) return 拒("要写为什么改");
  let 新: { amount: number; currency: string; contractNo: string | null } | null = null;
  if (kind !== "作废") {
    const 好 = 规整合同({ kind: kind === "补充协议" ? "补充协议" : "主合同", amount: x.amount, currency: x.currency, contractNo: x.contractNo });
    if ("error" in 好) return 拒(好.error);
    新 = 好;
  }
  const org = 头.org;
  let 知: 知会 | undefined;
  const 结 = await 写新表(me, org, String(projectId ?? ""), () => 合同写(() => 查完再写(async (tx): Promise<结果> => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
    if (!p || p.deletedAt) return 拒("这个项目已经不在了，刷新看看");
    if (!能发起(me, p, org)) return 拒(不能发起话);
    if (丢了(p)) return 拒(丢单话);
    if (!签订合同已完成(p)) return 拒(没签完话);
    if (p.settleStatus === "已确认") return 拒(先撤结算话);
    let 合同们 = await 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    let 目标 = kind === "补充协议" ? null : (x.contractId ? 合同们.find((c) => c.id === x.contractId) : undefined);
    if (!合同们.length) {
      const 格 = 取项目合同金额(p).数;
      if (格 == null || 格 <= 0) return 拒("这一单还没录过合同金额，直接录合同就行");
      // 要在补主合同之前判：写了再回错误不一定回滚
      const 虚 = { id: "", contractNo: null, kind: "主合同", amount: 两位(格), currency: 合同格币种(p), status: "生效", projectId: p.id };
      if (kind === "补充协议" && 变成混币(合计合同([虚], p), 合计合同(改后合同们([虚], { id: "", kind, contractId: null, projectId: p.id, newAmount: 新!.amount, newCurrency: 新!.currency }), p))) return 拒(减款混币话);
      // 同样要在补主合同之前比参考底价（拒绝了一行不写）
      const 低虚 = await 查低价(tx, p.id, 合计合同(改后合同们([虚], { id: "new", kind, contractId: "", projectId: p.id, newAmount: 新?.amount ?? null, newCurrency: 新?.currency ?? null }), p).分币种, 合计合同([虚], p).分币种);
      if (低虚) return 拒(低虚);
      const 补 = await tx.entProjectContract.create({ data: { projectId: p.id, kind: "主合同", amount: 两位(格), currency: 合同格币种(p), createdById: me.id } });
      await 记日志(tx, me, "contract-create", p, "发起变更前把项目上的合同金额补成一份主合同", { 合同: 补.id, amount: 补.amount, currency: 补.currency });
      合同们 = [补];
      if (kind !== "补充协议") 目标 = 补;
    }
    if (kind !== "补充协议" && (!目标 || 目标.status !== "生效")) return 拒("要选一份生效中的合同");
    if (kind === "改金额" && 目标!.kind === "主合同" && 新!.amount < 0) return 拒("主合同金额要大于 0");
    if (kind === "改金额" && 目标!.amount === 新!.amount && 目标!.currency === 新!.currency) return 拒("金额和现在一样，没有要改的");
    if (目标 && (await tx.entContractChange.findFirst({ where: { contractId: 目标.id, status: { in: ["待审", "已同意", "待重审"] } }, select: { id: true } }))) return 拒(已有在走话);
    const 改后 = 改后合同们(合同们, { id: "", kind, contractId: 目标?.id ?? null, projectId: p.id, newAmount: 新?.amount ?? null, newCurrency: 新?.currency ?? null });
    if (变成混币(合计合同(合同们, p), 合计合同(改后, p))) return 拒(减款混币话);
    // 发起时就比一次，早点告诉人（T-1056）
    const 低 = await 查低价(tx, p.id, 合计合同(改后, p).分币种, 合计合同(合同们, p).分币种);
    if (低) return 拒(低);
    const r = await tx.entContractChange.create({ data: { projectId: p.id, contractId: 目标?.id ?? null, kind, oldAmount: 目标?.amount ?? null, oldCurrency: 目标?.currency ?? null, newAmount: 新?.amount ?? null, newCurrency: 新?.currency ?? null, contractNo: 新?.contractNo ?? null, reason, byUserId: me.id } });
    await 记日志(tx, me, "contract-change-start", p, `发起合同变更（${kind}）`, { 变更: r.id, 原因: reason });
    知 = 知of(p, me.id);
    return { ok: true, id: r.id, status: "待审", 提示: await 连带提示(tx, p.id, 合计合同(合同们, p), 合计合同(改后合同们(合同们, r), p)) };
  })));
  if (结.ok) await 通知变更(org, 结.id, 结.status, 知!, 现在);
  return 结;
}

const 取变更 = (tx: 包库型<"财务">, id: string) => tx.entContractChange.findUnique({ where: { id: String(id ?? "") }, include: { project: { select: 项目选 } } });
/** 带原状态改；0 行 = 别人先点了 */
async function 转(tx: 包库型<"财务">, c: { id: string; status: string }, 到: 变更状态, data: Prisma.EntContractChangeUncheckedUpdateManyInput): Promise<boolean> {
  if (!能走(变更走向, c.status, 到)) return false;
  return (await tx.entContractChange.updateMany({ where: { id: c.id, status: c.status }, data: { ...data, status: 到 } })).count === 1;
}

/** 发起变更的人停用了、打不开这个项目、或打得开但看不到合同（换了负责人）：TA 撤不了，同一份合同又不让再发起，所以现任负责人能撤（T-1614） */
export const 发起人不在了 = async (db: Pick<包库型<"财务">, "user" | "project" | "projectNodeLog">, org: 组织, p: 项目, byUserId: string): Promise<boolean> => {
  const u = org.成员.has(byUserId) ? await 事务里读("财务", "人员", db).user.findUnique({ where: { id: byUserId }, select: { id: true, role: true } }) : null;
  return !u || !能看合同(u, org, 看项目(p)) || !(await 打得开项目(u, org, p.id, db));
};

/** 撤回（没生效前都能撤）：只有发起人本人或系统管理员（财务要挡别人的用「拒绝」）；发起人停用或打不开这个项目了，现任负责人也能撤（T-1614）。看到的状态 = 界面上那一刻的状态，对不上就是别人先处理了 */
export async function 撤回变更(me: 合同操作人, changeId: string, 看到的: 变更状态, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const org = 头.org;
  let 白签: 知会 | null = null;
  const 果 = await 写新表(me, org, await 变更的项目(changeId), () => 查完再写(async (tx): Promise<结果> => {
    const c = await 取变更(tx, changeId);
    if (!c || c.project.deletedAt) return 拒("这份变更已经不在了，刷新看看");
    const p = c.project;
    if (!能看合同(me, org, 看项目(p)) || !(me.id === c.byUserId || 是系统管理员(me, org) || (me.id === p.ownerId && (await 发起人不在了(tx, org, p, c.byUserId))))) return 拒("只有发起人或系统管理员能撤回");
    if (c.status !== 看到的 || !(await 转(tx, c, "已撤回", { withdrawnById: me.id, withdrawnAt: 现在 }))) return 拒(被抢话);
    await 记日志(tx, me, "contract-change-withdraw", p, "撤回了合同变更", { 变更: c.id });
    白签 = c.status === "已同意" ? 知of(p, c.byUserId) : null;
    return { ok: true, id: c.id, status: "已撤回" };
  }));
  if (果.ok) await 标这些已读({ 前缀: [`contract-change:${果.id}:`] });
  // 财务同意过、发起人和负责人都收过「签好后请上传」：没动手的那位可能还在找客户签（T-1548）
  const 知 = 白签 as 知会 | null;
  if (果.ok && 知) await 发项目通知({ id: 知.projectId, ownerId: 知.ownerId }, [...new Set([知.byUserId, 知.ownerId])].filter((u) => u !== me.id), { kind: "合同变更", title: `合同变更已撤回，不用签了：${知.name}`, link: 到卡(知.projectId, 变更卡落点), key: `contract-change:${果.id}:已撤回:${现在.getTime()}` });
  return 果;
}

/** 财务同意 / 拒绝（拒绝写原因）。待审、待重审都在这里审 */
export async function 审变更(me: 合同操作人, changeId: string, x: { 同意: boolean; 原因?: string; 附言?: string; 看到的: 变更状态; 看到的钱?: { 金额?: number | null; 币种?: string | null } }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const org = 头.org;
  const 原因 = String(x?.原因 ?? "").trim().slice(0, 500);
  if (!x.同意 && !原因) return 拒("不同意要写原因");
  const 到: 变更状态 = x.同意 ? "已同意" : "已拒绝";
  let 知: 知会 | undefined, 附言 = "";
  const 结 = await 写新表(me, org, await 变更的项目(changeId), () => 查完再写(async (tx): Promise<结果> => {
    const c = await 取变更(tx, changeId);
    if (!c || c.project.deletedAt) return 拒("这份变更已经不在了，刷新看看");
    if (!(能办("财务", me, org) || 是系统管理员(me, org)) || !能看合同(me, org, 看项目(c.project))) return 拒(不能审话);
    if (c.byUserId === me.id) return 拒(不能审自己话);
    // 丢单的只拦同意：以前卡住的旧单要能「不同意」收掉（T-1395）
    if (x.同意 && 丢了(c.project)) return 拒(丢单话);
    if (x.同意 && 已取消项目(c.project)) return 拒("订单已取消，不能同意，点不同意结掉");
    // 同意时可附一句（不同意走必填的原因）
    const 附 = 读附言(x.同意 ? x.附言 : "");
    if (!附.ok) return 拒(附.error);
    附言 = 附.附言;
    // 待重审认的是签回金额，会再变、状态不变：同意时带页面上看到的数
    if (x.同意 && c.status === "待重审" && (x.看到的钱?.金额 !== c.newAmount || x.看到的钱?.币种 !== c.newCurrency)) return 拒(金额改过话);
    if (x.同意) {
      const 们 = await 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId: c.projectId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
      const 低 = await 查低价(tx, c.projectId, 合计合同(改后合同们(们, c), c.project).分币种, 合计合同(们, c.project).分币种);
      if (低) return 拒(低);
    }
    // 已同意的不能再审（已同意 → 已拒绝 不在走向表里）
    if (c.status !== x.看到的 || !(await 转(tx, c, 到, { reviewedById: me.id, reviewedAt: 现在, reviewNote: 附言 || 原因 || null }))) return 拒(被抢话);
    await 记日志(tx, me, "contract-change-review", c.project, x.同意 ? "同意了合同变更" : "没同意合同变更", { 变更: c.id, 原因, ...(附言 ? { 附言 } : {}) });
    知 = 知of(c.project, c.byUserId);
    return { ok: true, id: c.id, status: 到 };
  }));
  if (结.ok) await 通知变更(org, 结.id, 结.status, 知!, 现在, 附言);
  return 结;
}

/** 上传签好件：签回的金额、币种和审过的一样就生效；不一样转待重审（签好件留着）。作废不用填金额 */
export async function 传签好件(me: 合同操作人, changeId: string, x: { amount?: number; currency?: string; 文件: { name: string; mime: string; 字节: Uint8Array } }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const org = 头.org;
  const 名 = 规整文件名(x.文件.name);
  const 超 = 超限说明(名, x.文件.字节.byteLength);
  if (超) return 拒(超);
  let 知: 知会 | undefined, 项目号 = "", 标记: 加回标记 = {}, 没改钱 = false, 要办: string[] = [];
  // 看不到项目的财务按单办：段里读全，合计按全部合同算；只认财务已同意、还没传的这一份，公海单不办
  const 单号 = await 看全部(() => 变更的项目(changeId));
  const 盲 = !!单号 && 能办("财务", me, org) && (await 看不到(单号));
  const 写 = <T,>(fn: () => Promise<T>) => (盲 ? 按单办(me, org, 单号!, () => 看全部(fn)) : 写新表(me, org, 单号, fn));
  const 结 = await 写(() => 合同写(() => 凭证写(() => 查完再写(async (tx): Promise<结果> => {
    const c = await 取变更(tx, changeId);
    if (!c || c.project.deletedAt) return 拒("这份变更已经不在了，刷新看看");
    const p = c.project;
    if (盲 && p.pooledAt) return 拒("这份变更已经不在了，刷新看看");
    项目号 = p.id;
    if (!能发起(me, p, org)) return 拒("只有项目负责人或财务能上传签好件");
    if (丢了(p)) return 拒(丢单话);
    // 取消（纠纷取消、作废）不撤已同意的，在这里拦；放在丢单后面，丢单还是原来那句。取消撤回后能接着传（T-1880）
    if (已取消项目(p)) return 拒("订单已取消，这份改合同不再生效");
    if (c.status !== "已同意") return 拒(c.status === "待审" || c.status === "待重审" ? "财务还没同意，同意以后再传" : 被抢话);
    if (p.settleStatus === "已确认") return 拒(先撤结算话);
    const 说明 = 不收说明(名, x.文件.mime, { projectId: p.id });
    if (说明) return 拒(说明);
    if ((await 事务里读("财务", "附件", tx).attachment.count({ where: { projectId: p.id } })) >= 每条最多) return 拒(`一条最多挂 ${每条最多} 个附件，先删掉几个不要的`);
    const 签额 = c.kind === "作废" ? null : typeof x.amount === "number" && Number.isFinite(x.amount) ? 两位(x.amount) : Number.NaN;
    if (Number.isNaN(签额) || (签额 !== null && !x.currency)) return 拒("要填签好件上的金额和币种");
    const 目标 = c.contractId ? await 事务里读("财务", "金额", tx).entProjectContract.findUnique({ where: { id: c.contractId } }) : null;
    // 发起那一刻的金额变了（管理员撤过、别处改过）就不能照旧生效
    if (c.contractId && (!目标 || 目标.status !== "生效" || 目标.amount !== c.oldAmount || 目标.currency !== c.oldCurrency)) return 拒("这份合同发起以后又变过了，请撤回后重新发起");
    if (目标 && 目标.amount < 0 && (c.kind === "作废" || (c.newAmount ?? 目标.amount) > 目标.amount)) 标记 = { 加回: true, 后有加款: await 后来签过加款(tx, 目标) };
    const 不同 = 签额 !== null && (签额 !== c.newAmount || x.currency !== c.newCurrency);
    const 到: 变更状态 = 不同 ? "待重审" : "已生效";
    const 合同们of = () => 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    const 原们 = await 合同们of(), 原 = 合计合同(原们, p);
    // 要在 转() 之前判：写了再回错误不一定回滚
    if (变成混币(原, 合计合同(改后合同们(原们, { ...c, newAmount: 签额, newCurrency: x.currency ?? null }), p))) return 拒(减款混币话);
    if (!不同) {
      const 低 = await 查低价(tx, p.id, 合计合同(改后合同们(原们, { ...c, newAmount: 签额, newCurrency: x.currency ?? null }), p).分币种, 原.分币种);
      if (低) return 拒(低);
    }
    if (!(await 转(tx, c, 到, { signedAmount: 签额, signedCurrency: 签额 === null ? null : x.currency!, ...(不同 ? { newAmount: 签额, newCurrency: x.currency!, ...(c.askedAmount === null && c.signedAmount === null ? { askedAmount: c.newAmount, askedCurrency: c.newCurrency } : {}) } : { effectiveById: me.id, effectiveAt: 现在 }) }))) return 拒(被抢话);
    let 合同号 = c.contractId;
    let 提示: string[] = [];
    if (!不同) {
      if (c.kind === "补充协议") 合同号 = (await tx.entProjectContract.create({ data: { projectId: p.id, kind: "补充协议", contractNo: c.contractNo, amount: c.newAmount!, currency: c.newCurrency!, createdById: me.id } })).id;
      else if (c.kind === "作废") await tx.entProjectContract.update({ where: { id: c.contractId! }, data: { status: "作废", voidedAt: 现在, voidedById: me.id } });
      else await tx.entProjectContract.update({ where: { id: c.contractId! }, data: { amount: c.newAmount!, currency: c.newCurrency!, ...(c.contractNo ? { contractNo: c.contractNo } : {}) } });
      if (合同号 !== c.contractId) await tx.entContractChange.update({ where: { id: c.id }, data: { contractId: 合同号 } });
      // 应收变了，之前财务点过的「收齐」不作数，要重新点
      const 现 = 合计合同(await 合同们of(), p);
      没改钱 = 钱没变(原, 现);
      if (!没改钱) await tx.entProjectFinance.updateMany({ where: { projectId: p.id }, data: { actualSettledById: null, actualSettledAt: null, actualSettledNote: null } });
      提示 = await 连带提示(tx, p.id, 原, 现);
      要办 = 跟着办的事(提示);
      // 提示里带算出来的金额，不给看不到项目的人
      if (盲 && 提示.length) 提示 = [看不全提示];
    }
    // 版本号按这份合同累计；补充协议还没生效时没有合同号，先按这份变更数，生效时把前几版挂到新合同上
    const 版 = (await 事务里读("财务", "附件", tx).attachment.count({ where: { projectId: p.id, OR: [{ contractChangeId: c.id }, ...(合同号 ? [{ contractId: 合同号, contractChangeId: { not: null } }] : [])] } })) + 1;
    if (合同号) await tx.attachment.updateMany({ where: { contractChangeId: c.id, contractId: null }, data: { contractId: 合同号 } });
    // 签好件带 contractChangeId = 含合同金额：附件列表和按编号打开只给能看合同的人（api/attachments/access.ts 签好件看不了）
    await 存附件(tx, { 挂在: { projectId: p.id, contractId: 合同号, contractVersion: 版, contractChangeId: c.id } as unknown as { projectId: string }, name: 名, mime: x.文件.mime, 字节: x.文件.字节, userId: me.id });
    await 记日志(tx, me, "contract-change-signed", p, 不同 ? "传了签好件，金额和审过的不同，回财务重审" : "传了签好件，合同变更生效", { 变更: c.id, 版, 金额: 签额, 币种: x.currency ?? null, ...(提示.length ? { 提示 } : {}) });
    知 = 知of(p, c.byUserId);
    return { ok: true, id: c.id, status: 到, 提示, ...(c.kind === "作废" ? { 作废: true as const } : {}) };
  }))));
  if (结.ok && 结.status === "已生效" && !没改钱) await 调平付款阶段(me, 项目号, 标记);
  if (结.ok && 结.status === "待重审") await 通知变更(org, 结.id, 结.status, 知!, 现在);
  // 生效以后要财务接着办的（多收、发票、提成）：审的时候看过，签回来生效隔了几天，再告诉一次（T-1569）；自己传的页面上当场写着
  if (结.ok && 结.status === "已生效" && 要办.length) {
    const 财 = (await 财务收件(org, 指定人们("财务", org), 知!.projectId, 现在)).filter((u) => u !== me.id);
    if (财.length) await 发项目通知({ id: 知!.projectId, ownerId: 知!.ownerId }, 财, { kind: "合同变更", title: `${结.作废 ? "合同作废了" : "合同改好了"}，${要办.join("，")}：${知!.name}`, link: 到卡(知!.projectId, 变更卡落点), key: `contract-change-after:${结.id}` });
  }
  return 结;
}
