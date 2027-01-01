/**
 * 客户三态 · 提醒（三态落地计划 P5；M-公海-17、M-公海-24、M-公海-26、M-公海-27、M-公海-28、M-公海-33、M-公海-36）。
 *
 *   - 什么时候：状态在 00:05 那一遍改（tri-state-db.ts），提醒北京时间 08:30 起发（E-1475，原 08:00；夜间免打扰 08:30 才结束），一天一遍（Setting 水位 三态提醒水位键）；
 *     这一遍只读钟、不按白天改过的规则对钟（用夜扫那份规则），当天夜扫没跑过的先补跑一遍。
 *     停机几天：开机那天只发当天这一条汇总，不逐天补（M-公海-26）；漏发的「进入沉睡」「待回收第 N 次」由 算三态() 今天补发
 *   - 发什么：一个人一天只收一条汇总（站内铃铛，notify() 后台自动推飞书；没绑飞书的只有站内，推失败不重试，feishu-push.ts）。
 *     唯一例外：自动进公海当天「已回公海」站内按收件人合成（已回公海通知，夜扫收完调）；
 *     飞书合成（E-496，P-全局-14）：同一人同一轮只发一条飞书，站内逐条照旧，只 1 条的照旧发原文。同一轮 = 同一次 钟上三态提醒() 调用
 *     （08:30 那一遍的每日汇总、交接挂起兜底、停机补跑时的「已回公海」入口统一攒、最后发一次，正文分段）；00:05 夜扫自己收的「已回公海」是另一次调用，自成一轮（钟上整个 tick 在 nightly.ts 开了一轮时并进去）
 *   - 发给谁（算三态() 给的级别 → 人）：
 *       本人 = 客户负责人；停用了改发他停用前的直属上级（T12，再没有按直属上级那一级往上兜）
 *       直属上级 = 负责人的实线直属上级；没有 / 停用了往上一级（条线总管理），再没有发系统管理员（X-37）
 *       条线总管理 = 客户业务线那条线的条线总管理；客户没填业务线（或暂不分配）按负责人的线；都没有发系统管理员（M-公海-24）
 *       系统管理员 = 是系统管理员的那几位（P-判定-06）
 *     同一人在几位客户上收到不同级别，合成一条
 *   - 记什么：发成了（这位客户的收件人都记上了）才在钟上记 lastNoticeDay = 今天；待回收提醒另记 noticeCount = 第几次（算三态() 靠它排下一次、判能不能进公海）；被挡请裁决不记
 *   - 第 2 次被三态自动收回起，「已回公海」抄原负责人的直属上级（原负责人停用了按他停用前填的上级，M-公海-28）
 */
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 看全部 } from "@/lib/team-scope";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { getSetting, setSetting } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";
import { 算三态, 解除后几天收, type 提醒级, type 今天提醒 } from "@/lib/biz-core/tri-state";
import { 历史不算话, type 历史不算 } from "@/lib/biz-core/tri-state-quota";
import { 通知里的客户名, 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 离职交接链接 } from "./offboard-notice-link";
import { 有效历史标记, 收三态客户, 候选客户, 三态开着, 三态夜扫, 三态扫过键, 钟状态of, 离职交接中的, 待交接理由, 重建当晚自动收了, type 自动收了 } from "./tri-state-db"; import { 分批, 分段查 } from "@/lib/biz-core/chunk-400";
import { 交接挂起超了, 交接兜底工作日, 交接兜底自然日 } from "@/lib/biz-core/tri-state";
import { 待确认, 离职盖住的客户, 离职盖住的项目 } from "@/lib/biz-core/handover-db";
import type { 组织规则 } from "@/lib/project-core/org-rules";
import { 读组织, type 组织 } from "@/lib/biz-core/org";
import { 能代选了 } from "./tri-state-hold";
import { 能代选三态 } from "@/lib/biz-core/permissions";
import { 新功能开着 } from "@/lib/capability";
import { 冷项目三选一开关 } from "./cold-choice";
import { 冷档of } from "./cold-days";
import { 催停用前上级 } from "./handover-superior-nudge";
import { 找条线总管理, 找直属上级, 本人在职, 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 停用收件人, 能办交接的 } from "./tri-state-stopped";
import { 在一轮里, 记或发, 列项, 按rowId改家数和名, type 一轮, type 汇总种 } from "./digest-round";
import { 有规矩 } from "@/lib/house-rules";
import { 公海规则 } from "@/lib/project-core/pool-rules";
import { 原负责人冷却天数 } from "@/lib/biz-core/pool-cooldown";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 隔几天 } from "@/lib/biz-core/pending-claim-remind-core";
import { 冷项目分档, 按人写客户名, 冷项目行文字, 冷项目行排序, 新口径冷行们, 三选一行文字, 选择结果文字, type 冷项目收件, type 冷项目行 } from "./cold-project-remind";
import { getBusiness } from "@/lib/business";
import { 早间提醒时刻, 过了早间提醒时刻 } from "@/lib/biz-core/morning-notice-time";
import { 收进上限 } from "./digest-fit";

/** 每日汇总（含冷项目行、交接挂起兜底）发出的北京时刻：= 早间提醒时刻（morning-notice-time.ts，E-1475 起 08:30，原 08:00；扫库、异议、待认领同一个值） */
export const 三态提醒时刻 = 早间提醒时刻;
/**
 * 即将回收提醒最晚北京几点前要发出（E-726，客户 12-02：写死第 42 天 08:30 前）：定时任务每分钟看一眼钟，08:30 起第一个 tick 就发，
 * 与这个时刻同一分钟（E-1475 由 08:00 挪到 08:30，不再留余量）；管理员把免打扰结束改晚，提醒跟着晚（T-0469）；改默认的 三态提醒时刻 不许晚过它（tests/ent-recycle-proxy-1202.test.ts 钉住）
 */
export const 三态提醒最晚时刻 = { 时: 8, 分: 30 } as const;
/** Setting 里的水位：上一次发成的那天（上海日） */
export const 三态提醒水位键 = "entTriNoticeDay";

/** 北京时间过了早间提醒时刻（免打扰结束，默认 08:30）没，整点算过 */
export function 过了三态提醒时刻(现在: Date): boolean {
  return 过了早间提醒时刻(现在);
}

export { 找条线总管理, 找直属上级 } from "@/lib/biz-core/tri-state-people";

/** 一条提醒的级别 → 具体的人（主送、抄送合在一起，去重） */
export function 提醒发给(org: 组织, 提醒: 今天提醒, c: { salesOwnerId: string; bizLine: string | null }): string[] {
  // 负责人停用了不给他发，本人那一级改从他停用前的直属上级发起（T12）；直属上级那一级也按他停用前的上级找（tri-state-people.ts）
  const 级人 = (级: 提醒级): string[] =>
    级 === "本人" ? (本人在职(org, c.salesOwnerId) ? [c.salesOwnerId] : 找直属上级(org, c.bizLine, c.salesOwnerId)) : 级 === "直属上级" ? 找直属上级(org, c.bizLine, c.salesOwnerId) : 找条线总管理(org, c.bizLine, c.salesOwnerId);
  return [...new Set([...提醒.主送, ...提醒.抄送].flatMap(级人))];
}

/** 汇总里一类的叫法 */
const 类叫法: Readonly<Record<今天提醒["事由"], string>> = {
  进入沉睡: "进入沉睡待定",
  沉睡周提醒: "还在沉睡待定",
  待回收提醒: "即将回收",
  被挡请裁决: "到期进入暂缓待收、请裁决",
  暂缓解除: `暂缓待收已解除（${解除后几天收} 天内没人处理就回公海）`,
};
/** 带「历史沟通不算」原因的几类（到沉睡 / 即将回收节点；暂缓、被挡不带） */
const 历史提醒事由: 今天提醒["事由"][] = ["进入沉睡", "沉睡周提醒", "待回收提醒"];
const 类顺序: 今天提醒["事由"][] = ["进入沉睡", "沉睡周提醒", "待回收提醒", "暂缓解除", "被挡请裁决"];

type 条 = { 客户: string; 名: string; 负责人: string; 事由: 今天提醒["事由"]; 第几次?: number; 历史不算?: 历史不算; /** 今天能代选「我还在跟」的收件人（直属上级、在代选窗口内，同 能代选了 + 能代选三态；总管理、系统管理员、兜底收到的不在内） */ 可代选人?: ReadonlySet<string>; /** 负责人已停用才有：收件人里能办他离职交接的（T-0898） */ 可交接人?: ReadonlySet<string> };

/** 一个人这一天那条汇总：标题按类数家数，正文逐家列（最多列 30 家；超 2000 字整行收掉，digest-fit.ts） */
export function 汇总文字(条们: readonly 条[], org名: (id: string) => string, 收件人?: string, 冷?: { 收: 冷项目收件; 天数: { 标冷: number; 抄上级: number; 推总管理: number }; 新口径?: boolean }): { title: string; body: string } {
  const 数 = new Map<今天提醒["事由"], number>();
  for (const x of 条们) 数.set(x.事由, (数.get(x.事由) ?? 0) + 1);
  const 冷数 = (行们: readonly 冷项目行[]) => 行们.reduce((a, x) => a + x.数, 0);
  const 冷负 = 冷?.收.负责 ?? [], 冷代 = 冷?.收.代收 ?? [], 冷上 = 冷?.收.上级 ?? [], 冷总 = 冷?.收.总管 ?? [];
  // 冷项目三选一（1213A-cold180，开关开着才有）：待选给负责人、用满抄条线总管理、选择结果给直属上级
  const 待选 = 冷?.收.待选 ?? [], 用满 = 冷?.收.用满 ?? [], 结果 = 冷?.收.结果 ?? [];
  // 新口径（E-989）：标题分「项目即将停滞」「项目停滞」，总管理那行写抄送你（总管理裁决已取消），手机上只看标题也分得清第 21 天和第 42 天
  const 停起 = 冷?.天数.推总管理 ?? 0;
  const 新冷标题 = (行们: readonly 冷项目行[], 后缀: string): string[] => {
    const 停 = 冷数(行们.filter((x) => x.天 >= 停起)), 将 = 冷数(行们.filter((x) => x.天 < 停起));
    return [...(将 ? [`${将} 个项目即将停滞${后缀}`] : []), ...(停 ? [`${停} 个项目停滞${后缀}`] : [])];
  };
  const 冷标题 = 冷?.新口径
    ? [...新冷标题(冷负, ""), ...新冷标题(冷代, "（负责人已停用）"), ...新冷标题(冷上, "（抄送你）"), ...新冷标题(冷总, "（抄送你）")]
    : [...(冷负.length ? [`${冷数(冷负)} 个冷项目没动静`] : []), ...(冷代.length ? [`${冷数(冷代)} 个冷项目没动静（负责人已停用）`] : []), ...(冷上.length ? [`${冷数(冷上)} 个冷项目久没动静（抄送你）`] : []), ...(冷总.length ? [`${冷数(冷总)} 个冷项目需裁决`] : [])];
  const title = `客户三态提醒：${[...类顺序.filter((k) => 数.get(k)).map((k) => `${数.get(k)} 家${类叫法[k]}`), ...冷标题, ...(待选.length ? [`${冷数(待选)} 个冷项目等你选`] : []), ...(用满.length ? [`${冷数(用满)} 个冷项目继续跟已用完（抄送你）`] : []), ...(结果.length ? [`${结果.reduce((a, x) => a + x.数, 0)} 条冷项目选择结果`] : [])].join("、")}`;
  const 排 = [...条们].sort((a, b) => 类顺序.indexOf(a.事由) - 类顺序.indexOf(b.事由));
  const 行 = 排.slice(0, 30).map((x) => `「${x.名}」${类叫法[x.事由]}${x.第几次 ? `（第 ${x.第几次} 次提醒）` : ""}，负责人 ${org名(x.负责人)}${x.历史不算 ? `。${历史不算话(x.历史不算, 收件人 === undefined || x.负责人 === 收件人)}` : ""}`);
  const 客户行 = new Set(行);
  const 冷列 = new Set<string>();
  if (排.length > 30) 行.push(`……另有 ${排.length - 30} 家，到客户列表按状态筛`);
  // 直属上级真能代选的那几家（E-726）：今天是代选窗口，写明要填一条有效沟通
  const 可代选 = 收件人 === undefined ? [] : 条们.filter((x) => x.可代选人?.has(收件人));
  if (可代选.length) 行.push(`今天可以代选「我还在跟」（${可代选.slice(0, 5).map((x) => `「${x.名}」`).join("")}${可代选.length > 5 ? `等 ${可代选.length} 家` : ""}），要填一条有效沟通`);
  // 负责人已停用的（T-0898）：收件人记不了沟通，写他真能办的；放最前，正文截断时不丢
  const 停用的 = 条们.filter((x) => x.可交接人);
  if (停用的.length) {
    const 能办 = 收件人 !== undefined && 停用的.every((x) => x.可交接人?.has(收件人));
    行.unshift(`其中 ${停用的.length} 家的负责人已停用，${能办 ? "请尽快到离职交接处理，交给接手人" : "要由他停用前的直属上级或系统管理员办离职交接"}`);
  }
  if (冷) {
    // 「到冷项目页看」只数列表里有的行（待选 / 用满），选择结果行（结束 / 放回的项目列表里已经没有）不算进去，另写一句（总控 12-13 十）
    const 单选 = [...用满.map((x) => 三选一行文字(x, "用满", org名)), ...待选.map((x) => 三选一行文字(x, "待选", org名))];
    const 果 = 结果.map((x) => 选择结果文字(x, org名));
    for (const l of [...单选, ...果].slice(0, 30)) 行.push(l), 冷列.add(l);
    if (单选.length > 30) 行.push(`……另有 ${单选.length - 30} 行冷项目三选一，到「冷项目」页看`);
    const 果漏 = 单选.length >= 30 ? 果.length : Math.max(0, 果.length - (30 - 单选.length));
    if (果漏 > 0) 行.push(`……另有 ${果漏} 条选择结果没列出`);
    const 冷行 = 冷.新口径
      ? 新口径冷行们({ 负责: 冷负, 代收: 冷代, 上级: 冷上, 总管: 冷总 }, org名, 冷.天数.推总管理, (行, 档) => 冷项目行文字(行, 档, org名, { 停滞起: 冷.天数.推总管理 }))
      : 冷项目行排序([...冷总.map((x) => ({ 行: x, 档: "总管" as const })), ...冷上.map((x) => ({ 行: x, 档: "上级" as const })), ...冷代.map((x) => ({ 行: x, 档: "代收" as const })), ...冷负.map((x) => ({ 行: x, 档: "负责" as const }))]).map((x) => 冷项目行文字(x.行, x.档, org名, undefined));
    for (const l of 冷行.slice(0, 30)) 行.push(l), 冷列.add(l);
    if (冷行.length > 30) 行.push(冷.新口径 ? `……另有 ${冷行.length - 30} 行冷项目，到「冷项目」页看` : `……另有 ${冷行.length - 30} 行冷项目，到客户详情的项目页签看`);
  }
  return { title, body: 收进上限(行, 客户行, 冷列, Math.max(0, 排.length - 30)) };
}

export type 三态提醒明细 = { 客户: number; 人: number };

/**
 * 钟上那一遍（nightly.ts 调）：北京 08:30 起、今天还没发过才发。三态没开 / 不是企业版 = null。
 * 先按最新事实把钟对一遍（00:05 以后有人记了沟通的，不再提醒），再按 算三态() 的提醒发
 */
export async function 钟上三态提醒(现在: Date = new Date()): Promise<三态提醒明细 | null> {
  await 刷新公司自定日(); // 早间提醒时刻 = 免打扰结束，先读到位
  if (!过了三态提醒时刻(现在)) { 记夜扫没跑("三态提醒"); return null; }
  const 规则 = await 生效组织规则();
  if (!(await 三态开着(规则))) { 记夜扫没跑("三态提醒"); return null; }
  const 今天 = beijingDay(现在);
  if ((await getSetting<string>(三态提醒水位键)) === 今天) return null;
  // 今天 00:05 那遍没跑过（停机补跑）：先补跑一遍状态。补跑用现在的规则——停机期间没有更早的、当晚生效的规则可用
  // 同一轮：补跑夜扫里的「已回公海」、每日汇总都攒进这一轮，最后同一人发 1 条飞书；中途出错已记的照发。
  // 钟上整个 tick 已开一轮（nightly.ts）时并进它，同一分钟别的钟任务的通知也合进同一条
  const 明细 = await 在一轮里(async () => {
    await 三态夜扫(现在);
    return 看全部(async () => {
      const 发了 = await 发三态提醒(await 夜扫时的规则(规则), 现在, 今天);
      return 发了;
    });
  });
  await setSetting(三态提醒水位键, 今天);
  return 明细;
}

/** Setting 里的水位：交接挂起兜底上一次跑完的那天（上海日）；和三态提醒水位各记各的 */
export const 交接兜底水位键 = "entHandoverStuckDay";

/**
 * 交接挂起兜底的每日一遍（nightly.ts 调，和 钟上三态提醒 并列；P-转-25 ①：超 15 个工作日或 30 天推系统管理员裁决，不依赖三态开关）：
 * 北京 08:30 起、今天还没跑过才跑；企业版、项目模式开着就跑（三态关着也跑）。每笔只推一次靠 notify 的 key 和 交接挂起兜底 里的「推过」去重，
 * 三态开着时三态那一遍不再调它，所以不会发两遍。返回推了几条，没到点 / 跑过了 / 没开 = null
 */
export async function 钟上交接挂起兜底(现在: Date = new Date()): Promise<number | null> {
  await 刷新公司自定日(); // 早间提醒时刻 = 免打扰结束，先读到位
  if (!过了三态提醒时刻(现在)) { 记夜扫没跑("交接兜底"); return null; }
  if (!有规矩("权限") || (await getBusiness()).projectMode !== true) { 记夜扫没跑("交接兜底"); return null; }
  const 今天 = beijingDay(现在);
  if ((await getSetting<string>(交接兜底水位键)) === 今天) return null;
  const n = await 看全部(async () => 交接挂起兜底(await 读组织(), 今天));
  await setSetting(交接兜底水位键, 今天);
  return n;
}

/**
 * 今天那遍夜扫用的三态规则（夜扫记号 = 上海日 + 那时的三态规则 JSON）：白天改了规则，提醒照夜扫那份算，
 * 状态等次日 00:05 才按新规则变（M-公海-37「当晚重算」）。读不出来退回现在的规则
 */
async function 夜扫时的规则(现在的: 组织规则): Promise<组织规则> {
  const 记号 = await getSetting<string>(三态扫过键);
  if (typeof 记号 !== "string" || 记号.length <= 11) return 现在的;
  try {
    const 三态 = JSON.parse(记号.slice(11)) as 组织规则["三态"];
    return 三态 && typeof 三态 === "object" && "内贸" in 三态 ? { ...现在的, 三态 } : 现在的;
  } catch {
    return 现在的;
  }
}

/**
 * 只读 00:05 算好的钟来发：按最新事实、夜扫那份规则算今天的提醒，不改钟的状态（只记提醒发过）。
 * 算出来的状态和钟上的不一样（00:05 以后有人记了沟通、点了继续持有）的不发，等下一遍夜扫对齐。
 * 先算、再按人发、发成了再记（中断重跑不把没送到的算进 3 次提醒）：每发完一个人，查他那条确实记上了（EntNotice 同 key 有了），
 * 一位客户的收件人都记上了才在钟上记 lastNoticeDay / noticeCount。重跑同一天：已经记上的人 notify 按 key 去重不重发，照样认成发过
 */
async function 发三态提醒(规则: Awaited<ReturnType<typeof 生效组织规则>>, 现在: Date, 今天: string): Promise<三态提醒明细> {
  const org = await 读组织();
  const 给 = new Map<string, 条[]>();
  const 要记 = new Map<string, { 收件人: Set<string>; data: { noticeCount?: number; lastNoticeDay: string } | null }>();
  /** 「停用的人:收件人」→ 能不能办他的离职交接，一轮只查一次 */
  const 办过 = new Map<string, boolean>();
  for (const 批 of 分批(await 候选客户(prisma))) {
    // T6：离职交接等接手人确认的，挂起期间不推提醒（也不收，见 tri-state-db.ts 交接挡住的）
    const 挂起 = await 离职交接中的(prisma, 批);
    const 要发 = [...(await 收三态客户(prisma, 批, 规则, org, 现在)).values()].flatMap((c) => {
      if (挂起.has(c.id)) return [];
      const r = 算三态(c.事实, 规则.三态, 今天);
      return !r.计时 || !r.提醒 || !c.钟 || c.钟.state !== 钟状态of(r) ? [] : [{ c, r: { ...r, 提醒: r.提醒 }, 原定: 提醒发给(org, r.提醒, c) }];
    });
    // 负责人停用的：打不开客户的不发（T-0898），一批查一次
    const 改发 = await 停用收件人(org, 要发.filter((x) => !本人在职(org, x.c.salesOwnerId)).map((x) => ({ id: x.c.id, 人们: x.原定 })));
    for (const { c, r, 原定 } of 要发) {
      const 人们 = 改发.get(c.id) ?? 原定;
      const 停用 = 改发.has(c.id);
      if (停用) for (const u of 人们) if (!办过.has(`${c.salesOwnerId}:${u}`)) 办过.set(`${c.salesOwnerId}:${u}`, (await 能办交接的(c.salesOwnerId, [u])).has(u));
      const 可代选人 = r.提醒.事由 === "待回收提醒" && (r.提醒.第几次 === 1 || 能代选了(r, c, 今天)) ? new Set(人们.filter((u) => 能代选三态({ id: u }, c, org))) : new Set<string>();
      // 被挡请裁决不记：它按日子每 30 天推一次（算三态() 自己排），记了 lastNoticeDay 会被当成待回收提醒、把最早进公海日往后推
      const data = r.提醒.事由 === "待回收提醒" ? { noticeCount: r.提醒.第几次 ?? 1, lastNoticeDay: 今天 } : r.提醒.事由 === "被挡请裁决" ? null : { lastNoticeDay: 今天 };
      // 没人可发（只发本人、本人停用了）：照样算这一级发过，不然第二天又当没发补一遍
      if (!人们.length) {
        if (data) await prisma.entCustomerClock.update({ where: { customerId: c.id }, data });
        continue;
      }
      // 客户名称选填（11-19）：通知里叫客户同其他通知（通知里的客户名：全称空着兜简称 → 客户编号，号码打码）
      const 条: 条 = { 客户: c.id, 名: 通知里的客户名(c), 负责人: c.salesOwnerId, 事由: r.提醒.事由, ...(r.提醒.第几次 ? { 第几次: r.提醒.第几次 } : {}), ...(历史提醒事由.includes(r.提醒.事由) && 有效历史标记(c, r) ? { 历史不算: 有效历史标记(c, r) } : {}), ...(可代选人.size ? { 可代选人 } : {}), ...(停用 ? { 可交接人: new Set(人们.filter((u) => 办过.get(`${c.salesOwnerId}:${u}`))) } : {}) };
      for (const u of 人们) 给.set(u, [...(给.get(u) ?? []), 条]);
      要记.set(c.id, { 收件人: new Set(人们), data });
    }
  }
  // 冷项目分档（M-公海-22 第 120 / 210 天）：并进同一人这一条汇总，不单发（M-公海-26）
  // 提醒节奏（E-907 三）：距上次扫成那天隔了几天（漏跑补扫）；同一天重跑在上面水位判断处已提前返回；水位被清时间隔从 2 变 1，靠 dedupeKey 去重
  const 冷 = await 冷项目分档(org, 规则, 现在, 隔几天((await getSetting<string>(三态提醒水位键)) ?? null, 今天));
  const 冷天数 = 冷档of(规则);
  for (const u of 冷.keys()) if (!给.has(u)) 给.set(u, []);
  const key = `tri-daily:${今天}`;
  const 名 = 给.size ? await 人名([...new Set([...给.values()].flat().map((x) => x.负责人)), ...[...冷.values()].flatMap((c) => [...c.代收, ...c.上级, ...c.总管, ...(c.用满 ?? []), ...(c.结果 ?? [])].map((x) => x.负责人))]) : new Map<string, string>();
  let 记了 = 0;
  for (const [u, 条们] of 给) {
    // 冷项目那几行单给链接直达冷项目列表（E-990 三）：通知正文不支持行内链接，所以同一条汇总里既有客户提醒又有冷项目行时，
    // 把冷项目行单独成第二条通知（链接 = 冷项目页、仍是每天一条，不按项目发）；只有冷项目行就一条、链接直接指列表。
    // 只有「选择结果」或「负责人已停用代收」的行不指列表（结束 / 放回的项目、停用负责人的项目列表里看不到）
    let 冷收 = 冷.get(u);
    if (冷收 && 新功能开着(冷项目三选一开关)) 冷收 = await 按人写客户名(冷收, u);
    const 有冷行 = !!冷收 && Object.values(冷收).some((x) => (x as unknown[] | undefined)?.length);
    const 列表看得到 = !!冷收 && 新功能开着(冷项目三选一开关) && !!(冷收.负责.length || 冷收.代收.length || 冷收.上级.length || 冷收.总管.length || 冷收.待选?.length || 冷收.用满?.length);
    const 冷链接 = 列表看得到 ? 冷项目页 : "/customers";
    const 分开发 = 条们.length > 0 && 有冷行 && 列表看得到;
    const 冷参 = 冷收 ? { 收: 冷收, 天数: 冷天数, 新口径: 新功能开着(冷项目三选一开关) } : undefined;
    const { title, body } = 汇总文字(条们, (id) => 名.get(id) ?? "（已停用）", u, 分开发 ? undefined : 冷参);
    await 记或发([u], 每日种(title, body, 条们.length ? "/customers" : 冷链接), "", { kind: "三态", title, body, link: 条们.length ? "/customers" : 冷链接, key });
    if (分开发) {
      const 冷文 = 汇总文字([], (id) => 名.get(id) ?? "（已停用）", u, 冷参);
      await 记或发([u], 冷项目种(冷文.title, 冷文.body, 冷项目页), "", { kind: "三态", title: 冷文.title, body: 冷文.body, link: 冷项目页, key: `${key}:cold` });
    }
    if (!(await prisma.entNotice.findFirst({ where: { userId: u, dedupeKey: key }, select: { id: true } }))) continue; // 没记上：这些客户今天不算提醒过
    for (const x of 条们) {
      const 记 = 要记.get(x.客户);
      if (!记) continue;
      记.收件人.delete(u);
      if (!记.收件人.size) {
        if (记.data) await prisma.entCustomerClock.update({ where: { customerId: x.客户 }, data: 记.data });
        要记.delete(x.客户);
        记了++;
      }
    }
  }
  return { 客户: 记了, 人: 给.size };
}

async function 人名(ids: string[]): Promise<Map<string, string>> {
  return new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
}

/* ───────────── 飞书合成（E-496，客户 P-全局-14）：同一人同一轮一条汇总，站内照旧逐条，只 1 条的照旧发原文；一轮 = digest-round.ts（钟上同一 tick 并进外层） ───────────── */
const 三态称 = "三态通知";
const 三态类名: Record<string, string> = { 每日: "三态每日汇总", 冷项目: "冷项目提醒", 本人: "客户已回公海", 代收: "停用账号客户已回公海", 上级: "下属客户已回公海", 挂起: "交接挂起超期" };
const 三态种 = (种: string, 文: 汇总种["文"]): 汇总种 => ({ 种, 类名: 三态类名[种] ?? 种, kind: "三态", 称: 三态称, 文 });
/** 每日汇总：正文按人逐家列，已经成文，不按条数再合成 */
const 每日种 = (标题: string, 正文: string, 链接 = "/customers"): 汇总种 => 三态种("每日", () => ({ 标题, 正文, 链接 }));
/** 冷项目三选一列表页（1213A-cold180） */
const 冷项目页 = "/projects/cold";
const 冷项目种 = (标题: string, 正文: string, 链接: string): 汇总种 => 三态种("冷项目", () => ({ 标题, 正文, 链接 }));

const 回公海文: Record<string, 汇总种["文"]> = {
  本人: (条们, 数) => ({ 标题: `${数} 位客户阶段期满没人处理，已回客户公海`, 正文: ["你名下这几位客户即将回收阶段期满没人处理，已回客户公海：", ...列项(条们)].join("\n"), 链接: "/pool" }),
  代收: (条们, 数) => ({ 标题: `停用账号名下 ${数} 位客户阶段期满没人处理，已回客户公海`, 正文: ["停用账号名下这几位客户即将回收阶段期满没人处理，已回客户公海：", ...列项(条们)].join("\n"), 链接: "/pool" }),
  上级: (条们, 数) => ({ 标题: `下属 ${数} 位客户被自动收回，已回客户公海`, 正文: ["下属这几位客户被自动收回（第 2 次起抄送你），已回客户公海：", ...列项(条们), "要不要标无效由条线总管理在公海回收站里定"].join("\n"), 链接: "/pool" }),
};
const 挂起文: Record<string, 汇总种["文"]> = {
  挂起: (条们) => ({ 标题: `${条们.length} 项交接挂起超期没人处理`, 正文: ["这几项交接挂起超期，请裁决：", ...列项(条们)].join("\n"), 链接: "/projects/handover" }),
};

const 回公海种 = Object.fromEntries(Object.entries(回公海文).map(([k, 文]) => [k, 三态种(k, 文)]));
const 挂起种 = 三态种("挂起", 挂起文.挂起);
/** 「已回公海」合成通知里最多列几家，其余写「另有 N 家」（同 汇总文字 的 30） */
const 回海列几家 = 30;
/** 列出的家数行合起来最多多少字：notify.ts 正文 2000 字截断，要给「另有 N 家」行和抄送句留 200 字，放不下的并进「另有 N 家」 */
const 回海正文字数 = 1800;

type 回海条 = { x: 自动收了; 负责人: string };

/**
 * 原负责人点进「已回客户公海」的提醒到公海页，自己刚被收回的客户本人暂时看不到（原负责人回避，规则不动）：补一句说明。
 * 天数跟「冷却天数」设置（永久 = null 不写天数），规则关了（原负责人能领回）就不写；只给「本人」那份，代收 / 抄送上级的不加
 */
export function 回避说明(数: number, 天: number | null = 原负责人冷却天数): string {
  if (公海规则.原负责人能领回) return "";
  return `${数 > 1 ? "这几位" : "这位"}你暂时看不到也领不回${天 === null ? "" : `（进公海起 ${天} 天内）`}`;
}

/** 一位收件人这一轮的「已回公海」：只 1 家保持原来那句（带客户名）；2 家起合成一条「今天 N 位客户已回客户公海」，正文逐家列、点进去到公海页 */
export function 回海文字(种类: "本人" | "代收" | "抄送", 条们: readonly 回海条[], 名: (id: string) => string, 日标?: string, 天?: number | null): { title: string; body: string } {
  const 数 = 条们.length;
  if (数 === 1) {
    const { x } = 条们[0];
    const 次 = x.第几次 >= 2 ? `这位客户第 ${x.第几次} 次被自动收回` : "";
    if (种类 === "本人") return { title: `「${通知里的客户名(x)}」即将回收阶段期满没人处理，已回客户公海`, body: [次, 回避说明(1, 天)].filter(Boolean).join("\n") };
    if (种类 === "代收") return { title: `停用账号名下的客户「${通知里的客户名(x)}」即将回收阶段期满没人处理，已回客户公海`, body: 次 };
    return { title: `下属的客户「${通知里的客户名(x)}」${x.第几次 >= 2 ? `第 ${x.第几次} 次被自动收回，` : "被自动收回，"}已回客户公海`, body: "要不要标无效由条线总管理在公海回收站里定" };
  }
  // 日标 = 补发那条（隔天才发）：不写「今天」，带客户进公海那天的日期
  const 量 = 日标 ? `${数} 位客户（${日标} 自动）` : `今天 ${数} 位客户`;
  const title =
    种类 === "本人" ? `${量}即将回收阶段期满没人处理，已回客户公海`
    : 种类 === "代收" ? `停用账号名下${量}即将回收阶段期满没人处理，已回客户公海`
    : `下属${量}被自动收回，已回客户公海`;
  const 全行 = 条们.map(({ x, 负责人 }) => `「${通知里的客户名(x)}」${x.第几次 >= 2 ? `（第 ${x.第几次} 次被自动收回）` : ""}${种类 === "本人" ? "" : `，原负责人 ${名(负责人)}`}`);
  const 行: string[] = [];
  let 字 = 0;
  for (const l of 全行.slice(0, 回海列几家)) {
    if (字 + l.length + 1 > 回海正文字数) break;
    行.push(l);
    字 += l.length + 1;
  }
  if (行.length < 数) 行.push(`……另有 ${数 - 行.length} 家，到客户公海里看`);
  if (种类 === "本人" && 回避说明(数, 天)) 行.push(回避说明(数, 天));
  return { title, body: 行.join("\n") + (种类 === "抄送" ? "\n要不要标无效由条线总管理在公海回收站里定" : "") };
}



/** 按收件人分组：本人 / 代收（原负责人停用，发他停用前的直属上级）/ 抄送（第 2 次起抄原负责人的直属上级） */
function 分组(们: readonly 自动收了[], org: 组织) {
  const 本 = new Map<string, 回海条[]>();
  const 代 = new Map<string, 回海条[]>();
  const 抄 = new Map<string, 回海条[]>();
  const 加 = (m: Map<string, 回海条[]>, u: string, 条: 回海条) => m.set(u, [...(m.get(u) ?? []), 条]);
  for (const x of 们) {
    // E-1238 定 A（12-12）：每次自动收回都抄原负责人的直属上级（不再只第 2 次起）；没有上级 / 上级已停用往上一级（条线总管理，再没有系统管理员），
    // 同「沉睡待定」「即将回收」同一套找人（找直属上级）。上级就是原负责人自己的不抄；同一位上级多位客户在 抄 里按收件人合成一条
    const 上们 = 找直属上级(org, x.bizLine ?? null, x.原负责人).filter((u) => u !== x.原负责人);
    const 条 = { x, 负责人: x.原负责人 };
    if (本人在职(org, x.原负责人)) {
      加(本, x.原负责人, 条);
    } else {
      // 原负责人停用了：改发他停用前的直属上级（同 T12 提醒，找直属上级：找不到往条线总管理、系统管理员兜）；抄送那条不再重复发
      const 代收 = 找直属上级(org, x.bizLine ?? null, x.原负责人);
      for (const u of 代收) 加(代, u, 条);
      for (const u of 上们) if (!代收.includes(u)) 加(抄, u, 条);
      continue;
    }
    for (const u of 上们) 加(抄, u, 条);
  }
  return { 本, 代, 抄 };
}

/**
 * 「已回公海」按人合成（M-公海-26，E-672）：同一位收件人、同一批里收到的客户合成一条站内（飞书照旧按人合成一条），不再每位客户一条；
 * 给原负责人（停用了改发他停用前的直属上级，T12 同一套找人）；第 2 次被三态自动收回起另抄原负责人的直属上级（停用了按他停用前填的上级，再没有不抄，M-公海-28）
 * 夜扫一批里同一位负责人的客户不拆（tri-state-db.ts 按负责人分批），所以一位负责人当晚一条。
 * key = tri-pooled:<夜扫那一晚>:<本人|代收|抄送>:<收件人>（E-838）：同一晚同一人同一种只一条；重跑 / 断了重跑时从当晚留痕重建这一晚全部客户、重新分组，把这位那一组写回已有那条（不留底，E-838）
 */
export async function 已回公海通知(们: readonly 自动收了[], org: 组织, 今天: string, 日标?: string, 夜里 = false): Promise<void> {
  await 在一轮里((轮) => 攒已回公海(轮, 们, org, 今天, 日标, 夜里));
}
async function 攒已回公海(轮: 一轮, 们: readonly 自动收了[], org: 组织, 今天: string, 日标: string | undefined, 夜里: boolean): Promise<void> {
  const { 本, 代, 抄 } = 分组(们, org);
  // 同晚重跑才会用到：这一晚全部客户（从留痕重建）按同一套规则分好组，第一次遇到已有那条时才取一次
  let 当晚: ReturnType<typeof 分组> | null = null;
  const 名 = await 人名([...new Set(们.map((x) => x.原负责人))]);
  const 天 = await 读冷却天数();
  // 站内按人合成一条（E-672），飞书那一轮里同一人再合成（E-496）：每组一条进这一轮，涉及家数 = 组里客户数
  const 发 = async (种类: "本人" | "代收" | "抄送", m: Map<string, 回海条[]>) => {
    for (const [u, 新条们] of m) {
      // E-838：key = 种类 + 收件人 + 夜扫那一晚，和这一遍收到哪几位无关；同一晚重跑 / 断了重跑，已有的那条就地并进新收的，不再新发一条
      const key = `tri-pooled:${今天}:${种类}:${u}`;
      // 这一晚这位已经有那条站内（只有重跑才走到）：从当晚留痕重建这一晚全部客户，重新分组取这位这一组；没有就只用这一遍收到的
      const 有 = await prisma.entNotice.findUnique({ where: { userId_dedupeKey: { userId: u, dedupeKey: key } }, select: { id: true, title: true, body: true } });
      let 条们: 回海条[] = 新条们;
      if (有) {
        当晚 ??= 分组(await 重建当晚自动收了(今天), org);
        const 合 = new Map<string, 回海条>();
        for (const c of [...(当晚[种类 === "本人" ? "本" : 种类 === "代收" ? "代" : "抄"].get(u) ?? []), ...新条们]) 合.set(c.x.id, c);
        条们 = [...合.values()];
      }
      // 重建出来的那几位，原负责人名字这一遍的 名 里可能没有，补查
      const 缺 = [...new Set(条们.map((c) => c.负责人))].filter((id) => !名.has(id));
      if (缺.length) for (const [id, n] of await 人名(缺)) 名.set(id, n);
      const { title, body } = 回海文字(种类, 条们, (id) => 名.get(id) ?? "（已停用）", 日标, 天);
      const 种 = 回公海种[种类 === "抄送" ? "上级" : 种类];
      const 条名 = 条们.length === 1 ? 通知里的客户名(条们[0].x) : `${通知里的客户名(条们[0].x)} 等 ${条们.length} 位客户`;
      // 就地改标题 / 正文（飞书不再推、不再合成），回未读让他看到变了；重建后标题正文都没变就不动（已读保持已读）；没有就新记（飞书照旧按轮合成）
      if (有) {
        const 新题 = 通知文字打码(title).slice(0, 200);
        const 新文 = 通知文字打码(body).slice(0, 2000);
        if (新题 !== 有.title || 新文 !== 有.body) await prisma.entNotice.update({ where: { id: 有.id }, data: { title: 新题, body: 新文, readAt: null } });
        // 同一轮里前一批已把这一行攒进飞书汇总：家数和名跟着改成这一晚合起来的（否则汇总里还是前一批的家数）
        按rowId改家数和名(有.id, 条们.length, 条名);
        continue;
      }
      await 轮.记([u], 种, 条名, { kind: "回收", title, body, link: "/pool", key, 早上再推: 夜里 }, 条们.length);
    }
  };
  await 发("本人", 本);
  await 发("代收", 代);
  await 发("抄送", 抄);
}

/**
 * 交接挂起兜底（T6 / T12）：超过 15 个工作日（12-02 起新挂起的扣法定节假日、认调休，更早的老交接只数周一到周五）或超过 30 个自然日（S1，先到者）没人接手的，推系统管理员裁决，每笔只推一次。
 *   - T6：离职交接待接手人确认，从发起那天数；11-13 起一位离职成员可能有好几笔单条的：按离职成员合成一条，只带这次新超期、还没推过的那几笔
 *     （key = tri-handover-stuck:<离职成员>:<这几笔 id>，同一天重跑 key 一样不重复发；老 key tri-handover-stuck:<交接 id> 也认成推过）；
 *   - T12：负责人停用、客户标了「待交接」（tri-state-db.ts 待交接理由）还挂在他名下，按人合成一条，从他名下最早那位标的那天数；
 *     已经在离职交接里等确认的客户不算（T6 那条管，同一位客户不重复催）。
 *     没到期的另催停用前的直属上级（handover-superior-nudge.ts）。
 * 返回推了几条
 */
export async function 交接挂起兜底(org: 组织, 今天: string): Promise<number> {
  return 在一轮里((轮) => 攒交接挂起(轮, org, 今天));
}
async function 攒交接挂起(轮: 一轮, org: 组织, 今天: string): Promise<number> {
  const 管 = 系统管理员们(org);
  if (!管.length) return 0;
  await 刷新公司自定日();
  const 超了 = (起: Date) => 交接挂起超了(beijingDay(起), 今天);
  let n = 0;
  const 挂 = (await prisma.entHandover.findMany({ where: { kind: "离职", status: 待确认 }, select: { id: true, fromUserId: true, toUserId: true, createdAt: true, way: true, customerIds: true, projectIds: true }, orderBy: { createdAt: "asc" } })).filter((h) => 超了(h.createdAt));
  // 推过的笔：key 最后一段是逗号连起来的交接 id（老 key 只有一个 id）
  const 推过 = new Set((await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-handover-stuck:" } }, select: { dedupeKey: true } }))
    .flatMap((n) => (n.dedupeKey ?? "").slice("tri-handover-stuck:".length).split(":").pop()!.split(",")));
  const 新挂of = new Map<string, typeof 挂>();
  for (const h of 挂) if (!推过.has(h.id)) 新挂of.set(h.fromUserId, [...(新挂of.get(h.fromUserId) ?? []), h]);
  const 标们 = await prisma.entCustomerStateLog.findMany({ where: { reason: 待交接理由 }, select: { customerId: true, fromOwnerId: true, at: true }, orderBy: { at: "asc" } });
  // 还挂在那位停用的人名下、不在公海里的才算（交出去了、进了公海的不再催）
  const 还在 = new Set((await 分段查([...new Set(标们.map((x) => x.customerId))], (段) => prisma.customer.findMany({
    where: { id: { in: 段 }, pool: { is: null }, salesOwner: { active: false } },
    select: { id: true, salesOwnerId: true },
  }))).filter((c) => 标们.some((x) => x.customerId === c.id && x.fromOwnerId === c.salesOwnerId)).map((c) => c.id));
  // 已经在离职交接里等确认的不在这里催（T6 那条管）
  for (const id of await 离职交接中的(prisma, [...还在])) 还在.delete(id);
  const 按人 = new Map<string, { 起: Date; 数: Set<string> }>();
  for (const x of 标们) {
    if (!x.fromOwnerId || !还在.has(x.customerId)) continue;
    const 有 = 按人.get(x.fromOwnerId) ?? { 起: x.at, 数: new Set<string>() };
    有.数.add(x.customerId);
    按人.set(x.fromOwnerId, 有);
  }
  const 超的人 = [...按人].filter(([, v]) => 超了(v.起));
  n += await 催停用前上级(轮, org, [...按人].filter(([, v]) => !超了(v.起)).map(([id, v]) => [id, { 起日: beijingDay(v.起), 数: v.数.size }] as const), 今天);
  const 名 = await 人名([...new Set([...挂.flatMap((h) => [h.fromUserId, h.toUserId]), ...超的人.map(([id]) => id)])]);
  for (const [from, 们] of 新挂of) {
    const 接手人们 = [...new Set(们.map((h) => 名.get(h.toUserId) ?? "（已停用）"))].join("、");
    const 全部 = 们.some((h) => 离职盖住的客户(h) === null);
    const 客户 = new Set(们.flatMap((h) => [...(离职盖住的客户(h) ?? [])]));
    const 项目 = new Set(们.flatMap((h) => [...(离职盖住的项目(h) ?? [])]));
    const 管的 = 全部 ? "名下全部" : [客户.size && `${客户.size} 位客户`, 项目.size && `${项目.size} 个项目`].filter(Boolean).join("、");
    await 轮.记(管, 挂起种, `${名.get(from) ?? "（已停用）"} 的离职交接（${管的 || "名下剩下的"}）`, {
      kind: "三态", title: `离职交接挂起超过 ${交接兜底工作日} 个工作日（或 ${交接兜底自然日} 天）没人确认`,
      body: `${名.get(from) ?? "（已停用）"} 的${们.length > 1 ? ` ${们.length} 笔` : ""}离职交接（${管的 || "名下剩下的"}）最早 ${beijingDay(们[0].createdAt)} 发起，接手人 ${接手人们} 还没确认，请裁决`,
      link: 离职交接链接(from), key: `tri-handover-stuck:${from}:${们.map((h) => h.id).sort().join(",")}`,
    });
    n++;
  }
  for (const [id, v] of 超的人) {
    await 轮.记(管, 挂起种, `${名.get(id) ?? "（已停用）"} 停用后名下 ${v.数.size} 位客户待交接`, {
      kind: "三态", title: `停用账号名下 ${v.数.size} 位客户待交接超过 ${交接兜底工作日} 个工作日（或 ${交接兜底自然日} 天）`,
      body: `${名.get(id) ?? "（已停用）"} 停用后名下客户 ${beijingDay(v.起)} 起标了待交接，还没交给接手人，请到离职交接处理`,
      link: 离职交接链接(id), key: `tri-offboard-stuck:${id}`,
    });
    n++;
  }
  return n;
}
