/**
 * 客户三态 · 继续持有额度和留痕的换算（M-公海-19、M-公海-23、M-公海-27、M-公海-38）：纯函数，不碰库、不读时钟。
 * 夜扫（tri-state-db.ts）和继续持有按钮（customers/tri-state-actions.ts）共用。
 *
 *   - 有效沟通（T1 / T2）：拨钟和回满额度同一个判定（有内容的沟通），见下面
 *   - 额度挂在客户钟上、不在负责人上：换负责人不动；本人点扣；上级代选记有效沟通，不扣（E-726）；暂缓回收不扣
 *   - 额度回满（M-公海-38）：不在各处写沟通的地方挂钩，读的时候判——最近一条有内容的沟通（上海日）晚于「额度上次重置日」就回满、记下这天；
 *     同一天再记沟通不再回满。真正算剩几次以 算三态() 为准（它只认最近一次有内容沟通以后的推后），钟上的次数 / 天数是给界面看的缓存
 *   - 留痕 → 推后记录：本人 / 上级代选、带顺延天数的那几行是继续持有；总管理裁决里理由以「暂缓回收」开头的是暂缓回收
 */
import type { 推后记录 } from "@/lib/biz-core/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 首条默认字数, 无效原因话, 有效沟通最少字数, 短句连续话, type 无效沟通原因 } from "@/lib/not-counted-words";
export { 首条默认字数, 无效原因话, 有效沟通最少字数, type 无效沟通原因 };
import { 是同号留痕 } from "@/lib/project-core/same-number-mark";
import { hasVisibleText } from "@/lib/form-validation";
import { 去占位句, 没读出占位句 } from "@/lib/biz-core/feishu-raw-note";

/**
 * 沟通生效日（M-公海-54，客户 11-12 定）：一条沟通算哪天的动静，取「沟通日期」（occurredAt）和「记录写入时间」（createdAt）里较早的那个；
 * 沟通日期为空时用写入时间。补录三个月前的沟通只算到三个月前那天，填了未来日期的按写入时间算。
 * 一把尺管三处：客户的钟（tri-state-db.ts 最近沟通日们）、冷项目清冷（tri-state-detail.ts 读冷项目）、额度与暂缓次数重置（从同一个最近沟通日来）。
 * 读库时在 SQL 里排序用 沟通生效时刻SQL，两边必须同一个取法
 */
export function 沟通生效时刻(沟通日期: Date | null | undefined, 写入时间: Date): Date {
  return 沟通日期 && 沟通日期.getTime() < 写入时间.getTime() ? 沟通日期 : 写入时间;
}
/**
 * 生效时刻晚于「现在」多少以内仍算（毫秒）：写入时间是数据库引擎记的，和调用方的「现在」可能差几毫秒，刚存的那条不能被当成未来的。
 * 同保存时「发生时间不能在未来」那 1 分钟的余量
 */
export const 生效时刻余量 = 60_000;
/** 同 沟通生效时刻，SQLite 表达式（表别名.列）：空的沟通日期落到写入时间 */
export const 沟通生效时刻SQL = (表: string) => `MIN(COALESCE(${表}."occurredAt", ${表}."createdAt"), ${表}."createdAt")`;

/** 留痕的方式（EntCustomerStateLog.via） */
export const 留痕方式 = { 自动: "自动", 本人: "本人", 上级代选: "上级代选", 总管理代选: "总管理代选", 总管理裁决: "总管理裁决" } as const;
export type 留痕方式 = (typeof 留痕方式)[keyof typeof 留痕方式];

/** 暂缓回收（M-公海-27）留痕理由的开头：界面和留痕都叫这个名字 */
export const 暂缓回收 = "暂缓回收";
/** 让同事结束项目（M-公海-27 被挡裁决的第二个动作）留痕理由的开头 */
export const 让同事结束项目 = "让同事结束项目";

/**
 * 「有效沟通」判定（客户 11-12 答复 T1 / T2，覆盖 X-102）：只有有效沟通才既拨钟、又回满继续持有额度，两处同源（拨钟的沟通 = 有内容的沟通）。
 *   - 字数（S5 细化 + 客户确认）：中文和英文分别判、任一满足就有效——按空白和标点切开，连续字母串算 1 个单词，英文（以及俄文、希腊文、
 *     阿拉伯文、希伯来文这些按单词书写的文字）≥ 2 个单词；中文（以及日文、韩文等不分词的文字）去掉空白、标点、表情后 ≥ 4 个字；
 *     数字、符号、表情、链接都不算字（纯数字串、纯符号、纯表情、只贴素材链接的都算空；「报价 3 万」只有 3 个中文字，算空）；
 *   - 整条只由占位词拼成的算空（「跟进」「已联系」「1」……，词表存在 Setting 占位词键 里、后台可改，没存用默认词表）；
 *   - AI 起草成功的（这条沟通有速记原文 FollowUpSource）以生成结果判：有字就算有效，不再按字数、占位词卡；
 *   - 同一天几条只算一次：调用方只取最晚那天（上海日）
 */
/** 默认占位词（客户 11-12 答复 T2 原话列的那几个） */
export const 默认占位词: readonly string[] = ["跟进", "已联系", "联系了", "已沟通", "拜访", "回访", "1"];
/** Setting 里占位词表的键：值是字符串数组 */
export const 占位词键 = "entTriPlaceholderWords";
const 链接 = /(?:https?:\/\/|www\.)\S+/giu;
/** 去掉链接、空白、标点、符号、表情（零宽连接、变体选择符一起去），英文转小写 */
export const 去杂 = (s: string): string => s.replace(链接, "").replace(/[\s\p{P}\p{S}\p{Extended_Pictographic}\u200d\ufe0f\u20e3]/gu, "").toLowerCase();
const 字数 = (s: string) => [...s].length;
/** 按单词书写的文字至少几个单词（S5：Met、Call 这种单个单词算空） */
export const 有效沟通最少单词 = 2;
/** 按单词书写（空格分词）的文字：拉丁、西里尔、希腊、阿拉伯、希伯来——和英文同一口径数单词 */
const 分词文字 = "\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Greek}\\p{Script=Arabic}\\p{Script=Hebrew}";
/** 一个单词：连续的分词文字字母（附着的变音符号算在词里；空白、标点、数字、符号都切开） */
const 单词 = new RegExp(`(?:(?=[${分词文字}])\\p{L}\\p{M}*)+`, "gu");
const 分词字母 = new RegExp(`(?=[${分词文字}])\\p{L}`, "gu");
/**
 * 单词数（客户 S5 口径）：按空白和标点切开，连续字母串算 1 个单词（`e-mail` 是 2 个）；链接先去掉。
 * 英文、俄文、希腊文、阿拉伯文、希伯来文都这么数
 */
export const 英文单词数 = (s: string): number => (s.replace(链接, " ").match(单词) ?? []).length;
/** 中文字数：不分词的文字（中、日、韩等）的字数——不含分词文字、数字、符号、表情、空白标点；链接先去掉 */
export const 中文字数 = (s: string): number => 字数(s.replace(链接, " ").replace(分词字母, "").replace(/[^\p{L}]/gu, ""));

/** 整条（已去杂）能不能完全拆成占位词（可重复、可连写：「已联系跟进」「11」都算） */
export function 只有占位词(s: string, 词们: readonly string[]): boolean {
  const 词 = [...new Set(词们.map(去杂).filter(Boolean))];
  if (!s || !词.length) return false;
  const 能 = new Array<boolean>(s.length + 1).fill(false);
  能[0] = true;
  for (let i = 0; i < s.length; i++) {
    if (!能[i]) continue;
    for (const w of 词) if (s.startsWith(w, i)) 能[i + w.length] = true;
  }
  return 能[s.length];
}

/** 占位式沟通（M-公海-38「占位式记录不算」）：去杂后整条只由占位词拼成 */
export function 占位式沟通(内容: string, 词们: readonly string[] = 默认占位词): boolean {
  return 只有占位词(去杂(内容), 词们);
}

/**
 * 判定词表：占位词表本身，数组上可挂一份敷衍短句词表（P-沟通-16 ②，读占位词 读出来时一起挂上，
 * 这样所有已经把占位词表递进来的地方（拨钟、额度、超时提醒、提示）不用改签名就一起认后台改的敷衍词）
 */
export type 判定词表 = readonly string[] & { 敷衍?: readonly string[]; 二期起?: Date | null; 首条?: 首条门槛 | null; 整词起?: Date | null; /** 短句（太短）可以送 AI 复核；只管送不送，已判算的照认。默认不送 */ 短句送AI?: boolean; /** 短句送 AI 的启用时刻：只送这以后写入的 */ 短句起?: Date | null };
/**
 * E-843 首条有效统一尺子：新门槛（中文最少字数、英文最少词数、附件认法）只对 createdAt ≥ 起 的沟通生效，历史沟通照老门槛（4 字 / 2 词）判，不重判。
 * 「起」存在 Setting 首条起键（上线步骤预写，读路径不写库）；没存 = 不启用（全部照老门槛）。字数、词数、附件认法各一个设置项
 */
export type 首条门槛 = { 起: Date; 字: number; 词: number };
export const 首条起键 = "entFirstValidStartAt";
export const 首条字数键 = "entFirstValidMinChars";
export const 首条词数键 = "entFirstValidMinWords";
export const 首条默认词数 = 5;
/**
 * 二期启用时刻（P-沟通-16，总控 11-30 定）：新三条（凑字 / 敷衍短句 / 重复上一条）只对 createdAt ≥ 这个时刻的沟通生效，
 * 历史沟通照一期口径判（否则按内容判的 ①② 会回溯，让老客户的钟前移）。存在 Setting 这个键（值 = ISO 时刻字符串），
 * 由上线步骤预写（scripts/ent-meaningless-p2-start.ts，读路径不写库）；测试里直接写这个键注入。
 * 没有这个键 / 存坏了 = 二期未启用，新三条都不生效；有启用时刻而调用方没传 写入（正在填的新内容）= 生效
 */
export const 二期起键 = "entMeaninglessP2StartAt";
/**
 * 整词重复（T-0460，E-1358 选 A）启用时刻：「测试测试测试」这类整词反复凑字数，只对 createdAt ≥ 这个时刻的沟通生效，更早写入的沟通永远不重判（拨钟、额度、未计入标都不变）。
 * 存在 Setting 这个键（ISO 时刻字符串），由上线步骤预写（scripts/ent-whole-word-start.ts，读路径不写库）；没有 / 存坏了 = 不启用
 */
export const 整词起键 = "entWholeWordRepeatStartAt";
/** 把后台敷衍词挂到占位词数组上（客户端拿到的是两个分开的数组，判定用同一个函数） */
export const 带敷衍词 = (占位词: readonly string[] | undefined, 敷衍词: readonly string[] | undefined): 判定词表 =>
  Object.defineProperty([...(占位词 ?? [])], "敷衍", { value: 敷衍词 ?? 默认敷衍词, enumerable: false });
/**
 * 词表挂属性（不可枚举）：展开新建数组会丢掉挂在原数组上的 敷衍 / 二期起 / 首条，所以拼词表一律走这两个，
 * 前端（客户端拿到的是拆开的数组）和服务端才会得到同一个判定结果（E-843 审查必改 1：前端曾因此不判凑字、敷衍）
 */
export const 挂词表属性 = <K extends "敷衍" | "二期起" | "首条" | "整词起" | "短句送AI" | "短句起">(表: 判定词表, 键: K, 值: NonNullable<判定词表[K]>): 判定词表 =>
  Object.defineProperty(表, 键, { value: 值, enumerable: false, configurable: true, writable: true });
export const 抄词表 = (原: 判定词表 | undefined, 补首条?: 首条门槛): 判定词表 => {
  let 表: 判定词表 = [...(原 ?? 默认占位词)];
  if (原?.敷衍) 表 = 挂词表属性(表, "敷衍", 原.敷衍);
  if (原?.二期起) 表 = 挂词表属性(表, "二期起", 原.二期起);
  if (原?.整词起) 表 = 挂词表属性(表, "整词起", 原.整词起);
  if (原?.短句送AI) 表 = 挂词表属性(表, "短句送AI", true);
  if (原?.短句起) 表 = 挂词表属性(表, "短句起", 原.短句起);
  const 首 = 补首条 ?? 原?.首条;
  if (首) 表 = 挂词表属性(表, "首条", 首);
  return 表;
};
/** 默认敷衍短句词表（我方定，后台可改；整条只由这些拼成才算，夹在正常内容里不算） */
export const 默认敷衍词: readonly string[] = ["好的", "好", "好吧", "好滴", "行", "可以", "嗯", "嗯嗯", "哦", "噢", "收到", "知道了", "了解", "了解了", "明白", "明白了", "谢谢", "多谢", "没问题", "ok", "okay", "thanks", "thankyou", "got it", "noted"];
/** Setting 里敷衍短句词表的键：值是字符串数组 */
export const 敷衍词键 = "entTriFillerPhrases";
/** 保存时醒目提示的那句（P-沟通-16，用户原话；不能只是角落一行灰字） */
export const 醒目无效话 = "这条不算有效沟通，也不会重置超时计时";

/** 一条沟通的判定选项。重复上一条（③）要看同作者同客户的上一条，纯内容判不了，由调用方查好传进来（或读已存的标记） */
export type 沟通判定选项 = { 占位词?: 判定词表; AI生成?: boolean; 重复上一条?: boolean; 写入?: Date | number | string | null; 附件?: 沟通附件 };
import { 附件类型们, 附件认法, type 附件类型, type 沟通附件 } from "@/lib/biz-core/tri-state-attach-type";
export { 附件类型们, 附件认法 };
export type { 附件类型, 沟通附件 };
/** 这条沟通适用的字数 / 词数门槛：新门槛已启用且这条是启用后写的 = 新值，否则老 4 字 / 2 词（写入没传 = 正在填的新内容 = 新值） */
export function 门槛of(选: 沟通判定选项): { 字: number; 词: number } {
  const 首 = 选.占位词?.首条;
  if (!首) return { 字: 有效沟通最少字数, 词: 有效沟通最少单词 };
  if (选.写入 !== null && 选.写入 !== undefined) {
    const t = new Date(选.写入).getTime();
    if (!Number.isNaN(t) && t < 首.起.getTime()) return { 字: 有效沟通最少字数, 词: 有效沟通最少单词 };
  }
  return { 字: 首.字, 词: 首.词 };
}
/** 库里已挂的附件 + 保存请求里带的附件摘要（附件在保存之后才上传，那一刻库里还没有）：按类型取并，提示和计时同一口径 */
export const 并附件 = (a?: 沟通附件, b?: 沟通附件): 沟通附件 | undefined => (a || b ? { ...a, ...b } : undefined);
/** 附件能不能让这条算有效（只对启用后的沟通）：录音 / 通话记录直接算；转发的聊天记录文件算；单张截图要靠文字门槛 */
function 附件算有效(选: 沟通判定选项): boolean {
  const 首 = 选.占位词?.首条;
  const 附 = 选.附件;
  if (!首 || !附) return false;
  if (选.写入 !== null && 选.写入 !== undefined) {
    const t = new Date(选.写入).getTime();
    if (!Number.isNaN(t) && t < 首.起.getTime()) return false;
  }
  return !!附.录音通话 || !!附.聊天记录文件;
}
/** E-843 首条新门槛对这条沟通生效吗（启用时刻起写的）：同客户一字不差的复制不算（不限作者、不限 24 小时）跟着它走 */
export function 首条生效(选: 沟通判定选项): boolean {
  const 首 = 选.占位词?.首条;
  if (!首) return false;
  if (选.写入 === null || 选.写入 === undefined) return true;
  const t = new Date(选.写入).getTime();
  return Number.isNaN(t) || t >= 首.起.getTime();
}
/** 二期三条对这条沟通生效吗：已存的沟通传它的写入时间（createdAt），早于二期启用时刻的照一期判 */
export function 二期生效(选: 沟通判定选项): boolean {
  const 起 = 选.占位词?.二期起;
  // 没有启用时刻（没预写、存坏了、词表没挂）= 二期未启用：新三条都不生效（只有 scripts/ent-meaningless-p2-start.ts 预写后才开）
  if (!起) return false;
  if (选.写入 === null || 选.写入 === undefined) return true;
  const t = new Date(选.写入).getTime();
  return Number.isNaN(t) || t >= 起.getTime();
}

/** 整词重复生效吗：已存的沟通传写入时间（createdAt），早于启用时刻的照旧不判；没有启用时刻 = 不启用 */
export function 整词重复生效(选: 沟通判定选项): boolean {
  const 起 = 选.占位词?.整词起;
  if (!起) return false;
  if (选.写入 === null || 选.写入 === undefined) return true;
  const t = new Date(选.写入).getTime();
  return Number.isNaN(t) || t >= 起.getTime();
}
/**
 * 整词重复：去杂后整条是同一个词原样重复 ≥2 遍（「测试测试测试」「你好你好」）；单字重复归 反复凑字，夹了别的字的不算。
 * 重复单元限中文 ≤4 字、英文 ≤2 词（更长的是真话，如「保湿精华液」连写两遍不判）；只留一遍也够门槛（传了 门）的一律算有效
 */
export const 整词最长字 = 4;
export const 整词最长词 = 2;
/** 超过上面两个长度的长单元，要原样重复到这么多遍才判（238 乙2） */
export const 整词长单元最少遍 = 3;
export function 整词重复(原: string, 门?: { 字: number; 词: number }): boolean {
  const 够 = (单元: string) => !!门 && (中文字数(单元) >= 门.字 || 英文单词数(单元) >= 门.词);
  const 字们 = [...去杂(原)];
  const n = 字们.length;
  const 全 = 字们.join("");
  for (let L = 2; L <= 整词最长字 && L * 2 <= n; L++) {
    if (n % L) continue;
    const 词 = 字们.slice(0, L).join("");
    if (词.repeat(n / L) === 全) return !够(词);
  }
  // 238 乙2：5 字以上的长单元（「跟进一下客户」五遍、「已联系客户」三遍）：一遍不够门槛、又原样重复 ≥3 遍才判；两遍的不判（长句连写两遍多半是真话）
  for (let L = 整词最长字 + 1; L * 整词长单元最少遍 <= n; L++) {
    if (n % L) continue;
    const 词 = 字们.slice(0, L).join("");
    if (词.repeat(n / L) === 全) return !够(词);
  }
  // 英文按词：同一个（或同一对）单词反复，单元 ≤2 词
  const 词们 = (原.replace(链接, " ").match(单词) ?? []).map((w) => w.toLowerCase());
  if (词们.length >= 2 && 词们.join("") === 全) {
    for (let P = 1; P <= 整词最长词 && P * 2 <= 词们.length; P++) {
      if (词们.length % P) continue;
      const 单元 = 词们.slice(0, P);
      if (词们.every((w, i) => w === 单元[i % P])) return !够(单元.join(" "));
    }
    // 238 乙2：3 词以上的长单元（follow up client 四遍）：同样要重复 ≥3 遍、一遍不够门槛
    for (let P = 整词最长词 + 1; P * 整词长单元最少遍 <= 词们.length; P++) {
      if (词们.length % P) continue;
      const 单元 = 词们.slice(0, P);
      if (词们.every((w, i) => w === 单元[i % P])) return !够(单元.join(" "));
    }
  }
  return false;
}

/** ① 同一个字反复凑字数：去杂后只有一种字（至少 2 个），或英文只是同一个单词反复 */
function 反复凑字(原: string): boolean {
  const s = 去杂(原);
  if ([...s].length >= 2 && new Set(s).size === 1) return true;
  const 词们 = (原.replace(链接, " ").match(单词) ?? []).map((w) => w.toLowerCase());
  // 去掉这个词的所有出现后，不剩任何字母 / 汉字 / 数字才算凑字（中文正文里夹同一个英文缩写不算）
  return 词们.length >= 2 && 词们.every((w) => w === 词们[0]) && !s.split(词们[0]).join("").replace(/[^\p{L}\p{N}]/gu, "");
}

/** ③ 24 小时内和自己上一条一字不差：调用方保证 上一条 是同一作者、同一客户、更早的那条沟通（不含任务、提醒、同号留痕、已删）；只比首尾空白以外的字 */
export const 重复判定小时 = 24;
export function 是重复上一条(内容: string | null | undefined, 上一条: { 内容: string | null | undefined; 时刻: Date } | null | undefined, 本条时刻: Date): boolean {
  const 本 = (内容 ?? "").trim();
  if (!本 || !上一条) return false;
  if ((上一条.内容 ?? "").trim() !== 本) return false;
  const 差 = 本条时刻.getTime() - 上一条.时刻.getTime();
  return 差 >= 0 && 差 <= 重复判定小时 * 3600_000;
}

/** 老的判定（一期）：空、太短、只有占位词、只有链接。二期的三条在它后面 */
function 老无效原因of(内容: string | null | undefined, 选: 沟通判定选项): 无效沟通原因 | null {
  const 原 = (内容 ?? "").trim();
  if (!原 && 附件算有效(选)) return null;
  if (!原) return "空";
  const s = 去杂(原);
  const 门 = 门槛of(选);
  if (选.AI生成) return s.length > 0 ? null : !s && /(?:https?:\/\/|www\.)\S+/iu.test(原) ? "只有链接" : "太短";
  if (中文字数(原) < 门.字 && 英文单词数(原) < 门.词) {
    if (附件算有效(选)) return null;
    if (!s && /(?:https?:\/\/|www\.)\S+/iu.test(原)) return "只有链接";
    return 只有占位词(s, 选.占位词 ?? 默认占位词) ? "占位词" : "太短";
  }
  return 只有占位词(s, 选.占位词 ?? 默认占位词) ? "占位词" : null;
}

import { 去说话人 } from "@/lib/biz-core/tri-state-speaker";
export { 去说话人 };

/**
 * 一条沟通为什么不算有效沟通（和 有内容的沟通 同一套判定，算有效回 null）。拨钟、回满额度、保存后的提示、列表上的标、统计都认这一处。
 * 二期（P-沟通-16）：① 反复凑字 ② 只有敷衍短句 ③ 重复上一条（选.重复上一条 由调用方算好传入）。AI 起草的不按 ①②（以生成结果判），③ 照认
 */
/** 二期新加的三条：放行能存、不拦 */
export const 二期无效原因: readonly 无效沟通原因[] = ["凑字", "敷衍短句", "重复上一条", "整词重复"];
/** T-0532 软判定：规则判成这几种、又没有硬原因的，交 AI 语义复核（AI 只能把它们改有效；空 / 占位词 / 只有链接 / 重复上一条是硬判，不送 AI；太短另看 可送AI复核） */
export const AI复核原因们: readonly 无效沟通原因[] = ["凑字", "敷衍短句", "整词重复"];
/** 这一条沟通算不算在「短句送 AI」里：开着，且写入时间不早于启用时刻（词表没挂启用时刻的照开关算） */
export const 短句可送 = (词们: 判定词表, 写入: Date, 开着: boolean = 词们.短句送AI === true): boolean => 开着 && (!词们.短句起 || 写入.getTime() >= 词们.短句起.getTime());
/** 这条的原因能不能送 AI：软判定三种；太短要 短句送AI 开着，且至少 2 个中文字或 1 个英文词（1 个字、纯数字、纯表情不送） */
export function 可送AI复核(原因: 无效沟通原因, 内容: string | null | undefined, 短句送AI = false): boolean {
  if (AI复核原因们.includes(原因)) return true;
  const 原 = 内容 ?? "";
  return 短句送AI && 原因 === "太短" && [...去杂(原)].length >= 2 && (中文字数(原) >= 2 || 英文单词数(原) >= 1);
}
export function 无效沟通原因of(内容原: string | null | undefined, 选: 沟通判定选项 = {}): 无效沟通原因 | null {
  const 因 = 规则无效原因of(内容原, 选);
  // 重复上一条是硬门槛：同一条又贴一遍，AI 说它「认真」也不放行（审后修 1）
  if (!因 || 选.重复上一条 || 选.附件?.原文 !== undefined) return 因;
  // 太短只认 AI 明说认真；另三种 AI 没看成（未复核）也按有效
  const 结 = 选.附件?.AI复核;
  const 放行 = 因 === "太短" ? 结 === "有效" : AI复核原因们.includes(因) && (结 === "有效" || 结 === "未复核");
  return 放行 ? null : 因 === "太短" && 结 === "连续" ? "短句连续" : 因;
}
function 规则无效原因of(内容原: string | null | undefined, 选: 沟通判定选项 = {}): 无效沟通原因 | null {
  const 内容 = 去占位句(内容原); // 1217e：飞书「没读出文字，原件见附件」那句不算内容
  // 248：聊天原文附件在、文件读不到 = 算有效（宁可放过，不让一条正常沟通因纪要短被判无效）
  if (选.附件?.原文读不到 && !选.附件.原文?.trim()) return null;
  // 242-1：有聊天原文就只按原文判（E-1374：正文只放纪要，纪要变长变短都不改结果）；原文当普通文字判，聊天记录附件不再自动算有效
  if (选.附件?.原文 !== undefined) {
    const { 原文, ...余 } = 选.附件;
    return 规则无效原因of(去说话人(原文), { ...选, AI生成: false, 附件: { ...余, 聊天记录文件: false } });
  }
  // E-843：带录音 / 通话记录 / 转发的聊天记录文件直接算有效（复制文字 + 新录音也算），不再判凑字、敷衍、重复（审查必改 2）
  if (附件算有效(选)) return null;
  const 老 = 老无效原因of(内容, 选);
  if (老) return 老;
  const 首生效 = 首条生效(选);
  const 原 = (内容 ?? "").trim();
  const 二期 = 二期生效(选);
  if (二期 && !选.AI生成) {
    if (反复凑字(原)) return "凑字";
    if (只有占位词(去杂(原), 选.占位词?.敷衍 ?? 默认敷衍词)) return "敷衍短句";
  }
  // 整词重复（T-0460）：自己的启用时刻，不依赖二期开关；只判上线后写入的，更早的沟通不重判
  if (!选.AI生成 && 整词重复生效(选) && 整词重复(原, 门槛of(选))) return "整词重复";
  if (!二期) return 首生效 && 选.重复上一条 ? "重复上一条" : null; // E-843：复制不算跟着首条启用时刻走，不依赖二期开关
  return 选.重复上一条 ? "重复上一条" : null;
}

/**
 * E-864 历史沟通按新尺子：把词表上的首条启用时刻挪到最早，配合 写入 = 现在，让一条启用前写的沟通也按新门槛（10 字 / 5 词 / 附件 / 复制）判。
 * 只用来「看一眼」历史那条按新尺子够不够格（打标记），不改拨钟：拨钟照旧按 有内容的沟通 的老判定。没启用新门槛（词表上没首条）= null
 */
export function 新尺子词表(表: 判定词表 | undefined): 判定词表 | null {
  const 首 = 表?.首条;
  // 只带首条新门槛：不带二期规则（凑字、敷衍短句），历史沟通不按二期回溯
  return 首 && 表 ? 挂词表属性([...表], "首条", { 起: new Date(0), 字: 首.字, 词: 首.词 }) : null;
}
/** 历史沟通按新尺子不算的原因 + 新门槛的字数（「太短」要说新门槛的 10 个字，不是老的 4 个字） */
export type 历史不算 = { 原因: 无效沟通原因; 字: number };
/** 历史沟通不算的那一句（提醒、客户详情状态段、留痕共用；原因文字复用新尺子判定返回的原因 + 无效原因话，「太短」按新门槛字数说） */
export const 历史不算原因话 = (h: 历史不算): string => (h.原因 === "太短" ? `不足 ${h.字} 个字` : 无效原因话[h.原因]);
/** 发给负责人本人写「你上次记的沟通…」，发给上级 / 总管理写「负责人上次记的沟通…」 */
export const 历史不算话 = (h: 历史不算, 给本人 = true): string => `${给本人 ? "你" : "负责人"}上次记的沟通达不到有效沟通记录的标准（${历史不算原因话(h)}），${给本人 ? "补一条即可" : "需补一条"}`;

/** 算不算有效沟通（T1 / T2）：拨钟、回满额度都用它 */
export function 有内容的沟通(内容: string | null | undefined, 选: 沟通判定选项 = {}): boolean {
  return 无效沟通原因of(内容, 选) === null;
}
/** 前端那句轻提示（C12）：原因不同措辞略调 */
export const 短沟通话: Record<无效沟通原因, string> = {
  空: "已保存。这条没有文字，不计入有效沟通，不会重置回收倒计时",
  只有链接: "已保存。这条只有链接、没有文字，不计入有效沟通，不会重置回收倒计时",
  占位词: "已保存。这条只有「跟进」「已联系」这类占位词，不计入有效沟通，不会重置回收倒计时",
  太短: "已保存。这条太短，不计入有效沟通，不会重置回收倒计时",
  // 二期（P-沟通-16）：醒目那句原话放在最后，前端用 warning 级提示单独弹
  凑字: `已保存。这条是同一个字反复凑字数。${醒目无效话}`,
  敷衍短句: `已保存。这条只有「好的」「收到」这类敷衍短句。${醒目无效话}`,
  重复上一条: `已保存。这条和你 24 小时内的上一条一字不差。${醒目无效话}`,
  整词重复: `已保存。这条是同一个词反复凑字数。${醒目无效话}`, 短句连续: `已保存。${短句连续话}`,
};
/**
 * 超时未跟进计时中的线索上，负责人本人记了一条无效沟通（E-259）：保存后那句提示，不看三态开关（超时转不管三态开着没有都按同一判定）。
 * 三态那句（短沟通话）同时成立时只出这一句
 */
export const 超时短沟通话 = (k: 无效沟通原因): string => `已保存。这条${无效原因话[k]}，不算有效沟通，超时未跟进的计时不会停；请补一条写清沟通内容的记录`;
/**
 * 保存动作回来的结果里有「超时短沟通」（E-259）就给超时那句，否则有「短沟通」给三态那句（客户端拿去就地提示），都没有回 null。
 * 记沟通的入口（客户详情速记 / 记跟进、项目页、完成计划、回收预警、首页 AI 卡）都认这一处
 */
const 取原因 = (r: unknown, 键: "超时短沟通" | "短沟通" | "未计入"): 无效沟通原因 | null => {
  const k = r && typeof r === "object" && 键 in r ? (r as Record<string, unknown>)[键] : null;
  return typeof k === "string" && k in 短沟通话 ? (k as 无效沟通原因) : null;
};
/** 字数不够、这条真排了 AI 看意思（T-1384，回包带 AI复核中）时的两句：三态那支、超时计时中那支 */
export const AI看意思提示 = { 三态: "已保存。字数不够，AI 正在看意思，几秒后刷新看结果。", 超时: "已保存。字数不够，AI 正在看意思，几秒后刷新看结果。AI 判算之前，超时未跟进的计时不会停。" } as const;
const AI在看 = (r: unknown, k: 无效沟通原因): boolean => k === "太短" && (r as { AI复核中?: unknown }).AI复核中 === true;
export const 短沟通话of = (r: unknown): string | null => {
  const 超时 = 超时短沟通话of(r);
  if (超时) return 超时;
  const 三态 = 取原因(r, "短沟通");
  return 三态 ? (AI在看(r, 三态) ? AI看意思提示.三态 : 短沟通话[三态]) : null;
};
/**
 * 只取超时那句（E-259）：回收预警「记一条沟通」用——那一行旁边是项目超时回收的「还剩 N 天」，它看客户最近跟进时间、短沟通照样更新，
 * 三态那句「不会重置回收倒计时」放在这里会误导，所以不出；没有「超时短沟通」回 null
 */
export const 超时短沟通话of = (r: unknown): string | null => {
  const 超时 = 取原因(r, "超时短沟通");
  return 超时 ? (AI在看(r, 超时) ? AI看意思提示.超时 : 超时短沟通话(超时)) : null;
};

/** 保存结果里带的「已存但不算有效」原因（弹窗用，T-0460）：只认二期三条 + 整词重复，一期那几条（太短等）照旧只出一行轻提示 */
export const 未计入of = (r: unknown): 无效沟通原因 | null => {
  const k = 取原因(r, "超时短沟通") ?? 取原因(r, "短沟通") ?? 取原因(r, "未计入");
  return k && 二期无效原因.includes(k) ? k : null;
};

/** 跟进任务、跟进提醒（TASK / REMIND）不算沟通：不判有没有意义、不拦（reply-notice.ts 不是沟通的类型 同一份） */
export const 不算沟通的类型: readonly string[] = ["TASK", "REMIND"];
/** 一期拦的只有这两种：没有文字、太短（客户「无意义不能提交」，一期先落「不足 4 字不能提交」）；占位词、只有链接照存，只给一行轻提示 */
const 一期拦的: readonly 无效沟通原因[] = ["空", "太短"];
export const 没联系上短句话 = "没联系上，字数不够也能存，不算有效沟通"; export type 沟通意义判定 = { /** 字数不够、先存下等 AI 看 */ 待看?: boolean; /** 按没联系上记的短句：放行、不送 AI */ 没联系上?: boolean;
  /** 判为无意义：开关开着时不能保存（服务端 沟通无意义挡 拦，记沟通的框里就地说） */
  无意义: boolean;
  /** 不算有效沟通的原因（含不拦的占位词、只有链接）；算有效 / 不是沟通 = null */
  种: 无效沟通原因 | null;
  /** 太短时还差几个中文字（英文写满 2 个单词也行） */
  还差: number;
  /** 这条适用的门槛（字数、词数）：提示里写「不足 N 个字」用，老沟通 / 没启用 = 4 / 2 */
  门?: { 字: number; 词: number };
};
/**
 * 记沟通的「有没有意义」判定（F-052）：所有记沟通的入口（客户速记 / 记跟进、项目页、完成计划、回收预警、首页 AI 卡、手机网页）
 * 保存前都走这一个函数，服务端（沟通无意义挡）再判一遍。
 *   - 一期判据沿用 无效沟通原因of：去掉空白、标点、表情、数字、链接后中文不足 4 个字且英文不足 2 个单词 = 无意义（空的同样）；
 *     只有占位词、只有链接的照存（不拦），只说一句不算有效沟通
 *   - **判据第二期换成按意义判**（AI，中转站 DeepSeek V4 Flash）：只换这个函数里面，入口不动
 *   - 跟进任务 / 提醒、同号再次录入的系统留痕不判（返回不是无意义）；导入、飞书 / 钉钉同步不走记沟通的入口，不拦
 *   - AI 解析出来的同样只量内容本身（不认 AI生成；拨钟那边 有内容的沟通 的 AI生成 有字即有效不动）
 */
export type 意义判定选项 = { /** 这次按没联系上记（T-1372）：只放过「太短」 */ 没联系上?: boolean; 占位词?: 判定词表; 标题?: string | null; 重复上一条?: boolean; 敷衍词?: readonly string[]; 门槛?: { 字: number; 词: number } | null; 附件?: 沟通附件; /** 短句先存下、交 AI 看意思（T-1384）：开关开着且 AI 配好了才传 true */ 短句送AI?: boolean; /** 整词重复已启用（服务端读到了启用时刻，客户端拿到这个布尔）：填写时灰字就提示 */ 整词已启用?: boolean; /** AI 已配置（getLlmConfig 有值）：软无效才说「保存后由 AI 复核」；没配置照旧说「不算」 */ AI已配置?: boolean };
export function 判沟通无意义(内容: string | null | undefined, 类型: string | null | undefined, 选: 意义判定选项 = {}): 沟通意义判定 {
  const 不判: 沟通意义判定 = { 无意义: false, 种: null, 还差: 0 };
  if (类型 && 不算沟通的类型.includes(类型)) return 不判;
  if (是同号留痕(选.标题)) return 不判;
  // 只量内容本身：不认 AI生成（AI 解析出来的照最后存进去的内容判，F-052 审查）
  // 客户端拿到的占位词和敷衍词是两个分开的数组（JSON 带不过数组上挂的属性），这里并起来；
  // ③ 重复上一条只有服务端查得到上一条，客户端不判（选.重复上一条 只有服务端传）
  // 客户端拿到敷衍词 = 服务端读到了二期启用时刻（读沟通判定须知 没启用时不带敷衍词）：这里补一个「早就启用」的时刻，让新三条（凑字、敷衍短句）在填写时就提示；
  // 没带敷衍词 = 二期未启用，新三条不判
  let 词表 = 选.敷衍词 ? 挂词表属性(带敷衍词(选.占位词, 选.敷衍词), "二期起", new Date(0)) : 选.占位词;
  // E-843：客户端拿到新门槛 = 服务端读到了首条启用时刻，这里补一个「早就启用」的时刻（同二期那条处理），填写时就按新门槛提示
  if (选.门槛) 词表 = 抄词表(词表, { 起: new Date(0), 字: 选.门槛.字, 词: 选.门槛.词 });
  if (选.整词已启用) 词表 = 挂词表属性(抄词表(词表), "整词起", new Date(0)); // 审后修 5：和二期同一做法，补一个「早就启用」的时刻
  const 门 = 门槛of({ 占位词: 词表 });
  const 种 = 无效沟通原因of(内容, { 占位词: 词表, 重复上一条: 选.重复上一条, 附件: 选.附件 });
  if (!种) return 不判;
  if (选.没联系上 && 种 === "太短" && 可送AI复核(种, 内容, true)) return { 无意义: false, 种, 还差: 0, 门, 没联系上: true }; const 待看 = 短句待看(种, 内容, 选); return { ...(待看 ? { 待看 } : {}), 无意义: !待看 && 一期拦的.includes(种) && (内容 ?? "").trim() !== 没读出占位句, 种, 还差: 种 === "太短" ? Math.max(1, 门.字 - 中文字数((内容 ?? "").trim())) : 0, 门 };
}
/** 字数不够、保存后交 AI 看意思（T-1384），和送不送同一把尺 */ const 短句待看 = (种: 无效沟通原因, 内容: string | null | undefined, 选: 意义判定选项): boolean => 选.短句送AI === true && 种 === "太短" && 可送AI复核(种, 内容, true) && !选.重复上一条 && !选.附件?.AI复核 && 选.附件?.原文 === undefined; export const 短句待看话 = "字数不够，保存后由 AI 看意思，写了实事就算";
/** 太短那半句：「不足 4 个字，还差 2 个字」（带一个英文单词的补「或写满 2 个英文单词」） */
const 太短半句 = (内容: string | null | undefined, 判: 沟通意义判定): string =>
  `不足 ${判.门?.字 ?? 有效沟通最少字数} 个字，还差 ${判.还差} 个字${英文单词数(内容 ?? "") > 0 ? `（或写满 ${判.门?.词 ?? 有效沟通最少单词} 个英文单词）` : ""}`;
/**
 * 填写时内容框下面那一行（F-052）：空内容、算有效、不是沟通的回 null。
 * 拦 = 组织开关「无意义沟通不能保存」开着：无意义的说「不能保存」；关着照旧只说不算有效沟通
 */
export function 沟通意义提示(内容: string | null | undefined, 类型: string | null | undefined, 选: 意义判定选项 & { 拦: boolean }): string | null {
  // 空内容不说：只有空白 / 零宽字符（\u200b、\ufeff 这类，trim 去不掉）的同空，和框上「请填写沟通内容」同一条 hasVisibleText（11-26）
  if (!hasVisibleText(内容)) return null;
  const 判 = 判沟通无意义(内容, 类型, 选);
  if (!判.种) return null; if (判.待看) return 短句待看话; if (判.没联系上) return 没联系上短句话;
  const 原因 = 判.种 === "太短" ? 太短半句(内容, 判) : 无效原因话[判.种];
  return 判.无意义 && 选.拦 ? `这样写会被判为无意义，不能保存：${原因}` : `${原因}，不算有效沟通`;
}
/** 服务端拦下时回的那句（保存键上浮着）：同填写时那行 */
export const 无意义不能存话 = (内容: string | null | undefined, 判: 沟通意义判定): string =>
  `这样写会被判为无意义，不能保存：${判.种 === "太短" ? 太短半句(内容, 判) : 无效原因话[判.种 ?? "空"]}。请写清沟通内容`;

/** 这条沟通拨不拨钟（T1：和回满额度同源，无效沟通对客户状态一律不生效） */
export function 拨钟的沟通(内容: string | null | undefined, 选: 沟通判定选项 = {}): boolean {
  return 有内容的沟通(内容, 选);
}

/** 词表规整：去杂、去重、去空，每个最多 20 字、最多 100 个；不是数组当没存 */
export function 规整占位词(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const 出: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") continue;
    const w = 去杂(x.trim());
    if (w && 字数(w) <= 20 && !出.includes(w)) 出.push(w);
    if (出.length >= 100) break;
  }
  return 出;
}

export type 钟上额度 = { holdCount: number; holdDays: number; quotaResetDay: string | null };

/**
 * 额度回满（M-公海-38）：最近一条有内容的沟通日晚于额度上次重置日 → 次数、合计天数一起清零（回满），重置日记成那天。
 * 没有新的沟通、或同一天已经回满过 → 原样。回满了没有看 回满
 */
export function 额度回满(钟: 钟上额度, 最近有内容沟通日: string | null): 钟上额度 & { 回满: boolean } {
  if (!最近有内容沟通日 || (钟.quotaResetDay !== null && 最近有内容沟通日 <= 钟.quotaResetDay)) return { ...钟, 回满: false };
  return { holdCount: 0, holdDays: 0, quotaResetDay: 最近有内容沟通日, 回满: true };
}

/**
 * 一条有效沟通（额度重置判定用）：生效日（上海日）、写入时刻（第一次被判为有效的时刻，EntFollowUpFirstValid，没有按建的时刻；防「先存无效、后改有效」倒补）。
 * 随建项目：这条是建哪个项目的同一次操作带出的首条沟通（FollowUpProject.withProjectCreate），而且建的时候就有效；不是 / 后来才改成有效的不填
 */
export type 额度候选沟通 = { 日: string; 写: Date; 随建项目?: string | null };
/** 钟上的一次动静（不是沟通的：建项目、换节点、算数的换负责人）：上海日、发生时刻（这几样都是当时写的，发生时刻就是写入时刻）；项目上的（建项目、换节点）带项目 id */
export type 动静事件 = { 日: string; 时: Date; 项目?: string };

/**
 * 继续持有额度、暂缓回收次数按哪天重置（M-公海-54，客户 11-12 更正）：同一位客户当天只重置一次。
 *   - 实时记的有效沟通（生效日和它第一次被判为有效的时刻是同一个北京日；事后改字、挂接联系人这些改动不改变它是实时记的）：重置——不管当天是不是已经有建项目、换节点这些动静；
 *     当天几条有效沟通结果都一样（重置日就是那天），按事实现算天然只算一次。建档向导 / 新建项目 / 线索转项目带出的首条沟通同样按有效沟通判，
 *     占位文案不算有效、不重置；建项目和它带的首条沟通合起来就是那一天的一次
 *   - 补录的旧沟通（生效日早于首次有效那天）：生效日严格晚于首次有效之前的「当前最近动静日」（钟的归零日：起算日、建项目、换节点、
 *     算数的换负责人）才重置，同一天不算。「先存无效、过后改成有效」按改的那一刻算，也走这一条，倒补不了
 *   - 建项目带出的首条沟通补录了早日期（新建项目、建档向导、线索转项目同一次操作里，沟通日期填了昨天或更早）：建项目 + 首条沟通合计 1 次，
 *     同一次操作里先写下的这个项目自己的动静（建项目、首个节点）不算挡它的动静——只认这条沟通所挂项目（随建项目）在它写下之前的动静，
 *     这个项目写这条沟通之前还不存在，所以那几条一定是同一次操作写的；别的项目、换负责人照样挡。不用时间余量近似
 *   - 起算日（含）之前的一律不算
 *   - M-公海-54：只建项目、只换节点只推钟、不重置次数（客户 11-12 确认：动钟和动次数是两套条件，动次数只认有效沟通和公海领取 / 分配）
 * 按事实算、不存决定：撤销 / 删了那条沟通，下次算就没有它，额度和次数回到没记它时的样子。
 * 候选按生效日倒排，取第一条算数的。更早的有效沟通不必单列：它要是不早于候选又在候选之前写，它自己会先被选中（同一天结果一样），
 * 它要是没算数，挡它的那次动静也挡候选
 */
export function 额度沟通日of(候选们: readonly 额度候选沟通[], 事件们: readonly 动静事件[], 起算日: string | null): string | null {
  for (const c of 候选们) {
    if (起算日 && c.日 <= 起算日) return null;
    if (c.日 === beijingDay(c.写)) return c.日;
    if (事件们.some((e) => e.日 >= c.日 && e.时.getTime() < c.写.getTime() && !(c.随建项目 && e.项目 === c.随建项目))) continue;
    return c.日;
  }
  return null;
}

/** 状态留痕的一行（读库时取这几列） */
export type 留痕行 = { 日: string; fromState: string | null; toState: string; via: string; reason: string | null; holdDays: number | null };

/** 留痕里的继续持有（本人点 / 上级代选 / 待回收时条线总管理、系统管理员写理由、带顺延天数、在沉睡或待回收轮） → 算三态() 要的推后记录，按日子先后 */
export function 留痕转推后(行们: readonly 留痕行[]): 推后记录[] {
  return 行们
    .filter((x) => (x.via === 留痕方式.本人 || x.via === 留痕方式.上级代选 || x.via === 留痕方式.总管理代选) && x.holdDays !== null && x.holdDays > 0 && (x.fromState === "沉睡" || x.fromState === "待回收"))
    .map((x) => ({ 日: x.日, 轮: x.fromState as "沉睡" | "待回收", 天数: x.holdDays!, ...(x.via !== 留痕方式.本人 ? { 代选: true } : {}) }))
    .sort((a, b) => a.日.localeCompare(b.日));
}

/** 最近一次「暂缓回收」裁决的日子（算三态() 的 暂缓回收日）；没有 null */
export function 最近暂缓回收日(行们: readonly 留痕行[]): string | null {
  let 最 = null as string | null;
  for (const x of 行们) if (x.via === 留痕方式.总管理裁决 && (x.reason ?? "").startsWith(暂缓回收) && (最 === null || x.日 > 最)) 最 = x.日;
  return 最;
}

/** 这位客户被三态自动收回过几次（留痕 toState = 公海、方式自动），M-公海-28 第 2 次起抄原负责人的直属上级 */
export const 自动收回次数 = (行们: readonly 留痕行[]): number => 行们.filter((x) => x.toState === "公海" && x.via === 留痕方式.自动 && (x.reason ?? "").includes(自动进公海说法)).length;
/** 三态自动进公海那一行理由里一定有的一句（tri-state-db.ts 三态进公海理由）；手动放进公海后夜扫标掉的那行没有它 */
export const 自动进公海说法 = "自动进客户公海";

/** T11：额度上次重置（起，不含那天）以后裁决过几次暂缓回收；起 = null 数全部 */
export const 暂缓回收次数 = (行们: readonly 留痕行[], 起: string | null): number =>
  行们.filter((x) => x.via === 留痕方式.总管理裁决 && (x.reason ?? "").startsWith(暂缓回收) && (起 === null || x.日 > 起)).length;

/** T12：负责人停用、客户还挂在他名下，标「待交接」那一行的理由（进离职交接看板 /projects/handover，超 15 个工作日或 30 天推系统管理员） */
export const 待交接理由 = "负责人账号已停用，客户标待交接、进离职交接队列";


/**
 * E-843 / E-848 实时状态条：沟通框下面那一行「当前这条算不算首条有效沟通」。前端边写边判、服务端保存后固化，**同一个函数**。
 * 只服务「算不算有效」，不打质量分。不算时给一句原因。版本 = 门槛版本（写进固化记录，事后看得出按什么判的）
 */
export type 首条状态 = { 算: boolean; /** 字数不够，等 AI 看 */ 待看?: boolean; 话: string; 原因: string | null; 种: 无效沟通原因 | null; 版本: string };
export const 首条状态版本 = (门: { 字: number; 词: number } | null | undefined): string => `E843-v1 ${门?.字 ?? 有效沟通最少字数}字/${门?.词 ?? 有效沟通最少单词}词`;
export function 首条状态of(内容: string | null | undefined, 类型: string | null | undefined, 选: 意义判定选项 & { AI生成?: boolean; 写入?: Date | number | string | null } = {}): 首条状态 {
  // 门槛 / 敷衍词 → 词表的拼法同 判沟通无意义（客户端拿到的是拆开的数组）
  let 词表 = 选.敷衍词 ? 挂词表属性(带敷衍词(选.占位词, 选.敷衍词), "二期起", new Date(0)) : 选.占位词;
  if (选.门槛) 词表 = 抄词表(词表, { 起: new Date(0), 字: 选.门槛.字, 词: 选.门槛.词 });
  if (选.整词已启用) 词表 = 挂词表属性(抄词表(词表), "整词起", new Date(0));
  const 门 = 门槛of({ 占位词: 词表, 写入: 选.写入 });
  const 版本 = 首条状态版本(门);
  if (类型 && 不算沟通的类型.includes(类型)) return { 算: false, 话: "这是任务 / 提醒，不是沟通，不算", 原因: "不是沟通", 种: null, 版本 };
  const 基 = { 占位词: 词表, AI生成: 选.AI生成, 重复上一条: 选.重复上一条, 写入: 选.写入 };
  const 种 = 无效沟通原因of(内容, { ...基, 附件: 选.附件 });
  if (!种) {
    if (无效沟通原因of(内容, 基)) return { 算: true, 话: 选.附件?.聊天记录文件 && !选.附件.录音通话 ? "已带转发聊天记录 ✓" : "已带录音 / 通话记录 ✓", 原因: null, 种: null, 版本 };
    return { 算: true, 话: "当前这条：算有效 ✓", 原因: null, 种: null, 版本 };
  }
  const 差 = Math.max(1, 门.字 - 中文字数((内容 ?? "").trim()));
  const 话 = 种 === "太短" ? `还差 ${差} 个字，暂不算${英文单词数(内容 ?? "") > 0 ? `（或写满 ${门.词} 个英文单词）` : ""}`
    : 种 === "占位词" ? "这是占位词，不算"
    : 种 === "空" && 选.附件?.图片 ? `只有截图、还没写字：还差 ${差} 个字，暂不算（截图要配够字数，或带录音、通话记录、转发的聊天记录文件）`
    : 种 === "空" ? "还没写内容，暂不算（可带录音、通话记录或转发的聊天记录文件）"
    : 种 === "只有链接" ? "只有链接、没有文字，不算"
    : 种 === "凑字" ? "同一个字反复凑数，不算"
    : 种 === "整词重复" ? "同一个词反复凑数，不算"
    : 种 === "敷衍短句" ? "只有「好的」「收到」这类敷衍短句，不算"
    : "和同客户上一条一字不差（复制），不算";
  if (短句待看(种, 内容, 选)) return { 算: false, 待看: true, 话: 短句待看话, 原因: 话.replace(/，暂不算.*$/, ""), 种, 版本 }; const 软 = !!选.AI已配置 && AI复核原因们.includes(种) && !选.附件?.AI复核 && !选.重复上一条 && 选.附件?.原文 === undefined; // T-0532：软判定保存后交 AI 复核，输入时只说「保存后由 AI 复核」；重复上一条（硬门槛）和按飞书原文判的（E-1374 纪要不能绕过原文）不送 AI，不说由 AI 复核
  return { 算: false, 话: 软 ? 话.replace(/，不算$/, "，保存后由 AI 复核") : 话, 原因: 话.replace(/，暂不算.*$|，不算$/, ""), 种, 版本 };
}
