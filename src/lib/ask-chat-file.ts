/**
 * 首页带上来的 WhatsApp 聊天文件（T-1534）：进模型的那份按条拆开、日期写成年-月-日，太长只留最近的；
 * 「只看了最近的 N 条」「日期请核对」由服务端接在回话末尾，不靠模型说。别的文件照 收文件 原样。
 * 认「同一段」（T-1431）用的仍是 收文件 的原文，不用这一份：日期读法跟收到时间走，隔天再发会变。
 */
import { 收文件, type 带来的文件 } from "./ask-files";
import { businessDayjs } from "./business-clock";
import { 像WhatsApp, 解析WhatsApp, 只改消息头日期, 是消息头, 留最近, 聊天提示, 日期存疑话 } from "./enterprise/chat-export";
import { 拼文 } from "./enterprise/wechat-zip";

const 推定话 = "（这份聊天的日期分不清日和月，下面是推定的；用户另外写明日期的，以用户写的为准）\n";

const 七天 = 7 * 86_400_000;
/** 发出于 = 浏览器带来的这一问的发出时刻（重试时仍是原来那次）；没带、不像时间、和业务钟差超过 7 天（浏览器钟不准）都用业务钟 */
function 收到日(发出于: unknown): string {
  const 现在 = businessDayjs();
  const 认 = typeof 发出于 === "number" && Math.abs(发出于 - 现在.valueOf()) <= 七天;
  return (认 ? businessDayjs(发出于 as number) : 现在).format("YYYY-MM-DD");
}

/** 程序日志（「时间 - INFO: …」）长得像安卓导出：拿日志级别当发言人的占一半以上就不认。不改 像WhatsApp（飞书共用） */
const 级别 = /^(INFO|WARN|WARNING|ERROR|DEBUG|TRACE|FATAL)$/;
const 是日志 = (条: { 谁: string }[]): boolean => 条.filter((x) => 级别.test(x.谁)).length * 2 >= 条.length;

/**
 * 粘进输入框的聊天（T-1535）：只把消息头上的日期换成年-月-日，其余逐字原样——中间可能夹着本人自己写的话，
 * 拆开重拼会算到客户头上或整句丢掉。带发言人的消息头不到两行的不动。只给模型看，原话、认段、直写、日志仍用原文。
 */
export function 改写粘贴聊天(问话: string, 发出于: unknown): { 问: string; 提示: string } {
  const 原样 = { 问: 问话, 提示: "" };
  const 行 = 问话.split(/\r?\n/);
  const 起 = 行.findIndex(是消息头);
  if (起 < 0 || 行.filter((l) => 像WhatsApp(l)).length < 2) return 原样;
  const 后文 = 行.slice(起).join("\n");
  const { 条 } = 解析WhatsApp(后文, () => false);
  if (!条.length || 是日志(条)) return 原样;
  const { 文, 日期存疑 } = 只改消息头日期(后文, 收到日(发出于));
  return { 问: [...行.slice(0, 起), (日期存疑 ? 推定话 : "") + 文].join("\n"), 提示: 日期存疑 ? 日期存疑话 : "" };
}

export function 收聊天文件(v: unknown, 发出于: unknown): { files?: 带来的文件[]; 提示: string } {
  const 收到 = 收到日(发出于);
  const 提示们: { 名: string; 话: string; 整句?: true }[] = [];
  const files = 收文件(v, (text, 余额, 名) => {
    if (!像WhatsApp(text)) return null;
    const { 条, 日期存疑 } = 解析WhatsApp(text, () => false, 收到);
    if (!条.length || 是日志(条)) return null;
    const 头 = 日期存疑 ? 推定话 : "";
    const 上限 = 余额 - 头.length;
    if (上限 <= 0) return null;
    const 文 = 拼文(条, new Map());
    const { 提示 } = 聊天提示(文, 上限, 日期存疑);
    if (提示) 提示们.push({ 名, 话: 提示 });
    return 头 + 留最近(文, 上限).文;
  }, (名) => 提示们.push({ 名, 话: `${名}没看：前面的文件太长`, 整句: true }));
  return { files, 提示: 提示们.map((x) => (提示们.length > 1 && !x.整句 ? `${x.名}：${x.话}` : x.话)).join("\n") };
}
