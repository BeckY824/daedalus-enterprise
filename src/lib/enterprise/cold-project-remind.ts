/**
 * 冷项目分档提醒（M-公海-22 / 26 / 44）：项目没动静满「抄上级」天（默认 120）起抄直属上级，满「推总管理」天（默认 210）起推条线总管理裁决（三档都走到档一次、没处理每满 7 天再提）。
 * 只出行、不发：每天 08:30 那一遍三态每日汇总（tri-state-notice.ts 发三态提醒）并进同一条，一人一天一条（M-公海-26）；没有自己的水位和表，
 * 每天按当天的事实现算，同一项目同一档一天只进一行（合并 key 带档，N 只数本档项目）；客户负责人驻场暂缓中的客户不出行（同客户页，判客户负责人而非项目负责人）；清冷（记了挂项目的沟通 / 换节点）后下一天算不出来，自然停。
 * 提醒节奏（E-907 三，M-公海-22）：负责人那一层从「标冷」天起、抄上级那一层从「抄上级」天起、推总管理那一层从「推总管理」天起，各自到档当天提一次，没处理每满 7 天再提（冷命中，夜扫漏跑次日补、同一坎不重复）；
 * 第 210 天起抄上级那一层停发，只剩总管理那一行（设计取舍，只在新口径开关关着时；开着时第 42 天起负责人、直属上级、条线总管理三方同节奏都收，一人兼两个身份只收最高那档一条）。处理（记挂项目的沟通 / 换节点）后天数归零，自然停。
 * 负责人那一层发项目当前负责人，同一客户同一负责人合一行；负责人已停用的，这一行改发他停用前的直属上级（代收，找人同 T12，tri-state-people.ts），不发给停用账号；
 * 同一人同一项目当天只出一行：他同时收到上级 / 总管理那档行的项目，从负责人行（代收行）里扣掉，其余合成一行（数相加，天取最大）。
 * 天数用组织规则里的配置值（含端点 >=，M-公海-41）；21 / 43 天新口径开关（cold-days.ts）开着时改用那一处常量：第 21 / 28 / 35 / 42 天负责人提醒、第 42 天抄上级、第 43 天三选一。只在项目能力开着、客户活跃时有（冷项目只在客户活跃时标）。
 */
import { prisma } from "@/lib/prisma";
import { 能力, 能力表, 新功能开着 } from "@/lib/capability";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import type { 组织 } from "@/lib/biz-core/org";
import { 通知里的客户名 } from "@/lib/biz-core/notice-mask";
import { 读冷项目们 } from "./tri-state-detail";
import { 分批 } from "@/lib/biz-core/chunk-400";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 催办线, 找条线总管理, 找直属上级, 本人在职, 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 条线的线 } from "@/lib/biz-core/line-viewer";
import { 冷项目圈, 露的项目们 } from "./cold-visible";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 冷档of, 冷项目再提间隔 as 再提间隔常量, 冷项目客户条件 } from "./cold-days";
import { 同日进公海的项目们, 到档起日 } from "./cold-same-day";
import { 看不到客户写法, 冷项目三选一开关, 本轮三选一, 顺延上限, 三选一审计前缀, 能再顺延, 暂不出的客户们, 验证中的项目们 } from "./cold-choice";

/** 一行：某位客户名下、同一位负责人的几个冷项目（同一档） */
/** 天 = 本行项目里最久没动静的实际天数（读冷项目 的北京日界算法，不另算）；序 = 本行最小项目 id，同天数排序的稳定次序 */
export type 冷项目行 = { 客户名: string; 负责人: string; 数: number; 天: number; 序: string; 客户id?: string; 客户主?: string | null; 两线?: true };
/** 三选一的选择结果行（只给负责人的直属上级）：同一客户同一负责人同一个选择合一行，数 = 几个项目 */
export type 选择结果行 = { 客户名: string; 负责人: string; 选: string; 数: number; 序: string; 客户id?: string; 客户主?: string | null; 两线?: true };
/**
 * 代收 = 负责人已停用，原发给负责人的那一行改发他停用前的直属上级（找不到往条线总管理、系统管理员兜）。
 * 待选 / 用满 / 结果 三项只在冷项目三选一开关开着时才有（1213A-cold180）：待选 = 负责人等他选；用满 = 继续跟用满 3 次抄条线总管理；结果 = 选了什么只给直属上级
 */
export type 冷项目收件 = { 负责: 冷项目行[]; 代收: 冷项目行[]; 上级: 冷项目行[]; 总管: 冷项目行[]; 待选?: 冷项目行[]; 用满?: 冷项目行[]; 结果?: 选择结果行[] };

/** 冷项目提醒的再提间隔：到档当天提一次，没处理每满 7 天再提（E-907 三） */
export const 冷项目再提间隔 = 再提间隔常量;

/**
 * 今天该不该提这一档：项目没动静 天 天，这一档从 起 天起算。到档当天（天 = 起）、之后每满 7 天（起 + 7k）命中；
 * 间隔 = 距上次扫成那天隔了几天（夜扫漏跑补扫）：(天 - 间隔, 天] 之间跨过任一个坎就命中一次，水位前进后同一个坎不重复（同待认领提醒 今天命中 的写法）。
 * 处理（记挂项目的沟通 / 换节点）后天数回到 0，自然不再命中。
 */
export const 冷命中 = (天: number, 起: number, 间隔 = 1): boolean => {
  if (天 < 起) return false;
  const 前 = 天 - Math.max(1, 间隔);
  return 前 < 起 || Math.floor((天 - 起) / 冷项目再提间隔) > Math.floor((前 - 起) / 冷项目再提间隔);
};

/**
 * 补扫间隔封顶（防上线 / 恢复当天集中补发）：间隔 >= 7 会让 (天 - 间隔, 天] 必跨过每个项目的某个 7 天坎，在档存量当天全部命中。
 * 封顶 2 = 只补「昨天漏扫」那一天：上线那刻已在途的冷项目（早已超阈值）、钟停摆 / 能力关过 / 水位很旧后恢复，当天每个项目只在自己的 7 天坎上命中（约 1/7，按各自天数错开），
 * 之后每天都是这样，不会一天把所有存量都补发；停机漏掉的提醒只补最近一天（M-公海-26）。同一坎仍只命中一次。
 */
export const 冷补扫封顶 = 2;

/**
 * 新口径：第 42 天（停滞）、三选一那天这两个「首次坎」不被封顶挡掉：停机跨过它们时，恢复后第一次扫补发最近这一次（每个项目仍只一行）。
 * 天 - 起 < 7 = 还没到下一个 7 天坎；天 - 原间隔 < 起 = 首次坎落在没扫过的那几天里（没封顶的间隔）。只补停机不到 7 天的（水位很旧 / 刚打开开关当天不连补，防一次涌出）；别的坎照旧封顶 2
 */
export const 首坎漏补 = (天: number, 起: number, 原间隔: number): boolean => 原间隔 < 冷项目再提间隔 && 天 >= 起 && 天 - 起 < 冷项目再提间隔 && 天 - Math.max(1, 原间隔) < 起;

type 并行 = { 行: 冷项目行; ids: string[]; 天们: number[]; 线们: (string | null)[] };
/** 同一收件人、同一客户只收一行；一行里内贸、外贸都有时标出来 */
const 两线标 = (线们: readonly (string | null)[]): { 两线?: true } => (线们.includes("内贸") && 线们.includes("外贸") ? { 两线: true } : {});
/** 按每个项目的业务线找收件人 → 各人该收哪几个项目（下标） */
function 按收件人(线们: readonly (string | null)[], 找: (线: string | null) => string[]): Map<string, number[]> {
  const m = new Map<string, number[]>();
  线们.forEach((线, i) => { for (const u of new Set(找(线))) m.set(u, [...(m.get(u) ?? []), i]); });
  return m;
}
const 小 = (a: string, b: string) => (a < b ? a : b);

/**
 * 算今天每个收件人该收的冷项目行（项目能力关着 / 没有冷项目 = 空 Map）。规则里没有冷项目那块（老记号）按默认。
 * 间隔 = 距上次扫成那天隔了几天（没有水位 = 1，只算今天）
 */
export async function 冷项目分档(org: 组织, 规则: 组织规则, 现在: Date, 间隔 = 1): Promise<Map<string, 冷项目收件>> {
  const 原间隔 = Math.max(1, 间隔);
  间隔 = Math.min(原间隔, 冷补扫封顶);
  const 出 = new Map<string, 冷项目收件>();
  if (!能力(能力表.项目)) return 出;
  // 冷项目 21 / 43 天新口径开关（1214A-cold-21-43，三选一挂在它下面）：关着 = 天数读组织规则、下面所有「三选一」分支都不走、不多查一条库，行为同没做这件事
  const 选开 = 新功能开着(冷项目三选一开关);
  const 档 = 冷档of(规则, 选开);
  const 取 = (u: string) => { let s = 出.get(u); if (!s) { s = { 负责: [], 代收: [], 上级: [], 总管: [] }; 出.set(u, s); } return s; };
  // 新口径：总管理只发给在冷项目页看得到这个项目的（负责人在他那一圈里）：项目线那位看不到就按负责人的线找，再没有给系统管理员。关着照原样
  const 找总 = 选开 ? await 看得到的总管理(org) : (线: string | null | undefined, 负责人: string) => 找条线总管理(org, 线, 负责人);
  const 找上 = (线: string | null, 负责人: string) => 找直属上级(org, 线, 负责人, 找总);
  // 认哪条线：项目线 → 客户线 → 负责人的线（两边都没标时两条线标记才不漏）；关着只认客户线（同改动前）
  const 认线 = (项目线: string | null, 客户线: string | null, 负责人: string) => (选开 ? 催办线(项目线, 客户线) ?? org.成员.get(负责人)?.line ?? null : 客户线);
  const 加结果 = async () => { if (选开) await 并进选择结果(org, 现在, 间隔, 取, 找上); };
  const 项目们 = await prisma.project.findMany({
    where: {
      phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" },
      customer: 冷项目客户条件(选开), // 新口径：沉睡客户名下的项目照发（E-989 第 21 天客户一条、项目一条，不合并不去重）；关着仍要求客户活跃
    },
    select: { id: true, ownerId: true, customerId: true, bizLine: true, customer: { select: { id: true, salesOwnerId: true, name: true, shortName: true, customerNo: true, bizLine: true } } },
  });
  if (!项目们.length) { await 加结果(); return 出; }
  // 驻场暂缓（E-671）、离职交接中：卡、列表、汇总同一个判断（暂不出的客户们，判客户负责人而非项目负责人）
  const 不出 = await 暂不出的客户们(项目们, 现在);
  const 天们: Record<string, number> = {};
  const 动静们: Record<string, string> = {};
  for (const 批 of 分批(项目们.filter((p) => !不出.has(p.customerId)).map((p) => p.id), 300)) for (const [id, x] of Object.entries(await 读冷项目们(批, 现在))) { 天们[id] = x.天; 动静们[id] = x.动静日; }
  // 每个项目按天数定档：>=推总管理 且今天命中节奏 进总管行；>=抄上级 且今天命中节奏 进上级行；负责人那一层从「标冷」天起、今天命中节奏才进。
  // 合并 key = 客户 + 负责人 + 档，N 只数本档项目
  const 上级行们 = new Map<string, 并行>();
  const 总管行们 = new Map<string, 并行>();
  const 待选行们 = new Map<string, 并行>();
  const 用满行们 = new Map<string, 并行>();
  const 负责们 = new Map<string, { 客户名: string; 负责人: string; 项: Map<string, { 天: number; 线: string | null }>; 客户id: string; 客户主: string | null }>();
  const 并 = (m: Map<string, 并行>, k: string, 天: number, p: (typeof 项目们)[number]) => {
    const 有 = m.get(k);
    const 线 = 认线(p.bizLine, p.customer.bizLine, p.ownerId);
    if (有) { 有.行.数++; 有.行.天 = Math.max(有.行.天, 天); 有.行.序 = 小(有.行.序, p.id); 有.ids.push(p.id); 有.天们.push(天); 有.线们.push(线); return; }
    m.set(k, { 行: { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 数: 1, 天, 序: p.id, 客户id: p.customerId, 客户主: p.customer.salesOwnerId }, ids: [p.id], 天们: [天], 线们: [线] });
  };
  // 三选一：这一轮冷已选过几次继续跟（旧轮的次数不认），只读够档项目的那几行
  const 轮们 = new Map<string, { coldDay: string; deferCount: number; deferNext: number | null }>();
  if (选开) for (const r of await 分段查(项目们.filter((p) => (天们[p.id] ?? -1) >= 档.三选一).map((p) => p.id), (段) => prisma.entProjectCold.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, coldDay: true, deferCount: true, deferNext: true } }))) 轮们.set(r.projectId, r);
  const 待选候选: { p: (typeof 项目们)[number]; 天: number; n: number; 起: number }[] = [];
  for (const p of 项目们) {
    const 天 = 天们[p.id];
    if (天 === undefined || 天 < 档.标冷) continue;
    const k = `${p.customerId}\n${p.ownerId}`;
    // 选了「继续跟」推的那 30 天里：负责人和直属上级都不再收这个项目的冷项目提醒（总控 12-13）；到期（天 >= 起）重新按档走
    const 本 = 选开 && 天 >= 档.三选一 ? 本轮三选一(档, 轮们.get(p.id), 天, 现在, 动静们[p.id]) : null;
    if (本 && 本.n > 0 && 天 < 本.起) continue;
    // 开关关着：到推总管理档只发总管理那一行（老口径）；开着：第 42 天起上级行和总管行同一个坎一起发（下面 else 分支），不再有「到档就只剩总管理」
    // 新口径：同一客户的项目按第 42 天前后分两行（即将停滞 / 停滞），不把第 21 天的算进「项目停滞」
    const 段 = 选开 ? (天 >= 档.推总管理 ? "\n停" : "\n将") : "";
    const 补停 = 选开 && 首坎漏补(天, 档.推总管理, 原间隔);
    if (!选开 && 天 >= 档.推总管理) { if (冷命中(天, 档.推总管理, 间隔)) 并(总管行们, `${k}\n总管`, 天, p); }
    else if (天 >= 档.抄上级 && (冷命中(天, 档.抄上级, 间隔) || 补停)) {
      并(上级行们, `${k}\n上级${段}`, 天, p);
      // 开关开着：第 21 / 28 / 35 天「项目即将停滞」负责人 + 直属上级同时收；第 42 天起「项目停滞」再加条线总管理，之后同节奏每 7 天再提（E-982 / E-989）
      if (选开 && 天 >= 档.推总管理) 并(总管行们, `${k}\n总管${段}`, 天, p);
    }
    if (选开 && 天 >= 档.三选一 && 本人在职(org, p.ownerId)) {
      const { n, 起 } = 本!;
      // 到点当天提一次，没选每满 7 天再提（卡一直挂着，不自动结束 / 放回）；3 次用满的同时抄条线总管理
      if (n <= 顺延上限 && 天 >= 起 && (冷命中(天, 起, 间隔) || 首坎漏补(天, 起, 原间隔))) 待选候选.push({ p, 天, n, 起 });
    }
    // 新口径：到了三选一档，在职负责人不再收普通行（只收「等你选」）；停用负责人的代收行照旧
    const 不发普通 = 选开 && 天 >= 档.三选一 && 本人在职(org, p.ownerId);
    if (!不发普通 && (冷命中(天, 档.标冷, 间隔) || 补停)) {
      const kk = `${k}${段}`;
      let 负 = 负责们.get(kk);
      if (!负) { 负 = { 客户名: 通知里的客户名(p.customer), 负责人: p.ownerId, 项: new Map(), 客户id: p.customerId, 客户主: p.customer.salesOwnerId }; 负责们.set(kk, 负); }
      负.项.set(p.id, { 天, 线: 认线(p.bizLine, p.customer.bizLine, p.ownerId) });
    }
  }
  // 客户同一天进公海的项目（E-1279 1A）：项目跟客户一起进，不出待选 / 用满那两行；只对今天命中的这几个算
  if (待选候选.length) {
    const 今 = beijingDay(现在);
    const 同日 = await 同日进公海的项目们(待选候选.map((x) => ({ id: x.p.id, customerId: x.p.customerId, 起日: 到档起日(今, x.天, x.起) })), 现在);
    // 线索验证没走完的（已送复核等）：没得选，不出（同卡、同列表，T-0884）
    const 验证 = await 验证中的项目们(待选候选.map((x) => x.p.id));
    for (const { p, 天, n } of 待选候选) {
      if (同日.has(p.id) || 验证.has(p.id)) continue;
      const k = `${p.customerId}\n${p.ownerId}`;
      并(待选行们, `${k}\n待选`, 天, p);
      if (!能再顺延(n)) 并(用满行们, `${k}\n用满`, 天, p);
    }
  }
  // 一人同一项目一天只出一行：高档行先发、先记下谁已经收到哪些项目，低档行（含负责人那一层）再扣掉。
  // 顺序 = 待选 > 用满 > 总管 > 上级 > 负责；一个人兼两个身份（如直属上级同时是本线条线总管理）只收最高那一档的一条
  const 已收 = new Map<string, Set<string>>();
  const 发 = (u: string, 并: 并行, 下标: number[], 放: (收: 冷项目收件, 行: 冷项目行) => void) => {
    const 有 = 已收.get(u) ?? new Set<string>();
    const 剩下 = 下标.map((i) => ({ id: 并.ids[i], 天: 并.天们[i], 线: 并.线们[i] })).filter((x) => !有.has(x.id));
    if (!剩下.length) return;
    const 行 = 剩下.length === 并.ids.length ? 并.行 : { ...并.行, 数: 剩下.length, 天: Math.max(...剩下.map((x) => x.天)), 序: 剩下.map((x) => x.id).reduce(小) };
    放(取(u), { ...行, ...两线标(剩下.map((x) => x.线)) });
    for (const x of 剩下) 有.add(x.id);
    已收.set(u, 有);
  };
  for (const 并 of 待选行们.values()) 发(并.行.负责人, 并, [...并.ids.keys()], (收, 行) => { (收.待选 ??= []).push(行); });
  for (const 并 of 用满行们.values()) for (const [u, 下标] of 按收件人(并.线们, (线) => 找总(线, 并.行.负责人))) 发(u, 并, 下标, (收, 行) => { (收.用满 ??= []).push(行); });
  for (const 并 of 总管行们.values()) {
    const 总 = 按收件人(并.线们, (线) => 找总(线, 并.行.负责人));
    // 新口径第 42 天起上级和总管理收的是同一批项目：这人既是某条线的总管理、又是直属上级，两条线并进总管这一行
    const 上 = 选开 ? 按收件人(并.线们, (线) => 找上(线, 并.行.负责人)) : new Map<string, number[]>();
    for (const [u, 下标] of 总) 发(u, 并, [...new Set([...下标, ...(上.get(u) ?? [])])], (收, 行) => { (选开 && !本人在职(org, 并.行.负责人) ? 收.代收 : 收.总管).push(行); }); // 新口径：负责人已停用的，第 42 天总管那行也写「已停用」（放进代收）
  }
  // 新口径：负责人已停用的，直属上级收到的那一行写「已停用，请安排跟进」（放进代收，不写普通「抄送你」）
  for (const 并 of 上级行们.values()) for (const [u, 下标] of 按收件人(并.线们, (线) => 找上(线, 并.行.负责人))) 发(u, 并, 下标, (收, 行) => { (选开 && !本人在职(org, 并.行.负责人) ? 收.代收 : 收.上级).push(行); });
  for (const 负 of 负责们.values()) {
    // 负责人在职发本人；已停用不发给他，改发他停用前的直属上级（E-907 三；上级也停用 / 没有往条线总管理、系统管理员兜）
    const 在职 = 本人在职(org, 负.负责人);
    const 项 = [...负.项];
    for (const [u, 下标] of 按收件人(项.map(([, x]) => x.线), (线) => (在职 ? [负.负责人] : 找上(线, 负.负责人)))) {
      const 剩 = 下标.map((i) => 项[i]).filter(([id]) => !已收.get(u)?.has(id));
      if (!剩.length) continue;
      取(u)[在职 ? "负责" : "代收"].push({ 客户id: 负.客户id, 客户主: 负.客户主, 客户名: 负.客户名, 负责人: 负.负责人, 数: 剩.length, 天: Math.max(...剩.map(([, x]) => x.天)), 序: 剩.map(([id]) => id).reduce(小), ...(在职 ? {} : 两线标(剩.map(([, x]) => x.线))) });
    }
  }
  await 加结果();
  return 出;
}

/** 找总管理，只留冷项目页看得到这个项目的（负责人停用的不滤，代收照旧） */
async function 看得到的总管理(org: 组织): Promise<(线: string | null | undefined, 负责人: string) => string[]> {
  const ids = [...new Set([...[...org.成员.keys()].filter((id) => 条线的线(org, id)), ...系统管理员们(org)])];
  const 圈们 = new Map<string, Set<string>>();
  for (const u of await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }))) {
    const 圈 = await 以谁的身份(u.id, () => 冷项目圈(u, org));
    if (圈) 圈们.set(u.id, new Set(圈));
  }
  return (线, 负责人) => {
    const 原 = 找条线总管理(org, 线, 负责人);
    if (!本人在职(org, 负责人)) return 原;
    const 滤 = (xs: string[]) => xs.filter((u) => 圈们.get(u)?.has(负责人) ?? true);
    for (const xs of [滤(原), 滤(找条线总管理(org, null, 负责人))]) if (xs.length) return xs;
    return 系统管理员们(org);
  };
}

/**
 * 三选一的选择结果（E-908 三、M-公海-26）：昨天（北京日）及补扫那几天里负责人选了什么，只给他的直属上级，进同一条汇总；
 * 读操作日志（动作写的「冷项目三选一：…」那行，detail 带负责人 / 线 / 客户名），按 [今天 0 点 − 间隔天, 今天 0 点) 取，相邻两天不重叠不漏。
 * 同一客户同一负责人同一选择合一行。开关关着不调用。
 */
async function 并进选择结果(org: 组织, 现在: Date, 间隔: number, 取: (u: string) => 冷项目收件, 找上: (线: string | null, 负责人: string) => string[]): Promise<void> {
  const 止 = new Date(`${beijingDay(现在)}T00:00:00+08:00`);
  const 起 = new Date(止.getTime() - 间隔 * 86400000);
  const 行们 = await prisma.auditLog.findMany({ where: { entity: "Project", action: "update", summary: { startsWith: 三选一审计前缀 }, at: { gte: 起, lt: 止 } }, select: { entityId: true, detail: true }, orderBy: { at: "asc" } });
  const 合 = new Map<string, { 行: Omit<选择结果行, "数" | "序">; 项: { id: string; 线: string | null }[] }>();
  for (const r of 行们) {
    let d: { 三选一?: string; 负责人?: string; 线?: string | null; 客户名?: string; 客户id?: string; 客户主?: string | null } = {};
    try { d = JSON.parse(r.detail ?? "{}"); } catch { continue; }
    if (!d.三选一 || !d.负责人 || !r.entityId) continue;
    const k = `${d.客户id ?? ""}\n${d.客户名 ?? ""}\n${d.负责人}\n${d.三选一}`; // 带客户编号：同名的两家不并成一行
    const 项 = { id: r.entityId, 线: d.线 ?? org.成员.get(d.负责人)?.line ?? null };
    const 有 = 合.get(k);
    if (有) { 有.项.push(项); continue; }
    合.set(k, { 行: { 客户名: d.客户名 ?? "", 负责人: d.负责人, 选: d.三选一, ...(d.客户id ? { 客户id: d.客户id, 客户主: d.客户主 ?? null } : {}) }, 项: [项] });
  }
  for (const { 行, 项 } of 合.values()) {
    for (const [u, 下标] of 按收件人(项.map((x) => x.线), (线) => 找上(线, 行.负责人))) {
      const 这 = 下标.map((i) => 项[i]);
      (取(u).结果 ??= []).push({ ...行, 数: 这.length, 序: 这.map((x) => x.id).reduce(小), ...两线标(这.map((x) => x.线)) });
    }
  }
}

/** 汇总正文里的行（文案对齐三态每日汇总：「客户名」…，负责人 X）；上级那档抄送、总管理那档需裁决。天数写本行实际最久没动静天数，不写档位门槛（只影响之后生成的正文，已发出的不补发） */
export function 冷项目行文字(行: 冷项目行, 档: "负责" | "代收" | "上级" | "总管", 名: (id: string) => string, 新口径?: { 停滞起: number }): string {
  const 久 = 行.数 > 1 ? `最久 ${行.天} 天` : `${行.天} 天`;
  const 有 = 行.两线 ? "内贸、外贸共有" : "有";
  // 新口径开着：第 21–41 天写「项目即将停滞」，第 42 天起写「项目停滞」（不出现「回收」）；关着一字不变
  if (新口径) {
    const 称 = 行.天 >= 新口径.停滞起 ? "项目停滞" : "项目即将停滞";
    if (档 === "负责") return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静，${称}），记一条沟通或推进节点即可`;
    if (档 === "代收") return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静，${称}），负责人 ${名(行.负责人)} 已停用，请安排跟进`;
    return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静，${称}，抄送你），负责人 ${名(行.负责人)}`;
  }
  if (档 === "负责") return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静），记一条沟通或推进节点即可`;
  if (档 === "代收") return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静），负责人 ${名(行.负责人)} 已停用，请安排跟进`;
  const 说 = 档 === "总管" ? `需裁决` : `抄送你`;
  return `「${行.客户名}」${有} ${行.数} 个冷项目（${久}没动静，${说}），负责人 ${名(行.负责人)}`;
}

/**
 * 新口径汇总里冷项目那几行（开关开着才用；关着走 冷项目行文字 原样）：先列自己的（负责 + 停用负责人的代收），再列抄送（上级 + 总管）；
 * 停用负责人的项目、抄送的项目都按负责人合成一行（不按客户拆，免得上级的汇总被抄送挤掉自己要办的，也免得 30 行放不下）
 */
export function 新口径冷行们(收: Pick<冷项目收件, "负责" | "代收" | "上级" | "总管">, 名: (id: string) => string, 停滞起: number, 原行文字: (行: 冷项目行, 档: "负责" | "上级") => string): string[] {
  /** 按负责人合并：同一负责人只有一行的原样留着（抄送那行仍写客户名）；多行合成一行（客户名清空，标记合过） */
  const 按人合 = (xs: readonly 冷项目行[]): { 行: 冷项目行; 合过: boolean }[] => {
    const m = new Map<string, { 行: 冷项目行; 合过: boolean }>();
    for (const x of xs) {
      const 有 = m.get(x.负责人);
      if (有) { 有.合过 = true; 有.行 = { ...有.行, ...(x.两线 ? { 两线: true as const } : {}), 客户名: "", 数: 有.行.数 + x.数, 天: Math.max(有.行.天, x.天), 序: 小(有.行.序, x.序) }; } else m.set(x.负责人, { 行: x, 合过: false });
    }
    return [...m.values()];
  };
  const 自己 = 冷项目行排序([...收.负责.map((x) => ({ 行: x, 档: "负责" as const, 合过: false })), ...按人合(收.代收).map((x) => ({ ...x, 档: "停用" as const }))]);
  const 抄送 = 冷项目行排序(按人合([...收.上级, ...收.总管]).map((x) => ({ ...x, 档: "抄送" as const })));
  return [...自己, ...抄送].map(({ 行, 档, 合过 }) => {
    if (档 === "负责") return 原行文字(行, "负责");
    if (档 === "停用") return `${名(行.负责人)}已停用，名下${行.两线 ? "内贸、外贸共" : ""} ${行.数} 个项目没动静，请安排交接`;
    if (!合过) return 原行文字(行, "上级");
    return `负责人 ${名(行.负责人)} 名下${行.两线 ? "内贸、外贸共" : ""}有 ${行.数} 个冷项目（${行.数 > 1 ? `最久 ${行.天} 天` : `${行.天} 天`}没动静，${行.天 >= 停滞起 ? "项目停滞" : "项目即将停滞"}，抄送你）`;
  });
}

/** 三选一那三类行的文字（不写档位天数，天数全走组织规则）：待选给负责人、用满抄条线总管理、结果给直属上级 */
export function 三选一行文字(行: 冷项目行, 类: "待选" | "用满", 名: (id: string) => string): string {
  return 类 === "待选" ? `「${行.客户名}」有 ${行.数} 个冷项目等你选：结束、退回公海或继续跟` : `「${行.客户名}」${行.两线 ? "内贸、外贸共有" : "有"} ${行.数} 个冷项目继续跟已用完，负责人 ${名(行.负责人)} 只能选结束或退回公海（抄送你）`;
}
/** 库里存的取值仍是「放回公海」（不改，旧记录要并在一行），给人看换成「退回公海」（T-0947） */
export function 选择结果文字(行: 选择结果行, 名: (id: string) => string): string {
  return `「${行.客户名}」冷项目：负责人 ${名(行.负责人)} 选了${行.选 === "放回公海" ? "退回公海" : 行.选}${行.两线 ? `（内贸、外贸共 ${行.数} 个）` : 行.数 > 1 ? `（${行.数} 个）` : ""}`;
}

/** 冷项目行排序：实际天数降序，同天数按项目 id（序）再客户名，稳定 */
export function 冷项目行排序<X extends { 行: 冷项目行 }>(行们: readonly X[]): X[] {
  return [...行们].sort((a, b) => b.行.天 - a.行.天 || (a.行.序 < b.行.序 ? -1 : a.行.序 > b.行.序 ? 1 : 0) || a.行.客户名.localeCompare(b.行.客户名));
}

/**
 * 汇总里客户名按收件人打码（总控 12-13 十）：和冷项目列表同一个判断、同一个写法（露的项目们，看不到 = 「—」，T-1752）。
 * 一行里客户和负责人相同，用行里最小项目 id（序）代表整行；行里没带客户 id（老日志）当看得到。
 */
export async function 按人写客户名(收: 冷项目收件, u: string): Promise<冷项目收件> {
  const 序们 = Object.values(收).flatMap((xs) => ((xs ?? []) as { 序: string; 客户id?: string }[]).filter((x) => x.客户id).map((x) => x.序));
  const 露的 = await 以谁的身份(u, () => 露的项目们({ id: u }, [...new Set(序们)]));
  const 改 = <X extends { 客户名: string; 序: string; 客户id?: string }>(xs: X[] | undefined): X[] | undefined => xs?.map((x) => (!x.客户id || 露的.has(x.序) ? x : { ...x, 客户名: 看不到客户写法 }));
  return { 负责: 改(收.负责)!, 代收: 改(收.代收)!, 上级: 改(收.上级)!, 总管: 改(收.总管)!, 待选: 改(收.待选), 用满: 改(收.用满), 结果: 改(收.结果) };
}
