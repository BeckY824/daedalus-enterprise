/**
 * 客户三态 · 读库和夜扫（M-公海-16～M-公海-37，三态落地计划 P4）。算法在 tri-state.ts（纯函数），这里只把库里的事实收齐、把结果写回去。
 *
 * 收哪些事实（一位客户）：
 *   - 计时范围（M-公海-34）：有负责人（不是无负责人占位账号）、不在客户公海、没标无效；负责人是市场（市场角色、又不兼销售）的不计；已删的读不到（软删统一滤掉）
 *   - 最近有效沟通日（拨钟、回满额度同源，T1 / T2，tri-state-quota.ts 有内容的沟通）：挂客户的、挂名下任一项目的（含同事负责的，沟通都带着 customerId）都算；
 *     一条算哪天按沟通生效日（M-公海-54：沟通日期和写入时间取早的，补录旧沟通只推到它发生那天，填未来日期的按写入时间）；空的、不足 4 字、只有占位词、只有素材链接的不算，AI 起草成功的算；
 *     同号再次录入的系统留痕（标题以 同号标题 开头，same-number-mark.ts）不是沟通，不算（11-03 设计、用户 11-20：不替负责人续钟）
 *   - 最近项目推进日：名下项目建项目和换节点（ProjectNodeLog kind = node）里最晚的（T8：建项目算一次动静，建完转给同事的照算在客户上）；
 *     退回了项目公海的项目（T3），退回前的推进算到退回那天为止，退回本身不算动静
 *   - 额度重置日（T4）：最近有效沟通、最近一次从公海领走 / 分走里较晚的那天，继续持有额度从这天起重新数
 *   - 名下项目（没进公海的）：阶段、业务线（项目业务线：没填按负责人的线）、同事负责、结束没有、结束日（最后一行带结局的换节点留痕，没有就 updatedAt）
 *   - 导入完成日：这位客户是哪一批导入建的（EntImportRow entity = customer、kind = create，批次没撤销）那一批的完成时刻
 *   - 换负责人（CustomerOwnerLog）：assign = 转让、deactivate = 离职交接、claim = 公海捞取、pool-assign = 公海指派、market-assign = 市场首次分配；
 *     undo、pool-release 不算。转让 / 离职交接归不归零第一次被算到时存在那一行（clockReset，迁移 127），之后只读（M-公海-20 / M-公海-37：改规则不回改历史）。
 *     撤销转让（T7）：企业版撤销会删掉被撤的那一行（owner-log-db.ts 删被撤的换负责人记录），次数和钟都还原；
 *     同一对负责人 7 天内第 2 次起撤销的，状态留痕里记「撤销转让·计次」，算次数时当一次不归零的转让（tri-state-transfer.ts 撤销计次们）
 *   - 推后、暂缓回收：读状态留痕（tri-state-quota.ts 留痕转推后 / 最近暂缓回收日）
 *   - 本轮提醒：钟上的 noticeCount / lastNoticeDay。待回收时当「本轮待回收提醒次数 / 最近提醒日」；沉睡时 lastNoticeDay 当「本轮进入沉睡提醒日」
 *     （沉睡期间发的周报也写 lastNoticeDay，日子都不早于沉睡节点日，不影响「进入沉睡那条发过没有」的判法）；换状态时清零，
 *     同一轮里进出活跃（白天存了又撤）不清，见 钟要改
 *
 * 写什么：
 *   - 客户钟：一位客户一行，状态（活跃 / 沉睡 / 待回收；该进公海也记待回收；进了客户公海记「公海」）、进入日、被挡、成交成立日（首次成立那天）、额度缓存（次数、合计天数、额度上次重置日）
 *   - 状态留痕：第一次建钟、每次换状态、被挡、自动进公海各一行，方式「自动」
 *   - 自动进客户公海（M-公海-17 唯一的自动动作）：同手动放进公海那一套（pool-link.ts 客户名下在推项目进公海 + 客户进公海清负责人），
 *     公海那一行不记操作人（统一公海「入池方式」认成超时回收），项目留痕记系统
 *
 * 只在企业版、项目模式开着、组织规则里三态开着时跑；三态开着时项目超时回收不再跑（db.ts 按规则收回）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { getBusiness } from "@/lib/business";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import type { 组织规则 } from "@/lib/project/org-rules";
import { 算三态, 沟通是计时起点, 加天, 起算偏移上限天, 解除后几天收, 计时起算日, 三态扫过键, type 三态事实, type 三态结果, type 三态项目 } from "./tri-state";
import { 去掉合并挪来的 } from "./merge-moved-logs";
import { 换负责人们of, 撤销计次方式, 并上撤销计次, 换人方式, type 换人行 } from "./tri-state-transfer";
export { 换负责人们of } from "./tri-state-transfer";
import { 读聊天原文们, 是聊天原文附件 } from "./feishu-raw-judge";
import { 待交接理由, 有内容的沟通, 沟通生效时刻, 沟通生效时刻SQL, 生效时刻余量, 额度沟通日of, type 额度候选沟通, 新尺子词表, 历史不算原因话, 无效沟通原因of, type 无效沟通原因, type 历史不算 as 历史不算型, type 动静事件, 暂缓回收次数, 默认占位词, 占位词键, 默认敷衍词, 敷衍词键, 二期起键, 整词起键, 首条起键, 首条字数键, 首条词数键, 首条默认字数, 首条默认词数, 规整占位词, type 判定词表, type 沟通附件, 附件认法, 留痕转推后, 最近暂缓回收日, 留痕方式, 自动收回次数, 自动进公海说法, type 留痕行 } from "./tri-state-quota";
import { 项目业务线 } from "./assign-line";
import { 进公海理由句 } from "./tri-state-label";
import { 读组织, type 组织 } from "./org";
import { 读驻场暂缓, 客户在暂缓, 客户的暂缓段们, 驻场暂缓到期检查, 驻场暂缓开始检查 } from "./tri-state-onsite";
import { 找直属上级, 本人在职 } from "./tri-state-people";
import { 是市场角色, 是销售角色 } from "./permissions";
import { 无负责人占位Id, 无负责人占位Id只读 } from "@/lib/no-owner-db";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "./soft-delete-core";
import { 查完再写 } from "@/lib/check-then-write";
import { 交接中的客户, 待确认, 离职盖住的客户 } from "./handover-db";
import { 客户名下在推项目进公海, 客户进公海清负责人 } from "./pool-link";
import { 客户退回前查联系方式, 退回号码种类表 } from "./return-contact-check";
import { 系统 } from "@/lib/project/timeout";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 忘掉企业版范围 } from "./visibility";
import { recordAudit } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { 记回收 } from "./recycle-cap";
import { 不是同号留痕SQL } from "./same-number-mark";
import { beijingDay } from "@/lib/business-clock";
import { 是仅记录用 } from "@/lib/project/system-created";
import { 待审批的客户ids } from "./release-cap";

type 库 = Prisma.TransactionClient | typeof prisma;
type 号码种类表 = Awaited<ReturnType<typeof 退回号码种类表>>;

/** 钟上存的状态：该进公海（被挡、交接中没收成的）也记待回收 */
export type 钟状态 = "活跃" | "沉睡" | "待回收";
/** 钟上「进了客户公海」的状态值（自动进公海、或别的路进了公海后夜扫标掉）：列表按状态查时不和待回收混；领走 / 分走后按换负责人重新起算 */
export const 公海状态 = "公海";
export const 钟状态of = (r: Extract<三态结果, { 计时: true }>): 钟状态 => (r.状态 === "该进公海" ? "待回收" : r.状态);

/** 自动进客户公海那一行的说明（CustomerPool.reason、项目 pool-release 留痕、状态留痕都写它） */
export const 三态进公海理由 = 进公海理由句;
/** 被挡住时留痕那一句（M-公海-27；T5 起对用户统一叫「暂缓回收」，标识符照旧叫被挡） */
export const 被挡理由 = "到期该进公海，名下有同事在推的项目，暂缓回收，等条线总管理裁决";
/** T5 改名前写的那一句（认旧留痕用） */
const 旧被挡理由 = "到期该进公海，名下有同事在推的项目，挡住了，等条线总管理裁决";
/** 暂缓回收解除（挡住的同事项目都结束了）留痕那一句（T5） */
export const 暂缓解除理由 = `名下同事的项目都结束了，暂缓回收解除：提醒 1 次，满 ${解除后几天收} 天没人处理自动进客户公海`;

/** 夜扫「今天按这份规则扫过了」的记号（Setting）：定义挪到 tri-state.ts（列表也读，不引这份） */
export { 三态扫过键 };


/** 一位客户收齐的东西：算三态要的事实 + 钟 + 留痕（写回时要） */
export type 三态客户 = {
  id: string;
  name: string;
  /** 简称、客户编号（11-19 客户名称选填）：通知里全称空着兜它们（通知里的客户名），不写成「」 */
  shortName?: string | null;
  customerNo?: number | null;
  salesOwnerId: string;
  /** 客户业务线（找哪位条线总管理先看它，M-公海-24） */
  bizLine: string | null;
  在公海: boolean;
  事实: 三态事实;
  钟: Prisma.EntCustomerClockGetPayload<object> | null;
  留痕: 留痕行[];
  /** 名下同事负责、没结束的项目负责人（裁决「让同事结束项目」时通知谁） */
  同事们: string[];
  /** 这次才第一次算出归不归零的转让 / 离职交接（CustomerOwnerLog id → 归零），写库的调用方用 存归零 存下 */
  待存归零: { id: string; 归零: boolean }[];
  /** 负责人账号停用了（T12） */
  负责人停用: boolean;
  /** 这一任负责人名下已经标过「待交接」（T12：最近一次换负责人以后、记的是这位负责人）的那天；没标 null */
  待交接日: string | null;
  /** 状态留痕原行（时间正序）：客户详情「客户状态」那一段直接用，不再另查 */
  痕行们: 痕原行[];
  /** E-864：拨钟的那天只有启用新门槛之前写的沟通、且按新尺子一条都不够格 = 不算的原因；提醒、详情、留痕读它，不改计时起点 */
  历史不算?: 历史不算型;
};

/** 收三态客户 读出来的一行状态留痕 */
export type 痕原行 = { id: string; customerId: string; at: Date; userId: string | null; fromState: string | null; toState: string; via: string; reason: string | null; holdDays: number | null; fromOwnerId: string | null };

/** 收三态客户 读的客户行（页面已经读过的可以直接递进来，见 预读） */
type 客户行 = {
  id: string; name: string; shortName?: string | null; customerNo?: number | null; salesOwnerId: string; bizLine: string | null; poolInvalidAt: Date | null;
  pool: unknown; entClock: Prisma.EntCustomerClockGetPayload<object> | null;
};

/**
 * 同一请求里已经读过的东西（客户详情页渲染：客户行连钟、换负责人记录、占位词），递进来就不再查。
 * 只给页面渲染用（不在事务里）；事务里的按钮动作、夜扫照旧现读
 */
export type 三态预读 = {
  客户们?: readonly 客户行[];
  换人?: readonly (换人行 & { customerId: string; id: string })[];
  占位词?: 判定词表;
  占位Id?: string | null;
};

export { 待交接理由 } from "./tri-state-quota";

/** 把第一次算出来的归不归零存到换负责人那一行（只写还空着的，别人先存了不覆盖） */
export async function 存归零(db: 库, 们: Iterable<Pick<三态客户, "待存归零">>): Promise<void> {
  for (const c of 们) for (const x of c.待存归零) await db.customerOwnerLog.updateMany({ where: { id: x.id, clockReset: null }, data: { clockReset: x.归零 } });
}

export const 分批 = <T,>(xs: readonly T[], n = 500): T[][] => {
  const 出: T[][] = [];
  for (let i = 0; i < xs.length; i += n) 出.push(xs.slice(i, i + n));
  return 出;
};
/** SQLite 一句最多 999 个变量（Prisma 超了抛 P2029）：`in: <随条数增长的数组>` 一律分段查，每段不超过这个数，留余量给同句里别的条件 */
export const 分段上限 = 400;
/** 分段查：按 分段上限（默认）切开逐段查、结果拼起来；空数组不查库。顺序执行，不一下占满连接 */
export async function 分段查<T, R>(xs: readonly T[], 查: (段: T[]) => Promise<R[]>, n = 分段上限): Promise<R[]> {
  const 出: R[] = [];
  for (const 段 of 分批(xs, n)) 出.push(...(await 查(段)));
  return 出;
}

/**
 * E-843：这些沟通带什么附件（录音 / 通话记录 = audio 类、图片）。附件是保存后才传的，所以计时链每次判有效都现查。
 * 新门槛没启用 = 附件不影响判定，不查库（回空表）。db 默认全局 prisma；在事务里调用要传事务的 db（E-864）
 */
export async function 读沟通附件们(ids: readonly string[], 词: 判定词表, db: Pick<库, "attachment"> = prisma): Promise<Map<string, 沟通附件>> {
  const 出 = new Map<string, 沟通附件>();
  if (!ids.length) return 出;
  const 行们 = await 分段查([...new Set(ids)], (段) => db.attachment.findMany({ where: { followUpId: { in: 段 } }, select: { id: true, followUpId: true, mime: true, tag: true, name: true } }));
  // 242-1：飞书挂的「聊天原文.txt」读出来，有效沟通按原文判；不受新门槛启用与否影响
  const 原文们 = await 读聊天原文们(行们);
  for (const a of 行们) {
    if (!a.followUpId) continue;
    const x = 出.get(a.followUpId) ?? {};
    if (词.首条) x[附件认法(a)] = true;
    const 原 = 原文们.get(a.followUpId);
    if (原) x.原文 = 原;
    else if (是聊天原文附件(a.name)) {
      x.原文读不到 = true; // 248：原文文件读不到按算有效，留一行日志
      console.warn(`[tri-state-db] 聊天原文读不到，按算有效 ${a.followUpId}`);
    }
    if (Object.keys(x).length) 出.set(a.followUpId, x);
  }
  return 出;
}
const 较晚日 = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : a > b ? a : b);

/**
 * 把这些客户的事实收齐。db 传 tx 时在事务里读（自动进公海前按最新的重算一遍）。
 * 调用方包 看全部()：同事的项目、沟通都要算进来
 */
export async function 收三态客户(db: 库, ids: readonly string[], 规则: 组织规则, org: 组织, 现在: Date, 预读: 三态预读 = {}): Promise<Map<string, 三态客户>> {
  const 出 = new Map<string, 三态客户>();
  if (!ids.length) return 出;
  // 只读：占位账号没建过就当没有（谁也不会挂在它名下），渲染页面时不写库
  const 占位 = 预读.占位Id !== undefined ? 预读.占位Id : await 无负责人占位Id只读(db);
  const 起算日 = 规则.超时回收.起算日 || undefined;
  const 成员线 = new Map([...org.成员].map(([id, m]) => [id, { line: m.line }]));
  const 暂缓存 = await 读驻场暂缓();
  const 暂缓今天 = beijingDay(现在);
  for (const 批 of 分批(ids)) {
    const 这批 = new Set(批);
    const 预读客户 = 预读.客户们?.filter((c) => 这批.has(c.id));
    const 客户们: 客户行[] = 预读客户 && 预读客户.length === 批.length ? 预读客户 : await db.customer.findMany({
      where: { id: { in: 批 } },
      select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true, bizLine: true, poolInvalidAt: true, pool: { select: { customerId: true } }, entClock: true },
    });
    // 在推的、退回了项目公海的、软删了的一句读回来，下面分开。软删的只给额度重置当动静用（M-公海-54：删了项目额度不往回翻，同钟的 progressDay 兜底）
    const 连删的 = await 看已删(() => db.project.findMany({
      where: { customerId: { in: 批 } },
      select: { id: true, customerId: true, ownerId: true, phase: true, node: true, source: true, result: true, bizLine: true, createdAt: true, updatedAt: true, pooledAt: true, deletedAt: true },
    }));
    const 全部项目 = 连删的.filter((p) => p.deletedAt === null);
    const 删了的 = 连删的.filter((p) => p.deletedAt !== null);
    const 项目们 = 全部项目.filter((p) => p.pooledAt === null);
    // T3：退回了项目公海的项目，退回前的推进照算到退回那天为止（不算退回本身，也不往后加成）
    const 退回的 = 全部项目.filter((p) => p.pooledAt !== null);
    const 项目ids = 连删的.map((p) => p.id);
    const 推进 = new Map<string, Date>(), 结局 = new Map<string, Date>();
    /** 每个项目换节点的时刻（额度重置判定要知道每次推进是什么时候写的，M-公海-54） */
    const 换节点们 = new Map<string, Date[]>();
    for (const 小 of 分批(项目ids)) {
      // 换节点一句读：最近换节点、最近定结局在内存里取最晚
      // 软删项目的留痕也要（限定层按项目滤掉了删了的），同上
      for (const g of await 看已删(() => db.projectNodeLog.findMany({ where: { projectId: { in: 小 }, kind: "node" }, select: { projectId: true, at: true, toResult: true } }))) {
        const t = g.at;
        换节点们.set(g.projectId, [...(换节点们.get(g.projectId) ?? []), t]);
        if (!推进.has(g.projectId) || 推进.get(g.projectId)! < t) 推进.set(g.projectId, t);
        if (g.toResult !== null && (!结局.has(g.projectId) || 结局.get(g.projectId)! < t)) 结局.set(g.projectId, t);
      }
    }
    const 沟通日 = await 最近沟通日们(db, 批, 现在, 预读.占位词);
    const 导入 = await 导入完成日们(db, 批);
    const 偏移 = await 起算偏移们(db, 批);
    const 预读换人 = 预读.换人 && 预读客户 && 预读客户.length === 批.length ? 预读.换人.filter((x) => 这批.has(x.customerId)) : null;
    // 合并客户挪来的（B 的）换人记录不拨 A 的钟：合并本身不拨钟、留下那家自己的历史优先（merge-moved-logs.ts）
    const 换人 = await 去掉合并挪来的(db, 预读换人 ?? await db.customerOwnerLog.findMany({ where: { customerId: { in: 批 } }, select: { id: true, customerId: true, at: true, kind: true, clockReset: true, fromOwnerId: true }, orderBy: [{ at: "asc" }, { id: "asc" }] }));
    const 痕: 痕原行[] = await db.entCustomerStateLog.findMany({
      where: { customerId: { in: 批 } },
      select: { id: true, customerId: true, at: true, userId: true, fromState: true, toState: true, via: true, reason: true, holdDays: true, fromOwnerId: true },
      orderBy: [{ at: "asc" }, { id: "asc" }],
    });
    // 撤销计次（T7）就是留痕里方式记「撤销转让·计次」的那几行，从上面读出来的痕里挑（同 tri-state-transfer.ts 撤销计次们）
    const 计次 = new Map<string, 换人行[]>();
    for (const r of 痕) if (r.via === 撤销计次方式) 计次.set(r.customerId, [...(计次.get(r.customerId) ?? []), { at: r.at, kind: "assign", clockReset: false }]);
    // 停用 = 不在组织的在职成员里（组织只收在职的人，org-core.ts 建组织）
    const 停用的 = new Set(客户们.map((c) => c.salesOwnerId).filter((id) => !org.成员.has(id)));
    const 按客户 = <T extends { customerId: string }>(xs: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of xs) m.set(x.customerId, [...(m.get(x.customerId) ?? []), x]);
      return m;
    };
    const 项目of = 按客户(项目们), 换人of = 按客户(换人), 痕of = 按客户(痕), 退回of = 按客户(退回的), 删了of = 按客户(删了的);
    for (const c of 客户们) {
      const 有负责人 = !!c.salesOwnerId && c.salesOwnerId !== 占位;
      const ps = 项目of.get(c.id) ?? [];
      let 最近推进: string | null = null;
      const 三态项目们: 三态项目[] = ps.map((p) => {
        const 推 = beijingDay(推进.get(p.id) ?? p.createdAt);
        最近推进 = 较晚日(最近推进, 推);
        const 同事负责 = !!p.ownerId && p.ownerId !== c.salesOwnerId;
        // 仅记录用（X-147）只给成交条件用（不算还在推）；同事负责挡进公海照旧（同事的项目不跟客户进公海，见 pool-link.ts）
        const 基 = { 阶段: p.phase as 三态项目["阶段"], 业务线: 项目业务线(p, 成员线), 同事负责, 最近推进日: 推, ...(是仅记录用(p) ? { 仅记录用: true } : {}) };
        return p.result ? { ...基, 结束: true as const, 结束日: beijingDay(结局.get(p.id) ?? p.updatedAt) } : { ...基, 结束: false as const };
      });
      for (const p of 退回of.get(c.id) ?? []) {
        const 退回日 = beijingDay(p.pooledAt!);
        const 推 = beijingDay(推进.get(p.id) ?? p.createdAt);
        最近推进 = 较晚日(最近推进, 推 < 退回日 ? 推 : 退回日);
      }
      const 留痕: 留痕行[] = (痕of.get(c.id) ?? []).map((x) => ({ 日: beijingDay(x.at), fromState: x.fromState, toState: x.toState, via: x.via, reason: x.reason, holdDays: x.holdDays }));
      const 钟 = c.entClock;
      const 待回收中 = 钟?.state === "待回收";
      // T5：最近一条「解除」晚于最近一条「挡住」才算解除过（又被挡住的按新挡住算）
      const 痕们 = 痕of.get(c.id) ?? [];
      const 末 = (理由们: readonly string[]) => { for (let i = 痕们.length - 1; i >= 0; i--) if (理由们.includes(痕们[i].reason ?? "")) return i; return -1; };
      const 解除下标 = 末([暂缓解除理由]);
      const 暂缓解除日 = 解除下标 >= 0 && 解除下标 > 末([被挡理由, 旧被挡理由]) ? beijingDay(痕们[解除下标].at) : null;
      const 换人原行 = 并上撤销计次(换人of.get(c.id) ?? [], 计次.get(c.id));
      const 换人们 = 换负责人们of(换人原行, 规则.三态);
      const 领取日 = (换人of.get(c.id) ?? []).filter((x) => x.kind === "claim" || x.kind === "pool-assign").map((x) => beijingDay(x.at)).reduce<string | null>(较晚日, null);
      // M-公海-54：额度、暂缓次数只被「严格晚于写入前最近动静日」的有效沟通重置。动静 = 建项目、换节点（退回项目公海的只算退回前）、算数的换负责人
      const 动静: 动静事件[] = [];
      for (const p of [...ps, ...(退回of.get(c.id) ?? []), ...(删了of.get(c.id) ?? [])]) {
        // 带项目 id：建项目同一次操作带出的首条沟通不被这个项目自己先写下的动静挡（额度沟通日of 随建项目）
        动静.push({ 日: beijingDay(p.createdAt), 时: p.createdAt, 项目: p.id });
        for (const t of 换节点们.get(p.id) ?? []) if (!p.pooledAt || t <= p.pooledAt) 动静.push({ 日: beijingDay(t), 时: t, 项目: p.id });
      }
      let 第几条 = 0;
      for (const x of 换人原行) {
        if (!换人方式[x.kind]) continue;
        if (换人们[第几条++]?.归零 !== false) 动静.push({ 日: beijingDay(x.at), 时: x.at });
      }
      const 沟通 = 沟通日.get(c.id);
      const 额度沟通日 = 沟通 ? 额度沟通日of(沟通.候选们, 动静, 计时起算日({ 系统起算日: 起算日, 导入完成日: 导入.get(c.id) ?? null, 起算偏移天: 偏移.get(c.id) ?? 0 })) : null;
      const 额度重置日 = 较晚日(额度沟通日, 领取日);
      const 事实: 三态事实 = {
        有负责人,
        在公海: !!c.pool,
        已删: false,
        无效: !!c.poolInvalidAt,
        负责人是市场: 有负责人 && 是市场角色(org, c.salesOwnerId) && !是销售角色(org, c.salesOwnerId),
        驻场暂缓中: 有负责人 && 客户在暂缓(暂缓存, 暂缓今天, c.salesOwnerId, c.id),
        驻场暂缓段们: 有负责人 ? 客户的暂缓段们(暂缓存, c.salesOwnerId, c.id, 暂缓今天, 换人of.get(c.id) ?? []) : [],
        最近沟通日: 沟通?.日 ?? null,
        最近有内容沟通日: 沟通?.日 ?? null,
        // T4：从公海领走 / 分走是新一轮持有，额度回满（不看前手用掉的）；市场首次分配、转让、离职交接不回满
        额度重置日,
        // S7：拨过的钟不回退——项目后来作废 / 删了，和钟上记的推进底日取较晚
        最近推进日: 较晚日(最近推进, 钟?.progressDay ?? null),
        导入完成日: 导入.get(c.id) ?? null,
        系统起算日: 起算日,
        起算偏移天: 偏移.get(c.id) ?? 0,
        项目们: 三态项目们,
        成交成立日: 钟?.dealDay ?? null,
        推后们: 留痕转推后(留痕),
        换负责人们: [...换人们],
        暂缓回收日: 最近暂缓回收日(留痕),
        暂缓解除日,
        上回被挡: !!钟?.blocked,
        最近被挡日: (() => { const i = 末([被挡理由, 旧被挡理由]); return i >= 0 ? beijingDay(痕们[i].at) : null; })(),
        暂缓回收次数: 暂缓回收次数(留痕, 额度重置日),
        本轮待回收提醒次数: 待回收中 ? 钟!.noticeCount : 0,
        本轮最近待回收提醒日: 待回收中 ? 钟!.lastNoticeDay : null,
        本轮进入沉睡提醒日: 钟?.state === "沉睡" ? 钟.lastNoticeDay : null,
      };
      const 同事们 = [...new Set(ps.filter((p) => !p.result && p.ownerId && p.ownerId !== c.salesOwnerId).map((p) => p.ownerId))];
      // T12：这一任负责人（最近一次换负责人以后）名下标过的待交接
      const 上次换人 = (换人of.get(c.id) ?? []).at(-1)?.at ?? null;
      const 标 = 痕们.findLast((x) => x.reason === 待交接理由 && x.fromOwnerId === c.salesOwnerId && (上次换人 === null || x.at >= 上次换人));
      出.set(c.id, {
        id: c.id, name: c.name, shortName: c.shortName ?? null, customerNo: c.customerNo ?? null, salesOwnerId: c.salesOwnerId, bizLine: c.bizLine, 在公海: !!c.pool, 事实, 钟, 留痕, 同事们, 待存归零: 换人们.待存,
        负责人停用: 有负责人 && 停用的.has(c.salesOwnerId), 待交接日: 标 ? beijingDay(标.at) : null, 痕行们: 痕们,
        ...(沟通?.历史不算 ? { 历史不算: 沟通.历史不算 } : {}),
      });
    }
  }
  return 出;
}

/**
 * 占位词表（T2）：读 Setting 占位词键，没存 / 存坏了用默认词表。db 传 tx 时在事务里读（不走设置缓存）。
 * 二期（P-沟通-16 ②）：同时读敷衍短句词表（敷衍词键），挂在返回的数组上（判定词表.敷衍），
 * 所有把它递给 有内容的沟通 / 无效沟通原因of 的地方（拨钟、额度、提示）一起认，不用改签名
 */
export const 判定词表键们: readonly string[] = [占位词键, 敷衍词键, 二期起键, 整词起键, 首条起键, 首条字数键, 首条词数键];
export async function 读占位词(db: Pick<Prisma.TransactionClient, "setting"> = prisma): Promise<判定词表> {
  return 按行造词表(await 分段查(判定词表键们, (段) => db.setting.findMany({ where: { key: { in: 段 } }, select: { key: true, value: true } })));
}

/** 从设置行（key + 原字符串）造判定词表：占位词、敷衍词、二期起、首条新门槛一起带上。页面走设置缓存读行时也用它（E-864：不带首条，详情页历史标记和附件有效永远不出） */
export function 按行造词表(行们: readonly { key: string; value: string }[]): 判定词表 {
  const 读 = (键: string, 默认: readonly string[]): readonly string[] => {
    const 行 = 行们.find((x) => x.key === 键);
    if (!行) return 默认;
    try {
      return 规整占位词(JSON.parse(行.value)) ?? 默认;
    } catch {
      return 默认;
    }
  };
  // 启用时刻（二期起 / 整词起 / 首条起）：只读，不写库（读路径不带副作用）。没存 / 存坏了 = null = 未启用；上线前由 scripts/ent-meaningless-p2-start.ts 等预写
  const 读时刻 = (键: string): Date | null => {
    const 行 = 行们.find((x) => x.key === 键);
    try { const d = new Date(JSON.parse(行?.value ?? "null")); return 行 && !Number.isNaN(d.getTime()) ? d : null; } catch { return null; }
  };
  const 起 = 读时刻(二期起键);
  // 敷衍词表、二期启用时刻挂在数组上但不可枚举：比较、序列化都只看占位词本身
  const 表 = Object.defineProperty([...读(占位词键, 默认占位词)], "敷衍", { value: 读(敷衍词键, 默认敷衍词), enumerable: false });
  Object.defineProperty(表, "二期起", { value: 起, enumerable: false });
  Object.defineProperty(表, "整词起", { value: 读时刻(整词起键), enumerable: false }); // 整词重复启用时刻（T-0460）
  // E-843 首条有效新门槛：没存启用时刻 = 不启用（全部照老门槛）。字数、词数坏了 / 小于 1 用默认
  const 数 = (键: string, 默认: number): number => {
    const 行 = 行们.find((x) => x.key === 键);
    if (!行) return 默认;
    try { const n = Number(JSON.parse(行.value)); return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 默认; } catch { return 默认; }
  };
  const 首起 = 读时刻(首条起键);
  return Object.defineProperty(表, "首条", { value: 首起 ? { 起: 首起, 字: 数(首条字数键, 首条默认字数), 词: 数(首条词数键, 首条默认词数) } : null, enumerable: false });
}

/** 后台改敷衍短句词表（P-沟通-16 ②，界面以后做）：规整后存；传空数组 = 不认任何敷衍词 */
export async function 存敷衍词(词们: readonly string[]): Promise<string[]> {
  const 规整 = 规整占位词(词们) ?? [];
  await setSetting(敷衍词键, 规整);
  return 规整;
}

/**
 * 改了一条沟通的内容之后：存的时候无效、这次改成有效的，记下「首次有效时刻」= 这一刻（EntFollowUpFirstValid，第五轮）。
 * 已经记过的不动（之后改字、改回无效再改有效都不动）；原来就有效的不记（没有那一行 = 按建的时刻算）。
 * 不论三态开关都维护，开关打开前改过的也对。内容没变不查库；新内容连宽松的那把尺都过不了也不查库；
 * 要判时多两句读（占位词、是不是 AI 起草的），真的从无效变有效再加一句写
 */
export async function 记首次有效(
  db: Pick<Prisma.TransactionClient, "setting" | "followUpSource" | "entFollowUpFirstValid" | "followUp" | "attachment">,
  followUpId: string, 改前内容: string | null | undefined, 新内容: string | null | undefined, 现在: Date = new Date(),
): Promise<void> {
  if ((改前内容 ?? "").trim() === (新内容 ?? "").trim()) return;
  if (!有内容的沟通(新内容, { AI生成: true })) return;
  const 词们 = await 读占位词(db);
  const AI生成 = !!(await db.followUpSource.findUnique({ where: { followUpId }, select: { followUpId: true } }));
  // 二期三条只管上线后写入的沟通（词表上挂着启用时刻）：历史沟通改字照一期判，所以带上它的写入时间
  const 写入 = (await db.followUp.findUnique({ where: { id: followUpId }, select: { createdAt: true } }))?.createdAt;
  // 248：挂着聊天原文的按原文判（改正文不改结果，改前改后同判 = 不是「无效变有效」，不记）
  const 附件 = (await 读沟通附件们([followUpId], 词们, db)).get(followUpId);
  if (有内容的沟通(改前内容, { 占位词: 词们, AI生成, 写入, 附件 }) || !有内容的沟通(新内容, { 占位词: 词们, AI生成, 写入, 附件 })) return;
  await db.entFollowUpFirstValid.upsert({ where: { followUpId }, create: { followUpId, at: 现在 }, update: {} });
}

/**
 * 附件挂完后补记首次有效（248）：飞书是先写跟进、后挂「聊天原文.txt」，写的时候纪要短 = 无效，挂完按原文判才有效。
 * 带原文判有效、不带附件判无效、还没记过 → 记现在为首次有效，返回 true。已记过 / 本来就有效 / 仍无效 = false
 */
export async function 补记首次有效(
  db: Pick<Prisma.TransactionClient, "setting" | "followUpSource" | "entFollowUpFirstValid" | "followUp" | "attachment">,
  followUpId: string, 现在: Date = new Date(),
): Promise<boolean> {
  if (await db.entFollowUpFirstValid.findUnique({ where: { followUpId }, select: { followUpId: true } })) return false;
  const f = await db.followUp.findUnique({ where: { id: followUpId }, select: { content: true, createdAt: true } });
  if (!f) return false;
  const 词们 = await 读占位词(db);
  const AI生成 = !!(await db.followUpSource.findUnique({ where: { followUpId }, select: { followUpId: true } }));
  const 附件 = (await 读沟通附件们([followUpId], 词们, db)).get(followUpId);
  if (!附件) return false;
  const 判 = (a?: typeof 附件) => 有内容的沟通(f.content, { 占位词: 词们, AI生成, 写入: f.createdAt, 附件: a });
  if (!判(附件) || 判(undefined)) return false;
  await db.entFollowUpFirstValid.upsert({ where: { followUpId }, create: { followUpId, at: 现在 }, update: {} });
  return true;
}

/** 后台改占位词表（T2，界面以后做）：规整后存；传空数组 = 不认任何占位词（只剩字数那条） */
export async function 存占位词(词们: readonly string[]): Promise<string[]> {
  const 规整 = 规整占位词(词们) ?? [];
  await setSetting(占位词键, 规整);
  return 规整;
}

/** 每位客户先看最近几条（按沟通生效日倒排）；都无效再只这位往前翻，一次 200 条 */
export const 最近沟通先看条数 = 20;
export const 转时刻 = (v: unknown): Date | null => {
  if (v == null) return null;
  if (v instanceof Date) return v;
  const n = typeof v === "number" || typeof v === "bigint" ? Number(v) : /^\d+$/.test(String(v)) ? Number(v) : Date.parse(String(v));
  return Number.isNaN(n) ? null : new Date(n);
};

/**
 * 每位客户最近一条有效沟通的上海日（T1 / T2：拨钟和回满额度同源，tri-state-quota.ts 有内容的沟通）。
 * 一条沟通算哪天按沟通生效日（M-公海-54，tri-state-quota.ts 沟通生效时刻：沟通日期和写入时间取早的）：补录的旧沟通只推到它发生那天，
 * 填了未来日期的按写入时间算。一句 SQL 按生效日倒排、每位取最近几条判；都无效（空的、不足 4 字、只有占位词、只有链接）才逐位往前找。
 * 生效日晚于现在的不算；同一天几条只算一次（只取日子）；软删的不算；同号再次录入的系统留痕不算（same-number-mark.ts）
 */
/** 一位客户的有效沟通：最近那条的生效日（拨钟用），和看到的有效沟通（按生效日倒排，额度重置判定用，tri-state-quota.ts 额度沟通日of） */
type 客户沟通 = { 日: string; 候选们: 额度候选沟通[]; 历史不算?: 历史不算型 };
export async function 最近沟通日们(db: 库, ids: readonly string[], 现在: Date, 预读词们?: 判定词表): Promise<Map<string, 客户沟通>> {
  const 出 = new Map<string, 客户沟通>();
  if (!ids.length) return 出;
  const 词们: 判定词表 = 预读词们 ?? await 读占位词(db);
  type 行 = { cid: string; fid: string; content: string; src: unknown; at: unknown; cat: unknown; vat: unknown; bp: string | null; dup: unknown };
  const 生效 = (x: 行) => { const 写 = 转时刻(x.cat); return 写 ? 沟通生效时刻(转时刻(x.at), 写) : null; };
  // E-864：附件是保存后才传的，判有效时现查（新门槛没启用 = 空表，不查库）；只带录音 / 通话记录 / 聊天记录文件的沟通也能拨钟，和状态条同一套（E-848）
  const 附们 = new Map<string, 沟通附件>();
  const 载附 = async (们: readonly 行[]) => { for (const [k, v] of await 读沟通附件们(们.map((x) => x.fid), 词们, db)) 附们.set(k, v); };
  const 是AI = (x: 行) => Number(x.src) === 1 || x.src === true;
  const 有效 = (x: 行) => 有内容的沟通(x.content, { 占位词: 词们, AI生成: 是AI(x), 重复上一条: Number(x.dup) === 1, 写入: 转时刻(x.cat), 附件: 附们.get(x.fid) });
  const 新表 = 新尺子词表(词们);
  const 列 = `f.id AS fid, f."customerId" AS cid, f.content AS content, EXISTS (SELECT 1 FROM "FollowUpSource" s WHERE s."followUpId" = f.id) AS src, EXISTS (SELECT 1 FROM "EntFollowUpDup" d WHERE d."followUpId" = f.id) AS dup, f."occurredAt" AS at, f."createdAt" AS cat, (SELECT v."at" FROM "EntFollowUpFirstValid" v WHERE v."followUpId" = f.id) AS vat, (SELECT fp."projectId" FROM "FollowUpProject" fp WHERE fp."followUpId" = f.id AND fp."withProjectCreate" = 1) AS bp`;
  const 条件 = `f."deletedAt" IS NULL AND ${词们.首条 ? `(f.content <> '' OR EXISTS (SELECT 1 FROM "Attachment" a WHERE a."followUpId" = f.id))` : `f.content <> ''`} AND ${不是同号留痕SQL("f")}`;
  const 先看 = await db.$queryRawUnsafe<(行 & { rn: unknown })[]>(
    `SELECT * FROM (SELECT ${列}, ROW_NUMBER() OVER (PARTITION BY f."customerId" ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC) AS rn
  FROM "FollowUp" f WHERE f."customerId" IN (${ids.map(() => "?").join(", ")}) AND ${条件}) WHERE rn <= ${最近沟通先看条数}`,
    ...ids,
  );
  const 按客户 = new Map<string, 行[]>();
  await 载附(先看);
  for (const x of 先看) 按客户.set(x.cid, [...(按客户.get(x.cid) ?? []), x]);
  /** 有效的那几条，按生效日倒排（SQL 已排过，这里按同一把尺再排一次，不依赖数据库的日期存法） */
  /*
    额度重置判定里「写入它的那一刻」用这条沟通第一次被判为有效的时刻（EntFollowUpFirstValid，第五轮）：先存一条无效的、过后改成有效，
    按改成有效的那一刻之前的最近动静日比，不能倒补成建的那天；没有那一行 = 建的时候就有效，按建的时刻。
    不读 updatedAt：改错别字、挂接联系人、客户恢复连带的改动都会刷新它，会把当天实时记的沟通事后当成补录、倒扣已给的重置。
    生效日照旧是沟通日期和建的时刻取早的。
    随建项目（M-公海-54「建项目 + 首条沟通合计 1 次」）：建项目同一次操作带出的首条沟通（FollowUpProject.withProjectCreate）、建的时候就有效的才填；
    后来才改成有效的按改的那一刻算补录，不填（那时项目早建好了，建项目照样挡）
  */
  const 有效们 = (们: 行[]): 额度候选沟通[] => 们
    .map((x) => ({ x, t: 生效(x), 写: 转时刻(x.vat) ?? 转时刻(x.cat) }))
    .filter((y): y is { x: 行; t: Date; 写: Date } => !!y.t && !!y.写 && y.t.getTime() <= 现在.getTime() + 生效时刻余量 && 有效(y.x))
    .sort((a, b) => b.t.getTime() - a.t.getTime())
    .map((y) => ({ 日: beijingDay(y.t), 写: y.写, 随建项目: y.x.vat == null && y.x.bp ? y.x.bp : null }));
  /**
   * E-864：拨钟那天的沟通若全写在新门槛启用之前、且按新尺子一条都不够格，回「历史不算」的原因（取那天最晚的一条）；
   * 只打标记，不动拨钟日、不倒推起点。同一天只要有一条启用后写的、或按新尺子也有效的，不标
   */
  const 历史标记 = (们: readonly 行[], 日: string): { 历史不算?: 历史不算型 } => {
    const 首 = 词们.首条;
    if (!首 || !新表 || 首.起.getTime() > 现在.getTime()) return {}; // 启用时刻在将来 = 新门槛还没生效，不标
    const 当天 = 们.map((x) => ({ x, t: 生效(x) })).filter((y): y is { x: 行; t: Date } => !!y.t && beijingDay(y.t) === 日 && y.t.getTime() <= 现在.getTime() + 生效时刻余量 && 有效(y.x))
      .sort((a, b) => b.t.getTime() - a.t.getTime());
    let 原因: 无效沟通原因 | null = null;
    for (const { x } of 当天) {
      const 写 = 转时刻(x.cat);
      if (!写 || 写.getTime() >= 首.起.getTime()) return {};
      const 新 = 无效沟通原因of(x.content, { 占位词: 新表, AI生成: 是AI(x), 重复上一条: Number(x.dup) === 1, 写入: 现在, 附件: 附们.get(x.fid) });
      if (!新) return {};
      原因 ??= 新;
    }
    return 原因 ? { 历史不算: { 原因, 字: 首.字 } } : {};
  };
  for (const [cid, 们] of 按客户) {
    const 候选们 = 有效们(们);
    const 全部们 = [...们];
    // 最近几条都无效：只这位往前翻
    for (let 跳 = 们.length; !候选们.length && 们.length >= 最近沟通先看条数; 跳 += 200) {
      const 往前 = await db.$queryRawUnsafe<行[]>(
        `SELECT ${列} FROM "FollowUp" f WHERE f."customerId" = ? AND ${条件} ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC LIMIT 200 OFFSET ${跳}`,
        cid,
      );
      await 载附(往前);
      全部们.push(...往前);
      候选们.push(...有效们(往前));
      if (往前.length < 200) break;
    }
    if (!候选们.length) continue;
    出.set(cid, { 日: 候选们[0].日, 候选们, ...历史标记(全部们, 候选们[0].日) });
  }
  return 出;
}

/** E-1021：这些客户在「起算往后挪」小表里的天数（没记录的不在 Map 里 = 0）；天数夹在 1 至 起算偏移上限天（31；第一次写只有 0 至 9，暂缓后第二次写会更大） */
export async function 起算偏移们(db: 库, ids: readonly string[]): Promise<Map<string, number>> {
  const 出 = new Map<string, number>();
  if (!ids.length) return 出;
  const 行 = await 分段查([...ids], (段) => db.entCustomerStartShift.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, days: true } }));
  for (const r of 行) if (r.days > 0) 出.set(r.customerId, Math.min(起算偏移上限天, r.days));
  return 出;
}

/** 这些客户里导入建的那几位：建它们的那一批（完成了、没撤销）的完成日（上海日）；一位被几批碰过取最晚一批 */
export async function 导入完成日们(db: 库, ids: readonly string[]): Promise<Map<string, string>> {
  const 行 = await db.entImportRow.findMany({
    where: { entity: "customer", kind: "create", targetId: { in: [...ids] }, batch: { revertedAt: null, finishedAt: { not: null } } },
    select: { targetId: true, batch: { select: { finishedAt: true } } },
  });
  const 出 = new Map<string, string>();
  for (const r of 行) if (r.batch.finishedAt) 出.set(r.targetId, 较晚日(出.get(r.targetId) ?? null, beijingDay(r.batch.finishedAt))!);
  return 出;
}

/**
 * 一位客户算出来的结果要往钟上写的（没变化 = null）。纯函数，单测直接测。
 * 额度上次重置日、次数、合计天数：都按事实算出来的写（M-公海-54：额度重置日 = 严格晚于写入前最近动静日的那条有效沟通，或领走那天；
 * 撤销 / 删了那条沟通会往回挪），钟上只是给界面看的缓存
 */
export function 钟要改(c: Pick<三态客户, "钟" | "事实" | "留痕" | "历史不算">, r: Extract<三态结果, { 计时: true }>, 今天: string, 换状态说明?: string): {
  data: Partial<Omit<Prisma.EntCustomerClockUncheckedCreateInput, "customerId">>;
  留痕: { fromState: string | null; toState: string; reason: string }[];
} | null {
  const 状态 = 钟状态of(r);
  const 进入日 = 状态 === "活跃" ? r.归零日 : 状态 === "沉睡" ? r.节点.沉睡 : r.节点.待回收;
  const 被挡 = r.被挡;
  const 钟 = c.钟;
  // 额度上次重置日：钟上只是给界面看的缓存，跟着事实走（撤销 / 删了重置它的沟通会往回挪，M-公海-54）
  const 重置日 = c.事实.额度重置日 ?? null;
  const 成交日 = 钟?.dealDay ?? (r.成交首次成立 ? 今天 : null);
  // 最早进公海日：待回收时存按完整事实算的（同客户详情，含暂缓解除后 10 天、推后当天重起一轮），列表直接读（tri-state-list.ts）；
  // 别的状态、被挡（暂缓回收中，列表不显示天数；它的日子按「今天」挪，存了夜扫天天多写一次）空
  const 进公海日 = 状态 === "待回收" && !被挡 ? r.最早进公海日 : null;
  const 留痕: { fromState: string | null; toState: string; reason: string }[] = [];
  if (!钟) {
    留痕.push({ fromState: null, toState: 状态, reason: "开始按客户计三态" });
    if (被挡) 留痕.push({ fromState: 状态, toState: 状态, reason: 被挡理由 });
    return {
      data: { state: 状态, enteredDay: 进入日, blocked: 被挡, dealDay: 成交日, holdCount: r.继续持有.已用次数, holdDays: r.继续持有.已用天数, quotaResetDay: 重置日, progressDay: c.事实.最近推进日, poolDueDay: 进公海日 },
      留痕,
    };
  }
  const 换了 = 钟.state !== 状态;
  /*
    同一轮里进出活跃（白天存了一条有效沟通变活跃、又撤销 / 删掉回到原状态）：本轮已发的提醒（次数、最近提醒日、进入沉睡那条）、
    顺延到哪天、最近一次暂缓回收的日子都留着，回来以后和没发生过一样，不重发、不往后拖进公海。
    进活跃时这几列不动（活跃时没人读它们）；从活跃回去时，要回到的正是进活跃之前那个状态（留痕里最后一条「→ 活跃」的来处），
    且最近提醒日不早于这一轮的节点日，才算同一轮、留着；回到别的状态（比如待回收时记了沟通、又把日期改早，落到沉睡）、或提醒是旧一轮的，清零。
    沉睡 ↔ 待回收、从公海回来照旧一换就清
  */
  const 进活跃前 = c.留痕.findLast((x) => x.toState === "活跃" && x.fromState !== null && x.fromState !== "活跃")?.fromState ?? null;
  const 同一轮 = 换了 && 钟.state !== 公海状态 && (状态 === "活跃" || (钟.state === "活跃" && 进活跃前 === 状态 && 钟.lastNoticeDay !== null && 钟.lastNoticeDay >= 进入日));
  // 本轮的被挡：和 算三态 的 本轮() 同口径（不早于待回收节点、晚于这一钟最后一次推后、不晚于今天）
  const 最后推后日 = c.事实.推后们.filter((x) => x.日 > r.归零日).reduce<string | null>((a, x) => (a === null || x.日 > a ? x.日 : a), null);
  const 被挡日 = c.事实.最近被挡日;
  const 本轮被挡过 = !!被挡日 && 被挡日 >= r.节点.待回收 && (最后推后日 === null || 被挡日 > 最后推后日) && 被挡日 <= 今天;
  const 回到同一轮被挡 = 换了 && 钟.state === "活跃" && 进活跃前 === 状态 && 被挡 && 本轮被挡过;
  if (换了) 留痕.push({ fromState: 钟.state, toState: 状态, reason: 换状态说明 ?? 换状态理由带历史(钟.state, 状态, r, 有效历史标记(c, r)) });
  if (被挡 && (!钟.blocked || 换了) && !回到同一轮被挡) 留痕.push({ fromState: 状态, toState: 状态, reason: 被挡理由 });
  // T5：今天刚解除（钟上还记着被挡、留痕里还没有解除那行）
  if (钟.blocked && !被挡 && r.暂缓解除日 === 今天 && !c.事实.暂缓解除日) 留痕.push({ fromState: 状态, toState: 状态, reason: 暂缓解除理由 });
  const data: Partial<Omit<Prisma.EntCustomerClockUncheckedCreateInput, "customerId">> = {};
  if (换了) Object.assign(data, { state: 状态, enteredDay: 进入日 }, 同一轮 ? {} : { noticeCount: 0, lastNoticeDay: null, holdUntil: null });
  else if (钟.enteredDay !== 进入日) data.enteredDay = 进入日; // 推后顺延、规则改天数：同一状态里进入日跟着挪
  if (钟.blocked !== 被挡) data.blocked = 被挡;
  if (钟.dealDay !== 成交日) data.dealDay = 成交日;
  if (钟.holdCount !== r.继续持有.已用次数) data.holdCount = r.继续持有.已用次数;
  if (钟.holdDays !== r.继续持有.已用天数) data.holdDays = r.继续持有.已用天数;
  if (钟.quotaResetDay !== 重置日) data.quotaResetDay = 重置日;
  // S7：推进底日只往后挪
  const 推进 = c.事实.最近推进日;
  if (推进 && (钟.progressDay === null || 推进 > 钟.progressDay)) data.progressDay = 推进;
  if (钟.poolDueDay !== 进公海日) data.poolDueDay = 进公海日;
  return Object.keys(data).length || 留痕.length ? { data, 留痕 } : null;
}

export function 换状态理由(从: string, 到: 钟状态, r: Extract<三态结果, { 计时: true }>): string {
  if (从 === 公海状态) return "从客户公海领走 / 分走，换了负责人，重新起算";
  if (到 === "活跃") return r.订单在推 ? "名下有订单阶段没结束的项目，算正常跟进" : "有了新动静（沟通、项目推进或换负责人），钟归零";
  if (到 === "沉睡") return 从 === "待回收" ? "继续持有顺延，退回沉睡待定" : `满 ${r.节点天.沉睡} 天没动静，进入沉睡待定`;
  return `满 ${r.节点天.待回收} 天没动静，进入即将回收`;
}

/** E-864：换进沉睡 / 即将回收时，拨钟的沟通是启用前写的、按新尺子不算，留痕理由后面带上原因（首轮报数一条只读 SQL 按它去重计数）；别的换法不变 */
export const 历史留痕标记 = "历史·新尺子不算";
/** E-864：标记只在「这条沟通确实是这一轮计时起点」时才带（提醒、客户详情、留痕三处共用）；起点是起算日 / 换负责人 / 推进 / 订单结束的，沟通写的再短也不标 */
export function 有效历史标记(c: Pick<三态客户, "事实" | "历史不算">, r: Extract<三态结果, { 计时: true }>): 历史不算型 | undefined {
  return c.历史不算 && 沟通是计时起点(c.事实, r.归零日) ? c.历史不算 : undefined;
}
function 换状态理由带历史(从: string, 到: 钟状态, r: Extract<三态结果, { 计时: true }>, 历史不算?: 历史不算型): string {
  const 基 = 换状态理由(从, 到, r);
  return 历史不算 && (到 === "沉睡" || 到 === "待回收") && 从 !== 公海状态 && 从 !== "待回收" ? `${基}；${历史留痕标记}（${历史不算原因话(历史不算)}）` : 基;
}

/** 按算出来的结果把钟和留痕写下去；返回换没换状态、是不是刚被挡住。换状态说明 = 按钮引起的换状态（继续持有顺延）写的那句，不传按天数推 */
export async function 写钟(db: 库, c: 三态客户, r: Extract<三态结果, { 计时: true }>, 今天: string, at: Date, 换状态说明?: string): Promise<{ 换了状态: boolean; 新被挡: boolean }> {
  const 改 = 钟要改(c, r, 今天, 换状态说明);
  if (!改) return { 换了状态: false, 新被挡: false };
  if (c.钟) await db.entCustomerClock.update({ where: { customerId: c.id }, data: 改.data });
  else await db.entCustomerClock.create({ data: { customerId: c.id, state: 钟状态of(r), ...改.data, enteredDay: 改.data.enteredDay ?? 今天 } });
  for (const x of 改.留痕) await db.entCustomerStateLog.create({ data: { customerId: c.id, fromState: x.fromState, toState: x.toState, via: 留痕方式.自动, reason: x.reason, at } });
  return { 换了状态: 改.留痕.some((x) => x.fromState !== null && x.fromState !== x.toState), 新被挡: 改.留痕.some((x) => x.reason === 被挡理由) };
}

/** 三态在不在跑：企业版、项目模式开着、组织规则里三态开着 */
export async function 三态开着(规则?: 组织规则): Promise<boolean> {
  if (!企业版()) return false;
  if ((await getBusiness()).projectMode !== true) return false;
  return (规则 ?? (await 生效组织规则())).三态.开;
}

/** 计时范围里可能有的客户：有负责人、不在公海、没标无效（市场成员名下的算的时候再排）；已删的软删统一滤掉 */
export async function 候选客户(db: 库): Promise<string[]> {
  const 占位 = await 无负责人占位Id(db);
  // E-612/615：挂着「待审批放回」的客户不进候选（不提醒、不被三态收回；批了进公海、驳回后下一遍照常算）
  const 待审批 = await 待审批的客户ids(db);
  return (await db.customer.findMany({ where: { pool: { is: null }, poolInvalidAt: null, salesOwnerId: { not: 占位 } }, select: { id: true }, orderBy: { id: "asc" } })).map((c) => c.id).filter((id) => !待审批.has(id));
}

/**
 * 交接中挡自动进公海（X-38 → P-转-05）：转让交接待确认的客户（handover-db.ts 交接中的客户），加上离职交接待确认的——
 * 离职那一行列了客户的按列的，没列的按「负责人是离职那位」认（推断：离职交接确认前客户还在他名下）
 */
export async function 交接挡住的(db: 库, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const 中 = await 交接中的客户([...ids], db);
  for (const id of await 离职交接中的(db, ids)) 中.add(id);
  return 中;
}

/** 离职交接待确认的客户（T6：挂起期间不收、不推提醒）：离职那一行列了客户的按列的，没列的按「负责人是离职那位」认 */
export async function 离职交接中的(db: 库, ids: readonly string[]): Promise<Set<string>> {
  const 中 = new Set<string>();
  if (!ids.length) return 中;
  const 离职 = await db.entHandover.findMany({ where: { kind: "离职", status: 待确认 }, select: { fromUserId: true, customerIds: true, way: true } });
  if (!离职.length) return 中;
  const 要 = new Set(ids);
  const 走的人 = new Set<string>();
  // 单条交项目的行不盖客户；单条交客户的按列的；全部（含没清点的老行）按「负责人是离职那位」认（handover-db.ts 离职盖住的客户）
  for (const h of 离职) {
    const 盖 = 离职盖住的客户(h);
    if (盖) for (const id of 盖) { if (要.has(id)) 中.add(id); }
    else 走的人.add(h.fromUserId);
  }
  // ids 随客户数增长：分段查（调用方多，在函数内部分段才全覆盖）；走的人是离职交接的人数，量级很小
  if (走的人.size) for (const c of await 分段查([...ids], (段) => db.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { in: [...走的人] } }, select: { id: true } }))) 中.add(c.id);
  return 中;
}

/**
 * 设置里改三态天数前先数一遍（PR10a，确认框里写「约 X 位客户会受影响」）：按现在库里的事实，旧天数、新天数各算一遍，
 * 数状态会变的客户（正常跟进 / 沉睡待定 / 即将回收 / 该进公海之间换了），其中按新天数会到期该进公海、没被挡的另数。
 * 只读不写（收三态客户 不写库，归不归零只算不存）；三态没开 = null（关着时改天数不重算任何人）。
 * 是估数：交接中不收、夜里提醒补发这些不细抠，界面写「约」
 */
export async function 三态改天数预览(新三态: 组织规则["三态"], 现在: Date = new Date()): Promise<{ 变: number; 进公海: number; 将收?: number } | null> {
  const 规则 = await 生效组织规则();
  if (!(await 三态开着(规则))) return null;
  const 今天 = beijingDay(现在);
  const 明天 = 加天(今天, 1);
  return 看全部(async () => {
    const org = await 读组织();
    const ids = await 候选客户(prisma);
    let 变 = 0, 进公海 = 0, 将收 = 0;
    for (const 批 of 分批(ids)) {
      const 们 = await 收三态客户(prisma, 批, 规则, org, 现在);
      for (const c of 们.values()) {
        const 旧 = 算三态(c.事实, 规则.三态, 今天);
        const 新 = 算三态(c.事实, 新三态, 今天);
        if (!旧.计时 || !新.计时) continue;
        // 已在即将回收、改小天数后最早进公海日落到明天以内（状态没变，不算「变」，但会在今晚或之后一两天集中进公海）
        if (旧.状态 === 新.状态 && 新.状态 === "待回收" && !新.被挡 && 新.最早进公海日 && 新.最早进公海日 <= 明天 && !(旧.最早进公海日 && 旧.最早进公海日 <= 明天)) 将收++;
        if (旧.状态 === 新.状态) continue;
        变++;
        if (新.状态 === "该进公海" && !新.被挡) 进公海++;
      }
    }
    return 将收 > 0 ? { 变, 进公海, 将收 } : { 变, 进公海 };
  });
}

/** 三态从关改成开（回退到上一版开着）：按上一版三态规则、现在的数据，约有多少位客户一开就到期进客户公海 */
export async function 三态开启预览(三态: 组织规则["三态"], 现在: Date = new Date()): Promise<{ 进公海: number }> {
  // 收三态客户 里换负责人的认定等也读 规则.三态：按上一版三态收事实，不能混着现在的
  const 规则: 组织规则 = { ...(await 生效组织规则()), 三态 };
  const 今天 = beijingDay(现在);
  return 看全部(async () => {
    const org = await 读组织();
    const ids = await 候选客户(prisma);
    let 进公海 = 0;
    for (const 批 of 分批(ids)) {
      const 们 = await 收三态客户(prisma, 批, 规则, org, 现在);
      for (const c of 们.values()) {
        const 新 = 算三态(c.事实, 三态, 今天);
        if (新.计时 && 新.状态 === "该进公海" && !新.被挡) 进公海++;
      }
    }
    return { 进公海 };
  });
}

/** 出错 = 自动进公海时某一位的事务抛了错：跳过这一位、当晚其余照收，错误记进操作日志（客户 id + 错误，E-672） */
export type 三态夜扫明细 = { 算了: number; 换状态: number; 进公海: string[]; 新被挡: number; 交接中没收: number; 标公海: number; 出错: { id: string; 错: string }[] };
const 空明细 = (): 三态夜扫明细 => ({ 算了: 0, 换状态: 0, 进公海: [], 新被挡: 0, 交接中没收: 0, 标公海: 0, 出错: [] });

/** 自动进公海收了的一位：原负责人、这是第几次被三态自动收回（含这次，M-公海-28） */
export type 自动收了 = { id: string; name: string; shortName?: string | null; customerNo?: number | null; 原负责人: string; 第几次: number; bizLine?: string | null };

/**
 * 夜扫（00:05 那一遍里，nightly.ts 调）：按客户算三态、写钟和留痕，到了自动进公海的进客户公海。
 * 三态没开 = null，什么都不做。一天只扫一遍（记号见 三态扫过键）：白天改了三态天数不马上整库重算，等第二天 00:05 那遍（M-公海-37「当晚」）；
 * 今天还没扫过（第一次开三态、停过机）的照扫。停机几天：状态按「今天该是什么」判，开机这一遍自然补上（P-全局-07）
 */
export async function 三态夜扫(现在: Date = new Date()): Promise<三态夜扫明细 | null> {
  const 规则 = await 生效组织规则();
  if (!(await 三态开着(规则))) return null;
  const 今天 = beijingDay(现在);
  const 旧 = await getSetting<string>(三态扫过键);
  if (typeof 旧 === "string" && 旧.slice(0, 10) === 今天) return 空明细();
  // 驻场暂缓：今天才开始的那一段，先把「这一刻已经该进公海」的客户定下来，再按冻结扫
  await 驻场暂缓开始检查(今天, 现在);
  // 出错过多时当天最多重来 夜扫回海批.重来上限 次（Setting 记第几次），或过了北京 06:00，先到的算最后一次：最后一次照写记号
  const 重 = await getSetting<{ day: string; n: number }>(夜扫重来键);
  const 已重 = 重 && 重.day === 今天 ? 重.n : 0;
  const 末次 = 已重 >= 夜扫回海批.重来上限 || new Date(现在.getTime() + 8 * 3600_000).getUTCHours() >= 6;
  const 明细 = await 看全部(() => 按客户扫(规则, 现在, 今天, 末次));
  // S8：市场成员判定变了的人报给系统管理员（动态引：那边引着 notify、audit）
  await (await import("./tri-state-market")).市场成员变化(await 读组织(), 今天);
  // 出错超过 夜扫回海批.出错上限 位：不是个别客户的事，是整段出了问题。不写「当天已扫」记号，让下一分钟重来
  if (明细.出错.length > 夜扫回海批.出错上限) {
    if (!末次) {
      await setSetting(夜扫重来键, { day: 今天, n: 已重 + 1 });
      return 明细;
    }
    await recordAudit({
      user: 系统, action: "pool", entity: "Customer", entityId: null,
      summary: `自动进客户公海出错过多（${明细.出错.length} 位），已放弃，次日再试`,
      detail: { 共: 明细.出错.length, 重来: 已重 },
    }).catch(() => {});
  }
  // 驻场暂缓到期：恢复计时（上面按客户扫已按「今天不在暂缓」算过）、提醒系统管理员。放在重来的提前 return 之后：重来那一分钟不重复发到期提醒
  await 驻场暂缓到期检查(await 读组织(), 今天);
  await setSetting(三态扫过键, `${今天} ${JSON.stringify(规则.三态)}`);
  return 明细;
}

/**
 * 一批客户写钟：一笔写事务（首次开三态 5 千多位建钟时按 500 一批包）。事实整批在事务里重收再算（第二轮审查）：
 * 事务外读到的到开事务之间，有人转让、记沟通、点了继续持有、按钮先建了钟，都按事务里最新的写，不写过时的状态留痕。
 * 只重读钟的 updatedAt 不够——转让、记沟通不动钟。们 传客户 id 或事务外收好的（只取它的 id）。
 * 返回这批里该进公海的，和每位在计时的客户按最新事实算出来的结果（提醒那遍接着用）
 */
export type 算过 = { c: 三态客户; r: Extract<三态结果, { 计时: true }> };
export async function 写一批(规则: 组织规则, org: 组织, 们: Map<string, 三态客户> | readonly string[], 现在: Date, 今天: string, 明细: 三态夜扫明细 = 空明细()): Promise<{ 要收: string[]; 算: 算过[] }> {
  const ids = Array.isArray(们) ? [...们] : [...(们 as Map<string, 三态客户>).keys()];
  return 查完再写(async (tx) => {
    const 新 = await 收三态客户(tx, ids, 规则, org, 现在);
    const 要收: string[] = [];
    const 算: 算过[] = [];
    for (const id of ids) {
      const c = 新.get(id);
      if (!c) continue; // 中间被删了
      const r = 算三态(c.事实, 规则.三态, 今天);
      if (!r.计时) continue;
      算.push({ c, r });
      明细.算了++;
      await 存归零(tx, [c]);
      const w = await 写钟(tx, c, r, 今天, 现在);
      if (w.换了状态) 明细.换状态++;
      if (w.新被挡) 明细.新被挡++;
      if (r.状态 === "该进公海" && !r.被挡) 要收.push(id);
    }
    // T12：负责人停用、还没标过、也不在离职交接待确认里（那边有 T6 的兜底）的，标「待交接」
    const 要标 = 算.filter((x) => x.c.负责人停用 && !x.c.待交接日).map((x) => x.c);
    if (要标.length) {
      const 挂着 = await 离职交接中的(tx, 要标.map((c) => c.id));
      for (const c of 要标) {
        if (挂着.has(c.id)) continue;
        const 态 = 钟状态of(算.find((x) => x.c === c)!.r);
        await tx.entCustomerStateLog.create({ data: { customerId: c.id, fromState: 态, toState: 态, via: 留痕方式.自动, reason: 待交接理由, fromOwnerId: c.salesOwnerId, at: 现在 } });
      }
    }
    return { 要收, 算 };
  }, { timeout: 60_000 });
}

/**
 * 存沟通后马上重算（用户 11-12「按建议」）：凡是写 / 改 / 删 / 恢复沟通的入口，事务提交以后调，让列表的状态标签和状态筛选不用等夜扫
 * （哪些入口接了见 tests/ent-tri-state-save-recalc.test.ts 的静态守卫）。
 * 先在事务外按最新事实算一遍：钟和留痕都不用改（无效短沟通、补录的旧沟通、同一天又一条）就到此为止，不开写事务；
 * 要改才走夜扫里那段 写一批（一笔事务里按最新事实重收、算、写钟和留痕，和夜扫同时跑也只按事务里最新的写）。
 * 不自动进公海、不发提醒（那些照旧夜里做）。三态关着回去不查库；出任何错都吞掉——沟通已经存了，不能让重算把保存说成失败。
 * 和夜扫的差别：这里按「现在」的组织规则算。管理员白天改了天数，这位客户的钟马上按新天数写；其余客户照旧等当晚那遍
 */
export async function 存沟通后重算三态(customerId: string | readonly (string | null | undefined)[] | null | undefined, 现在: Date = new Date()): Promise<void> {
  try {
    const ids = [...new Set((Array.isArray(customerId) ? customerId : [customerId]).filter((x): x is string => typeof x === "string" && !!x))];
    if (!ids.length) return;
    const 规则 = await 生效组织规则();
    if (!(await 三态开着(规则))) return;
    const org = await 读组织();
    const 今天 = beijingDay(现在);
    const 先算 = await 看全部(() => 收三态客户(prisma, ids, 规则, org, 现在));
    const 要写 = ids.filter((id) => {
      const c = 先算.get(id);
      if (!c) return false;
      const r = 算三态(c.事实, 规则.三态, 今天);
      if (!r.计时) return false;
      return !!钟要改(c, r, 今天) || c.待存归零.length > 0 || (c.负责人停用 && !c.待交接日);
    });
    if (要写.length) await 看全部(() => 写一批(规则, org, 要写, 现在, 今天));
  } catch (e) {
    console.error("存沟通后重算三态失败", e);
  }
}

/** 别的路进了客户公海（手动放、离职放公海）的客户，钟还停在原状态：标成「公海」、留一行痕，列表按状态查时不混进待回收 */
async function 标掉公海里的(现在: Date, 今天: string): Promise<number> {
  const 们 = await prisma.entCustomerClock.findMany({ where: { state: { not: 公海状态 }, customer: { pool: { isNot: null } } }, select: { customerId: true, state: true } });
  for (const 批 of 分批(们)) {
    await 查完再写(async (tx) => {
      for (const x of 批) {
        const n = await tx.entCustomerClock.updateMany({ where: { customerId: x.customerId, state: x.state }, data: { state: 公海状态, enteredDay: 今天, noticeCount: 0, lastNoticeDay: null, blocked: false, holdUntil: null, poolDueDay: null } });
        if (n.count) await tx.entCustomerStateLog.create({ data: { customerId: x.customerId, fromState: x.state, toState: 公海状态, via: 留痕方式.自动, reason: "进了客户公海，停止计时", at: 现在 } });
      }
    });
  }
  return 们.length;
}

/** 一批最多收多少位再做后手（挂靠通知、操作日志、已回公海通知）；同一位负责人的不拆开（站内按人合成一条，E-672）。测试可改小 */
export const 夜扫回海批 = { 大小: 500, 重试等待毫秒: 3000, 出错上限: 50, 重来上限: 3 };
const 夜扫重来键 = "entTriSweepRetry";
/** 已发过「已回公海」的客户 id，按上海日存最近 3 天（Setting）：崩后重跑靠它认出「已进公海、没发过」的补发 */
export const 回海已通知键 = "entTriPooledNotified";
type 回海已通知 = Record<string, string[]>;

/**
 * 把要收的按「收件人」归堆：在职负责人 = 本人；停用负责人 = 他停用前的直属上级（找直属上级，同 已回公海通知 的代收），
 * 同一位代收上级 / 系统管理员一晚只收一条，所以他们的客户归成一堆。堆（整堆）放进当前批会超 夜扫回海批.大小 就先切掉当前批再放；
 * 一堆自己超过一批的单独一批
 */
async function 按负责人分批(ids: readonly string[], org: 组织): Promise<string[][]> {
  const 主 = new Map<string, { 人: string; 线: string | null }>();
  for (const 段 of 分批(ids)) for (const c of await prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, bizLine: true } })) 主.set(c.id, { 人: c.salesOwnerId, 线: c.bizLine });
  const 堆 = new Map<string, string[]>();
  for (const id of ids) {
    const m = 主.get(id);
    const 键 = !m ? "" : 本人在职(org, m.人) ? `本:${m.人}` : `代:${[...找直属上级(org, m.线, m.人)].sort().join(",")}`;
    堆.set(键, [...(堆.get(键) ?? []), id]);
  }
  const 批们: string[][] = [];
  let 当前: string[] = [];
  for (const 人 of 堆.values()) {
    if (当前.length && 当前.length + 人.length > 夜扫回海批.大小) {
      批们.push(当前);
      当前 = [];
    }
    当前.push(...人);
    if (当前.length >= 夜扫回海批.大小) {
      批们.push(当前);
      当前 = [];
    }
  }
  if (当前.length) 批们.push(当前);
  return 批们;
}

/**
 * 一批收完后的后手：忘掉范围缓存、挂靠通知、操作日志（一批一条）、已回公海通知，最后才记「这批已通知」。
 * 通知按 key 去重；日志排在通知之后，崩在通知里重跑只写一条。崩在记之前，重跑由 补发回海提醒 再走一遍、通知不会重复
 */
async function 收完一批后(收了: readonly 自动收了[], org: 组织, 今天: string, 三态: 组织规则["三态"] | null): Promise<void> {
  if (!收了.length) return;
  const ids = 收了.map((x) => x.id);
  忘掉企业版范围();
  await (await import("./attach-approval")).进公海挂靠通知(ids);
  // 「已回公海」单独一条（M-公海-26），第 2 次起抄原负责人的直属上级（M-公海-28）。动态引：通知那边引着本文件
  // 补发（三态 = null）是隔天才发的：标题带上客户进公海那天的日期，不写「今天」
  await (await import("./tri-state-notice")).已回公海通知(收了, org, 今天, 三态 ? undefined : 今天.slice(5));
  await recordAudit({
    user: 系统, action: "pool", entity: "Customer", entityId: ids.length === 1 ? ids[0] : null, targets: { ids },
    summary: `${ids.length} 位客户即将回收阶段期满、提醒后没人处理，自动进客户公海`,
    detail: { ids, ...(三态 ? { 三态 } : { 补发: true }) },
  });
  const 旧 = (await getSetting<回海已通知>(回海已通知键)) ?? {};
  const 新: 回海已通知 = {};
  for (const d of Object.keys(旧).sort().slice(-2)) 新[d] = 旧[d];
  新[今天] = [...new Set([...(新[今天] ?? []), ...ids])];
  await setSetting(回海已通知键, 新);
}

/**
 * 从状态留痕重建「自动进公海」的客户（补发、以及同晚重跑并通知都用这一套）：
 * 原负责人取进公海时那一行 pool-release 的 from，第几次数留痕里这条是第几条自动收回；按留痕的北京日分组
 */
async function 按留痕重建自动收了(要: readonly { customerId: string; at: Date }[]): Promise<Map<string, 自动收了[]>> {
  const 按日 = new Map<string, 自动收了[]>();
  for (const 段 of 分批([...new Set(要.map((x) => x.customerId))])) {
    const [客户们, 全痕, 放] = await Promise.all([
      prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, shortName: true, customerNo: true, bizLine: true } }),
      prisma.entCustomerStateLog.findMany({ where: { customerId: { in: 段 }, toState: 公海状态, via: 留痕方式.自动, reason: { contains: 自动进公海说法 } }, select: { customerId: true, at: true } }),
      prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" }, select: { customerId: true, fromOwnerId: true, at: true }, orderBy: { at: "desc" } }),
    ]);
    for (const c of 客户们) {
      const 这条 = 要.filter((x) => x.customerId === c.id).at(-1);
      if (!这条) continue;
      // 换负责人记录的 at 是库默认当前时刻，晚于留痕的 at（夜扫开始时刻）：取时刻相差最小的那条，不卡先后
      let 近: (typeof 放)[number] | undefined;
      for (const x of 放) if (x.customerId === c.id && (!近 || Math.abs(x.at.getTime() - 这条.at.getTime()) < Math.abs(近.at.getTime() - 这条.at.getTime()))) 近 = x;
      const 从 = 近?.fromOwnerId;
      if (!从) continue;
      const 日 = beijingDay(这条.at);
      按日.set(日, [...(按日.get(日) ?? []), { id: c.id, name: c.name, shortName: c.shortName, customerNo: c.customerNo, 原负责人: 从, 第几次: 全痕.filter((x) => x.customerId === c.id && x.at <= 这条.at).length, bizLine: c.bizLine }]);
    }
  }
  return 按日;
}

/** 这一晚（北京日）全部自动进公海的客户，从留痕重建；同晚重跑要并进已有那条通知时用（E-838，不留底） */
export async function 重建当晚自动收了(今天: string): Promise<自动收了[]> {
  const 起 = new Date(`${今天}T00:00:00+08:00`);
  const 止 = new Date(起.getTime() + 24 * 3600 * 1000);
  const 行们 = await prisma.entCustomerStateLog.findMany({
    where: { toState: 公海状态, via: 留痕方式.自动, at: { gte: 起, lt: 止 }, reason: { contains: 自动进公海说法 } },
    select: { customerId: true, at: true }, orderBy: { at: "asc" },
  });
  if (!行们.length) return [];
  return (await 按留痕重建自动收了(行们)).get(今天) ?? [];
}

/**
 * 补发「已回公海」：从状态留痕反查最近 3 天「自动进公海、还没记过已通知」的客户（上一遍收到一半崩了 / 进程被部署重启），
 * 原负责人取进公海时那一行 pool-release 的 from，第几次数留痕里这条是第几条自动收回；通知 key 沿用，补发不会和已发的重复
 */
async function 补发回海提醒(org: 组织, 今天: string): Promise<number> {
  const 起 = new Date(`${加天(今天, -2)}T00:00:00+08:00`);
  const 行们 = await prisma.entCustomerStateLog.findMany({
    where: { toState: 公海状态, via: 留痕方式.自动, at: { gte: 起 }, reason: { contains: 自动进公海说法 } },
    select: { customerId: true, at: true }, orderBy: { at: "asc" },
  });
  if (!行们.length) return 0;
  const 已 = new Set(Object.values((await getSetting<回海已通知>(回海已通知键)) ?? {}).flat());
  // 老写法（本次改动前）每位客户一条 tri-pooled:<客户>:<日> 的站内通知，有它就算发过
  const 老键 = new Set((await 分段查(行们.map((x) => `tri-pooled:${x.customerId}:${beijingDay(x.at)}`), (段) => prisma.entNotice.findMany({ where: { dedupeKey: { in: 段 } }, select: { dedupeKey: true } }))).map((x) => x.dedupeKey));
  const 要 = 行们.filter((x) => !已.has(x.customerId) && !老键.has(`tri-pooled:${x.customerId}:${beijingDay(x.at)}`));
  if (!要.length) return 0;
  const 按日 = await 按留痕重建自动收了(要);
  let n = 0;
  for (const [日, 收了] of 按日) {
    await 收完一批后(收了, org, 日, null);
    n += 收了.length;
  }
  return n;
}

async function 按客户扫(规则: 组织规则, 现在: Date, 今天: string, 末次 = true): Promise<三态夜扫明细> {
  const org = await 读组织();
  // 上一遍收到一半崩了：已进公海、还没发过「已回公海」的先补发（要在 要收 判空之前，崩后重跑时他们已不是候选了）
  // 补发出错不能拦住今晚的扫：记一笔，下一晚再补
  try {
    await 补发回海提醒(org, 今天);
  } catch (e) {
    console.error("三态夜扫：补发已回公海提醒出错，今晚照扫，下一晚再补", e);
  }
  const ids = await 候选客户(prisma);
  const 明细 = 空明细();
  const 要收: string[] = [];
  for (const 批 of 分批(ids)) 要收.push(...(await 写一批(规则, org, 批, 现在, 今天, 明细)).要收);
  明细.标公海 = await 标掉公海里的(现在, 今天);
  if (!要收.length) return 明细;
  const 中 = await 交接挡住的(prisma, 要收);
  明细.交接中没收 = 中.size;
  const 收 = 要收.filter((id) => !中.has(id));
  if (!收.length) return 明细;
  // 负责人要清空，也算一次换负责人：先钉住老签约（事务外，同手动放进公海）
  await 钉住老签约();
  const 号码表 = await 退回号码种类表();
  // 按批收、收完一批就做这一批的后手（挂靠通知、操作日志、已回公海通知）：中途崩了，已收完的批不丢提醒（E-672）
  const 逐位收 = async (批: readonly string[], 收了: 自动收了[], 出错: { id: string; 错: string }[]) => {
    for (const id of 批) {
      // 逐位兜错：一位抛错（库忙用尽、事务超时、数据异常）只跳过这一位，当晚其余照收；
      // 夜扫整段仍算成功、记号照写，不会因为同一位一直出错每分钟整套重算（出错太多除外，见 三态夜扫）
      try {
        const x = await 自动进公海一位(id, 规则, org, 现在, 今天, 号码表);
        if (x) {
          收了.push(x);
          明细.进公海.push(id);
        }
      } catch (e) {
        出错.push({ id, 错: (e instanceof Error ? e.message : String(e)).slice(0, 300) });
        // 只给前 20 条打堆栈，其余只打 id（几千位同错时不刷屏）
        if (出错.length <= 20) console.error(`三态夜扫：客户 ${id} 自动进公海出错，已跳过`, e);
        else console.error(`三态夜扫：客户 ${id} 自动进公海出错，已跳过`);
      }
    }
  };
  const 批们 = await 按负责人分批(收, org);
  let 末批: 自动收了[] = [];
  const 第一轮出错: { id: string; 错: string }[] = [];
  for (const [i, 批] of 批们.entries()) {
    const 收了: 自动收了[] = [];
    await 逐位收(批, 收了, 第一轮出错);
    // 最后一批的后手留到出错的重试之后再做（重试收上的并进来）
    if (i === 批们.length - 1) 末批 = 收了;
    else await 收完一批后(收了, org, 今天, 规则.三态);
  }
  // 所有批收完后，出错的隔几秒再试一轮（库忙多半是一时的）；第二轮仍失败的才记日志留到次日
  if (第一轮出错.length) {
    if (夜扫回海批.重试等待毫秒 > 0) await new Promise((r) => setTimeout(r, 夜扫回海批.重试等待毫秒));
    await 逐位收(第一轮出错.map((x) => x.id), 末批, 明细.出错);
  }
  await 收完一批后(末批, org, 今天, 规则.三态);
  // 出错过多且不是最后一次：不写明细日志（每分钟重来会刷屏），只在最后一次写
  if (明细.出错.length && (明细.出错.length <= 夜扫回海批.出错上限 || 末次)) {
    await recordAudit({
      user: 系统, action: "pool", entity: "Customer", entityId: null,
      summary: `${明细.出错.length} 位客户自动进客户公海时出错，已跳过（当晚其余照收，这几位次日 00:05 再试）`,
      detail: { 出错: 明细.出错.slice(0, 200), 共: 明细.出错.length },
    }).catch(() => {});
  }
  return 明细;
}

/**
 * 一位客户自动进客户公海：事务里按最新的事实重算一遍（查出来到写之间有人记了沟通、点了继续持有、转走了就不收），
 * 还该进、没被挡、不在交接中（转让 / 离职）才收。钟标成「公海」。号码表 = 号码类型字典（事务外先读，要读设置）。返回收了谁
 */
export async function 自动进公海一位(id: string, 规则: 组织规则, org: 组织, 现在: Date, 今天: string, 号码表: 号码种类表): Promise<自动收了 | null> {
  const 收了 = await 自动进公海一位内(id, 规则, org, 现在, 今天, 号码表);
  // E-926：沉睡期满自动进公海，算原负责人被收回一次（每客户一次）
  if (收了 && 收了.原负责人) await 记回收(收了.原负责人, "沉睡", `sleep:${id}:${现在.getTime()}`, 现在);
  return 收了;
}
async function 自动进公海一位内(id: string, 规则: 组织规则, org: 组织, 现在: Date, 今天: string, 号码表: 号码种类表): Promise<自动收了 | null> {
  return 查完再写(async (tx) => {
    const c = (await 收三态客户(tx, [id], 规则, org, 现在)).get(id);
    if (!c) return null;
    if ((await 待审批的客户ids(tx)).has(id)) return null; // 待审批放回期间不被系统收走
    const r = 算三态(c.事实, 规则.三态, 今天);
    if (!r.计时 || r.状态 !== "该进公海" || r.被挡) return null;
    if ((await 交接挡住的(tx, [id])).size) return null;
    await 存归零(tx, [c]);
    const 理由 = 三态进公海理由(r.节点天.进公海 - r.节点天.待回收);
    const 们 = [{ id, salesOwnerId: c.salesOwnerId }];
    // T10：不查号码齐不齐（不挡收回），只按退回公海那一套查一遍、打「号码不全」（项目还没跟着进公海前查，同手动退回）
    const 号码不全 = (await 客户退回前查联系方式(tx, [id], 号码表)).has(id);
    // 公海那一行不记操作人：统一公海入池方式认成超时回收（unified-pool.ts 客户入池类）
    await tx.customerPool.create({ data: { customerId: id, userId: null, reason: 理由, at: 现在, phoneIncomplete: 号码不全 } });
    // 先项目后清负责人：项目那边靠客户原来的负责人认「他自己负责的」
    await 客户名下在推项目进公海(tx, 们, 系统.id, 理由, 现在);
    await 客户进公海清负责人(tx, 们, null);
    await tx.entCustomerStateLog.create({ data: { customerId: id, fromState: c.钟?.state ?? "待回收", toState: 公海状态, via: 留痕方式.自动, reason: 理由, at: 现在 } });
    const 标 = { state: 公海状态, enteredDay: 今天, noticeCount: 0, lastNoticeDay: null, blocked: false, holdUntil: null, poolDueDay: null };
    await tx.entCustomerClock.upsert({ where: { customerId: id }, create: { customerId: id, ...标 }, update: 标 });
    return { id, name: c.name, shortName: c.shortName, customerNo: c.customerNo, 原负责人: c.salesOwnerId, 第几次: 自动收回次数(c.留痕) + 1, bizLine: c.bizLine };
  });
}
