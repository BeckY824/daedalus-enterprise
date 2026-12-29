/**
 * 企业版超时回收 · 夜里定时扫（Q-13，2026-10-25）：每天 00:05 扫一次，夜里没人打开页面也照收。
 *
 * 收法和打开项目列表 / 首页时那次是同一个函数（db.ts 公海超时收回）：同一套规则、同一个「今天按这份规则扫过了」的记号，
 * 所以夜里扫过，白天打开页面不再收；同一天跑几遍也只收一次。
 *
 *   - 只在企业版起钟（instrumentation.ts）；项目模式关着不扫
 *   - 每分钟看一眼钟，过了今天 00:05 才扫（服务器停着错过了，开机就补）
 *   - 操作人一律是「系统」（timeout.ts 系统，QA #16）：夜扫不靠哪个账号，权限只认业务角色后找账号老板找不到人也照样扫（11-02）
 *   - 同一个钟顺带清回收站（P9）：删了满 30 天的真删掉，每天一遍，不看项目模式（lib/enterprise/soft-delete.ts 每天清一次）
 *   - 同一个钟顺带发到期提醒（lib/enterprise/due-notice.ts）：北京 09:00 起，跟进计划、项目下一步今天到期的和昨天逾期的
 *   - 同一个钟顺带发财务板块提醒（lib/project/finance-board/due-remind.ts，T-1056）：北京 09:00 起
 *   - 同一个钟顺带作废挂满 7 天没人处理的申请移交（lib/enterprise/handover-expire.ts，11-10 新口径）：作废、通知申请人一次，归属不变
 *   - 客户三态（M-公海-16 起，lib/enterprise/tri-state-db.ts）：00:05 那一遍按客户算状态、写钟和留痕，待回收期满的自动进客户公海；
 *     组织规则里三态关着这一段完全不跑。三态开着时项目超时回收不再跑（db.ts 按规则收回 直接返回）
 *   - 同一个钟顺带发三态提醒（lib/enterprise/tri-state-notice.ts）：北京 08:30 起一天一遍，一人一天一条汇总；停机只补当天这一条
 *   - 同一个钟顺带发「指定回复时间」提醒（lib/enterprise/reply-notice.ts，11-17）：每分钟一遍，客户要求的联系时间前 30 分钟提醒负责人；
 *     停机按状态补（截止没到的照常提醒、过了截止的不补），不用水位
 *   - 同一个钟顺带扫过期的合并申请（lib/enterprise/merge-request.ts，11-26）：每分钟一遍，待同意过了到期时刻的记「已失效」；停机按状态补
 *   - 同一个钟顺带执行定时分配（lib/enterprise/scheduled-assign.ts，11-17）：每分钟一遍，先作废状态不对的定时，再执行到点的；
 *     停机按状态补（开机那遍把过了点、还没执行的全部执行，通知写晚了多久），不用水位
 *   - 同一个钟顺带做超时未跟进自动转（lib/enterprise/reply-overdue.ts，11-17）：指定回复时间过 1 小时没记有效沟通提醒，再 30 分钟自动转下一位；
 *     北京 22:00–08:30、周末和法定节假日整天不执行（调休上班日照常，cn-workday.ts）；停机按状态补，一遍只走一步（补发超时提醒后再等 30 分钟才转），链走到哪记在 EntReplyOverdue
 *   - 同一个钟顺带查 AI 余额（lib/enterprise/ai-balance-low.ts，T-0925）：设了提醒线才查，满 30 分钟一次；放在这一遍之后、不等它
 *   - 同一个钟顺带补手填原因的 AI 归类（lib/enterprise/reason-class-run.ts，T-1041）：开关开着才跑，每次最多问 5 段；也放在这一遍之后、不等它
 *
 * 服务停过怎么补（10c，2026-11-10）：这些活都挂在本进程的钟上，服务停着就不跑。
 *   - 起钟时马上跑一遍（不等第一分钟），各自的时点照旧（00:05 / 09:00 没到的那几样等到点）
 *   - 超时回收、回收站清理本来就按「现在该处理谁」判，开机那遍自然补上；回收照现行规则判，豁免不绕
 *   - 到期 / 逾期提醒原来只看今天、昨天，停一整天就漏：现在按 Setting 里的水位从上次扫到的那天补到昨天，最多 7 天（due-notice.ts）
 *   - 停着的那天本该发的「回收前一天」提醒没发出去、回收日已到的（11-10 新口径）：这一遍不收，先补发那条提醒（说明服务停过、提醒晚了、明天收），
 *     宽限一天，次日那遍照常收；只宽限一次（db.ts 按规则收回）
 *   - 起钟那遍写一条日志（各类各几条；申请移交、挂靠审批那两段照原样跑，不进这条日志）；之后哪一遍又补到了停机漏的，再写一条
 */
import { 公海评级钟一遍 } from "@/lib/enterprise/pool-rating-db";
import { getBusiness } from "../business";
import { 企业版 } from "@/lib/enterprise/switch";
import { 公海超时收回明细, type 超时收回明细 } from "./db";
import { 系统 } from "./timeout";
import { 每天清一次 } from "@/lib/enterprise/soft-delete";
import { 每天清飞书暂存 } from "@/lib/enterprise/feishu-card-flow";
import { 钟上到期提醒明细, type 到期提醒明细 } from "@/lib/enterprise/due-notice";
import { 钟上财务提醒 } from "@/lib/project/finance-board/due-remind";
import { 作废失效分错线, 钟上分错线提醒 } from "@/lib/enterprise/line-fix";
import { 作废失效申请 } from "@/lib/enterprise/delete-request";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 关闭未审完挂靠 } from "@/lib/enterprise/attach-approval";
import { 扫重复咨询待办, 扫二次新建超时 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 三态夜扫, type 三态夜扫明细 } from "@/lib/enterprise/tri-state-db";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 钟上三态提醒, 钟上交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 钟上扫库检测, 钟上清扫库记录 } from "@/lib/enterprise/scan-notice";
import { 钟上清使用计数 } from "@/lib/enterprise/use-count";
import { 钟上待认领提醒 } from "@/lib/enterprise/pending-claim-remind";
import { 钟上指定回复提醒 } from "@/lib/enterprise/reply-notice";
import { 钟上见面提醒 } from "@/lib/enterprise/prebrief-push";
import { 钟上定时分配, type 定时分配明细 } from "@/lib/enterprise/scheduled-assign";
import { 钟上超时自动转, type 超时转明细 } from "@/lib/enterprise/reply-overdue";
import { 钟上未读抄送 } from "@/lib/enterprise/unread-cc";
import { 钟上共享确认 } from "@/lib/enterprise/share-confirm";
import { 钟上待补建提醒 } from "@/lib/enterprise/repeat-unbuilt-clock";
import { 夜里分析链表 } from "@/lib/enterprise/reply-overdue-stats";
import { 钟上验证时限 } from "./lead-verify-timeout";
import { 验证待办跟人 } from "@/lib/enterprise/notice-sources";
import { 钟上特殊裁定月通知 } from "@/lib/enterprise/objection-judge";
import { 钟上待裁提醒, 钟上手工退回提醒 } from "@/lib/enterprise/objection-remind";
import { 收拾卡住的推送 } from "@/lib/enterprise/feishu-push";
import { 处理重推请求 } from "@/lib/enterprise/feishu-repush";
import { 钟上扫过期合并申请 } from "@/lib/enterprise/merge-request";
import { 盯夜扫任务, 记夜扫没跑, 开夜扫一遍, 收夜扫一遍 } from "@/lib/telemetry/job-error";
import { 钟上扫过期跨并申请 } from "@/lib/enterprise/project-merge-request";
import { 钟上余额提醒 } from "@/lib/enterprise/ai-balance-low";
import { 钟上归原因 } from "@/lib/enterprise/reason-class-run";
import { dayjs } from "../utils";
import { 钟上重要日子提醒 } from "@/lib/enterprise/important-days";

export const 夜扫时刻 = { 时: 0, 分: 5 } as const;

/** 今天过了 00:05 没（服务器时间） */
export function 过了夜扫时刻(现在: Date): boolean {
  return !dayjs(现在).isBefore(dayjs(现在).startOf("day").hour(夜扫时刻.时).minute(夜扫时刻.分));
}

/** 扫一遍：到点了、企业版、项目模式开着才真收。返回收回了几个 */
export async function 夜里扫超时(现在: Date = new Date()): Promise<number> {
  return (await 夜里扫超时明细(现在))?.收回 ?? 0;
}

/** 同上，带明细；没到点 / 没开 = null */
async function 夜里扫超时明细(现在: Date): Promise<超时收回明细 | null> {
  if (!企业版() || !过了夜扫时刻(现在)) { 记夜扫没跑("超时回收"); return null; }
  if ((await getBusiness()).projectMode !== true) { 记夜扫没跑("超时回收"); return null; }
  return 公海超时收回明细(系统, 现在);
}

/** 钟上一遍各样活各做了多少（出错的那样是 null，下一遍再试）。申请移交、挂靠审批那两段不在这里记数 */
export type 一遍明细 = { 超时: 超时收回明细 | null; 回收站: number | null; 到期: 到期提醒明细 | null; 三态?: 三态夜扫明细 | null; 回复提醒?: number; 定时分配?: 定时分配明细; 超时转?: 超时转明细 };

/** 三态那一段：到了 00:05 才跑；三态没开 / 不是企业版 = null */
export async function 夜里扫三态(现在: Date): Promise<三态夜扫明细 | null> {
  if (!企业版() || !过了夜扫时刻(现在)) { 记夜扫没跑("客户三态"); return null; }
  return 三态夜扫(现在);
}

/** 这一遍补到了停机漏的没有：超时扫隔了整天、或逾期提醒从更早的日子补起 */
export function 补了停机的(r: 一遍明细): boolean {
  return (r.超时?.漏扫天数 ?? 0) > 0 || !!r.到期?.补自;
}

/** 补跑日志那一行：补了哪几类、各几条 */
export function 补跑日志行(r: 一遍明细, 启动: boolean): string {
  const 数 = (n: number | null | undefined, 单位: string) => (n == null ? "没跑成" : `${n} ${单位}`);
  const 超时 = r.超时;
  const 停了 = 超时?.漏扫天数 ? `上次扫超时 ${超时.上次扫}，中间 ${超时.漏扫天数} 天没扫；` : 超时?.上次扫 ? `上次扫超时 ${超时.上次扫}；` : "";
  const 到期 = r.到期;
  return (
    `[定时补跑] ${启动 ? "服务启动补跑一遍" : "补到了停机漏的"}：${停了}` +
    `超时回收 ${数(超时?.收回, "个")}${超时?.补提醒 ? `（另有 ${超时.补提醒} 个停机漏了前一天提醒，已补发、宽限一天）` : ""}、` +
    `将回收提醒 ${数(超时?.将回收提醒, "条")}、` +
    `到期提醒 ${数(到期?.到期, "条")}、逾期提醒 ${数(到期 ? 到期.逾期 + 到期.补逾期 : null, "条")}${到期?.补自 ? `（从 ${到期.补自} 补起，补了 ${到期.补逾期} 条）` : ""}、` +
    `回收站清理 ${数(r.回收站, "条")}` +
    (r.回复提醒 ? `、指定回复提醒 ${r.回复提醒} 条` : "") +
    (r.定时分配?.执行 || r.定时分配?.没分出去 ? `、定时分配执行 ${r.定时分配.执行} 条（没分出去 ${r.定时分配.没分出去}）` : "") +
    (r.超时转?.提醒 || r.超时转?.转出 ? `、超时未跟进提醒 ${r.超时转.提醒} 条、自动转 ${r.超时转.转出} 条` : "") +
    (r.三态 ? `、客户三态算了 ${r.三态.算了} 位（换状态 ${r.三态.换状态}、自动进公海 ${r.三态.进公海.length}）` : "")
  );
}

const g = globalThis as unknown as { __entNightlyTimer?: ReturnType<typeof setInterval>; __entNightlyRun?: Promise<void> };

/** 钟上正在跑的那一遍（测试等它跑完；上一遍没完不叠） */
export function 夜扫在跑(): Promise<void> | undefined {
  return g.__entNightlyRun;
}

/**
 * 起钟（instrumentation.ts 调；开发时热更新重复调只起一个）。起钟时马上跑一遍，把服务停着时漏的补上，之后每分钟一遍。
 * 先等 = 启动时那几件只做一次的老数据活：SQLite 只有一个写锁，起钟那遍等它们做完再跑，别抢锁；最多等一个间隔（原来第一遍也是这时候来）
 */
export function 启动夜扫(间隔毫秒 = 60_000, 先等?: Promise<unknown>): void {
  if (!企业版() || g.__entNightlyTimer) return;
  /** 一遍：几样活各管各的，一样出错不拦别的。启动 = 起钟那一遍（一定写日志） */
  const 跑一遍 = (启动: boolean) => {
    const 现在 = new Date();
    const r: 一遍明细 = { 超时: null, 回收站: null, 到期: null };
    开夜扫一遍();
    return 盯夜扫任务("超时回收", () => 夜里扫超时明细(现在))
      .then((x) => { r.超时 = x ?? { 收回: 0, 将回收提醒: 0, 上次扫: null, 漏扫天数: 0, 补提醒: 0 }; })
      .then(() => undefined, (e) => console.error("[超时回收] 夜里扫的时候出错，下一分钟再试", e))
      // 客户三态：和超时回收各管各的（三态开着时超时回收本身不跑）
      .then(() => 盯夜扫任务("客户三态", () => 夜里扫三态(现在)))
      .then((x) => { r.三态 = x; })
      .then(() => undefined, (e) => console.error("[客户三态] 夜里扫的时候出错，下一分钟再试", e))
      // 三态提醒：排在三态那一段后面（先改状态再发），自己按北京 08:30（三态提醒时刻）和当天水位判
      .then(() => 盯夜扫任务("三态提醒", () => 钟上三态提醒(现在)))
      .then(() => undefined, (e) => console.error("[三态提醒] 出错，下一遍再试", e))
      // 离职交接挂起超期推系统管理员裁决（P-转-25 ①）：不依赖三态开关，和三态提醒并列、各记各的水位；自己按北京 08:30（三态提醒时刻）和当天水位判
      .then(() => 盯夜扫任务("交接兜底", () => 钟上交接挂起兜底(现在)))
      .then(() => undefined, (e) => console.error("[交接兜底] 出错，下一遍再试", e))
      // ④ 扫库检测（E-383）：北京 00:05 后扫昨天、08:30 后发昨天的，各一天一次，开关关了不跑；扫和清理避开 00:15–00:50、03:15–03:50 备份窗口（E-387）
      .then(() => 盯夜扫任务("扫库检测", () => 钟上扫库检测(现在)))
      .then(() => undefined, (e) => console.error("[扫库检测] 出错，下一遍再试", e))
      // ④ 扫库记录 90 天清理：一天一次，开关关了照清；和扫各管各的
      .then(() => 盯夜扫任务("扫库记录清理", () => 钟上清扫库记录(现在)))
      .then(() => undefined, (e) => console.error("[扫库检测] 90 天清理出错，下一遍再试", e))
      // 功能使用计数 180 天清理（1215A-15）：一天一次，北京 00:05 后、避开备份窗口
      .then(() => 盯夜扫任务("使用计数清理", () => 钟上清使用计数(现在)))
      .then(() => undefined, (e) => console.error("[使用计数] 180 天清理出错，下一遍再试", e))
      // 飞书转来的微信附件暂存：满 7 天没挑 / 已处理的清掉，一天一遍（沿用这个钟，不新造定时）
      .then(() => 盯夜扫任务("飞书暂存清理", () => 每天清飞书暂存(现在)))
      .then(() => undefined, (e) => console.error("[飞书暂存] 清理出错，下一遍再试", e))
      // 回收站到期清理：和超时回收各管各的，一边出错不拦另一边
      .then(() => 盯夜扫任务("回收站清理", () => (过了夜扫时刻(现在) ? 每天清一次(现在) : (记夜扫没跑("回收站清理"), null))))
      .then((清) => { r.回收站 = 清 ? Object.values(清).reduce((a, b) => a + b, 0) : 0; })
      .then(() => undefined, (e) => console.error("[回收站] 到期清理出错，隔 30 分钟再试", e))
      // 到期提醒：同样各管各的（自己不抛，这里再兜一道）
      .then(() => 盯夜扫任务("到期提醒", () => 钟上到期提醒明细(现在)))
      .then((x) => { r.到期 = x; })
      .then(() => undefined, (e) => console.error("[到期提醒] 出错，下一遍再试", e))
      // 财务板块提醒（T-1056）：付款到期、催验收、没人处理；总开关关着什么都不查
      .then(() => 盯夜扫任务("财务提醒", () => 钟上财务提醒(现在)))
      .then(() => undefined, (e) => console.error("[财务提醒] 出错，下一遍再试", e))
      // 待认领提醒（E-885，开关默认关）：北京 08:30 起一天一遍，进这一轮的飞书汇总；自己按开关和水位判
      .then(() => 盯夜扫任务("待认领提醒", () => 钟上待认领提醒(现在)))
      .then(() => undefined, (e) => console.error("[待认领提醒] 出错，下一遍再试", e))
      // 重要日子提醒（T-0754，总开关默认关）：节假日 / 生日 / 自定义日期，早间提醒时刻起一天一遍
      .then(() => 盯夜扫任务("重要日子提醒", () => 钟上重要日子提醒(现在)))
      .then(() => undefined, (e) => console.error("[重要日子提醒] 出错，下一遍再试", e))
      // 定时分配（11-17）：到点的分出去，排在指定回复提醒前面（分出去了提醒就给接手人）；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("定时分配", () => 钟上定时分配(现在)))
      .then((x) => { r.定时分配 = x; })
      .then(() => undefined, (e) => console.error("[定时分配] 出错，下一遍再试", e))
      // 指定回复时间提醒（11-17）：到分钟，自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("指定回复提醒", () => 钟上指定回复提醒(现在)))
      .then((n) => { r.回复提醒 = n; })
      .then(() => undefined, (e) => console.error("[指定回复提醒] 出错，下一遍再试", e))
      // 见客户前 1 小时提醒（T-0738，开关默认关）：到分钟，自己按开关和起点判
      .then(() => 盯夜扫任务("见面提醒", () => 钟上见面提醒(现在)))
      .then(() => undefined, (e) => console.error("[见面提醒] 出错，下一遍再试", e))
      // 超时转链表 EntReplyOverdue 统计保鲜（E-577c）：每天一次，只这一张表；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("链表统计", () => (过了夜扫时刻(现在) ? 夜里分析链表(现在) : (记夜扫没跑("链表统计"), null))))
      .then(() => undefined, (e) => console.error("[超时自动转] 链表统计夜间分析出错，下一遍再试", e))
      // 超时未跟进自动转（11-17）：排在指定回复提醒后面；夜里（北京 22:00–08:30）、周末、法定节假日自己不跑；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("超时自动转", () => 钟上超时自动转(现在)))
      .then((x) => { r.超时转 = x; })
      .then(() => undefined, (e) => console.error("[超时自动转] 出错，下一遍再试", e))
      // 超时提醒 15 分钟没读抄送直属上级、超时收回告知直属上级（T-0207）：同一个钟、紧跟超时自动转；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("未读抄送", () => 钟上未读抄送(现在)))
      .then(() => undefined, (e) => console.error("[超时抄送] 出错，下一遍再试", e))
      // 共享确认（1213A-H10）：待客户负责人确认的 90 分钟提醒、24 小时作废；周末、节假日照常，夜里只不发提醒；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("共享确认", () => 钟上共享确认(现在)))
      .then(() => undefined, (e) => console.error("[共享确认] 出错，下一遍再试", e))
      // 重复咨询待补建（T-0577）：满 90 分钟没指定再提醒直属上级和系统管理员一次；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("待补建提醒", () => 钟上待补建提醒(现在)))
      .then(() => undefined, (e) => console.error("[待补建提醒] 出错，下一遍再试", e))
      // 重复咨询线索的验证时限（P-线索-05）：同一个钟，等验证的 1 小时提醒、再 30 分钟自动落定；自己不抛，这里再兜一道
      // T-1276：超时轮转、撤销、导入撤回这些换人的路，在这里补上新负责人的「待你确认 / 认领」；自己不抛
      .then(() => 验证待办跟人())
      .then(() => 盯夜扫任务("验证时限", () => 钟上验证时限(现在)))
      .then(() => undefined, (e) => console.error("[验证时限] 出错，下一遍再试", e))
      // 特殊裁定台账月通知（E-436）：每月 1 日北京 08:30 后（早间提醒时刻；错过的补发每天也卡 08:30），上月有「本人裁定」才给系统管理员发一条，按月去重；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("特殊裁定月通知", () => 钟上特殊裁定月通知(现在)))
      .then(() => undefined, (e) => console.error("[特殊裁定月通知] 出错，下一遍再试", e))
      // 转让异议两类提醒（E-436 二 / E-444 ⑦）：待裁定每满 5 个工作日提醒裁定人和系统管理员；待手工退回满 3 个工作日没处理提醒系统管理员；北京 08:30 后、一天
      .then(() => 盯夜扫任务("异议待裁提醒", () => 钟上待裁提醒(现在)))
      .then(() => undefined, (e) => console.error("[异议待裁提醒] 出错，下一遍再试", e))
      .then(() => 盯夜扫任务("异议手工退回提醒", () => 钟上手工退回提醒(现在)))
      .then(() => undefined, (e) => console.error("[异议手工退回提醒] 出错，下一遍再试", e))
      // 删除申请（T-1025）：对象转走、退公海、删了、申请人停用的作废并通知；没有待处理的就只多一次小查询
      .then(() => 盯夜扫任务("删除申请作废", () => 作废失效申请(现在)))
      .then(() => undefined, (e) => console.error("[删除申请作废] 出错，下一遍再试", e))
      // 分错业务线（T-0435）：对象变了的作废；满一天没确认的再提醒一次
      .then(() => 盯夜扫任务("分错业务线", async () => { await 作废失效分错线(现在); return 钟上分错线提醒(现在); }))
      .then(() => undefined, (e) => console.error("[分错业务线] 出错，下一遍再试", e))
      .then(() => 盯夜扫任务("移交作废", () => 挂起移交作废(现在)))
      .then(() => undefined, (e) => console.error("[移交作废] 出错，下一遍再试", e))
      // 挂靠申请 24 小时没人处理往上转一级，到总管理为止（P-挂靠-02）：自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("挂靠审批", () => 关闭未审完挂靠()))
      .then(() => undefined, (e) => console.error("[挂靠审批] 出错，下一遍再试", e))
      // 重复咨询 v1（E-850）：活跃支待办 30 分钟提醒 / 90 分钟加直属上级；30 天二次新建审批 24 小时升级总管理；自己不抛，这里再兜一道
      .then(() => 盯夜扫任务("重复咨询待办", () => 扫重复咨询待办(现在)))
      .then(() => undefined, (e) => console.error("[重复咨询待办] 出错，下一遍再试", e))
      .then(() => 盯夜扫任务("二次新建审批", () => 扫二次新建超时(现在)))
      .then(() => undefined, (e) => console.error("[二次新建审批] 出错，下一遍再试", e))
      // 合并申请 5 个工作日没全部同意的记「已失效」（合并客户第二批 2b）
      .then(() => 盯夜扫任务("合并申请", () => 钟上扫过期合并申请(现在)))
      .then(() => undefined, (e) => console.error("[合并申请] 扫过期出错，下一遍再试", e))
      // 跨负责人项目合并申请 5 个工作日没确认的记「已失效」（E-380）
      .then(() => 盯夜扫任务("跨并申请扫过期", () => 钟上扫过期跨并申请(现在)))
      .then(() => undefined, (e) => console.error("[跨负责人项目合并] 扫过期出错，下一遍再试", e))
      // 飞书推送卡在「待推 / 推送中」的（进程重启、批次出错）记成失败，不重推（M-公海-33）；每 10 分钟最多一次
      .then(() => 盯夜扫任务("飞书推送", () => 收拾卡住的推送(现在))) // 本轮的行 createdAt 不早于 tick 开始，原本就不会被收拾（E-496）
      .then(() => undefined, (e) => console.error("[飞书推送] 收拾卡住的行出错，下一遍再试", e))
      .then(() => 盯夜扫任务("飞书补推", () => 处理重推请求(现在))).then(() => undefined, (e) => console.error("[飞书补推] 出错", e)) // 一次性运维口：Setting ent.feishuRepush
      .then(() => { if (启动 || 补了停机的(r)) console.log(补跑日志行(r, 启动)); })
      .finally(() => 收夜扫一遍(启动));
  };
  const 等 = 先等 ? Promise.race([先等.catch(() => null), new Promise((r) => setTimeout(r, 间隔毫秒).unref?.())]) : null;
  const 来一遍 = (启动: boolean) => {
    if (g.__entNightlyRun) return;
    // E-496（P-全局-14）：同一分钟所有钟任务 = 同一轮，各任务的飞书通知同一人只发 1 条，tick 末发（任务自己的 在一轮里 并进这一轮）；到期 / 逾期、超时提醒与转出、超时回收、挂靠转上级、合并申请失效也走这一轮（见 digest-round.ts），人手触发的路径不变
    g.__entNightlyRun = (启动 && 等 ? 等 : Promise.resolve())
      .then(() => 在一轮里(() => 跑一遍(启动)))
      .catch((e) => console.error("[定时补跑] 这一遍出错，下一分钟再试", e))
      .finally(() => { g.__entNightlyRun = undefined; void 盯夜扫任务("公海评级", () => 公海评级钟一遍()).catch((e) => console.error("[公海评级] 这一遍出错，下一分钟接着算", e)); void 盯夜扫任务("AI 余额提醒", () => 钟上余额提醒()); void 盯夜扫任务("原因归类", () => 钟上归原因()).catch(() => console.error("[原因归类] 补跑出错，下一分钟再试")); });
  };
  g.__entNightlyTimer = setInterval(() => 来一遍(false), 间隔毫秒);
  g.__entNightlyTimer.unref?.();
  来一遍(true);
}

/** 停钟（测试用） */
export function 停夜扫(): void {
  if (g.__entNightlyTimer) clearInterval(g.__entNightlyTimer);
  g.__entNightlyTimer = undefined;
}
