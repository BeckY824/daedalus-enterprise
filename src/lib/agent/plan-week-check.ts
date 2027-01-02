/**
 * 拟计划卡时服务端按人的原话核「周几」（T-1378）：材料里早给了「日期对照」表，模型偶尔不照表（说下周二拟成本周二）。
 * 只改真出过的那一种错：原话明写「下周几 / 下下周几」，给的正好早了七天。别的一律不动——给晚了的、没写「下」的周几（多半跟着前面的「下周」走）、
 * 带间隔说法的（一周后、再推一周、每周、连着几周）、旧聊天、写了具体日期、对得上原话里别的日子；
 * 给的是今天或以后的也不动（宁可漏改，不把对的改错）。
 */
import dayjs from "dayjs";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 解析相对日期 } from "./plan-relative-date";
import { 去过期日子, 在旧聊天里 } from "./past-day";
import { 像粘贴的聊天 } from "@/lib/paste-key";
import { 聊天日们 } from "@/lib/enterprise/feishu-summary-date";
import { 按收到日换算 } from "@/lib/enterprise/feishu-paste-day";
import { 按句核, 唯一那天 } from "./plan-said-day";

// 「上周三」「每周二」「一周三次」不算
const 相对词 = /(?<![上每一两几整个\d])(?:(?:下个?){1,2}|本|这个?)?(?:周|星期|礼拜)[一二三四五六日天]|今天|明天|后天/g;
/** 明写了「下」的：只有它们能当换的目标 */
const 明写下 = /(?<![上每一两几整个\d])(?:下个?){1,2}(?:周|星期|礼拜)[一二三四五六日天]/g;
/** 日子是从别的日子推出来的，对不上周几很正常 */
const 间隔说法 = /每(?!款|个(?!周|星期|礼拜|月))|隔|连着|连续|提前|顺延|往后推|再推|推迟?[一二两三四五六几半\d]|早[一二三两几\d]|[一二三两四五六七八几\d]\s*天|(?:[一二两三四五六七八几\d]|半)\s*个?(?:周|星期|礼拜)(?![一二三四五六日天])/;
const 具体日期 = /[\d一二三四五六七八九十]\s*月\s*[\d一二三四五六七八九十]|\d\s*[号日]|(?<![\d.])\d{1,2}\s*\/\s*\d{1,2}|\d{4}-\d{1,2}-\d{1,2}|大后天|下下下/;
const 日毫秒 = 86_400_000;

function 按原话核周几<T extends object>(卡: T, 原话: string | undefined, 现在: Date): { 卡: T; 注?: string } {
  const { kind, plannedAt } = 卡 as { kind?: unknown; plannedAt?: unknown };
  if (kind !== "add_plan" || typeof plannedAt !== "string" || !plannedAt || !原话) return { 卡 };
  if (是旧话(原话) || 具体日期.test(原话) || 间隔说法.test(原话)) return { 卡 };
  const 只日 = /^\d{4}-\d{2}-\d{2}$/.test(plannedAt);
  const 给的 = 只日 ? plannedAt : 时刻转北京墙钟(new Date(plannedAt))?.slice(0, 10);
  if (!给的) return { 卡 };
  const 算 = (认: RegExp) => [...new Set((原话.match(认) ?? []).map((词) => 解析相对日期(词.replace(/个/g, ""), 现在)).filter((d): d is string => !!d))];
  if (算(相对词).includes(给的)) return { 卡 };
  // 给的日子已经过去 = 一定错，才换；今天或以后的一律不动：可能是同一段话里另一件事的日子（「下周一开会，下午先发报价」），认不准就不改
  if (Date.parse(给的) >= Date.parse(时刻转北京墙钟(现在)!.slice(0, 10))) return { 卡 };
  const 该是 = 算(明写下).find((d) => Date.parse(d) - Date.parse(给的) === 7 * 日毫秒);
  if (!该是) return { 卡 };
  const 改成 = 只日 ? 该是 : new Date(Date.parse(plannedAt) + Date.parse(该是) - Date.parse(给的)).toISOString();
  return { 卡: { ...卡, plannedAt: 改成 }, 注: `计划日期已按原话改为 ${该是}；回答里照这个日期说` };
}

const 几号周 = (字: string) => (/\d/.test(字) ? "一二三四五六日"[Number(字) - 1] : 字);
/** 一句话里别的时间说法：宽着认，多认只是少改一次 */
const 时间说法 = /周|星期|礼拜|[今明昨][天儿早晚日年]|后[天儿]|现在|马上|立刻|立即|赶紧|回头|待会|等会|刚|稍后|早|晚|夜|上午|下午|中午|午[前后]|傍晚|[上下]班|月|年|节|号|日|天|元旦|圣诞|除夕|\d\s*[/.\-]\s*\d/;
const 钟点 = /(?:早上|上午|中午|下午|傍晚|晚上)?(?:\d{1,2}|[一二两三四五六七八九十]{1,3})(?:[:：]\d{2}|点(?:半|整|钟|一刻|三刻|[一二三四五]?十?[一二三四五六七八九]?分?|\d{1,2}分?)?)/g;
/** 先后、快慢、以前约过的：多半另有一个日子在话里，不动。称呼「先生」不算先后（「先生产」算） */
const 另有先后 = /先(?!生(?!产))|前|后|就|快|会儿|一下子|上[次回]|那[次天]|当时|原[来定]|本来/;
/** 「下周」后面直接说做什么（或就此打住）的，才算没说哪天 */
const 下周做什么 = /^(?:内|里|之内|以内)?(?:$|[，。；！？,;!?|]|去|来|找|约|再|见|拜访|跟进|给|打电话|寄|发|到(?!底)|安排|过去|过来|谈|聊|上门|开会|送|出差|出方案|做|带)/;

/**
 * 按模型抄的「日期依据」核（T-1417）：只动两种认得准的错，别的宁可漏改。
 * 一、依据是「下周几」，给的正好早七天，原话里除了别的「周几」（且对不上给的那天）没有任何时间说法和先后 → 换成下周几；
 * 二、依据是「下周」，后面直接说做什么，整句没有别的时间说法、先后和数字 → 清空让人补（""）。
 * undefined = 不归它管，不动
 */
export function 按依据核(给的日子: string, 依据: unknown, 原话: string | undefined, 现在: Date): string | undefined {
  if (!给的日子 || typeof 依据 !== "string" || !原话 || 是旧话(原话)) return;
  const 据 = 依据.replace(/\s/g, ""), 话 = 原话.replace(/\s/g, "");
  // 前面还连着「下 / 上」的是抄漏了字（原话「下下周三」只抄了「下周三」）；「上周说的下周三」说的是本周三
  if (!据 || !话.split(据).slice(0, -1).some((前) => !/(?:[上下]个?|[说定好讲提约聊]的)$/.test(前))) return;
  if (/^下个?(?:周|星期|礼拜)/.test(据)) {
    const 段 = 话.split(/(?<!下个?)下个?(?:周|星期|礼拜)/);
    if (段.length > 1 && 段.slice(1).every((后) => 下周做什么.test(后)) && !/\d/.test(话) && !时间说法.test(段.join("｜")) && !另有先后.test(话)) return "";
  }
  const m = /^(下个?(?:下个?)?)(?:周|星期|礼拜)([一二三四五六日天1-7])(?=$|上午|下午|早|晚|中午|傍晚|(?:\d+|[一二两三四五六七八九十]+)[点:：]|[^\d一二两三四五六七八九十几家个位款单批台人次号到至或和、~\-—前后之以起天种条份张件])/.exec(据);
  if (!m) return;
  const 该是 = 解析相对日期(`${m[1].replace(/个/g, "")}周${几号周(m[2])}`, 现在);
  if (!该是 || Date.parse(该是) - Date.parse(给的日子) !== 7 * 日毫秒) return;
  // 给的那天能由原话别处说出来（这周三、周3、后天、30号、几天后）：是另一件事的日子，不动
  const 余 = 话.split(据).join("｜");
  if (具体日期.test(余) || 间隔说法.test(余)) return;
  const 周几 = /(?<![上每一两几整个\d])(?:(?:下个?){1,2}|本|这个?)?(?:周|星期|礼拜)[一二三四五六日天1-7]/g;
  if (时间说法.test(余.replace(周几, "").replace(钟点, "")) || 另有先后.test(余)) return;
  const 说过 = (余.match(周几) ?? []).map((词) => 解析相对日期(词.replace(/个/g, "").replace(/[1-7]$/, 几号周), 现在));
  return 说过.includes(给的日子) ? undefined : 该是;
}

const 是旧话 = (原话: string) => 在旧聊天里() || 像粘贴的聊天(原话) || 聊天日们(原话).length > 0;
const 没说哪天 = "原话没说是哪天，卡上的时间已空着、让人在卡上补；回答里照实说，不要自己编一天";

/** 正文里只改一种：紧跟在「下周几」后面括号里、正好早了七天的日期。不带年的「12-30」要整个在括号里 */
const 周几后日期 = /((?<![上每一两几整个\d])(?:下个?){1,2}(?:周|星期|礼拜)\s*[一二三四五六日天1-7])(\s*[（(]\s*)(?:(\d{4})(\s*年\s*|-))?(\d{1,2})(\s*月\s*|(?<=\d{4}-\d{1,2})-|-(?=\d{1,2}\s*[）)]))(\d{1,2})(\s*[日号])?/g;
function 改正文(文: string, 现在: Date, 改了: string[]): string {
  return 文.replace(周几后日期, (整, 词: string, 左: string, 年, 年隔, 月, 月隔: string, 日, 尾 = "") => {
    if (!尾 && 月隔.trim() !== "-") return 整;
    const 周字 = 词.slice(-1);
    const 该是 = 解析相对日期(词.replace(/[个\s]/g, "").slice(0, -1) + (/\d/.test(周字) ? "一二三四五六日"[Number(周字) - 1] : 周字), 现在);
    if (!该是) return 整;
    // 跨年时早七天的那天在上一年，按那天的年月日比
    const [早年, 早月, 早日] = new Date(Date.parse(该是) - 7 * 日毫秒).toISOString().slice(0, 10).split("-").map(Number);
    if (Number(月) !== 早月 || Number(日) !== 早日 || (年 && Number(年) !== 早年)) return 整;
    改了.push(`「${词}」后面的日期改为 ${该是}`);
    const [y, m, d] = 该是.split("-");
    const 写 = (旧: string, 值: string) => (旧.startsWith("0") ? 值 : String(Number(值)));
    return `${词}${左}${年 ? `${y}${年隔}` : ""}${月隔.trim() === "-" ? `${m}${月隔}${d}` : `${写(月, m)}${月隔}${写(日, d)}`}${尾}`;
  });
}

/**
 * 沟通卡、项目沟通卡、线索判定卡出卡前过一遍：下一步时间有依据的按依据核（钟点保留）；
 * 沟通卡的 title / content / 下一步 改「下周几（日期）」里早七天的
 */
export function 核沟通日子<T extends object>(卡: T, kind: unknown, 原话: string | undefined, 依据?: unknown, 现在 = new Date()): { 卡: T; 注?: string } {
  const 改后 = { ...卡 } as Record<string, unknown>, 改了: string[] = [], 注们: string[] = [];
  if ((kind === "add_followup" || kind === "project_followup") && 原话 && !是旧话(原话)) {
    for (const k of ["title", "content", "下一步"]) { const 文 = 改后[k]; if (typeof 文 === "string") 改后[k] = 改正文(文, 现在, 改了); }
    if (改了.length) 注们.push(`正文里${改了.join("、")}；回答里照这个日期说`);
  }
  const m = /^\s*(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})(?:\s*日)?(.*)$/.exec(typeof 改后.下一步时间 === "string" ? 改后.下一步时间 : "");
  if (m) {
    const 给的 = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    const 该是 = 按依据核(给的, 依据, 原话, 现在);
    if (该是 !== undefined && 该是 !== 给的) {
      改后.下一步时间 = 该是 && `${该是}${m[4]}`;
      注们.unshift(该是 ? `下一步时间已按原话改为 ${该是}；回答里照这个日期说` : 没说哪天);
    }
  }
  return { 卡: 改后 as T, ...(注们.length ? { 注: 注们.join("；") } : {}) };
}

const 认 = { 相对词, 时间说法, 另有先后, 钟点 };
/** 旧聊天、写了具体日期、间隔说法都不归按句核；没写日期的粘贴聊天按今天收到算（同 按收到日换算） */
const 能按句核 = (原话: string | undefined, 现在: Date): 原话 is string =>
  !!原话 && !在旧聊天里() && !聊天日们(原话).length && !具体日期.test(原话) && !间隔说法.test(原话) && (!像粘贴的聊天(原话) || 按收到日换算(原话, 现在) !== 原话);

/** 原话只有一处日子说法、别无时间说法时应是哪天（同一件事出了两张日子不同的，留这一张） */
export const 原话那天 = (原话: string | undefined, 现在 = new Date()): string | null => (能按句核(原话, 现在) ? 唯一那天(原话, 现在, 认) : null);

/** 计划卡：依据能判的按依据，判不了的（undefined）照原话核周几 */
function 按依据改计划<T extends object>(卡: T, 原话: string | undefined, 现在: Date, 依据: unknown): { 卡: T; 注?: string } | undefined {
  const { kind, plannedAt } = 卡 as { kind?: unknown; plannedAt?: unknown };
  if (kind !== "add_plan" || typeof plannedAt !== "string" || !plannedAt) return;
  const 只日 = /^\d{4}-\d{2}-\d{2}$/.test(plannedAt);
  const 给的 = 只日 ? plannedAt : 时刻转北京墙钟(new Date(plannedAt))?.slice(0, 10);
  const 该是 = 给的 ? (能按句核(原话, 现在) ? 按句核(给的, (卡 as { subject?: unknown }).subject, 依据, 原话!, 现在, 认) : undefined) ?? 按依据核(给的, 依据, 原话, 现在) : undefined;
  if (该是 === undefined) return;
  if (该是 === 给的) return { 卡 };
  if (!该是) return { 卡: { ...卡, plannedAt: "" }, 注: 没说哪天 };
  const 改成 = 只日 ? 该是 : new Date(Date.parse(plannedAt) + Date.parse(该是) - Date.parse(给的!)).toISOString();
  return { 卡: { ...卡, plannedAt: 改成 }, 注: `计划日期已按原话改为 ${该是}；回答里照这个日期说` };
}

/** 计划卡出卡前过一遍日子：有依据按依据，否则按原话核周几，再清掉早于今天的；沟通卡只核正文 */
export function 核日子<T extends object>(卡: T, 原话: string | undefined, 今天 = dayjs(), 依据?: unknown): { 卡: T; 注?: string } {
  const { kind } = 卡 as { kind?: unknown };
  if (kind === "add_followup") return 核沟通日子(卡, kind, 原话, undefined, 今天.toDate());
  if (kind === "add_lead") {
    const r = 核沟通日子({ 下一步时间: (卡 as { nextAt?: unknown }).nextAt }, kind, 原话, 依据, 今天.toDate());
    return r.注 ? { 卡: { ...卡, nextAt: r.卡.下一步时间 || undefined }, 注: r.注 } : { 卡 };
  }
  const 周 = 按依据改计划(卡, 原话, 今天.toDate(), 依据) ?? 按原话核周几(卡, 原话, 今天.toDate());
  const 过 = 去过期日子(周.卡, 今天);
  return { 卡: 过.卡, 注: 过.注 ?? 周.注 };
}
