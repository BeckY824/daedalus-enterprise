/**
 * 「申请恢复这个客户」（E-593 第六件）：销售输入号码撞上公海里「已标无效」的客户，自己恢复不了（只有系统管理员、回收站副手能恢复），
 * 当场点一下，给全部在岗系统管理员发一条站内通知（走 notify，飞书推送和别的通知一样），带客户号、客户名、申请人、申请时刻，点进去落到该客户。
 * - 不是审批流：不记申请表，写一行操作日志（action = restore-request）；不改恢复权限，仍只有系统管理员 / 回收站副手能恢复
 * - 界面只传号码（类型 + 值），不传客户 id：申请人看不到无效客户的其他信息；服务端重查、确认这个号码当前确实撞到一家已标无效的公海客户才发
 * - 同一人对同一客户 24 小时内只发一次，再点说「已申请过，等系统管理员处理」（被驳回的说「已被驳回」）；
 *   这期间客户恢复过、又被标无效的是另一回事，照常再发（T-0856）
 * - 设了业务线的回收站副手撞上别线的无效客户：自己恢复不了（P-公海-07），和销售一样能申请（T-0856）
 * - 系统管理员恢复后（pool/actions 恢复有效客户）给 30 天内申请过的人回一条「你申请恢复的客户 NO.xxx 已恢复」，一次申请只回一次
 * - 驳回（E-599 二）：收到申请的系统管理员判定这个客户确实无效，写一句理由驳回，给还在等的申请人各发一条「未恢复」；
 *   驳回和恢复互斥：已恢复的不能驳回、已驳回的申请不再收「已恢复」回执、同一批申请重复驳回只生效一次；写操作日志 restore-reject
 */
import { 附言尾 } from "@/lib/biz-core/reject-reason";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 客户编号显示 } from "@/lib/customer-no";
import { businessDayjs } from "@/lib/business-clock";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/biz-core/org";
import { notify } from "./notify";
import { 客户显名 } from "@/lib/biz-core/customer-title";
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import { 全公司查号, 首条撞的, type 验好的号 } from "./contact-dedupe";
import { 查重可恢复 } from "./dedupe-claim";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { getBusiness } from "@/lib/business";
export { 默认驳回理由 } from "@/lib/biz-core/dict-kinds";
import { 拆其他, 其他项 } from "@/lib/biz-core/dict-kinds";
import { hasVisibleText } from "@/lib/form-validation";

export const 申请动作 = "restore-request";
export const 申请通知种类 = "申请恢复";
export const 恢复回执种类 = "恢复回执";
export const 驳回动作 = "restore-reject";
export const 驳回通知种类 = "驳回恢复";
export const 驳回理由上限 = 200;
const 去重毫秒 = 24 * 3600_000;
export const 回执窗毫秒 = 30 * 24 * 3600_000;

export const 申请话 = {
  已发: "已通知系统管理员，恢复后会告诉你",
  已申请过: "已申请过，等系统管理员处理",
  不是无效: "这个客户已不是无效状态了，请重新查重",
  能自己恢复: "你有恢复权限，可以直接恢复",
  没人可通知: "现在没有在岗的系统管理员可以通知，请直接联系公司管理员",
  已驳回: "你的申请已被驳回，不予恢复",
  没发出去: "通知没发出去，请稍后再点一次",
} as const;

export type 申请结果 = { ok: true; 提示: string; 已申请过?: true; 已不在?: true } | { ok: false; error: string };

type 人 = { id: string; name: string };

/**
 * 这位客户上已被驳回的申请（申请那行日志的 id）：驳回那行日志的明细里记着。
 * 申请、驳回日志是不同的人写的，而「按组织看客户」开着时操作日志只读得到自己写的（team-scope）：
 * 本文件认申请 / 驳回一律 看全部，不然申请人认不出自己被驳回了、回收站副手恢复时认不出谁申请过
 */
async function 被驳回的申请ids(客户id: string): Promise<Set<string>> {
  const 行们 = await 看全部(() => prisma.auditLog.findMany({ where: { action: 驳回动作, entityId: 客户id, at: { gte: new Date(Date.now() - 回执窗毫秒) } }, select: { detail: true } }));
  const 们 = new Set<string>();
  for (const r of 行们) {
    try {
      const ids = (JSON.parse(r.detail ?? "null") as { 申请ids?: unknown } | null)?.申请ids;
      if (Array.isArray(ids)) for (const i of ids) if (typeof i === "string") 们.add(i);
    } catch { /* 明细不是 JSON 就当没有 */ }
  }
  return 们;
}

type 申请行 = { id: string; userId: string; at: Date };

/**
 * 30 天内的申请按办没办结分两堆。还在等的：没被驳回、没收到过「已恢复」回执，而且是客户这次标无效之后申请的
 * （更早的那次客户已经恢复过：申请人停用了、或恢复的就是他自己，都没有回执，只能靠标无效的时刻认，T-0946）
 */
async function 分申请们(客户id: string): Promise<{ 待: 申请行[]; 结: 申请行[] }> {
  const 申请们 = await 看全部(() => prisma.auditLog.findMany({
    where: { action: 申请动作, entityId: 客户id, at: { gte: new Date(Date.now() - 回执窗毫秒) } },
    select: { id: true, userId: true, at: true }, orderBy: { at: "asc" },
  }));
  if (!申请们.length) return { 待: [], 结: [] };
  const 驳 = await 被驳回的申请ids(客户id);
  // 驳回通知已发也算驳回过（发完通知、写日志前中断时，别让这条一直挂着）
  const 键们 = 申请们.flatMap((a) => [`restore-request-done:${a.id}`, `restore-reject:${a.id}`]);
  const 回过 = new Set((await prisma.entNotice.findMany({ where: { dedupeKey: { in: 键们 } }, select: { dedupeKey: true } })).map((n) => n.dedupeKey));
  // 同一人两次申请只回一条（回执、驳回通知都记在他最后一次申请上）：他更晚的申请上有回执 / 驳回通知，这次也算处理过
  const 标于 = (await 看全部(() => prisma.customer.findUnique({ where: { id: 客户id }, select: { poolInvalidAt: true } })))?.poolInvalidAt;
  return 分堆(申请们, 驳, 回过, 标于);
}

/** 办没办结只认这一份（消息现况自己一句查齐了料也走这里）：申请们按申请先后；回过 = 已发出的回执 / 驳回通知键 */
export function 分堆(申请们: readonly 申请行[], 驳: ReadonlySet<string>, 回过: ReadonlySet<string>, 标于?: Date | null): { 待: 申请行[]; 结: 申请行[] } {
  const 序 = new Map<string, number>();
  申请们.forEach((a, i) => { if (回过.has(`restore-request-done:${a.id}`) || 回过.has(`restore-reject:${a.id}`)) 序.set(a.userId, Math.max(序.get(a.userId) ?? -1, i)); });
  const 在等 = (a: 申请行, i: number) => !驳.has(a.id) && !(标于 && 标于 > a.at) && (序.get(a.userId) ?? -1) < i;
  return { 待: 申请们.filter(在等), 结: 申请们.filter((a, i) => !在等(a, i)) };
}

const 待处理申请们 = async (客户id: string) => (await 分申请们(客户id)).待;

/**
 * 这几条「申请恢复」通知里，哪几条说的那次申请还在等（返回通知 id）：同一客户办结过的旧申请不能跟着新申请又算在等。
 * 超过 30 天的通知一律不算：那次申请已经不在上面两堆里，认不出办没办结，会错搭到同一人的新申请上（T-0946）。
 * 通知先记、申请日志后写，所以这条通知之后他有过办结的申请 = 这条就是办结的那次（或更早）；申请人从去重键里取
 */
export async function 还在等的申请通知(客户id: string, 通知ids: readonly string[]): Promise<Set<string>> {
  const { 待, 结 } = await 分申请们(客户id);
  if (!待.length || !通知ids.length) return new Set();
  const 通知们 = await 分段查([...通知ids], (段) => prisma.entNotice.findMany({ where: { id: { in: 段 }, kind: 申请通知种类 }, select: { id: true, dedupeKey: true, createdAt: true } }));
  return 认在等的(通知们, 客户id, 待, 结, Date.now());
}

export function 认在等的(通知们: readonly { id: string; dedupeKey: string | null; createdAt: Date }[], 客户id: string, 待: readonly 申请行[], 结: readonly 申请行[], 现在: number): Set<string> {
  return new Set(通知们.filter((n) => {
    const [头, 客, 谁] = (n.dedupeKey ?? "").split(":");
    if (头 !== 申请动作 || 客 !== 客户id || n.createdAt.getTime() < 现在 - 回执窗毫秒) return false;
    return 待.some((a) => a.userId === 谁 && a.at >= n.createdAt) && !结.some((a) => a.userId === 谁 && a.at >= n.createdAt);
  }).map((n) => n.id));
}

/** 同一人在同一客户上的多次申请只留最后一次（按申请先后）：回执、驳回通知每人一条，键记在这一次上 */
function 每人留最后一次<T extends { userId: string; entityId?: string | null }>(申请们: readonly T[]): T[] {
  const 末 = new Map<string, T>();
  for (const a of 申请们) 末.set(`${a.userId}:${a.entityId ?? ""}`, a);
  return [...末.values()];
}

/** 这位无效客户上此刻有没有还在等的恢复申请（详情页决定摆不摆「驳回」；铃铛逐条判，见 还在等的申请通知） */
export async function 有待驳回申请(客户id: string): Promise<boolean> {
  return (await 待处理申请们(客户id)).length > 0;
}

export type 驳回结果 = { ok: true; 提示: string; 已处理?: true } | { ok: false; error: string };

/**
 * 收到申请的系统管理员驳回恢复申请：给这位客户上还在等的申请人各发一条「未恢复」（带理由、驳回人），写操作日志。
 * 只有在岗系统管理员（申请的接收人）能驳回；客户已恢复不能驳回；已驳回过的申请不再发（同一批重复点 / 并发点只生效一次）
 */
export async function 驳回恢复申请(me: 人, 客户id: string, 理由原文: string): Promise<驳回结果> {
  if (!有规矩("回收站")) return { ok: false, error: "企业版才有无效客户" };
  if ((await getBusiness()).projectMode !== true) return { ok: false, error: "企业版项目模式才有无效客户" };
  const org = await 读组织();
  if (!系统管理员们(org).includes(me.id)) return { ok: false, error: "只有收到申请的系统管理员能驳回" };
  // 后果框选「其他」交上来的是「其他：…」，申请人只看写的那句
  const 拆 = 拆其他((理由原文 ?? "").trim());
  const 理由 = (拆.写 || (拆.选 === 其他项 ? "" : 拆.选) || "").trim();
  if (!hasVisibleText(理由)) return { ok: false, error: "请写一句驳回理由" };
  if (理由.length > 驳回理由上限) return { ok: false, error: `理由最多 ${驳回理由上限} 个字` };
  const 客户 = await prisma.customer.findUnique({ where: { id: 客户id }, select: { id: true, customerNo: true, poolInvalidAt: true, pool: { select: { customerId: true } } } });
  if (!客户) return { ok: false, error: "没找到这位客户" };
  if (!客户.pool || !客户.poolInvalidAt) return { ok: false, error: "这个客户已经恢复了，不能再驳回申请" };
  const 待 = await 待处理申请们(客户.id);
  if (!待.length) return { ok: true, 已处理: true, 提示: "这批申请已经处理过了" };
  const 号显 = 客户编号显示(客户);
  const 在职 = new Set((await prisma.user.findMany({ where: { id: { in: [...new Set(待.map((a) => a.userId))] }, active: true }, select: { id: true } })).map((u) => u.id));
  const 要通知 = 每人留最后一次(待).filter((a) => a.userId !== me.id && 在职.has(a.userId));
  let 新发 = 0;
  for (const a of 要通知) {
    新发 += await notify([a.userId], {
      kind: 驳回通知种类,
      title: `你申请恢复的客户 ${号显} 未恢复`,
      body: `${理由}（驳回人 ${me.name}）`,
      link: null,
      key: `restore-reject:${a.id}`,
    });
  }
  // 要通知的一条都没记上 = 同一刻另一次点击已经驳回了
  if (要通知.length && !新发) return { ok: true, 已处理: true, 提示: "这批申请已经处理过了" };
  await recordAudit({
    user: me, action: 驳回动作, entity: "Customer", entityId: 客户.id,
    summary: `驳回恢复无效客户 ${号显} 的申请：${理由}`,
    detail: { 申请ids: 待.map((a) => a.id), 通知了: 新发, 理由 },
  });
  return { ok: true, 提示: 新发 ? `已驳回，并通知了 ${新发} 位申请人` : "已驳回（申请人已不在岗，没有通知）" };
}

/** 申请人 me 对这个号码撞上的无效客户发起恢复申请。号码已验过格式 */
export async function 申请恢复无效客户(me: 人, 号: 验好的号): Promise<申请结果> {
  if (!有规矩("回收站")) return { ok: false, error: "企业版才有无效客户" };
  if ((await getBusiness()).projectMode !== true) return { ok: false, error: "企业版项目模式才有无效客户" };
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑?.pool || !挑.poolInvalidAt) return { ok: true, 已不在: true, 提示: 申请话.不是无效 };
  // 和查重摆哪颗键同一把判断：有恢复权限、但客户是别线的，照样能申请
  if (await 查重可恢复(me, 号)) return { ok: false, error: 申请话.能自己恢复 };
  // 号码已经撞上这位客户了，申请人自己可能看不到他（原负责人回避）：按全部查，名字只写进给系统管理员的通知，不回给申请人（T-0946）
  const 客户 = await 看全部(() => prisma.customer.findUnique({ where: { id: 挑.id }, select: { id: true, name: true, shortName: true, customerNo: true, poolInvalidAt: true } }));
  // 上面查到这里之间可能刚被别人恢复：不发申请，别说「恢复后会告诉你」（恢复已经过了，不会再有回执）
  if (!客户?.poolInvalidAt) return { ok: true, 已不在: true, 提示: 申请话.不是无效 };
  const 过 = await prisma.auditLog.findFirst({ where: { action: 申请动作, entityId: 客户.id, userId: me.id, at: { gte: new Date(Date.now() - 去重毫秒) } }, orderBy: { at: "desc" }, select: { id: true, at: true } });
  // 上次申请之后客户恢复过、又被标无效：上次那条已经办结，这是新的一次
  const 又标过 = !!过 && 客户.poolInvalidAt > 过.at;
  if (过 && !又标过) return { ok: true, 已申请过: true, 提示: (await 被驳回的申请ids(客户.id)).has(过.id) ? 申请话.已驳回 : 申请话.已申请过 };
  const 收 = 系统管理员们(await 读组织());
  if (!收.length) return { ok: false, error: 申请话.没人可通知 };
  const 号显 = 客户编号显示(客户);
  const 现在 = new Date();
  const 新记ids: string[] = [];
  const 申请键 = `restore-request:${客户.id}:${me.id}:${Math.floor(现在.getTime() / 去重毫秒)}${又标过 ? `:${过.id}` : ""}`;
  await notify(收, {
    kind: 申请通知种类,
    title: `${me.name} 申请恢复无效客户：${号码型名打码(客户显名(客户))}`,
    body: `客户号 ${号显}，申请人 ${me.name}，申请时刻 ${businessDayjs(现在).format("M 月 D 日 HH:mm")}。恢复后客户回到公海，申请人可照常领取或分配。`,
    link: `/customers/${客户.id}`,
    // 同一人同一客户同一个 24 小时段只记一次：挡住双击、两个窗口同时点、跨分钟连点（日志写在通知之后，缝里查不到）；
    // 24 小时的滚动限制靠上面查操作日志，段 ≥ 滚动窗，所以段键不会比日志多挡
    key: 申请键,
    新记ids,
  });
  // 一条都没记上：键已在 = 同一刻另一次点击已经发了；键根本不在 = 通知没写成（notify 吞了错），别说「已申请过」
  if (!新记ids.length) {
    const 已有 = await prisma.entNotice.count({ where: { kind: 申请通知种类, dedupeKey: 申请键, userId: { in: 收 } } });
    if (!已有) return { ok: false, error: 申请话.没发出去 };
    return { ok: true, 已申请过: true, 提示: 申请话.已申请过 };
  }
  // 两次点击同一刻进来时，notify 逐人 upsert 会交错（A 记了第 1 位、B 记了第 2 位），两边 新记ids 都不空；
  // 以第 1 位收件人那行是谁记的为准：不是我记的、而且那行已在 = 另一次点击先发了，我这次算「已申请过」，也不再写日志
  if (!(await 分段查(新记ids, (段) => prisma.entNotice.findMany({ where: { id: { in: 段 }, userId: 收[0] }, select: { id: true } }))).length) {
    if (await prisma.entNotice.count({ where: { kind: 申请通知种类, dedupeKey: 申请键, userId: 收[0] } })) {
      return { ok: true, 已申请过: true, 提示: 申请话.已申请过 };
    }
  }
  await recordAudit({
    user: me, action: 申请动作, entity: "Customer", entityId: 客户.id,
    summary: `申请恢复无效客户 ${号显}`,
    detail: { 通知了: 收.length },
  });
  return { ok: true, 提示: 申请话.已发 };
}

/**
 * 系统管理员（或回收站副手）恢复了这几位无效客户：给 30 天内申请过恢复的人各回一条（申请一次回一次，按申请那行日志的 id 去重）。
 * 申请人已停用、或就是点恢复的人自己不发。从不抛：恢复已经做成，通知只是顺带的
 */
export async function 恢复了回给申请人(me: 人, 客户ids: readonly string[], 附言 = ""): Promise<void> {
  if (!有规矩("回收站") || !客户ids.length) return;
  try {
    const 申请们 = await 看全部(() => prisma.auditLog.findMany({
      where: { action: 申请动作, entityId: { in: [...客户ids] }, at: { gte: new Date(Date.now() - 回执窗毫秒) } },
      select: { id: true, userId: true, entityId: true }, orderBy: { at: "asc" },
    }));
    if (!申请们.length) return;
    // 驳回过的申请不再收「已恢复」：驳回和恢复互斥
    const 驳 = new Set<string>();
    for (const id of new Set(申请们.map((a) => a.entityId ?? ""))) for (const x of await 被驳回的申请ids(id)) 驳.add(x);
    const 在职 = new Set((await prisma.user.findMany({ where: { id: { in: [...new Set(申请们.map((a) => a.userId))] }, active: true }, select: { id: true } })).map((u) => u.id));
    const 客户们 = await 看全部(() => prisma.customer.findMany({ where: { id: { in: [...new Set(申请们.map((a) => a.entityId ?? ""))] } }, select: { id: true, customerNo: true } }));
    const 号 = new Map(客户们.map((c) => [c.id, 客户编号显示(c)]));
    for (const a of 每人留最后一次(申请们.filter((x) => x.entityId))) {
      if (a.userId === me.id || !在职.has(a.userId) || !a.entityId || 驳.has(a.id)) continue;
      await notify([a.userId], {
        kind: 恢复回执种类,
        title: `你申请恢复的客户 ${号.get(a.entityId) ?? ""} 已恢复`,
        body: "客户已回到公海，可再查一次这个号码，按查重结果继续。" + 附言尾(附言),
        link: null,
        key: `restore-request-done:${a.id}`,
      });
    }
  } catch (e) {
    console.warn("[通知] 恢复回执没发：", e instanceof Error ? e.message : e);
  }
}
