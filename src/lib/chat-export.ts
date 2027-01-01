/**
 * WhatsApp 导出的聊天记录（T-1293）：苹果「[日期 时刻] 名: 话」、安卓「日期, 时刻 - 名: 话」→ 和微信包同一种消息结构。
 * 正文是不可信内容，进提示词前照样加围栏（wechat-zip 的 围住聊天）。
 * 纯函数、不碰库、不看时钟：分不清日月时只跟传进来的收到时间比。页面和服务端都能引。
 */
import type { 微信条 } from "./wechat-zip";

/** WhatsApp 压缩包里的聊天文件名：苹果 _chat.txt，其余带 WhatsApp 字样的 txt */
export const 是WhatsApp文本名 = (名: string): boolean => 名 === "_chat.txt" || /whatsapp.*\.txt$/i.test(名);

const 净 = (s: string) => s.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/[\u00a0\u202f]/g, " ");

const 午 = "([ap]\\.?\\s?m\\.?|凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)";
const 日 = "(\\d{1,4})[/.\\-年](\\d{1,2})[/.\\-月](\\d{1,4})日?";
const 时 = `(?:${午}\\s*)?(\\d{1,2}):(\\d{2})(?::\\d{2})?(?:\\s*${午})?`;
const 苹果头 = new RegExp(`^\\[${日}[,，]?\\s*${时}\\]\\s?(.*)$`, "i");
const 安卓头 = new RegExp(`^${日}[,，]?\\s*${时}\\s+[-–]\\s+(.*)$`, "i");
const 认头 = (行: string) => 苹果头.exec(行) ?? 安卓头.exec(行);
export const 是消息头 = (行: string): boolean => !!认头(净(行));

/** 「名: 话」。只按半角冒号加空格（或行末冒号）切：名字里的全角冒号、没空格的冒号不切 */
const 名话 = /^(.{1,80}?):(?: (.*))?$/;

const 系统话 = /^(messages (and calls|you send|to this).{0,60}end-to-end encrypt|(消息|信息|发给|发送).{0,30}端到端加密|your security code .{0,60}changed|.{0,40}安全(代)?码.{0,10}(更改|改变|变更))/i;
const 省略媒体 = /^(<\s*(media omitted|媒体(文件)?已省略|已省略媒体(文件)?|省略媒体(文件)?)\s*>|已省略媒体(文件)?|媒体(文件)?已省略|(image|video|audio|sticker|gif|document|contact card) omitted|(图片|照片|图像|视频|音频|语音|贴图|贴纸|动图|文档|联系人名片)已省略)$/i;
const 带附件 = [/^<\s*(?:attached|附件)\s*[:：]\s*([^>]+)>$/i, /^(.+?\.[A-Za-z0-9]{2,5})\s*[(（](?:file attached|文件附件|附件|已附加文件)[)）]$/i];

const 类of = (名: string): "图片" | "视频" | "文件" =>
  /\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(名) ? "图片" : /\.(mp4|mov|m4v|avi|mkv|3gp)$/i.test(名) ? "视频" : "文件";

/** 是不是 WhatsApp 导出：第一行就得是消息头（导出都这样），且有带发言人的行 */
export function 像WhatsApp(文: string): boolean {
  const 行 = 净(文.slice(0, 20000)).split(/\r?\n/).filter((l) => l.trim());
  if (!行.length || !认头(行[0])) return false;
  return 行.some((l) => {
    const m = 认头(l);
    return !!m && 名话.test(m[8]);
  });
}

type 序 = "日月" | "月日";
const 两 = (n: number | string) => String(n).padStart(2, "0");
const 年 = (n: string) => (n.length <= 2 ? 2000 + Number(n) : Number(n));
function 定日期(a: string, b: string, c: string, 序: 序): string {
  if (a.length === 4) return `${a}-${两(b)}-${两(c)}`;
  const [d, m] = 序 === "日月" ? [a, b] : [b, a];
  return `${年(c)}-${两(m)}-${两(d)}`;
}

/** 日和月谁在前：全文出现大于 12 的数就定了；定不了取「不晚于收到日、离收到日最近」的那种，记存疑 */
function 定序(头们: RegExpExecArray[], 收到日: string): { 序: 序; 存疑: boolean } {
  const 后年 = 头们.filter((m) => m[1].length !== 4);
  if (!后年.length) return { 序: "日月", 存疑: false };
  if (后年.some((m) => Number(m[1]) > 12)) return { 序: "日月", 存疑: false };
  if (后年.some((m) => Number(m[2]) > 12)) return { 序: "月日", 存疑: false };
  if (后年.every((m) => m[1] === m[2])) return { 序: "日月", 存疑: false };
  if (!收到日) return { 序: "日月", 存疑: true };
  const 最晚 = (序: 序) => 后年.map((m) => 定日期(m[1], m[2], m[3], 序)).sort().at(-1)!;
  const [甲, 乙] = [最晚("日月"), 最晚("月日")];
  const 甲行 = 甲 <= 收到日;
  const 乙行 = 乙 <= 收到日;
  const 序 = 甲行 !== 乙行 ? (甲行 ? "日月" : "月日") : (甲行 ? 甲 >= 乙 : 甲 <= 乙) ? "日月" : "月日";
  return { 序, 存疑: true };
}

function 定钟(时数: string, 分: string, 午字: string | undefined): string {
  let h = Number(时数);
  const w = (午字 ?? "").toLowerCase();
  if (/^p|下午|傍晚|晚上/.test(w) && h < 12) h += 12;
  else if (/中午/.test(w) && h < 11) h += 12;
  else if ((/^a|凌晨|清晨|早上|上午/.test(w) || w === "晚上") && h === 12) h = 0;
  return `${两(h)}:${分}`;
}

/** 只把每条消息头上的日期时刻换成「年-月-日 时:分」，别的字、别的行一个不动（粘贴的聊天里可能夹着本人自己写的话） */
export function 只改消息头日期(文: string, 收到时间: string): { 文: string; 日期存疑: boolean } {
  const 行 = 文.split(/\r?\n/);
  const 头们 = 行.map((l) => 认头(净(l)));
  const { 序, 存疑 } = 定序(头们.filter((m): m is RegExpExecArray => !!m), 收到时间.slice(0, 10));
  const 新 = 行.map((l, i) => {
    const m = 头们[i];
    return m ? `${定日期(m[1], m[2], m[3], 序)} ${定钟(m[5], m[6], m[4] ?? m[7])} - ${m[8]}` : l;
  });
  return { 文: 新.join("\n"), 日期存疑: 存疑 };
}

/** 名字是个号码（没存进通讯录的人）：只留尾号，免得被当成客户号码写进资料 */
function 发言人(名: string): string {
  const s = 名.replace(/^~\s*/, "").trim();
  return /^\+?[\d\s\-()]{7,}$/.test(s) ? `未存号码的人（尾号 ${s.replace(/\D/g, "").slice(-4)}）` : s;
}

export function 解析WhatsApp(文: string, 有附件: (名: string) => boolean, 收到时间 = ""): { 条: 微信条[]; 日期存疑: boolean } {
  const 行 = 净(文).split(/\r?\n/);
  const 头们 = 行.map(认头);
  const { 序, 存疑 } = 定序(头们.filter((m): m is RegExpExecArray => !!m), 收到时间.slice(0, 10));
  const 块: { 谁: string; 时间: string; 体: string[] }[] = [];
  let 当前: (typeof 块)[number] | null = null;
  for (let i = 0; i < 行.length; i++) {
    const m = 头们[i];
    if (!m) {
      当前?.体.push(行[i]);
      continue;
    }
    const s = 名话.exec(m[8]);
    // 没有发言人的是系统提示（加密说明、进群退群），连它的续行一起丢
    if (!s || 系统话.test((s[2] ?? "").trim())) {
      当前 = null;
      continue;
    }
    当前 = { 谁: 发言人(s[1]), 时间: `${定日期(m[1], m[2], m[3], 序)} ${定钟(m[5], m[6], m[4] ?? m[7])}`, 体: [s[2] ?? ""] };
    块.push(当前);
  }
  const 条: 微信条[] = [];
  for (const { 谁, 时间, 体 } of 块) {
    const [首 = "", ...余] = 体;
    let 话 = 体.join("\n").trim();
    const 附名 = 带附件.map((r) => r.exec(首.trim())?.[1]?.trim()).find(Boolean);
    if (附名) {
      if (有附件(附名)) 条.push({ 谁, 时间, 类: 类of(附名), 文: "", 文件: 附名.normalize("NFC") });
      else 条.push({ 谁, 时间, 类: "其他", 文: "[附件]" });
      话 = 余.join("\n").trim();
    } else if (省略媒体.test(首.trim())) {
      条.push({ 谁, 时间, 类: "其他", 文: "[附件]" });
      话 = 余.join("\n").trim();
    }
    if (话) 条.push({ 谁, 时间, 类: "文字", 文: 话 });
  }
  return { 条, 日期存疑: 存疑 };
}

/** 聊天太长：按整行留最近的部分（一行一条的拼文），切掉处前面最近的日期分隔行补回来 */
export function 留最近(文: string, 上限: number): { 文: string; 条数?: number } {
  if (文.length <= 上限) return { 文 };
  const 行 = 文.split("\n");
  let 起 = 行.length;
  let 长 = 0;
  while (起 > 0 && 长 + 行[起 - 1].length + 1 <= 上限 - 20) 长 += 行[--起].length + 1;
  const 留 = 行.slice(起);
  if (!留.length) return { 文: 文.slice(-上限), 条数: 1 };
  const 条数 = 留.filter((l) => !l.startsWith("—— ")).length;
  const 日行 = 行.slice(0, 起).findLast((l) => l.startsWith("—— "));
  return { 文: [...(日行 && !留[0].startsWith("—— ") ? [日行] : []), ...留].join("\n"), 条数 };
}

export const 太长话 = (n: number) => `聊天太长，只看了最近的 ${n} 条`;
export const 日期存疑话 = "聊天里的日期分不清哪个是日、哪个是月，请核对日期";
/** 飞书卡和首页回话共用的提示：只看了最近 上限 字以内的；日月分不清请人核对 */
export const 聊天提示 = (文: string, 上限: number, 日期存疑?: boolean): { 提示?: string } => {
  const n = 留最近(文, 上限).条数;
  const 话 = [...(n ? [太长话(n)] : []), ...(日期存疑 ? [日期存疑话] : [])].join("；");
  return 话 ? { 提示: 话 } : {};
};

/** 带上来的原始聊天文件超长：从某条消息头起留最近的部分。不是聊天记录返回 null（照旧留开头） */
export function 原文留最近(文: string, 上限: number): string | null {
  const 是头 = 像WhatsApp(文) ? (l: string) => !!认头(净(l)) : /^\s*·/.test(文) ? (l: string) => l.startsWith("·") : null;
  if (!是头) return null;
  const 行 = 文.split("\n");
  let 起 = 行.length;
  let 长 = 0;
  while (起 > 0 && 长 + 行[起 - 1].length + 1 <= 上限 - 40) 长 += 行[--起].length + 1;
  while (起 < 行.length && !是头(行[起])) 起++;
  const 留 = 行.slice(起);
  if (!留.length) return null;
  return `（${太长话(留.filter(是头).length)}）\n${留.join("\n")}`;
}
