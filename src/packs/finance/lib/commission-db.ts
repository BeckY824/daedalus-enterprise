/**
 * 企业版提成的读写（2026-10-26，迁移 051；算法在 commission.ts）。只在服务端用。
 *
 * 谁能干什么（10-26 总控定，PR 里写明）：
 *   - 填 / 改项目底价：项目负责人（项目在公海里时不算），老板、总管理员也不代填（10-26 定）；「财务管理」开着的订单阶段，没填时财务（和系统管理员）可以补，本人填过的不能改（E-1540 第 5 条）
 *   - 改分配：组长（项目负责人，项目在公海里时不算）、业务角色是总管理的人
 *   - 改 A / B（提成比例，内贸 / 外贸 / 不限三套）：总管理；按人单设（10-28）同样（11-01 起只认业务角色）
 *   - 更正已固定的实际提成：只有组织里的总管理员（10-27 加），要写原因，操作记录留前后值
 *   - 看提成卡：上面这些人 + 已进组的组员 + 管理员（只读）+ 负责人的直属上级、虚线上级
 * 不是企业版：每个动作直接拦、一行不写；读一律 null；赢单挂钩什么都不做
 */
import { 改项目们 } from "@/lib/pack-write/project";
import { 查通知, 记操作, 存通知, 改通知们, 查一条通知 } from "@/lib/pack-write/notice";
import { 补底价键 } from "@/lib/project-core/rate-keys"; import { 只有总管理能改话 } from "@/lib/project-core/commission-rate-words"; import { 事务里读 } from "@/lib/pack-read";
import { 是导入单不计 } from "@/packs/finance/lib/commission-import-skip";
import { 底价名, 结算底价名 } from "@/lib/project-core/settle-names";
import { randomUUID } from "node:crypto";
import { 是币种, 金额 as 金额格式 } from "@/lib/currency";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织, 读组织于, 直属上级of, 虚线上级of, 是系统管理员of, type 组织 } from "@/lib/enterprise/org";
import { 财务收件人们 } from "@/packs/finance/lib/board/recipients";
import { 财务收件于, 能看的财务 } from "@/packs/finance/lib/board/finance-send";
import { 底价低了告财务 } from "@/packs/finance/lib/board/base-price-tell";
import { 是交付 } from "@/lib/project-core/nodes";
import { 只读按线, 管理员看全部, 只读角色, 是系统管理员, 是教练, 只看的人, 能看全部, 能编辑项目, 能填结算, 在财务名单, 能进开票名单, 可标已开票的人 } from "@/lib/enterprise/permissions";
import { 订单展示金额, 订单展示金额含来源, 订单金额列, 订单金额列of, 结算金额列, 结算状态值 } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 结算口径开关, 隐底价开着 } from "@/lib/project-core/settle-pick-switch";
import { 看全部, 结算写, 比例写 } from "@/lib/team-scope";
import { 订单底价谁填话, 本人填过底价话, 不用底价话, 公式不能写底价话, 隐底价不能写底价话, 填数对不上话, 金额零话, 退出订单结算动作, 补底价动作, 没固定原因, 分档坏话, 分档坏后话 } from "@/lib/project-core/settle-words";
import { 补固定名下, type 补固定条 } from "@/packs/finance/lib/commission-autofix";
import { 格of, 读对象, 费用没填话, 公式没固定话, 底价视同, 按公式算, 读公式卡数, 读按人公式, 读某人公式, type 公式项目改, type 缺费项 } from "@/packs/finance/lib/commission-formula-calc";
import { 公式引用, 看到的版本of, type 存的公式 } from "@/packs/finance/lib/commission-formula";
import { 取档汇率, 固定行算式, 固定行算式合计, 清固定列, 写回按人设置 } from "@/packs/finance/lib/commission-tiers-db";
import { 卡上的组员, 去掉离职组员, 固定那位的账号, 能分的人 } from "@/lib/enterprise/left-members";
import { 到卡, 提成落点 } from "@/lib/project/proof-card"; import { type 每人一份, 提成负责人, 读分配快照, 快照分配, 记分配快照, 固定提成币种,
  提成比例键, 提成范围们, 规整三套提成比例, 三套提成比例问题, 两位, 算提成, 底价问题, 分配问题, 分到每人, 更正问题,
  按人提成比例键, 规整按人提成比例, 按人提成比例问题, 取提成比例, 取结算口径, 算结算金额提成, 底价对我隐藏 as 底价对我隐藏纯, 有效底价, 显示底价,
  看到的溢价对得上, 会冲掉公式, 提成公式键, 档一样, type 结算口径, type 结算金额实际, type 有效比例, type 提成算式,
  type 提成比例, type 三套提成比例, type 分配, type 提成卡, type 按人提成比例, type 按人提成提交, type 单设比例, type 三套提成提交,
} from "@/packs/finance/lib/commission";
import type { 包库型 } from "@/lib/pack-db";

type 谁 = { id: string; role: string; name?: string };
type 错 = { ok: false; error: string };
const 没开企业版: 错 = { ok: false, error: "提成是企业版的功能" };
const 项目不在: 错 = { ok: false, error: "这个项目已经不在了，刷新看看" };

/** 改提成比例（A / B）：总管理（11-01 起只认业务角色，账号管理员不算） */
export function 能改提成比例(me: 谁, org: 组织 | null): boolean {
  return 是系统管理员(me, org);
}

/**
 * 配「每人」的提成比例（底价 / 溢价 / 结算金额比例 / 结算口径）：总管理，加两位财务（T-0697，Even E-1486 第 4 点选 B、E-1487 照办：财务能看能改每人全部比例）。
 * 只放「比例」这一项：业务线三套（能改提成比例）、提成金额、分配（能改提成）、更正（能更正提成）对财务照旧关着；看提成卡（能看提成）按 E-1513 财务可看。
 * 财务 = 开票列表财务（按人写死）且 能进开票名单（在职、没设只看某人、销售教练不算）；万一同时是系统管理员，本来就是总管理
 */
export function 能配每人提成比例(me: 谁, org: 组织 | null): boolean {
  return 能改提成比例(me, org) || (在财务名单(me.id, org) && 能进开票名单(me.id, org));
}

/** 更正已固定的实际提成：只有业务角色是总管理（director）的人；管理员（admin）、销售管理都不行（10-27 定）。
 *  没设业务角色的 = 不能改（11-01 起不按账号角色推） */
export function 能更正提成(me: 谁, org: 组织 | null): boolean {
  return !!org && !!org.成员.get(me.id)?.角色们.includes("director");
}

/** 改分配 = 能改提成；固定后项目换了人的，分的是原负责人那一份，新负责人不能动，只有总管理（T-1291） */
export function 能改分配(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null, 归: string): boolean {
  return 归 === p.ownerId ? 能改提成(me, p, org) : 能改提成比例(me, org);
}

/** 填 / 改项目底价：只有项目负责人（不在公海），老板、总管理员也不代填（10-26 定） */
export function 能填底价(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean {
  // 负责人本人、且按角色能编辑这个项目（P-判定-02 例外：市场管理当负责人也不能编辑；只读、只看某人也不行。审核 11-18 权限 P1-8）
  return !p.pooledAt && me.id === p.ownerId && 能编辑项目(me, p, org);
}

/**
 * 待判定（E-566）该问谁：当下财务名单里打得开这个项目的人（Even 改口径：线下还是系统算由财务选，不发销售管理）。
 * 一个都没有 = 系统管理员
 */
export async function 待判定的人们(org: 组织, projectId: string): Promise<string[]> {
  const 财 = 可标已开票的人(org).filter((id) => 能填结算({ id, role: "" }, org));
  const 能 = await 能看的财务(org, 财, projectId);
  return 能.length ? 能 : [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
}

/** 能在提成卡上给「待判定」选线下 / 系统算：财务名单里的人（业务角色是只读管理员的财务也算，只看某人的不算）和系统管理员 */
export function 能判待判定(me: 谁, org: 组织 | null): boolean {
  return !!org && 能填结算(me, org);
}

/** 改分配：组长（不在公海）、总管理（业务角色）。销售管理、管理员能看不能改 */
export function 能改提成(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null): boolean {
  return 能填底价(me, p, org) || 能改提成比例(me, org);
}

/** 销售教练看不看得到提成（11-17 评估定：默认藏）。提成卡、AI 查提成表都走 能看提成，要放开只改这一处 */
export const 销售教练能看提成 = false;

/** 看提成卡：能改的人、已进组的组员、负责人的直属 / 虚线上级、总管理和管理员（看全部，管理员只读，财务是只读管理员，T-0723 起同样看得到：E-1513 覆盖 E-593 / E-618 里「财务不看提成」那半）。
 *  11-01 起只认业务角色，账号是主管不再能看全部。销售教练按 销售教练能看提成（默认看不到） */
export function 能看提成(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, 在组: ReadonlySet<string>, org: 组织 | null, /** 提成负责人()：固定时记下的那位和他的上级同样看得到（T-1291） */ 归: string = p.ownerId): boolean {
  if (!销售教练能看提成 && 是教练(me, org)) return false;
  if (归 !== p.ownerId && (me.id === 归 || (!!org && (直属上级of(org, 归) === me.id || 虚线上级of(org, 归) === me.id)))) return true;
  if (能改提成(me, p, org) || me.id === p.ownerId || 在组.has(me.id) || 能看全部(me, org) || 只读按线(me, org) || 管理员看全部(me, org)) return true;
  return !!org && (直属上级of(org, p.ownerId) === me.id || 虚线上级of(org, p.ownerId) === me.id);
}

export async function 读提成比例(): Promise<三套提成比例> {
  return 规整三套提成比例(await getSetting(提成比例键));
}

/** 能不能给这个人配：组织里（在职）的人；停用的人只限已经单设过的（改、换口径，T-1483） */
export async function 可配的人(db: Pick<包库型<"财务">, "user">, org: { 成员: ReadonlyMap<string, unknown> }, userId: string, 按人: 按人提成比例): Promise<boolean> {
  if (org.成员.has(userId)) return true;
  return Object.hasOwn(按人, userId) && (await 事务里读("财务", "人员", db).user.findUnique({ where: { id: userId }, select: { active: true } }))?.active === false;
}

/** 按人单设的比例；停用的人的单设照样算（T-1479） */
export async function 读按人提成比例(): Promise<按人提成比例> {
  return 规整按人提成比例(await getSetting(按人提成比例键));
}

/** 事务里用 tx 读 Setting：getSetting 走事务外的连接和缓存，事务里只用 tx。坏 JSON 当没存 */
async function 读库里设置(tx: Pick<包库型<"财务">, "setting">, key: string): Promise<unknown> {
  const r = await tx.setting.findUnique({ where: { key } });
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}

async function 事务里的比例(tx: Pick<包库型<"财务">, "setting">): Promise<三套提成比例> {
  return 规整三套提成比例(await 读库里设置(tx, 提成比例键));
}

/** 事务里取某个负责人该用的比例：单设的（停用的人也算）→ 业务线那一套 → 默认 */
async function 事务里负责人的比例(tx: Pick<包库型<"财务">, "setting" | "entMember">, ownerId: string): Promise<有效比例> {
  const [三套, 存的, 人] = await Promise.all([
    事务里的比例(tx),
    读库里设置(tx, 按人提成比例键),
    事务里读("财务", "人员", tx).entMember.findUnique({ where: { userId: ownerId }, select: { line: true } }),
  ]);
  return 取提成比例(三套, 规整按人提成比例(存的), ownerId, 人?.line).比例;
}

/** 负责人此刻的结算口径。底价视同 = 底价藏不藏、谁填、要不要求填按哪种口径办（公式用到底价 = 「底价」，不是公式的 = 口径本身）；公式 只在口径是公式时给 */
export type 负责人口径 = { 口径: 结算口径; 结算金额比例: number | null; 底价视同: 结算口径; 公式?: 存的公式 | "坏" | null };
/** 事务里取某个负责人此刻的结算口径（T-0497）：两个开关 + 他按人存的口径（停用的人也算）。每人选没开 = 底价，不读库 */
export async function 事务里负责人的口径(tx: Pick<包库型<"财务">, "setting" | "user">, ownerId: string): Promise<负责人口径> {
  const 开关 = 结算口径开关();
  if (!开关.每人选) return { 口径: "底价", 结算金额比例: null, 底价视同: "底价" };
  const 存的 = await 读库里设置(tx, 按人提成比例键);
  const { 口径, 结算金额比例 } = 取结算口径(规整按人提成比例(存的), ownerId, 开关);
  if (口径 !== "公式") return { 口径, 结算金额比例, 底价视同: 口径 };
  const 公式 = await 读某人公式(tx, ownerId);
  return { 口径, 结算金额比例, 底价视同: 底价视同(口径, 公式), 公式 };
}

/** 隐藏结算底价开着也一律看得到底价的人（T-0696）：能填结算的（财务名单、系统管理员） */
export const 一律看得到底价 = (me: 谁, org: 组织 | null): boolean => 能填结算(me, org) || 是系统管理员(me, org);

/** 知道负责人口径时直接判（不查库）；各入口都走这一条，规矩在 commission.ts 底价对我隐藏 */
const 按口径隐藏 = (me: 谁, ownerId: string, org: 组织 | null, 负责人口径: 结算口径): boolean =>
  底价对我隐藏纯(隐底价开着(), { 一律看: 一律看得到底价(me, org), 是负责人: me.id === ownerId }, 负责人口径);

/**
 * 底价对这位看的人藏不藏（T-0696）：隐藏结算底价没开 = 不藏；开着，只有财务、系统管理员和按底价提成的负责人本人看得到。
 * 口径取负责人此刻的 底价视同（每人选没开 = 底价）
 */
export async function 底价对我隐藏(me: 谁, ownerId: string, org: 组织 | null, db: Pick<包库型<"财务">, "setting" | "user">): Promise<boolean> {
  if (!隐底价开着() || 一律看得到底价(me, org)) return false;
  return 按口径隐藏(me, ownerId, org, (await 事务里负责人的口径(db, ownerId)).底价视同);
}

/** 同上，一次判一批负责人（操作日志一页用）：口径只读一次，不逐个查。回 负责人 id → 藏不藏 */
export async function 底价对我隐藏们(me: 谁, ownerIds: readonly string[], org: 组织 | null, db: Pick<包库型<"财务">, "setting" | "user">): Promise<Map<string, boolean>> {
  const ids = [...new Set(ownerIds)];
  if (!ids.length || !隐底价开着() || 一律看得到底价(me, org)) return new Map(ids.map((id) => [id, false]));
  const 按人 = 规整按人提成比例(await 读库里设置(db, 按人提成比例键));
  const 口径们 = new Map(ids.map((id) => [id, 取结算口径(按人, id, 结算口径开关()).口径]));
  const 公式们 = [...口径们.values()].includes("公式") ? await 读按人公式(db) : {};
  return new Map(ids.map((id) => [id, 按口径隐藏(me, id, org, 底价视同(口径们.get(id)!, Object.hasOwn(公式们, id) ? 公式们[id] : null))]));
}

/** 按底价提成（含公式用到底价，口径都传 底价视同）的负责人本人填自己那格底价（E-1540 第 5 条：本人填为主，订单阶段也是；不看「隐藏结算底价」开没开） */
export function 本人填底价(me: 谁, p: { ownerId: string; pooledAt?: Date | null }, org: 组织 | null, 负责人口径: 结算口径): boolean {
  return 负责人口径 === "底价" && 能填底价(me, p, org);
}

/**
 * 「财务只补空的」唯一判定（E-1540 第 5 条；存项目底价、填结算、结算卡、提成卡共用，两条写入路都在写事务里调）：
 * 库里没有有效底价（空或 0），或者记录人不是现任负责人、且记录人此刻能填结算（= 财务补的）才能写；其余当负责人（含前任、已停用的）本人填的，不能写。
 * 没记录人但有底价 = 当本人填的。只比记录人和现任负责人不行：换过负责人后，前任填的会被当成财务补的盖掉
 */
export async function 财务能写底价(db: Pick<包库型<"财务">, "user">, ownerId: string, c: { basePrice: number | null; updatedById: string | null } | null | undefined, org: 组织 | null): Promise<boolean> {
  if (有效底价(c?.basePrice) == null) return true;
  if (!c?.updatedById || c.updatedById === ownerId) return false;
  const 记录人 = await 事务里读("财务", "人员", db).user.findUnique({ where: { id: c.updatedById }, select: { id: true, role: true } });
  return !!记录人 && 能填结算(记录人, org);
}

/** 这个人此刻能不能写这个项目的底价；不能 = 回拒绝的那句，能 = null。存项目底价、底价谁填、头部标记、提成卡共用。财务能写 = 财务能写底价 的结果；不传 = 底价还空着 */
export function 不能写底价话(me: 谁, p: { ownerId: string; pooledAt?: Date | null; phase?: string }, org: 组织 | null, 负责人口径: 结算口径, 财务能写 = true): string | null {
  if (按口径隐藏(me, p.ownerId, org, 负责人口径)) return 隐底价不能写底价话;
  if (结算开着() && p.phase === "订单") {
    if (本人填底价(me, p, org, 负责人口径)) return null;
    // 财务自己当负责人的项目：算本人，填过也能改
    if (能填结算(me, org)) return 财务能写 || me.id === p.ownerId ? null : 本人填过底价话;
    return me.id !== p.ownerId || 负责人口径 === "底价" ? 订单底价谁填话 : 负责人口径 === "公式" ? 公式不能写底价话 : 不用底价话;
  }
  return 能填底价(me, p, org) ? null : p.pooledAt ? "这个项目在公海里，先领取再改" : "项目底价由项目负责人填";
}

/** 现在存底价会记成哪种币：开着「财务管理」的订单阶段有结算币种就按它，其余按成交金额的展示币种（页面上那份在 required-fill.ts 底价现在的币） */
const 底价要记的币 = (p: Parameters<typeof 订单展示金额>[0] & { phase: string; settleCurrency?: string | null }): string =>
  (结算开着() && p.phase === "订单" && p.settleCurrency) || 订单展示金额(p, 结算开着()).币种;

const 一样 = (a: 提成比例, b: 提成比例) => a.底价比例 === b.底价比例 && a.溢价比例 === b.溢价比例;

/** 改 A / B：只交改过的格，没交的格不动，在写事务里按格合并（T-0749）。返回改前改后和改了哪几套，操作记录在 action 里记 */
export async function 改提成比例(me: 谁, input: unknown): Promise<错 | { ok: true; 变了: boolean; 前: 三套提成比例; 后: 三套提成比例; 改了: (typeof 提成范围们)[number][] }> {
  if (!有规矩("财务")) return 没开企业版;
  if (!能改提成比例(me, await 读组织())) return { ok: false, error: `${只有总管理能改话}提成比例` };
  const 问题 = 三套提成比例问题(input);
  if (问题) return { ok: false, error: 问题 };
  const 交 = input as 三套提成提交;
  const r = await 查完再写(async (tx) => {
    const 前 = await 事务里的比例(tx);
    const 后 = Object.fromEntries(提成范围们.map((k) => [k, { 底价比例: 两位(交[k]?.底价比例 ?? 前[k].底价比例), 溢价比例: 两位(交[k]?.溢价比例 ?? 前[k].溢价比例) }])) as 三套提成比例;
    const 改了 = 提成范围们.filter((k) => !一样(前[k], 后[k]));
    if (!改了.length) return { ok: true as const, 变了: false, 前, 后, 改了 };
    const value = JSON.stringify(后);
    await tx.setting.upsert({ where: { key: 提成比例键 }, update: { value }, create: { key: 提成比例键, value } });
    return { ok: true as const, 变了: true, 前, 后, 改了 };
  });
  if (r.变了) invalidateSettingsCache();
  return r;
}

const 单设一样 = (a: 单设比例 | undefined, b: 单设比例 | undefined) =>
  (a?.底价比例 ?? null) === (b?.底价比例 ?? null) && (a?.溢价比例 ?? null) === (b?.溢价比例 ?? null)
  && !!a?.溢价分档坏 === !!b?.溢价分档坏 && 档一样(a?.溢价分档, b?.溢价分档) && (a?.口径 ?? null) === (b?.口径 ?? null) && (a?.结算金额比例 ?? null) === (b?.结算金额比例 ?? null);

/**
 * 按人单设 A / B（10-28）：交上来的是改了的那几个人、改了的那几项（T-0745）：
 * 没交（undefined）= 库里现值不动，null = 清空（跟业务线 / 待配），一项都不剩 = 去掉单设。合并在写事务里做，两人先后改同一人的不同项都留着，同一项后存生效。
 * 溢价分档（T-0698）和溢价比例二选一，交了一样就换掉另一样；改前、改后有一边是分档就核对页面看到的，对不上整次拒绝（整张表不能被悄悄盖掉）。
 * 没交的人原样留着（停用的人的条目也留着，照样有效，T-1479）。要单设的人得在组织里（在职），停用的只限已经单设过的（T-1483）；去掉谁都行。
 * 返回改了的人的前后，操作记录在 action 里记
 */
export async function 改按人提成比例(me: 谁, input: unknown): Promise<错 | { ok: true; 变了: boolean; 改了: { userId: string; 前: 单设比例 | null; 后: 单设比例 | null }[]; 补固定: 补固定条[] }> {
  if (!有规矩("财务")) return 没开企业版;
  const org = await 读组织();
  if (!能配每人提成比例(me, org)) return { ok: false, error: "没有权限改提成比例" };
  const 问题 = 按人提成比例问题(input);
  if (问题) return { ok: false, error: 问题 };
  const 交 = (input ?? {}) as 按人提成提交;
  // 财务（业务角色是只读管理员）配比例：写 Setting 要 比例写，补固定写 EntCommission 要 结算写，补固定查项目要 看全部（不然只补到她看得见的）；
  // 总管理配时同一套包法，补到的项目范围一致
  const r = await 比例写(() => 结算写(() => 看全部(() => 查完再写(async (tx) => {
    // 库里的原样读（不按在职筛），没交的人包括离职的都留着
    const 库里 = await 读库里设置(tx, 按人提成比例键);
    const 存的 = 规整按人提成比例(库里), 公式们 = await 读对象(tx, 提成公式键);
    const 合并 = (旧: 单设比例 | undefined, x: 按人提成提交[string]): 单设比例 | null => {
      const 合: 单设比例 = { ...旧 };
      for (const k of ["底价比例", "溢价比例", "结算金额比例"] as const) {
        const v = x[k];
        if (v === null) delete 合[k];
        else if (v !== undefined) 合[k] = 两位(v);
      }
      if (x.溢价比例 !== undefined || x.溢价分档 !== undefined) {
        delete 合.溢价分档坏;
        delete 合.溢价分档;
        if (x.溢价分档) {
          delete 合.溢价比例;
          // 只剩一档 = 单一比例
          if (x.溢价分档.length === 1) 合.溢价比例 = 两位(x.溢价分档[0].比例);
          else 合.溢价分档 = x.溢价分档.map((d) => ({ 起: 两位(d.起), 比例: 两位(d.比例) }));
        }
      }
      if (x.口径 === "结算金额") 合.口径 = "结算金额";
      else if (x.口径 !== undefined) delete 合.口径; // 选「底价」= 默认，不存
      return Object.keys(合).length ? 合 : null;
    };
    for (const [uid, x] of Object.entries(交)) {
      const 有 = x.溢价分档 != null || x.底价比例 != null || x.溢价比例 != null || x.结算金额比例 != null || x.口径 === "结算金额";
      if (有 && !(await 可配的人(tx, org, uid, 存的))) return { ok: false as const, error: "有人已经不在组织里了（离职或停用），刷新看看" };
    }
    const 改了 = Object.entries(交)
      .map(([userId, x]) => ({ userId, 前: 存的[userId] ?? null, 后: 合并(存的[userId], x) }))
      .filter((x) => !单设一样(x.前 ?? undefined, x.后 ?? undefined));
    for (const { userId, 前, 后 } of 改了) {
      const x = 交[userId];
      const 冲 = 会冲掉公式(x, 前, 看到的版本of(格of(公式们, userId))); // 不拦的话会当场按结算金额补固定（T-0699）
      if (!冲 && ((x.溢价比例 === undefined && x.溢价分档 === undefined) || (!前?.溢价分档 && !前?.溢价分档坏 && !后?.溢价分档))) continue; // 两边都是单一比例：照旧按项合并，后存生效（T-0745）
      if (!冲 && 看到的溢价对得上(x.看到的, 前)) continue;
      const 名 = (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "有一个人";
      return { ok: false as const, error: `${名}的${冲 ?? "溢价比例"}刚被别人改过，没存；请刷新页面再改` };
    }
    if (!改了.length) return { ok: true as const, 变了: false, 改了, 补固定: [] as 补固定条[] };
    const 后全 = { ...存的 };
    for (const x of 改了) {
      if (x.后) 后全[x.userId] = x.后;
      else delete 后全[x.userId];
    }
    const value = JSON.stringify(写回按人设置(库里, 改了));
    await tx.setting.upsert({ where: { key: 按人提成比例键 }, update: { value }, create: { key: 按人提成比例键, value } });
    // T-0689：同一事务里补固定（读的是上面刚写的比例）；不论谁配都走这里，设置页只是入口之一
    const 补固定 = await 配好比例补固定(tx, me, 改了, 存的, 后全);
    return { ok: true as const, 变了: true, 改了, 补固定 };
  }))));
  if (r.ok && r.变了) invalidateSettingsCache();
  return r;
}

/**
 * 配比例时把他名下「待配比例」的订单项目补固定（T-0689，Even E-1481 第 2 点 A、E-1486 照办）。在 改按人提成比例 的写事务里调：
 *   - 触发 = 这个人的口径按此刻开关是「结算金额」、结算金额比例从没配（或口径原来不是结算金额）变成配好了；5 → 6 改比例、清空、只改底价 / 溢价都不触发
 *   - 补谁 = 他名下、订单阶段、没删、不在公海、还没固定的项目；逐个走 固定实际提成（和赢单、确认结算同一道门：财务没确认、异常、线下结清 / 待判定、成交金额没填的照旧不固定）
 *   - 已固定的（含手工固定、被总管理更正过的）固定实际提成 一开头就返回，一分不动；两人先后 / 同时配：写事务串行，后到的看到已固定、不重复固定，设置里留后写的比例
 *   - 每固定一个项目留一条操作记录（action = 补固定动作，同事务，要么都有要么都没有）
 */
async function 配好比例补固定(
  tx: 包库型<"财务">, me: 谁,
  改了: { userId: string; 前: 单设比例 | null; 后: 单设比例 | null }[],
  前全: 按人提成比例, 后全: 按人提成比例,
): Promise<补固定条[]> {
  const 开关 = 结算口径开关();
  if (!开关.每人选) return [];
  const 出: 补固定条[] = [];
  for (const { userId } of 改了) {
    const 前 = 取结算口径(前全, userId, 开关), 后 = 取结算口径(后全, userId, 开关);
    const 前就绪 = 前.口径 === "结算金额" && 前.结算金额比例 != null;
    if (前就绪 || 后.口径 !== "结算金额" || 后.结算金额比例 == null) continue;
    出.push(...await 补固定名下(tx, me, userId, 固定实际提成, (名, 钱, 比例) => ({ summary: `配好结算金额比例，项目「${名}」待配比例的提成已按它固定：${钱}`, detail: { 结算金额比例: 比例 } })));
  }
  return 出;
}

const 项目字段基 = { id: true, name: true, ownerId: true, pooledAt: true, customerId: true, result: true, ...订单金额列 } as const;
/** 开着「财务管理」时多取结算三列（取成交金额币种用）；关着和改前一字不差 */
const 项目字段of = () => (结算开着() ? { ...项目字段基, ...订单金额列of(true) } : 项目字段基) as typeof 项目字段基 & typeof 结算金额列;

/**
 * 底价和现在的成交金额是不是同一个币种（12-01）：填底价时记下当时提成卡显示的成交币种（basePriceCurrency）。
 * 记了的：和现在显示的成交币种一样才算；没记的（旧数据，只会按金额币种填）：和项目币种 currency 比。不一样 = 要按现在的币种重填底价
 */
export function 底价币种对得上(c: { basePrice: number | null; basePriceCurrency?: string | null } | null | undefined, 展示币种: string, 项目币种: string): boolean {
  if (!c || 有效底价(c.basePrice) == null) return true;
  return (c.basePriceCurrency || 项目币种) === 展示币种;
}

/**
 * 填 / 改 / 清项目底价。已经赢单固定了的不让改（企业版进了订单不能退回商机，固定后就不变）；
 * 在订单阶段还没固定（赢单时底价没填）的，填上那一刻按当时的比例固定。
 * 按币种 = 填的人看到的「按 X 填」或提成卡上显示的币种（补填框、提成卡都传）：和要记进库的币种不一样就拒；不传 = 不查（结算卡补底价走 看到的，脚本不传）
 */
export async function 存项目底价(me: 谁, projectId: string, 底价: number | null, 现在: Date = new Date(), 看到的?: 补底价看到的 | null, 按币种?: string): Promise<错 | { ok: true; 变了: boolean; 前?: number | null; 后?: number | null; 固定了?: boolean; name?: string; customerId?: string; 订单底价?: boolean }> {
  if (!有规矩("财务")) return 没开企业版;
  // 组织在事务外读好（事务里再用全局连接读，单连接时会等到事务超时）
  const org = await 读组织();
  // 「财务管理」开着：订单阶段的项目底价没填时财务（和系统管理员）也能补（E-1540 第 5 条）；写在 结算写 里包一层，业务角色是只读管理员的财务也写得进 Project / EntCommission
  const 财务写 = 结算开着() && 能填结算(me, org);
  const 包 = <T,>(f: () => Promise<T>) => (财务写 ? 结算写(() => 看全部(f)) : f());
  const 果 = await 包(() => 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目字段of() });
    if (!p) return 项目不在;
    const 口径 = (await 事务里负责人的口径(tx, p.ownerId)).底价视同;
    const 拒 = 不能写底价话(me, p, org, 口径);
    if (拒) return { ok: false as const, error: 拒 };
    const 订单底价 = 结算开着() && p.phase === "订单";
    const 名 = 底价名(结算开着(), p.phase === "订单");
    // 0 不算填，哪个阶段都拒（E-1540 第 4 条）
    const 问题 = (底价 === 0 ? 金额零话(名) : null) ?? 底价问题(底价, 名 as Parameters<typeof 底价问题>[1]);
    if (问题) return { ok: false as const, error: 问题 };
    const 值 = 底价 == null ? null : 两位(底价);
    const 有 = await tx.entCommission.findUnique({ where: { projectId: p.id } });
    // 订单阶段：页面打开时看到的结算币种、底价（和币种）和库里不一样 = 别人刚改过，拒（库里不动）
    if (订单底价 && 看到的 !== undefined && !补底价对得上(看到的, p.settleCurrency ?? null, p.currency, 有)) return { ok: false as const, error: 填数对不上话 };
    if (有?.fixedAt) return { ok: false as const, error: "已经赢单，实际提成已固定，不能再改" };
    const 前 = 有?.basePrice ?? null;
    // 记下填的时候提成卡显示的成交币种（订单阶段 = 订单展示金额的币种，商机阶段 = 项目币种）；清掉底价就一起清
    // 「财务管理」开着的订单阶段：币种以结算币种为准（确认后成交金额就按它算，固定时底价币种要和它对上）；还没填结算币种才退回展示币种
    const 币 = 值 == null ? null : 底价要记的币(p);
    if (按币种 !== undefined && 币 !== null && 按币种 !== 币) return { ok: false as const, error: 是币种(按币种) ? `底价是按 ${按币种} 填的，项目现在按 ${币} 记，没存；请按 ${币} 核对底价后再保存` : `底价按哪种币填的认不出，没存；刷新页面再填` };
    if (前 === 值 && (有?.basePriceCurrency ?? null) === 币) return { ok: true as const, 变了: false, 订单底价 };
    // 本人填过的，财务不能改、不能清（先比「看到的」再判这一条，都在写事务里）；同值、只是老行没记币种（= 项目币种）的不算改
    const 不给写 = 不能写底价话(me, p, org, 口径, await 财务能写底价(tx, p.ownerId, 有, org));
    if (不给写) return 前 === 值 && (有?.basePriceCurrency || p.currency) === 币 ? { ok: true as const, 变了: false, 订单底价 } : { ok: false as const, error: 不给写 };
    await tx.entCommission.upsert({
      where: { projectId: p.id },
      create: { projectId: p.id, basePrice: 值, basePriceCurrency: 币, updatedById: me.id },
      update: { basePrice: 值, basePriceCurrency: 币, updatedById: me.id },
    });
    const 固定了 = p.phase === "订单" && 值 != null ? await 固定实际提成(tx, p.id, 现在) : false;
    // 填上底价：同项目的「补底价」提醒标已读（企业版 entNotice 同一张表，事务内直接写）
    if (值 != null) await 改通知们("财务", tx, { dedupeKey: 补底价键(p.id), readAt: null }, { readAt: new Date() });
    // 订单阶段填结算底价（本人填或财务补）：同一事务留一条「补结算底价」（进客户历史变更 → 项目，和填结算 / 改已开票金额同一套）；底价钱数在历史里只给看得到底价的人
    if (订单底价) {
      await 记操作("财务", tx, {
          userId: me.id, userName: me.name ?? (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "", action: 补底价动作, entity: "Project", entityId: p.id, at: 现在,
          summary: `项目「${p.name}」补${结算底价名}${固定了 ? "（提成已按它固定）" : ""}`,
          detail: JSON.stringify({ 改前: { 底价: 前, 币种: 有?.basePriceCurrency ?? null }, 改后: { 底价: 值, 币种: 币 }, 固定了提成: 固定了, 负责人: p.ownerId }),
        });
    }
    return { ok: true as const, 变了: true, 前, 后: 值, 固定了, name: p.name, customerId: p.customerId, 订单底价 };
  }));
  if (果.ok && 果.变了) await 底价低了告财务(String(projectId), 现在);
  return 果;
}

/** 补结算底价时页面看到的结算币种、底价、底价币种（有底价才比底价币种；没记币种 = 项目币种） */
export type 补底价看到的 = { 结算币种: string | null; 底价: number | null; 底价币种: string | null };
function 补底价对得上(看: unknown, 库结算币种: string | null, 项目币种: string, c: { basePrice: number | null; basePriceCurrency: string | null } | null): boolean {
  if (!看 || typeof 看 !== "object") return false;
  const o = 看 as Record<string, unknown>;
  const 大 = (v: unknown) => (typeof v === "string" ? v.trim().toUpperCase() : "");
  const 底ok = o.底价 === null || (typeof o.底价 === "number" && Number.isFinite(o.底价));
  if (!底ok || (o.结算币种 != null && typeof o.结算币种 !== "string")) return false;
  if (大(o.结算币种) !== (库结算币种 ?? "").toUpperCase()) return false;
  // 旧的 0 和没填一样：库里和页面两边都过 有效底价
  const 库 = 有效底价(c?.basePrice), 页 = 有效底价(o.底价 as number | null);
  if ((库 == null ? null : 两位(库)) !== (页 == null ? null : 两位(页))) return false;
  return !c || 库 == null || !o.底价币种 || 大(o.底价币种) === (c.basePriceCurrency || 项目币种).toUpperCase();
}

/**
 * 总管理员更正已固定的实际提成（只改合计，分配比例照旧，每人按新合计分）。没固定的不让更正：还没赢单就去改底价 / 比例
 */
export async function 更正实际提成(me: 谁, projectId: string, 金额: unknown, 原因: unknown): Promise<错 | { ok: true; 变了: boolean; 前?: number; 后?: number; 原因?: string; name?: string; customerId?: string; /** 改前改后每人多少（T-1573，发通知用） */ 固定的?: { 前: 每人一份[]; 后: 每人一份[] } }> {
  if (!有规矩("财务")) return 没开企业版;
  if (!能更正提成(me, await 读组织())) return { ok: false, error: "只有总管理员能更正已固定的提成" };
  const 问题 = 更正问题(金额, 原因);
  if (问题) return { ok: false, error: 问题 };
  const 后 = 两位(金额 as number);
  const 说 = (原因 as string).trim();
  return 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: { ...项目字段of(), commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
    if (!p) return 项目不在;
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id } });
    if (p.result === 异常结局) return { ok: false as const, error: "项目是异常状态，提成不计，不能更正；改回进程后再改" };
    if (!c?.fixedAt || c.fixedTotal == null) return { ok: false as const, error: "实际提成还没固定（赢单时才固定），不用更正" };
    const 前 = c.fixedTotal;
    if (前 === 后) return { ok: true as const, 变了: false };
    // 不改 updatedById：它只记底价是谁填的（财务能写底价 靠它）；谁更正的在操作日志里
    const 快 = 读分配快照(c);
    const 照 = 快 && 快照分配(快);
    const 归 = 提成负责人(p.ownerId, c);
    await tx.entCommission.update({ where: { projectId: p.id }, data: { fixedTotal: 后, ...(快 && 照 ? { fixedShares: 记分配快照(后, 归, 照.分, 照.在组) } : {}) } });
    // 每人多少：和上面写进快照的同一份分配；没快照的老单按现在的分配和进组的人现算
    let 固定的: { 前: 每人一份[]; 后: 每人一份[] } | undefined;
    if (!p.commissionOfflineSettledAt && !p.commissionOfflinePendingAt) {
      const 分 = 照?.分 ?? (await tx.entCommissionSplit.findMany({ where: { projectId: p.id } }));
      const 在组 = 照?.在组 ?? new Set((await 事务里读("财务", "项目", tx).projectMember.findMany({ where: { projectId: p.id, inviteStatus: "JOINED" }, select: { userId: true } })).map((m) => m.userId));
      固定的 = { 前: 快 ?? 分到每人(前, 归, 分, 在组), 后: 分到每人(后, 归, 分, 在组) };
    }
    return { ok: true as const, 变了: true, 前, 后, 原因: 说, name: p.name, customerId: p.customerId, ...(固定的 ? { 固定的 } : {}) };
  });
}

/**
 * 改分配：整份换掉（没列的人、填 0 的人 = 不分）。只能分给已进组（JOINED）的组员，组长自己不占一行；
 * 每人 0–100、合计 ≤ 100%，剩下的归组长
 */
export async function 存提成分配(me: 谁, projectId: string, 分: 分配): Promise<错 | { ok: true; 变了: boolean; 前?: 分配; 后?: 分配; name?: string; customerId?: string; ownerId?: string; /** 提成已固定的单：改前改后每人多少（T-1572，发通知用） */ 固定的?: { 前: 每人一份[]; 后: 每人一份[] } }> {
  if (!有规矩("财务")) return 没开企业版;
  const org = await 读组织();
  return 查完再写(async (tx) => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? "") }, select: { ...项目字段of(), commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
    if (!p) return 项目不在;
    const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true, fixedOwnerId: true, fixedTotal: true, fixedShares: true } });
    const 归 = 提成负责人(p.ownerId, c);
    const 快 = 读分配快照(c), 照 = 快 && 快照分配(快);
    if (!能改分配(me, p, org, 归)) return { ok: false as const, error: 归 !== p.ownerId ? "这单提成已固定、负责人换过，分配请总管理改" : p.pooledAt ? "这个项目在公海里，先领取再改" : "只有项目负责人或总管理能改提成分配" };
    if (!分 || typeof 分 !== "object" || Array.isArray(分)) return { ok: false as const, error: "分配的格式不对，刷新再试" };
    if (Object.hasOwn(分, 归)) return { ok: false as const, error: "项目负责人自己不用分，剩下的都归项目负责人" };
    const 问题 = 分配问题(分);
    if (问题) return { ok: false as const, error: 问题 };
    const 后: 分配 = {};
    for (const [uid, v] of Object.entries(分)) if (v > 0) 后[uid] = 两位(v);
    const 在组 = await 能分的人(tx, p.id, !!c?.fixedAt);
    // 固定时就在分配里的人，退组了也还能留着、改他那份
    if (Object.keys(后).some((uid) => !在组.has(uid) && !照?.在组.has(uid))) return { ok: false as const, error: "只能分给已经进组（同意了邀请）、没离职的组员，刷新看看" };
    const 旧 = await tx.entCommissionSplit.findMany({ where: { projectId: p.id } });
    const 前: 分配 = Object.fromEntries((照?.分 ?? 旧).map((s) => [s.userId, s.percent]));
    const 一样 = Object.keys(前).length === Object.keys(后).length && Object.entries(后).every(([uid, v]) => 前[uid] === v);
    if (一样) return { ok: true as const, 变了: false };
    await tx.entCommissionSplit.deleteMany({ where: { projectId: p.id, userId: { notIn: Object.keys(后) } } });
    for (const [userId, percent] of Object.entries(后)) {
      await tx.entCommissionSplit.upsert({
        where: { projectId_userId: { projectId: p.id, userId } },
        create: { projectId: p.id, userId, percent, setById: me.id },
        update: { percent, setById: me.id },
      });
    }
    const 行 = Object.entries(后).map(([userId, percent]) => ({ userId, percent })), 后人 = new Set(Object.keys(后));
    if (快 && c) await tx.entCommission.update({ where: { projectId: p.id }, data: { fixedShares: 记分配快照(c.fixedTotal, 归, 行, 后人) } });
    const 算数的 = !!c?.fixedAt && c.fixedTotal != null && !p.commissionOfflineSettledAt && !p.commissionOfflinePendingAt && p.result !== 异常结局;
    const 固定的 = 算数的 ? { 前: 快 ?? 分到每人(c!.fixedTotal, 归, 旧, 在组), 后: 分到每人(c!.fixedTotal, 归, 行, 后人) } : undefined;
    return { ok: true as const, 变了: true, 前, 后, name: p.name, customerId: p.customerId, ownerId: 归, ...(固定的 ? { 固定的 } : {}) };
  });
}

/** 预演用（核对表导入 T-0576）：当成结算已确认、按这几个数算。会取汇率 = 写入时会先自动取赢单日汇率的那个币种，缺汇率先当成取得到 */
export type 固定假设 = { settleAmount: number | null; settleCurrency: string | null; basePrice: number | null; basePriceCurrency: string | null; 会取汇率?: string | null; 项目改?: 公式项目改; /** 待判定的单试算「选了系统算会不会固定」（T-1488） */ 去待判定?: boolean };
type 固定列 = { fixedAt: Date; fixedOwnerId: string; fixedDeal: number; fixedBase: number | null; fixedRateBase: number | null; fixedRatePremium: number | null; fixedTotal: number; fixedMode?: string; fixedRateAmount?: number | null; fixedCurrency?: string; fixedPremiumTiers: string | null; fixedTierFxRate: number | null; fixedFormula?: string };

/** 此刻固定会写进去什么，不会固定就回原因。只读：固定实际提成 和核对表预演都走这里，不另写一份判断。试公式 = 保存前试算：当负责人已经按这条公式提成。人核过 = 财务确认结算、保存公式：公式用到的费用空着按 0；别的都是系统自己补，没人核对，空着就先不固定（T-0699） */
export async function 算固定(tx: 包库型<"财务">, projectId: string, 此刻?: Date, 设?: 固定假设, 试公式?: 存的公式, 人核过 = !!试公式, 这次是导入?: boolean): Promise<{ 数据: 固定列; /** 公式用到、空着按 0 算的费用 */ 缺费?: 缺费项[] } | { 因: string }> {
  const 有 = await tx.entCommission.findUnique({ where: { projectId } });
  if (有?.fixedAt) return { 因: 没固定原因.已固定 };
  const c = 设 ? 设 : 有;
  // 每人选结算口径没开：和改前一字不差（没底价不动）；开着时「结算金额」口径不需要底价，下面按口径判
  if (!结算口径开关().每人选 && (!c || 有效底价(c.basePrice) == null)) return { 因: 没固定原因.没底价 };
  const 开 = 结算开着(), p0 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { amount: true, currency: true, contractAmount: true, contractCurrency: true, ownerId: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true, result: true, ...(开 ? { ...结算金额列, settleConfirmedAt: true } : {}) } }) as
    | (Record<string, unknown> & { amount: number; currency: string; contractAmount: number | null; contractCurrency: string | null; ownerId: string; commissionOfflineSettledAt: Date | null; commissionOfflinePendingAt: Date | null; result: string | null; settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null; settleConfirmedAt?: Date | null })
    | null;
  if (!p0) return { 因: 项目不在.error };
  const p = 设 ? { ...p0, settleAmount: 设.settleAmount, settleCurrency: 设.settleCurrency, settleStatus: 结算状态值.已确认, ...(设.去待判定 ? { commissionOfflinePendingAt: null } : {}) } : p0;
  // 「财务管理」开着：提成基数只认财务确认后的结算金额，没确认（或没填金额）就不固定（金额第一刀 E-1242 回二.1）。赢单、补底价、异常改回三处调用都经这一道
  if (开 && !(p.settleStatus === 结算状态值.已确认 && p.settleAmount != null)) return { 因: "结算还没确认" };
  // 异常状态（作废、纠纷取消、项目停滞，E-789）：不算业绩、不算提成，不固定。按结局判、不按异常类别名（类别是后台可改名的字典）；改回进程后由 节点变了的提成 补固定
  if (p.result === 异常结局) return { 因: 没固定原因.异常 };
  // 提成已线下结清（E-564，commission-offline.ts）：不在系统计提，底价照存、不固定；待判定（E-566）：结清时由财务选线下还是系统算，在那之前也不固定、不按默认比例算，底价照填
  if (p.commissionOfflineSettledAt || p.commissionOfflinePendingAt) return { 因: p.commissionOfflineSettledAt ? 没固定原因.线下结清 : 没固定原因.待判定 };
  if (这次是导入 ?? await 是导入单不计(tx, projectId)) return { 因: 没固定原因.导入单 };
  // 成交金额 = 订单展示金额（合同金额优先，空才用金额；进订单这一刻项目已是订单阶段）
  const 成交 = 订单展示金额({ ...p, phase: "订单" }, 开);
  // 固定时刻不早于确认时刻：调用方的「现在」在排队写库之前就取了，补底价排在确认之后落库时它可能比确认时刻早几毫秒，撤销确认靠「固定时刻 >= 确认时刻」认「因这次确认才固定」，早了会被误当成上线前已固定
  const 起 = 此刻 ?? new Date(), 确认于 = 开 ? p.settleConfirmedAt : null;
  const fixedAt = 确认于 && 确认于.getTime() > 起.getTime() ? 确认于 : 起;
  const 口: 负责人口径 = 试公式 ? { 口径: "公式", 结算金额比例: null, 底价视同: 底价视同("公式", 试公式), 公式: 试公式 } : await 事务里负责人的口径(tx, p.ownerId);
  if (口.口径 === "结算金额") {
    // 结算金额口径（T-0497）：成交金额 × 他的结算金额比例，不用底价；没配比例 / 成交金额没填 = 不固定（待配比例），配好后下次进来再固定
    const 算 = 算结算金额提成(成交.数, 口.结算金额比例);
    return 算 ? { 数据: { fixedAt, fixedOwnerId: p.ownerId, fixedDeal: 算.成交金额, fixedBase: null, fixedRateBase: null, fixedRatePremium: null, fixedTotal: 算.合计, fixedMode: "结算金额", fixedRateAmount: 算.结算金额比例, fixedCurrency: 成交.币种, fixedPremiumTiers: null, fixedTierFxRate: null } } : { 因: 没固定原因.待配比例 };
  }
  if (口.口径 === "公式") {
    // 自定义公式（T-0699）：算不出就不固定、说原因，绝不落进下面两段算法；固定时把当时各项的值、比例、上下限、汇率存成快照
    const 算 = await 按公式算(tx, 口.公式 ?? null, { id: projectId, phase: "订单", 成交, 底价行: c, 会取汇率: 设?.会取汇率, 改: 设?.项目改 });
    if (!算.ok) return { 因: 公式没固定话(算) }; if (算.缺费 && !人核过) return { 因: 费用没填话(算.缺费) };
    return { 数据: { fixedAt, fixedOwnerId: p.ownerId, fixedDeal: 成交.数, fixedBase: 公式引用(算.快照).用底价 ? 有效底价(c?.basePrice) : null, fixedRateBase: null, fixedRatePremium: null, fixedTotal: 算.快照.合计, fixedMode: "公式", fixedRateAmount: null, fixedCurrency: 成交.币种, fixedPremiumTiers: null, fixedTierFxRate: null, fixedFormula: JSON.stringify(算.快照) }, ...(算.缺费 ? { 缺费: 算.缺费 } : {}) };
  }
  const 底价 = 有效底价(c?.basePrice); if (!c || 底价 == null) return { 因: 没固定原因.没底价 }; // 底价口径：这时才要底价（每人选开着、没底价的在这里退出）
  // 底价的币种和现在的成交币种不同（旧数据按金额币种填、合同币种另有；或填后改了合同币种）：不固定，提成卡提示按合同币种重填底价
  if (!底价币种对得上(c, 成交.币种, p.currency)) return { 因: 没固定原因.币种对不上 };
  const 比例 = await 事务里负责人的比例(tx, p.ownerId);
  if (比例.分档坏) return { 因: 没固定原因.分档坏 };
  // 溢价分档（T-0698）：外币要拿成交币种的赢单日汇率比档，缺汇率 / 档位表坏了 = 不固定；汇率补上时 commission-fx-autofix.ts 再来一次
  const 档汇率 = await 取档汇率(tx, { id: projectId, phase: "订单" }, 比例, 成交.币种, 成交.数, 底价) ?? (设?.会取汇率 === 成交.币种 ? 1 : null); // 1 只为判会不会固定，预演不用算出来的数
  const 算 = 算提成(成交.数, 底价, 比例, 档汇率);
  if (!算) return { 因: `缺 ${成交.币种} 的${没固定原因.缺赢单汇率.slice(1)}` };
  return { 数据: { fixedAt, fixedOwnerId: p.ownerId, fixedDeal: 算.成交金额, fixedBase: 算.项目底价, fixedRateBase: 比例.底价比例, fixedRatePremium: 比例.溢价比例, fixedTotal: 算.合计, fixedPremiumTiers: 比例.溢价分档 ? JSON.stringify(比例.溢价分档) : null, fixedTierFxRate: 算.档汇率 ?? null } };
}
/** 按此刻的成交金额、底价、比例（负责人单设的 → 业务线那一套）把实际提成固定下来。底价没填、已经固定过 → 不动，返回 false */
export async function 固定实际提成(tx: 包库型<"财务">, projectId: string, 此刻?: Date, 人核过 = false, 这次是导入?: boolean): Promise<boolean> {
  const r = await 算固定(tx, projectId, 此刻, undefined, undefined, 人核过, 这次是导入);
  if (!("数据" in r)) return false;
  const 分 = await tx.entCommissionSplit.findMany({ where: { projectId }, orderBy: { percent: "desc" } });
  const 在组 = await 去掉离职组员(tx, (await 事务里读("财务", "项目", tx).projectMember.findMany({ where: { projectId, inviteStatus: "JOINED" }, select: { userId: true } })).map((m) => m.userId));
  const 数据 = { ...r.数据, fixedShares: 记分配快照(r.数据.fixedTotal, r.数据.fixedOwnerId, 分, 在组) };
  await tx.entCommission.upsert({ where: { projectId }, create: { projectId, ...数据 }, update: 数据 });
  return true;
}

/** 订单阶段结局「异常状态」：不算业绩、不算提成（E-789）。和 board.ts / channel-stats 同一个字串 */
const 异常结局 = "异常状态";
/** 不催底价的项目（T-0750）：异常状态、提成已线下结清、待判定还没选。头部标记、各处提醒、存量补发都只认这一个；撤标记 / 选了系统算 = 照常催 */
export const 不催底价 = (p: { result?: string | null; commissionOfflineSettledAt?: Date | null; commissionOfflinePendingAt?: Date | null }): boolean =>
  p.result === 异常结局 || !!p.commissionOfflineSettledAt || !!p.commissionOfflinePendingAt;

export const 补底价通知种类 = "提成";

export { 补底价键 };

/** 存量补发的文案分两类（E-564）：没结局 = 还没填底价；交付结清 = 已结清只差底价；别的结局照没结局那句。进订单时实时发的那条不走这里 */
function 补发文案(项目名: string, result: string | null): string {
  if (result && 同名们("交付结清").includes(result)) return `项目「${项目名}」已经结清，只差底价，补上才算得出提成`;
  return `项目「${项目名}」还没填底价，请补上`;
}

/**
 * 进订单还没填底价：给项目负责人记一条站内提醒，不拦、不推进（E-534，M-提成-01）。
 * 同一项目只发一次（key 带项目 id）；占位负责人（待分配）、公海里、已删、负责人停用的不发。
 * 事务里不能走 notify()（它用全局库连接，会和本事务抢写锁），所以直接用 tx 写同一张表、同一个唯一键；不推飞书（记成「没推」）。
 * 「财务管理」开着：负责人本人（填得了的）和财务名单每人一条，按人去重（E-1540 第 5 条）；不发本人 = 只在开着时管用，导入、存量补发传它，免得一次给本人刷一批。
 * 返回这个项目有没有新记（1 / 0；存量补发脚本用）
 */
export async function 提醒补底价(tx: Pick<包库型<"财务">, "projectNodeLog" | "project" | "entCommission" | "entNotice" | "user" | "setting" | "entMember" | "entDept">, projectId: string, 选: { 补发?: boolean; 不发本人?: boolean; 这次是导入?: boolean } = {}): Promise<number> {
  if (!有规矩("财务")) return 0;
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, ownerId: true, awaitAssignAt: true, pooledAt: true, phase: true, deletedAt: true, result: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
  if (!p || p.phase !== "订单" || p.deletedAt || p.awaitAssignAt || p.pooledAt || !p.ownerId) return 0;
  // 异常状态（E-789）、线下结清 / 待判定（E-566）不计提成：不催；改回进程、撤标记、选了系统算再发（同一项目只发一次）
  if (不催底价(p) || (选.这次是导入 ?? await 是导入单不计(tx, projectId))) return 0;
  const u = await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: p.ownerId }, select: { active: true, role: true } });
  if (!u?.active) return 0;
  const c = await tx.entCommission.findUnique({ where: { projectId }, select: { basePrice: true, fixedAt: true } });
  if (c?.fixedAt || 有效底价(c?.basePrice) != null) return 0;
  // 按结算金额、没用到底价的公式结算的人（T-0497、T-0699）：不催；每人选没开 = 一字不差照旧
  if (结算口径开关().每人选 && (await 事务里负责人的口径(tx, p.ownerId)).底价视同 !== "底价") return 0;
  const key = 补底价键(projectId);
  // 「财务管理」开着：本人填为主、没填时财务可补（E-1540 第 5 条），负责人本人和财务名单里在职的人都收。按人去重：谁收过谁不再收，不挡别人；财务名单空，本人照发；
  // 本人兼财务只一条；本人填不了（市场管理、只看的人）不发本人。分到人 / 换人 / 领公海不再补，见 分到人补底价提醒
  if (结算开着()) {
    const 收 = new Set(await 财务收件于(tx, await 读组织于(tx), await 财务收件人们(tx), projectId));
    if (!选.不发本人 && 能填底价({ id: p.ownerId, role: u.role }, p, await 读组织于(tx))) 收.add(p.ownerId);
    const 收过 = new Set((await 查通知("财务", tx, { where: { dedupeKey: key }, select: { userId: true } })).map((x) => x.userId));
    const 新收 = [...收].filter((uid) => !收过.has(uid));
    if (!新收.length) return 0;
    const 文 = 通知文字打码(选.补发 ? `项目「${p.name}」订单阶段还没填底价，请补上${结算底价名}` : `项目「${p.name}」已进订单，还没填${结算底价名}，请补上`).slice(0, 200);
    for (const uid of 新收) {
      await 存通知("财务", tx, {
        where: { userId_dedupeKey: { userId: uid, dedupeKey: key } },
        create: { id: randomUUID(), userId: uid, kind: 补底价通知种类, title: 文, body: "", link: 到卡(projectId, 提成落点), dedupeKey: key, feishuStatus: "没推", feishuError: "提成提醒只发站内" },
        update: {},
        select: { id: true },
      });
    }
    return 1;
  }
  // 一个项目只发一次（E-562）：不管发给谁、读没读——退出又进订单、换了负责人都不再发第二条
  if (await 查一条通知("财务", tx, { where: { dedupeKey: key }, select: { id: true } })) return 0;
  const id = randomUUID();
  const r = await 存通知("财务", tx, {
    where: { userId_dedupeKey: { userId: p.ownerId, dedupeKey: key } },
    create: {
      id, userId: p.ownerId, kind: 补底价通知种类,
      title: 通知文字打码(选.补发 ? 补发文案(p.name, p.result) : `项目「${p.name}」已进订单，还没填项目底价，请补上`).slice(0, 200),
      body: "", link: 到卡(projectId, 提成落点), dedupeKey: key, feishuStatus: "没推", feishuError: "提成提醒只发站内",
    },
    update: {},
    select: { id: true },
  });
  return r.id === id ? 1 : 0;
}

/**
 * 订单项目新分到人 / 换了负责人之后补发底价提醒（E-797 第 3 条）：进订单时没有负责人（待分配、在公海）或负责人已停用的，当时不发；
 * 之后分到在职的人，在这里补发一次，用「还没填底价，请补上」那句（同存量补发）。
 * 每个项目最多一次：去重键按项目（补底价键），不看负责人、不看读没读——换负责人、退出又进订单、再分一遍都不重发；
 * 阶段不是订单、有底价、还在公海 / 待分配、负责人停用的由 提醒补底价 自己判掉。每个写负责人的入口在写完负责人那一刻调（同一笔事务）。
 * 返回新记的条数；不是企业版什么都不做
 */
export async function 分到人补底价提醒(tx: Pick<包库型<"财务">, "projectNodeLog" | "project" | "entCommission" | "entNotice" | "user" | "setting" | "entMember" | "entDept">, projectIds: readonly string[]): Promise<number> {
  if (!有规矩("财务") || !projectIds.length) return 0;
  // 「财务管理」开着：老订单批量移交 / 换人 / 领公海不给财务和新负责人刷提醒，新负责人看项目头部「没填底价」（只在进订单那一刻、导入直接建在订单时发）
  if (结算开着()) return 0;
  const 订单们 = (await 分段查(projectIds, (段) => 事务里读("财务", "项目", tx).project.findMany({ where: { id: { in: 段 }, phase: "订单" }, select: { id: true } }))).map((x) => x.id);
  let 新 = 0;
  for (const id of 订单们) 新 += await 提醒补底价(tx, id, { 补发: true });
  return 新;
}

/**
 * 节点变了（lib/project/node-write.ts 的 改项目节点 在同一笔事务里调；改节点、按必填推进、导入、合并项目、线索验证都经它）：
 * 从别的阶段进到订单 = 赢单，固定实际提成。订单里同阶段结局变化（E-789）：异常改回进程补固定（导入改回的不补，T-0826；标异常不清已固定，读时排除）。企业版改节点不让出订单（10-27 定），「从订单退回去就清掉」只是兜底，正常走不到。不是企业版什么都不做。
 * 退出订单清掉已固定的实际提成时写一条操作记录（E-531）：谁（操作人）、从哪、改到哪、清了几条、清掉的金额合计；一条没清到不写
 */
export async function 节点变了的提成(
  tx: 包库型<"财务">, projectId: string,
  从: { phase: string; node: string; result?: string | null }, 到: { phase: string; node: string; result?: string | null }, 操作人: { id: string },
  at?: Date,
  /** 不发本人：导入改项目进订单时传，补底价提醒不发负责人本人。这次是导入：进订单时节点记录还没写、读不得，调用方明确传是或否（否也要传，别读到上一次的记录）；同阶段不传，照记录判 */
  提醒选: { 不发本人?: boolean; 这次是导入?: boolean; 不固定?: boolean } = {},
): Promise<void> {
  if (!有规矩("财务")) return;
  if (从.phase === 到.phase) {
    // 同阶段只看订单里「异常 → 非异常」（E-789）：只补固定 + 补底价提醒；已固定的是 no-op、快照原样保留。标异常不清已固定（只在读时排除），避免固定后改底价被绕过
    if (到.phase !== "订单") return;
    if (从.result === 异常结局 && 到.result !== 异常结局) {
      if (!提醒选.不固定) await 固定实际提成(tx, projectId);
      await 提醒补底价(tx, projectId, 提醒选);
    }
    return;
  }
  if (到.phase === "订单") {
    await 固定实际提成(tx, projectId, undefined, false, 提醒选.这次是导入);
    await 提醒补底价(tx, projectId, 提醒选);
  } else if (从.phase === "订单") {
    await 退出订单退结算确认(tx, projectId, 从, 到, 操作人, at);
    await 清已固定提成(tx, projectId, 从, 到, 操作人, at);
  }
}

/**
 * 退出订单阶段：已确认的结算改回待确认、确认人和时刻清掉，留痕；再进订单要重新确认，旧确认不自动生效（金额第一刀 A 审后补定）。
 * 这次固定的提成跟着退（随后 清已固定提成 把已固定的一并清掉并留痕）。不看「财务管理」开关：只动 settleStatus = 已确认 的行，没有结算数据的项目一字不变；
 * 金额、币种、填的人留着（待确认），重新确认时财务可核对
 */
async function 退出订单退结算确认(
  tx: 包库型<"财务">, projectId: string,
  从: { phase: string; node: string }, 到: { phase: string; node: string }, 操作人: { id: string }, at: Date | undefined,
): Promise<void> {
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, settleStatus: true, settleAmount: true, settleCurrency: true, settleConfirmedById: true, settleConfirmedAt: true } });
  if (p?.settleStatus !== "已确认") return;
  const 改 = await 改项目们("财务", tx, { id: projectId, settleStatus: "已确认" }, { settleStatus: "待确认", settleConfirmedById: null, settleConfirmedAt: null });
  if (!改.count) return;
  await 改通知们("财务", tx, { dedupeKey: { startsWith: `settle-todo:${projectId}:` } }, { readAt: null }); // T-1237：确认退回了
  const u = await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: 操作人.id }, select: { name: true } });
  const 位 = (x: { phase: string; node: string }) => `${x.phase}·${x.node}`;
  await 记操作("财务", tx, {
      userId: 操作人.id, userName: u?.name || "系统", ...(at ? { at } : {}),
      action: 退出订单结算动作, entity: "Project", entityId: projectId,
      summary: `项目「${p.name}」从「${位(从)}」改到「${位(到)}」，结算确认退回待确认，再进订单要重新确认`,
      detail: JSON.stringify({ 从阶段: 从.phase, 到阶段: 到.phase, 结算金额: p.settleAmount, 币种: p.settleCurrency, 原确认人: p.settleConfirmedById, 原确认时刻: p.settleConfirmedAt?.toISOString() ?? null }),
    });
}

/**
 * 没固定是不是卡在溢价分档上（没固定的原因 用，调用前已排除没底价、币种对不上、异常这些）：分档坏 / 缺汇率（带币种）；都不是 = null
 */
export async function 分档卡在哪(db: Pick<包库型<"财务">, "project" | "entCommission" | "setting" | "entMember" | "user" | "entProjectFx">, projectId: string, /** 确认之前预告用 */ 当已确认 = false): Promise<{ 种: "分档坏" } | { 种: "缺汇率"; 币种: string } | null> {
  const p = await 事务里读("财务", "项目", db).project.findUnique({ where: { id: projectId }, select: { ...项目字段of(), settleStatus: true } });
  const 底价 = 有效底价((await db.entCommission.findUnique({ where: { projectId }, select: { basePrice: true } }))?.basePrice);
  if (!p || 底价 == null) return null;
  const 比例 = await 事务里负责人的比例(db, p.ownerId);
  if (比例.分档坏) return { 种: "分档坏" };
  const 成交 = 订单展示金额(当已确认 ? { ...p, settleStatus: 结算状态值.已确认 } : p, 结算开着());
  return (await 取档汇率(db, p, 比例, 成交.币种, 成交.数, 底价)) == null ? { 种: "缺汇率", 币种: 成交.币种 } : null;
}

/** 清掉已固定的实际提成并写操作记录（E-531；退出订单用）：条数、金额放句首；一条没清到不写 */
async function 清已固定提成(
  tx: 包库型<"财务">, projectId: string,
  从: { phase: string; node: string; result?: string | null }, 到: { phase: string; node: string; result?: string | null }, 操作人: { id: string },
  at: Date | undefined,
): Promise<void> {
  const 清的 = await tx.entCommission.findMany({ where: { projectId, fixedAt: { not: null } }, select: { fixedTotal: true, basePriceCurrency: true, fixedMode: true, fixedCurrency: true } });
  if (!清的.length) return;
  await tx.entCommission.updateMany({
    where: { projectId, fixedAt: { not: null } },
    data: 清固定列,
  });
  const 合计金额 = 两位(清的.reduce((n, r) => n + (r.fixedTotal ?? 0), 0));
  const u = await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: 操作人.id }, select: { name: true } });
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, currency: true } });
  // 「财务管理」开着：已固定提成的币种 = 固定时记的底价币种（没记 = 项目币种）；关着不变（项目币种）
  const 清币种 = 结算开着() ? (清的[0]?.fixedMode ? 清的[0]?.fixedCurrency : 清的[0]?.basePriceCurrency) || p?.currency : p?.currency;
  const 位 = (x: { phase: string; node: string }) => `${x.phase}·${x.node}`;
  await 记操作("财务", tx, {
      userId: 操作人.id, userName: u?.name || "系统", ...(at ? { at } : {}),
      action: "clear-commission", entity: "Project", entityId: projectId,
      // 条数、金额放句首：操作记录的内容列一行省略号，只露前半句（11-29）
      summary: `清掉 ${清的.length} 条已固定提成，合计 ${金额格式(合计金额, 清币种)}：项目${p?.name ? `「${p.name}」` : ""}从「${位(从)}」改到「${位(到)}」`,
      detail: JSON.stringify({ 操作人id: 操作人.id, 从阶段: 从.phase, 从节点: 从.node, 到阶段: 到.phase, 到节点: 到.node, 项目: p?.name || "—", 清掉条数: 清的.length, 清掉金额合计: 合计金额, 币种: 清币种 || "CNY" }),
    });
}

/**
 * 项目头部的「没填底价」标记（E-560）：订单阶段、没填底价、实际提成还没固定。能打开这个项目的人都给（不看 能看提成：销售教练等看不到提成卡的也看得到），
 * 常驻、不发通知。能填 = 只有项目负责人（能填底价），头部那一下才可点、去提成卡的底价格；别人只看。不是企业版 → null
 */
export async function 读底价提示(
  me: 谁,
  p: { id: string; ownerId: string; pooledAt: Date | null; phase?: string; result?: string | null; commissionOfflineSettledAt?: Date | null; commissionOfflinePendingAt?: Date | null },
  org: 组织 | null,
  db: Pick<包库型<"财务">, "entCommission" | "setting" | "user" | "projectNodeLog">,
): Promise<{ 能填: boolean; 本人?: true } | null> {
  // 异常状态（E-789）、线下结清 / 待判定（T-0750）不计提成：头部不标「没填底价」
  if (!有规矩("财务") || p.phase !== "订单" || 不催底价(p)) return null;
  // 按结算金额口径结算的人不用底价（T-0497）：头部不标；隐藏结算底价开着时底价对他藏的人也不标（T-0696）
  const 口径 = (await 事务里负责人的口径(db, p.ownerId)).底价视同;
  if (结算口径开关().每人选 && 口径 !== "底价") return null;
  if (按口径隐藏(me, p.ownerId, org, 口径)) return null;
  const c = await db.entCommission.findUnique({ where: { projectId: p.id }, select: { basePrice: true, fixedAt: true } });
  if (有效底价(c?.basePrice) != null || c?.fixedAt || (await 是导入单不计(db, p.id))) return null;
  // 「财务管理」开着的订单：负责人本人去提成卡填（本人 = true），财务和系统管理员去结算卡补
  return { 能填: 不能写底价话(me, p, org, 口径) === null, ...(结算开着() && 本人填底价(me, p, org, 口径) ? { 本人: true as const } : {}) };
}

/** 项目详情的提成卡：不是企业版、看不了 → null。叫 = id → 名字（页面上已经查过人） */
export async function 读项目提成(
  me: 谁,
  p: { id: string; ownerId: string; pooledAt: Date | null; phase: string; amount: number; currency: string; contractAmount?: number | null; contractCurrency?: string | null; settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null; result?: string | null; commissionOfflineSettledAt?: Date | null; commissionOfflinePendingAt?: Date | null },
  在组ids: readonly string[],
  org: 组织 | null,
  叫: (uid: string) => string,
  db: 包库型<"财务">,
): Promise<提成卡 | null> {
  if (!有规矩("财务")) return null;
  const 待判定 = !!p.commissionOfflinePendingAt && !p.commissionOfflineSettledAt;
  // 待判定的项目：财务要在提成卡上选，不在「能看提成」里的也让看
  const c = await db.entCommission.findUnique({ where: { projectId: p.id } });
  // 固定了的：比例、口径、谁看得到底价、分到每人都认固定时记下的那位（T-1291）；改、填那几样仍看现负责人
  const 归 = 提成负责人(p.ownerId, c);
  const { 进组, 在组 } = await 卡上的组员(db, 在组ids, !!c?.fixedAt, org);
  if (!能看提成(me, p, 进组, org, 归) && !(待判定 && 能判待判定(me, org))) return null;
  const 账号 = c?.fixedAt ? await 固定那位的账号(db, 归) : null;
  const 归人 = 账号 && (账号.active ? (归 !== p.ownerId ? 账号.name : null) : `${账号.name}（已停用）`);
  // 固定时存了分配快照的：分给谁、几个百分点都认快照；退组、停用的人照列
  const 快 = 读分配快照(c), 照 = 快 && 快照分配(快);
  const 快人 = 照?.在组.size ? await 事务里读("财务", "人员", db).user.findMany({ where: { id: { in: [...照.在组] } }, select: { id: true, name: true, active: true } }) : [];
  const 别名 = new Map(快人.filter((u) => !u.active || !在组.has(u.id)).map((u) => [u.id, u.active ? u.name : `${u.name}（已停用）`]));
  const 称 = (uid: string) => 别名.get(uid) ?? 叫(uid);
  const [现分, 三套, 按人] = await Promise.all([
    db.entCommissionSplit.findMany({ where: { projectId: p.id }, orderBy: { percent: "desc" } }),
    读提成比例(),
    读按人提成比例(),
  ]);
  const 分 = 照?.分 ?? 现分, 分给 = 照?.在组 ?? 在组;
  const { 比例, 范围, 单设 } = 取提成比例(三套, 按人, 归,
    // 停用的人不在组织成员里：业务线和固定时一样直接读成员表（T-1479）
    org?.成员.get(归)?.line ?? (await 事务里读("财务", "人员", db).entMember.findUnique({ where: { userId: 归 }, select: { line: true } }))?.line);
  // 结算口径（T-0497）：每人选没开 = 底价（一字不差）；开着 = 负责人自己选的（隐藏结算底价不改口径，T-0696）
  const 口 = 取结算口径(按人, 归, 结算口径开关());
  const 金额口径 = 口.口径 === "结算金额", 底价口径 = 口.口径 === "底价", 公式口径 = 口.口径 === "公式";
  // 公式用到底价 = 底价那几件事（藏不藏、谁填、催不催）视同按底价提成（T-0699）
  const 公式 = 公式口径 ? await 读某人公式(db, 归) : null, 视同 = 底价视同(口.口径, 公式), 用底价 = 视同 === "底价";
  // 隐藏结算底价开着：只给财务、系统管理员和按底价提成的负责人本人（T-0696）
  const 隐 = 按口径隐藏(me, 归, org, 视同);
  // 按结算金额提成的比例同样只给负责人本人、财务、系统管理员（和「只给合计」一致）
  const 藏比例 = 隐 && me.id !== 归;
  // 订单阶段由本人在提成卡上填：摆框要用的币种和「看到的」
  const 本人框 = 结算开着() && p.phase === "订单" && 本人填底价(me, p, org, 视同);
  const 该记 = 结算开着() && p.phase === "订单" ? 底价要记的币(p) : null, 记币 = 本人框 ? 该记 : null;
  const 线下结清 = !!p.commissionOfflineSettledAt;
  // 标了线下结清：不算预估、不显示实际，也不分到每人（不在系统计提）
  // 异常状态（E-789）：同线下结清，不算预估、不显示实际、不分到每人
  const 异常不计 = p.result === 异常结局;
  // 导入单不计（T-1143）：订单阶段、没固定过的才认；固定过的照固定的给
  const 导入单 = p.phase === "订单" && !c?.fixedAt && (await 是导入单不计(db, p.id));
  const 不计 = 线下结清 || 待判定 || 异常不计 || 导入单;
  const 开 = 结算开着(); // 金额第一刀：提成卡的成交金额也走看板同一取法（结算 → 合同 → 预计）；关着不认结算三列，一字不变
  const 成交钱 = 订单展示金额含来源(p, 开);
  const 成交 = { 数: 成交钱.数, 币种: 成交钱.币种 };
  // 底价币种和现在的成交币种不同：预估不算，提示重填
  const 币种不符 = !底价币种对得上(c, 成交.币种, p.currency);
  // 要不要重填看存的时候会记哪种币：订单阶段按结算币种记（结算没确认时可能和成交币种不同，那时只是先不出预估）。谁看都一样判（T-1520）
  const 要重填 = 该记 ? !底价币种对得上(c, 该记, p.currency) : 币种不符;
  const 能预估 = !不计 && !币种不符 && 底价口径;
  const 档汇率 = 能预估 ? await 取档汇率(db, p, 比例, 成交.币种, 成交.数, 有效底价(c?.basePrice)) : 1;
  const 预估 = 能预估 ? 算提成(成交.数, 有效底价(c?.basePrice), 比例, 档汇率) : null;
  const 请 = me.id === p.ownerId ? "请" : "请项目负责人";
  const 要重填话 = !不计 && 用底价 && !隐 && 要重填 ? (该记 ? `底价是按 ${c?.basePriceCurrency || p.currency} 填的，现在按 ${该记} 记，${请}按 ${该记} 重填` : `底价是按 ${c?.basePriceCurrency || p.currency} 填的，现在成交币种是 ${成交.币种}，${请}按 ${成交.币种} 重填`) : null;
  // 不用重填、只是结算没确认：另用一个字段，界面不当成要重填；确认后还可能缺别的条件，这里不承诺会算出来
  const 等确认 = !不计 && 用底价 && !隐 && !要重填 && 币种不符 ? "结算还没确认，先不出预估" : null;
  // 公式口径的算式、预估、固定行、算不出的原因；看不全的人只有合计。不计提成的一样都不给
  const 公 = 不计 ? undefined : await 读公式卡数(me, db, { id: p.id, phase: p.phase, 成交, 底价行: c, 公式口径, 公式, 隐, 一律看: 一律看得到底价(me, org), 本人: me.id === 归, 要重填话: 要重填话 ?? 等确认, 已确认: 开 && p.settleStatus === 结算状态值.已确认, 固定行: c });
  // 溢价分档算不出来（T-0698）：说清卡在哪；藏底价的人不给（分没分档也不说）
  const 分档没数 = !能预估 || 隐 || 有效底价(c?.basePrice) == null ? null
    : 比例.分档坏 ? { 话: 分档坏话, 后: 分档坏后话 }
    : 档汇率 != null ? null
    : p.phase === "订单" ? { 话: `缺 ${成交.币种} 的赢单日汇率，录上后才能按档算`, 后: "赢单日汇率录上、财务确认结算后固定" }
    : { 话: "进订单、取到赢单日汇率后才能按档算" };
  const 结算金额预估 = 不计 || !金额口径 ? null : 算结算金额提成(成交.数, 口.结算金额比例);
  // 已固定的结算金额口径行；隐底价开着时，固定过的底价口径行也按「只有合计」给（不露底价、底价比例）
  const 结算金额实际: 结算金额实际 | null = !不计 && c?.fixedAt && c.fixedTotal != null && (c.fixedMode === "结算金额" || ((隐 || !固定行算式(c)) && c.fixedMode == null))
    ? (() => {
        const 算 = c.fixedMode === "结算金额" ? 算结算金额提成(c.fixedDeal, c.fixedRateAmount)?.合计 : 固定行算式合计(c);
        return { 成交金额: c.fixedDeal ?? 0, 结算金额比例: c.fixedMode === "结算金额" && !藏比例 ? c.fixedRateAmount ?? null : null, 合计: c.fixedTotal!, 固定于: c.fixedAt!.toISOString(), ...(c.fixedMode === "结算金额" && 藏比例 ? { 比例隐: true as const } : {}), ...(算 != null && 算 !== c.fixedTotal ? { 按算式: 算 } : {}) };
      })()
    : null;
  // 只用固定时自己存的比例 / 档位 / 汇率重算，不读现在的设置和汇率表
  const 当时 = !不计 && !隐 && c?.fixedAt && c.fixedMode == null ? 固定行算式(c) : null;
  const 实际 = 当时 && c
    ? (() => {
        const 算: 提成算式 = 当时;
        const 合计 = c.fixedTotal ?? 算.合计;
        return { ...算, 合计, 比例: 当时.比例, 固定于: c.fixedAt!.toISOString(), ...(合计 !== 算.合计 ? { 按算式: 算.合计 } : {}) };
      })()
    : null;
  const 每人 = (不计 ? [] : 分到每人(实际 ? 实际.合计 : 结算金额实际 ? 结算金额实际.合计 : 公?.实际 ? 公.实际.合计 : 金额口径 ? 结算金额预估?.合计 ?? null : 公式口径 ? 公?.预估?.合计 ?? null : 预估?.合计 ?? null, 归, 分, 分给)).map((x) => ({ ...x, name: 归人 && x.userId === 归 ? 归人 : 称(x.userId) }));
  const 卡币种 = 公?.实际 || 结算金额实际 || 实际 ? 固定提成币种(c, p.currency, 成交.币种, 开) : 成交.币种;
  return {
    // 「财务管理」开着：已固定的提成币种 = 当时固定用的底价币种（没记的老数据 = 项目币种），不跟着现在的成交币种走（确认结算后成交币种可能换成结算币种）；关着一律旧算法（跟成交币种）
    成交币种: 成交.币种, // 隐底价开着时按底价固定过的行（fixedMode 空）也是按固定时的底价币种固定的，不跟现在的成交币种走
    币种: 卡币种, 成交金额: 成交.数, ...(开 ? { 成交来源: 成交钱.来源 } : {}), 项目底价: 隐 ? null : 显示底价(c), ...(!隐 && 显示底价(c) != null && !底价币种对得上(c, 卡币种, p.currency) ? { 底价币: c?.basePriceCurrency || p.currency } : {}), 比例: 隐 ? null : 比例, 范围, 单设: 隐 ? null : 单设, 预估: 隐 ? null : 预估, 实际, 每人,
    口径: 口.口径, 结算金额比例: 藏比例 ? null : 口.结算金额比例, 结算金额预估: 结算金额预估 && 藏比例 ? { ...结算金额预估, 结算金额比例: null } : 结算金额预估, 结算金额实际, ...(公 ? { 公式: 公 } : {}),
    ...(藏比例 && 口.结算金额比例 != null ? { 比例隐: true as const } : {}),
    // 藏底价的人：预估只给合计（明细带着底价、溢价、两段提成），比例、单设也不给
    ...(隐 ? { 隐底价: true as const, ...(金额口径 ? {} : { 预估合计: (公式口径 ? 公?.预估 : 预估)?.合计 ?? null }) } : {}),
    线下结清: 线下结清 ? { 时刻: p.commissionOfflineSettledAt!.toISOString() } : null,
    ...(异常不计 ? { 异常不计: true as const } : {}),
    ...(导入单 ? { 导入不计: true as const } : {}),
    能标线下结清: 是系统管理员(me, org) && (线下结清 || !c?.fixedAt),
    待判定: 待判定 ? { 时刻: p.commissionOfflinePendingAt!.toISOString() } : null,
    // 只有结局已经是交付结清、销售管理 / 系统管理员才摆选项；销售只看得到提示
    能判待判定: 待判定 && 是交付(p.result) && 能判待判定(me, org),
    ...(要重填话 && !实际 && !公?.实际 ? { 提示: 要重填话 } : {}),
    ...(等确认 && !实际 && !公?.实际 ? { 等确认 } : {}),
    ...(分档没数 && !实际 && !结算金额实际 && !公?.实际 ? { 分档没数 } : {}),
    ...(!不计 && 用底价 && !隐 && p.phase === "订单" && !c?.fixedAt && 有效底价(c?.basePrice) == null ? { 待补底价: true } : {}),
    能改: 能改分配(me, p, org, 归),
    ...(归 !== p.ownerId ? { 换过负责人: true as const } : {}),
    // 订单阶段：按底价提成的负责人本人在提成卡填；财务（和系统管理员）只补空的，在结算卡写
    能填底价: 不能写底价话(me, p, org, 视同, await 财务能写底价(db, p.ownerId, c, org)) === null,
    ...(记币 ? { 本人填: { 币: 记币, 看到的: { 结算币种: p.settleCurrency ?? null, 底价: 有效底价(c?.basePrice), 底价币种: 有效底价(c?.basePrice) == null ? null : c?.basePriceCurrency ?? null } } } : {}),
    能更正: (!!实际 || !!结算金额实际 || !!公?.实际) && 能更正提成(me, org),
    组员: [...new Set([...在组, ...(照?.在组 ?? [])])].filter((uid) => uid !== 归).map((uid) => ({ userId: uid, name: 称(uid) })),
    分配: Object.fromEntries(分.filter((s) => 分给.has(s.userId)).map((s) => [s.userId, s.percent])),
  };
}
