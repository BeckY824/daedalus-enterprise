/**
 * 计划卡的日子按「原话里这件事对应的那句」核（T-1464）：那句只有一处相对日期说法、算出来和模型给的不同，以算出的为准；
 * 对应不上哪句、一句里几个日子，空着让人补。只用现成的解析。undefined = 不归这里管，照旧按依据 / 周几核
 */
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 解析相对日期 } from "./plan-relative-date";

export type 认法 = { 相对词: RegExp; 时间说法: RegExp; 另有先后: RegExp; 钟点: RegExp };
type 句 = { 文: string; 日: string[]; 词: string[] };

// 「上周说的下周三」说的是本周三；「下周三前 / 到周五 / 左右」是期限和范围，不当准日子
const 转述 = /(?:上[次周个]?|[说定好讲提约聊]的)$/;
const 不是准日 = /^(?:之前|以前|前|之后|以后|后|起|左右|到|至|~|-|—)/;
// 前面的句子带过去的日子、又有「说、约」这类话 = 在转述，「下周二」不一定从今天算；只是「昨天聊得不错」照常算
const 过去的日子 = /上个?(?:周|星期|礼拜)[一二三四五六日天]|昨天|前天|那天/;
const 说过 = /说|讲|告诉|约|表示|答应|提[到出过]/;

const 双字 = (s: string) => { const t = s.replace(/[^\p{L}\p{N}]/gu, ""); return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2))); };
const 重合 = (a: Set<string>, b: Set<string>) => [...a].filter((x) => b.has(x)).length;

function 拆句(原话: string, 现在: Date, 认: 认法): 句[] {
  return 原话.replace(/[ \t]/g, "").split(/[。！？!?;；，,\n]/).filter(Boolean).map((文) => {
    const 词 = [...文.matchAll(认.相对词)].filter((m) => !转述.test(文.slice(0, m.index)) && !不是准日.test(文.slice(m.index + m[0].length))).map((m) => m[0]);
    return { 文, 词, 日: 词.map((w) => 解析相对日期(w.replace(/个/g, ""), 现在)).filter((d): d is string => !!d) };
  });
}

/** 原话里只有一处日子说法时算出的那天；几处或没有 = null */
export function 唯一那天(原话: string, 现在: Date, 认: 认法): string | null {
  const 句们 = 拆句(原话, 现在, 认), 日 = 句们.flatMap((x) => x.日);
  // 那处日子之外还有别的时间说法（月底、过半个月）：两张可能是两件事
  return 日.length === 1 && !句们.some((x) => 认.时间说法.test(x.文.replace(认.相对词, "｜").replace(认.钟点, ""))) ? 日[0] : null;
}

export function 按句核(给的: string, 事: unknown, 依据: unknown, 原话: string, 现在: Date, 认: 认法): string | undefined {
  if (typeof 事 !== "string" || !事) return;
  const 句们 = 拆句(原话, 现在, 认), 带日 = 句们.filter((x) => x.日.length);
  if (!带日.length) return;
  // 给的那天原话里说过：不换也不清
  if (带日.some((x) => x.日.includes(给的))) return 给的;
  // 前面在转述过去说的话：不从今天算，照现有规矩核
  const 末 = 句们.indexOf(带日[带日.length - 1]);
  if (句们.slice(0, 末).some((x) => 过去的日子.test(x.文)) && 句们.slice(0, 末 + 1).some((x) => 说过.test(x.文))) return;
  const 去日 = (s: string) => s.replace(认.相对词, "｜");
  const 余有时间 = (s: string) => 认.时间说法.test(去日(s).replace(认.钟点, ""));
  const 事字 = 双字(事), 分 = 句们.map((x) => 重合(事字, 双字(去日(x.文)))), 高 = Math.max(...分);
  let 对 = 高 > 0 && 分.filter((n) => n === 高).length === 1 ? 句们[分.indexOf(高)] : undefined;
  // 对上的那句自己没有日子、却另有时间说法（「尽快发资料」「过会儿」）：是另一件事，不动
  if (对 && !对.日.length) {
    if (余有时间(对.文) || 认.另有先后.test(去日(对.文))) return;
    对 = undefined;
  }
  if (!对) {
    const 据 = typeof 依据 === "string" ? 依据.replace(/\s/g, "") : "";
    const 据中 = 据 ? 带日.filter((x) => x.词.some((w) => 据.includes(w))) : [];
    // 依据指着某一句、或整段只有一处日子，且别处没有别的时间说法，才算对应得上
    const 别处净 = !句们.some((x) => 余有时间(x.文));
    if (别处净 && (带日.length === 1 || 据中.length === 1)) 对 = 据中[0] ?? 带日[0];
    else return 别处净 ? "" : undefined;
  }
  if (对.日.length > 1) return 对.词.every((w) => w.startsWith("下")) ? "" : undefined; // 「下周二、周四」后一个跟着「下周」，认不准
  // 那句里还有别的时间说法（「下周一开会下午先发报价」）是两件事；「下下周」只认依据那一路
  if (余有时间(对.文) || 认.另有先后.test(去日(对.文)) || /^下个?下/.test(对.词[0])) return;
  // 没写「下」的周几跟着前面的「下周」走，认不准
  if (!对.词[0].startsWith("下") && /周|星期|礼拜/.test(对.词[0]) && 带日.slice(0, 带日.indexOf(对)).some((x) => x.词.some((w) => w.startsWith("下")))) return;
  // 换日子只认早了整七天的（真出过的那一种）：给晚了、差几天的多半另有所指，照现有规矩
  return Date.parse(对.日[0]) - Date.parse(给的) === 7 * 86_400_000 ? 对.日[0] : undefined;
}
