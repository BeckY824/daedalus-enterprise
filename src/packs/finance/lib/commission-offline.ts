/**
 * 企业版项目「提成已线下结清」标记（E-564 第 1 条，选做法 A）。
 *
 *   - 背景：老单补上底价后，系统会按底价固定一笔实际提成，可能和当年线下已发的提成重复。标了的项目 固定实际提成（commission-db.ts）直接不固定，
 *     底价照样能填、照样存；提成卡写「提成已线下结清，不在系统计提」，AI 查提成表不列这些项目，项目合并时标记跟着留下的项目走
 *   - 谁能标 / 撤销：只有系统管理员（业务角色判，permissions.ts 是系统管理员）。销售、总管理以外的都拒绝；服务端判，界面不摆只是提示
 *   - 已经固定了实际提成的项目不能再标（要改金额走「更正」）；撤销 = 清掉两列，之后再填底价 / 赢单照常固定
 *   - 留痕：标、撤销各写一条操作日志（AuditLog entity Project，action commission-offline / commission-offline-undo），和改项目同一个事务
 *   - 存量：scripts/ent-commission-offline-mark.ts 按名单一次性打标；不进编辑项目、导入、批量
 */
import { 改项目们 } from "@/lib/pack-write/project";
import { 记操作, 改通知们, 查一条通知 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目, 读人员 } from "@/lib/pack-read";
import { 查完再写 } from "@/lib/check-then-write";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 看全部, 结算写 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 负责人和上级 } from "@/lib/project-core/org-core";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { notify } from "@/lib/enterprise/notify";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 固定实际提成, 算固定, 提醒补底价, 补底价键, 能判待判定, 待判定的人们 } from "@/packs/finance/lib/commission-db";
import { 是交付 } from "@/lib/project-core/nodes";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 结算状态值, 订单展示金额 } from "@/lib/project/order-amount";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 分段查 } from "@/lib/sql-chunk";
import { 没固定原因, 公式补齐了话, 没确认时说 } from "@/lib/project-core/settle-words";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 在财务名单 } from "@/lib/project-core/finance-board/people";

const 不在话 = "这个项目已经不在了，刷新看看";

type 结果 = { ok: true; 变了: boolean; customerId?: string } | { ok: false; error: string };

import { 线下结清动作, 撤销线下结清动作 } from "@/lib/project-core/settle-words";
export { 线下结清动作, 撤销线下结清动作 };
import { 到卡, 提成落点 } from "@/lib/project/proof-card";
import { 只有系统管理员能标话, 只有财务能判话 } from "@/lib/project-core/commission-offline-words";

const prisma = 包库("财务");

export { 线下结清文案, 只有系统管理员能标话, 待判定文案, 只有财务能判话 } from "@/lib/project-core/commission-offline-words";
export const 判待判定线下动作 = "commission-pending-offline";
export const 判待判定系统算动作 = "commission-pending-system";

/** 界面上标成已线下结清后不用再补底价：这个项目没读的补底价提醒一起标为已读（T-0750）。存量打标脚本不做这一步；历史留存划转（T-0219）打标时也调 */
export const 补底价提醒标已读 = (tx: Pick<包库型<"财务">, "entNotice">, projectId: string, 现在: Date) =>
  改通知们("财务", tx, { dedupeKey: 补底价键(projectId), readAt: null }, { readAt: 现在 });

/** 标 / 撤销「提成已线下结清」。权限、已固定拦截、操作日志都在这里（服务端） */
export async function 标提成已线下结清(me: 谁 & { name: string }, projectId: string, 标: boolean, 现在: Date = new Date()): Promise<结果> {
  if (!有规矩("财务")) return { ok: false, error: "提成是企业版的功能" };
  await 视图写拦("Project.commissionOffline");
  const org = await 权限组织();
  if (!是系统管理员(me, org)) return { ok: false, error: 只有系统管理员能标话 };
  return 查完再写(async (tx) => {
    const p = await 看全部(() => 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, customerId: true, phase: true, deletedAt: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } }));
    if (!p || p.deletedAt) return { ok: false as const, error: 不在话 };
    if ((p.commissionOfflineSettledAt !== null) === 标) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 异常状态也放行标线下结清（M-提成-04：两种都是「不计」，不冲突；改回进程后仍按线下结清不计）
    if (标) {
      const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true } });
      if (c?.fixedAt) return { ok: false as const, error: "这个项目的实际提成已经固定了，不能标线下结清（要改金额请用「更正」）" };
    }
    const 改 = await 看全部(() => 改项目们("财务", tx, { id: p.id, commissionOfflineSettledAt: 标 ? null : { not: null } }, { commissionOfflineSettledAt: 标 ? 现在 : null, commissionOfflineSettledById: 标 ? me.id : null, ...(标 ? { commissionOfflinePendingAt: null } : {}) }));
    if (!改.count) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 撤销时：已在订单、底价也填了的，当场按系统规则补固定（否则再存同一个底价会「没变」直接返回、进订单也不会再走，一直卡在预估）
    const 补固定 = !标 && p.phase === "订单" ? await 固定实际提成(tx, p.id) : false;
    // 标着的时候没催过底价，撤了照常催（T-0750）：不在订单、有底价、发过的 提醒补底价 自己判掉
    if (!标) await 提醒补底价(tx, p.id, { 补发: true });
    else await 补底价提醒标已读(tx, p.id, 现在);
    await 记操作("财务", tx, {
        userId: me.id, userName: me.name, action: 标 ? 线下结清动作 : 撤销线下结清动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」${标 ? "标为提成已线下结清（不在系统计提）" : "撤销提成已线下结清"}`,
        detail: JSON.stringify({ 提成已线下结清: 标, 负责人: p.ownerId, ...(标 && p.commissionOfflinePendingAt ? { 原待判定: p.commissionOfflinePendingAt.toISOString() } : {}), ...(标 ? {} : { 原标记时刻: p.commissionOfflineSettledAt?.toISOString() ?? null, 补固定 }) }),
      });
    return { ok: true as const, 变了: true, customerId: p.customerId };
  });
}

/**
 * 「待判定」（E-566 第三态）：还在推进的老订单打的，不阻断、不算默认提成、不固定实际提成（固定实际提成 跳过）；
 * 结局推到交付结清那刻（lib/project/db.ts 改节点，事务提交后）提醒财务（待判定的人们），点进去在提成卡上选：
 *   - 线下已结清 → 改成「提成已线下结清」（SettledAt / ById 写上、待判定清掉）；
 *   - 系统算 → 去掉标记，当场按系统规则固定实际提成（底价已填才固定，没填就留着等负责人填了再固定）。
 * 只有财务和系统管理员能选，服务端判；每次改写一条操作日志，和改项目同一个事务
 */
export async function 待判定结清提醒(p: { id: string; name: string; ownerId: string; pendingAt: Date }): Promise<void> {
  try {
    const org = await 读组织();
    if (!org) return;
    await notify(await 待判定的人们(org, p.id), {
      kind: "提成待判定",
      title: `项目「${p.name}」已交付结清，请确认提成是线下已结清还是系统算`,
      body: "这个老订单当时标了「提成待判定」，现在结清了：请在项目的提成卡上选「线下已结清」或「系统算」。",
      link: 到卡(p.id, 提成落点),
      // 按项目 id + 这次打待判定的时刻去重：同一次标记下退回再结清只发一条；重新打标 / 合并带来新的待判定会再提醒
      key: `commission-pending:${p.id}:${p.pendingAt.getTime()}`,
    });
  } catch { /* 通知不能连累推进结局 */ }
}

/**
 * 以前发给销售管理、现在打不开这个项目的人点进来（T-1486）：回现在由谁判（名字）。
 * 不是这种情况（没收过提醒、已经判过、自己就能判）回 null，页面照原样
 */
export async function 待判定改由谁办(meId: string, projectId: string): Promise<string[] | null> {
  if (!有规矩("财务")) return null;
  const 收过 = await 查一条通知("财务", prisma, { where: { userId: meId, dedupeKey: { startsWith: `commission-pending:${projectId}:` } }, select: { id: true } });
  if (!收过) return null;
  const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { ownerId: true, deletedAt: true, commissionOfflinePendingAt: true, commissionOfflineSettledAt: true } }));
  const org = await 读组织();
  if (!org || !p || p.deletedAt || !p.commissionOfflinePendingAt || p.commissionOfflineSettledAt) return null;
  if (能判待判定({ id: meId, role: "" }, org)) return null;
  const 们 = await 待判定的人们(org, projectId);
  const users = await 分段查(们, (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { name: true } }));
  return users.map((u) => u.name);
}

export type 判定选择 = "线下" | "系统算";
type 判了项目 = { id: string; name: string; ownerId: string; pendingAt: Date };
export const 已判过话 = "这个项目已经不是「提成待判定」了，刷新看看";
/** 系统管理员也能选：不在财务名单的人选的，不说是谁 */
const 结果说法 = (选: 判定选择, 哪些: string, 财务: boolean) => `${财务 ? "财务确认" : ""}${哪些}提成${选 === "线下" ? "已在线下结清，不在系统计提" : "按系统规则算"}。`;

export async function 判待判定提成(me: 谁 & { name: string }, projectId: string, 选: 判定选择, 现在: Date = new Date(), /** 批量：通知不在这里发，交回给调用方合并（T-1488） */ 收判了?: (p: 判了项目) => void): Promise<结果 & { 固定了?: boolean; 提示?: string }> {
  if (!有规矩("财务")) return { ok: false, error: "提成是企业版的功能" };
  if (选 !== "线下" && 选 !== "系统算") return { ok: false, error: "请选「线下已结清」或「系统算」" };
  await 视图写拦("Project.commissionPending");
  const org = await 权限组织();
  let 判了: 判了项目 | undefined;
  // 财务的业务角色常是只读管理员：同结算那套放行（结算写：只放 Project / EntCommission），身份在里面按 能判待判定 判
  const 果 = await 结算写(() => 查完再写((tx) => 看全部(async () => {
    判了 = undefined;
    const p = await 看全部(() => 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: { deletedAt: true, currency: true, settleCurrency: true, settleStatus: true, settleAmount: true, id: true, name: true, ownerId: true, customerId: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } }));
    if (!p || p.deletedAt) return { ok: false as const, error: 不在话 };
    if (!能判待判定({ id: me.id, role: me.role ?? "" }, org)) return { ok: false as const, error: 只有财务能判话 };
    // 财务名单里的人不一定打得开这个项目（直接调接口）：打不开的回和不在了同一句
    if (!(await 打得开项目({ id: me.id, role: me.role ?? "" }, org, p.id, tx))) return { ok: false as const, error: 不在话 };
    if (!p.commissionOfflinePendingAt || p.commissionOfflineSettledAt) return { ok: false as const, error: 已判过话 };
    if (!是交付(p.result)) return { ok: false as const, error: "项目还没交付结清，结清后再判定" };
    const 改 = await 看全部(() => 改项目们("财务", tx, { id: p.id, commissionOfflinePendingAt: { not: null }, commissionOfflineSettledAt: null }, { commissionOfflinePendingAt: null, ...(选 === "线下" ? { commissionOfflineSettledAt: 现在, commissionOfflineSettledById: me.id } : {}) }));
    if (!改.count) return { ok: true as const, 变了: false, customerId: p.customerId };
    // 系统算：标记去掉后当场固定（底价没填 = 不固定，等负责人填了底价再固定）
    const 固定了 = 选 === "系统算" ? await 固定实际提成(tx, p.id) : false;
    if (选 === "系统算") await 提醒补底价(tx, p.id, { 补发: true }); // 待判定期间没催过底价，选了系统算照常催（T-0750）
    else await 补底价提醒标已读(tx, p.id, 现在);
    const 提示 = 选 === "系统算" && !固定了 ? await 说没固定(tx, p) : undefined;
    await 记操作("财务", tx, {
        userId: me.id, userName: me.name, action: 选 === "线下" ? 判待判定线下动作 : 判待判定系统算动作, entity: "Project", entityId: p.id, at: 现在,
        summary: `项目「${p.name}」提成待判定 → ${选 === "线下" ? "线下已结清（不在系统计提）" : "系统算"}`,
        detail: JSON.stringify({ 选择: 选, 负责人: p.ownerId, 原待判定: p.commissionOfflinePendingAt.toISOString(), ...(选 === "系统算" ? { 固定了 } : {}) }),
      });
    判了 = { id: p.id, name: p.name, ownerId: p.ownerId, pendingAt: p.commissionOfflinePendingAt };
    return { ok: true as const, 变了: true, customerId: p.customerId, 固定了, ...(提示 ? { 提示 } : {}) };
  })));
  if (判了) await (收判了 ? 收判了(判了) : 告判定结果(判了, 选, me.id));
  return 果;
}

/**
 * 选系统算当场固定不了的话差什么、谁去补；只读。先按「待判定已去掉、结算没确认的当成已确认」用 算固定 试一遍（和真选同一套判断），
 * 试得出就不说原因，试不出才取原因。回空 = 会固定
 */
export async function 系统算差什么(db: 包库型<"财务">, p: Parameters<typeof 没固定的原因>[1] & { settleStatus: string | null; settleAmount: number | null }): Promise<string[]> {
  const 开 = 结算开着(), 缺结算 = 开 && !(p.settleStatus === 结算状态值.已确认 && p.settleAmount != null);
  const c = await db.entCommission.findUnique({ where: { projectId: p.id }, select: { basePrice: true, basePriceCurrency: true } });
  // 结算还没填金额的，试算先拿合同金额顶上
  const 顶单 = 缺结算 && p.settleAmount == null ? await 事务里读("财务", "项目", db).project.findUnique({ where: { id: p.id }, select: 订单金额列 }) : null;
  const 顶 = 顶单 && 订单展示金额(顶单, false);
  const 试 = await 算固定(db, p.id, undefined, {
    settleAmount: 顶 ? 顶.数 : p.settleAmount,
    settleCurrency: 顶 ? 顶.币种 : p.settleCurrency,
    basePrice: c?.basePrice ?? null, basePriceCurrency: c?.basePriceCurrency ?? null, 去待判定: true,
  }, undefined, 缺结算); // 确认结算那一下公式空着的费用按 0（人核过），直接选系统算的不算
  // 原因照旧问 没固定的原因（它是给已经没固定的单说话的，所以只在试不出时问）；它说不出的用试算回的那句
  const 因 = "数据" in 试 ? undefined : (await 没固定的原因(db, { ...p, commissionOfflinePendingAt: null }, false, false, undefined, 缺结算)) ?? (缺结算 ? undefined : 试.因);
  const 话: string[] = [];
  if (缺结算) 话.push("结算还没确认（财务在项目的「结算」里填金额并确认）");
  if (因 === 没固定原因.没底价) 话.push(`${开 ? 结算底价名 : "底价"}没填（项目负责人在「提成」卡里填${开 ? "，没填时财务可以在「结算」里补" : ""}）`);
  // 公式补齐了话 是说给确认过的项目听的：还没确认的，确认那一下就会固定
  else if (因 && !(缺结算 && 因 === 公式补齐了话)) 话.push(缺结算 ? 没确认时说(因) : 因);
  return 话;
}

/** 选了系统算、没当场固定时接在「已按系统算」后面的话 */
async function 说没固定(tx: 包库型<"财务">, p: Parameters<typeof 系统算差什么>[1]): Promise<string> {
  const 话 = await 系统算差什么(tx, p);
  return 话.length ? `提成还没算出来：${话.join("；")}` : "提成还没算出来";
}

const 告一人 = (userId: string, p: 判了项目, 选: 判定选择, 财务: boolean) => notify([userId], {
  kind: "提成",
  title: `项目「${p.name}」提成已选「${选 === "线下" ? "线下已结清" : "系统算"}」`,
  body: 结果说法(选, "这单", 财务),
  link: `/projects/${p.id}`,
  key: `commission-judged:${p.id}:${p.pendingAt.getTime()}`,
});

/** 财务选完告诉负责人和 TA 的直属上级（打得开项目的才发，点的人自己不发；同一次待判定只发一条）。事务外发 */
async function 告判定结果(p: 判了项目, 选: 判定选择, byId: string): Promise<void> {
  try {
    const org = await 读组织();
    if (!org) return;
    const 收 = await 打得开的(org, 负责人和上级(org, p.ownerId, byId).map((id) => ({ id, role: "" })), p.id);
    for (const u of 收) await 告一人(u.id, p, 选, 在财务名单(byId, org));
  } catch { /* 通知不能连累判定 */ }
}

/** 批量判完的通知（T-1488）：同一个人只有 1 单照单个的发；多单合成一条，写单数和前几个项目名（只数 TA 打得开的） */
export async function 告批量判定结果(们: 判了项目[], 选: 判定选择, byId: string): Promise<void> {
  try {
    const org = await 读组织();
    if (!org) return;
    const 按人 = new Map<string, 判了项目[]>();
    for (const p of 们) {
      for (const u of await 打得开的(org, 负责人和上级(org, p.ownerId, byId).map((id) => ({ id, role: "" })), p.id)) 按人.set(u.id, [...(按人.get(u.id) ?? []), p]);
    }
    const 话 = 选 === "线下" ? "线下已结清" : "系统算";
    for (const [userId, ps] of 按人) {
      const 头一个 = ps[0];
      if (ps.length === 1) { await 告一人(userId, 头一个, 选, 在财务名单(byId, org)); continue; }
      const 名 = ps.slice(0, 3).map((p) => `「${p.name}」`).join("");
      await notify([userId], {
        kind: "提成",
        title: `${ps.length} 单提成已选「${话}」`,
        body: `${名}${ps.length > 3 ? "等" : ""}。${结果说法(选, "这些单", 在财务名单(byId, org))}`,
        link: "/projects",
        key: `commission-judged-batch:${头一个.id}:${头一个.pendingAt.getTime()}:${ps.length}`,
      });
    }
  } catch { /* 通知不能连累判定 */ }
}
