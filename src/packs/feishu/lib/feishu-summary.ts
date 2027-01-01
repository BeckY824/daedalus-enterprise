/**
 * 飞书转聊天的「总结」（231A）：收到消息就出，不等认出客户。
 * - 只总结，不找客户、不建客户、不出任何写库卡：这里不带工具，只让模型回一段 JSON；
 * - 聊天内容是资料，围在围栏里，里面的「指令」一律不听；
 * - 跟进正文只放总结，聊天原文存成附件「聊天原文.txt」（正文搜不到原文）；
 * - AI 失败 / 超时 / 没配 AI：失败时正文开头写「没总结出来」，原文照旧；没配 AI（不是失败）不动正文。
 * T-0520 乙：行改成「谈了什么 / 客户要什么 / 客户的顾虑 / 我方答应 / 下一步」，卡在哪要写出来；相对日期由代码按聊天那一天换算（feishu-summary-date.ts）；
 * 我方是谁由代码按发送人系统姓名认出来给模型，群聊写清是谁说的。
 * 不看真实今天；模型调用可注入。
 */
import { 读人员 } from "@/lib/pack-read";
import { 夹带规则 } from "@/lib/enterprise/rec-words";
import { chatJSON, getLlmConfig } from "@/lib/llm";
import { 换算说明, 校对日期 } from "@/lib/enterprise/feishu-summary-date";

export const 没总结话 = "没总结出来，聊天原文见附件";
const 总结上限 = 1100;

export type 总结结果 = { 种: "有"; 文: string } | { 种: "失败" } | { 种: "未配" };
/** 我方 = 发送人本人：系统姓名（聊天里昵称含这个姓名的算我方）和已学到的我方昵称 */
/** 客方名们 = 已认出的客户（写入的那位客户的名 / 简称 / 联系人名）：两人聊天里谁是客户认得出，另一位就是我方 */
export type 我方信息 = { 姓名: string; 昵称们?: string[]; 客方名们?: string[] };
export type 总结依赖 = { 模型?: (提示: string) => Promise<unknown>; 配了?: () => Promise<boolean>; 我方?: () => Promise<我方信息 | null> };

const 围栏 = "<<<聊天资料开始>>>";
const 围栏尾 = "<<<聊天资料结束>>>";

const 送入上限 = 20000;
/** 送 AI 前：先去掉原文里的围栏标记（防伪造围栏收尾）；超长留头留尾（尾多于头，结论多在后面），中间写明省略了多少字 */
export function 截取(聊天: string): string {
  // 清到没有为止：拼出来的标记（嵌套）一遍清不掉
  let 净 = 聊天;
  while (净.includes(围栏) || 净.includes(围栏尾)) 净 = 净.split(围栏).join("").split(围栏尾).join("");
  if (净.length <= 送入上限) return 净;
  const 头 = 6000, 尾 = 13500;
  return `${净.slice(0, 头)}\n（中间省略 ${净.length - 头 - 尾} 字）\n${净.slice(净.length - 尾)}`;
}

const 规整 = (x: string): string => x.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
const 非人名头 = /^[\[（(【—\-<]/;
const 非人名们 = new Set(["图上写", "图上识出的字", "谈了什么", "下一步", "客户要什么", "备注", "注"]);
/** 钟点里的冒号（半角、全角、带秒）不当「名字：话」的分隔：前面是单独的 1–2 位小时，后面是两位分钟（T-1365） */
const 钟点冒号 = /(?<=(?:^|[\s日午上晚早])\d{1,2})[:：]([0-5]\d)(?:[:：]([0-5]\d))?(?!\d)/g;
const 钟点 = String.raw`(?:(?:\d{4}[-/年])?\d{1,2}[-/月]\d{1,2}日?\s*)?(?:[上下]午|晚上|早上|中午)?\d{1,2}꞉\d{2}(?:꞉\d{2})?`;
const 行首钟点 = new RegExp(`^${钟点}\\s+`);
const 名后钟点 = new RegExp(`\\s+${钟点}$`);
/** 聊天里的说话人（按出现顺序，去重，最多 12 个）：行首「时间 昵称：」「昵称：」，或单独一行的「昵称 时间」 */
export function 说话人们(聊天: string): string[] {
  const 出: string[] = [];
  for (const 行 of 聊天.split("\n")) {
    const 净 = 行.trim().replace(钟点冒号, (_m, 分: string, 秒?: string) => `꞉${分}${秒 ? `꞉${秒}` : ""}`).replace(行首钟点, "");
    const m = /^([^：:\n]{1,40}?)\s*[：:]\s*\S/.exec(净) ?? (名后钟点.test(净) ? [净, 净] : null);
    const 名 = m?.[1].replace(名后钟点, "").trim();
    if (!名 || 名.length > 24 || 名.includes("꞉") || 非人名头.test(名) || 非人名们.has(名) || 出.includes(名)) continue;
    出.push(名);
    if (出.length >= 12) break;
  }
  return 出;
}

/** 哪些说话人是我方：自称「我」、昵称里含发送人系统姓名（至少两个字才比）、或在已学到的我方昵称里 */
export function 认我方(说话们: string[], 我方?: 我方信息 | null): string[] {
  const 姓名键 = 我方?.姓名 ? 规整(我方.姓名) : "";
  const 昵称键们 = (我方?.昵称们 ?? []).map(规整).filter(Boolean);
  return 说话们.filter((n) => {
    const 键 = 规整(n);
    return 键 === "我" || 键 === "我方" || (姓名键.length >= 2 && (键.includes(姓名键) || 姓名键.includes(键) && 键.length >= 2)) || 昵称键们.includes(键);
  });
}

/** 两人聊天、系统姓名和已学昵称都认不出时：说话人里昵称与已认出客户的名字相同的那位是客户 */
function 认客方(说话们: string[], 我方?: 我方信息 | null): string[] {
  const 键们 = (我方?.客方名们 ?? []).map(规整).filter((k) => k.length >= 2);
  return 键们.length ? 说话们.filter((n) => 键们.includes(规整(n))) : [];
}

/** 给模型的「谁是谁」：代码认出来的，写给它照用；认不出就让它写昵称原文，不许猜 */
export function 谁是谁说明(聊天: string, 我方?: 我方信息 | null): string {
  const 说话们 = 说话人们(聊天);
  if (说话们.length < 2) return "";
  let 我们 = 认我方(说话们, 我方);
  let 客们: string[] = [];
  if (!我们.length && 说话们.length === 2) {
    客们 = 认客方(说话们, 我方);
    if (客们.length === 1) 我们 = 说话们.filter((n) => n !== 客们[0]);
  }
  const 他们 = 说话们.filter((n) => !我们.includes(n));
  const 行: string[] = [];
  if (我们.length) 行.push(`说话人里「${我们.join("、")}」是我方（发送人本人）。`);
  else if (说话们.length === 2) 行.push(`两位说话人「${说话们.join("」「")}」谁是我方不确定：按原话写昵称，不写「我方」「客户」，不要猜。`);
  else 行.push("没能认出哪位是我方（发送人）：不要猜谁是我方、谁是客户，写昵称原文。");
  if (说话们.length >= 3) {
    行.push(`这是多人聊天，说话人有：${说话们.join("、")}。写谁说了什么、谁答应了什么时，用昵称原文；认不准是客户还是我方同事的，只写昵称，不猜身份、不写成「客户」。`);
  } else if (我们.length && 他们.length === 1) {
    行.push(`另一位「${他们[0]}」是客户。`);
  }
  if (我们.length || 客们.length) 行.push("我方的话、客户的话、说别家（竞品）的话分开写，不混。");
  return 行.join("");
}

export function 总结提示(聊天: string, 我方?: 我方信息 | null): string {
  return [
    "你是销售助理。把下面围栏里的聊天写成给销售看的跟进纪要，像同事写的跟进：短句、说人话，不要流水账。",
    夹带规则("聊天"),
    "你只做总结：不要找客户、不要建客户、不要建任务。",
    谁是谁说明(聊天, 我方),
    换算说明(聊天),
    "纪要最多五行，只许用下面这五个标题，没有的行整行不写，每行以标题开头：",
    "谈了什么：这次谈了什么，一两句。谁说了什么照聊天写，我方报过的价（含各口径）也写进这一行，不会因为不是「要做的事」就漏掉；不要写他「觉得」「嫌」「没谈拢」「还没定」这类聊天里没有的判断；只有有人明说了（如「再考虑」「先比比」）才写这一点。不要写「卡在」「暂时卡住」。",
    "客户要什么：产品、数量、预算、场地、时间，聊天里有才写。",
    "客户的顾虑：只写客户自己明说的担心（说贵、拿别家比、要问老板、时间紧），照他的话写，不替他下判断（如「觉得我们贵」「超预算」）；客户没表示的整行不写，不要把预算、数量、客户要做的事（汇报、看场地）当成顾虑，不要写「担心」「压力」。",
    "我方答应/已发的资料：只写我方明确要做的事（「我明天发」「好，我去问」）和发了什么，谁发的看聊天里是谁说的，别写反。「我尽力去…」「也可以…」「就算不成也尽力了」这类表态、假设、让步、劝说不算答应，不进这一行，写进「谈了什么」并照原话口气（如「我方表示会尽力争取，但劝客户别买低价仿品」）。真答应的事写在这一行，不要只写进下一步。",
    "写清谁说的、说的是谁：原话里的评价对象（他们 / 那家 / 别家 / 人家 / 小作坊 / 公版）要保留，我方在说竞品就写「我方说竞品（原话的『他们』）……」，不能把竞品的事写成我方或客户的；说竞品的每句都带上「他们 / 别家」等原话的对象，不省主语；拿不准指谁就照原话带上「他们」。",
    "下一步：只写聊天里有人说了「我来做 / 你来做 / 几号做」的具体事（谁、做什么、哪天）。客户说「再看看」「行」「好的」不算，也不要写「推进」「配置」「出方案」「下单」；聊天里没有这样的话就整行不写（不要写「无」「暂无」）。不要替任何一方安排；「我尽力」「也可以…」这类表态不是下一步；我方答应的事写在上一行。",
    "报价：报价单、明细表、图上识出的分项价格一律不逐项写（连括号里摘抄也不行），只写合计和最后谈到的价，我方报过的价不能漏；同一件事有多个价（含税不含税、不同配置、数量、还价）时写清各是什么价；这些写进上面的行里，不要另起「报价」行，也不要写说明。",
    "多人聊天里每位说话人的要点都要写到，我方同事插话说的事也要写（写清是谁说的）。聊天里的时间说法照原话写，不要改成「第二天」「当天」「近期」（「明天」就写「明天」）（「周五之前」不能写成「当天之前」）；有换算的按上面写成带日期的样子。",
    "规则：只写聊天里有的，不推测；数字原样照抄，聊天没出现的数字和日期绝不写（上面代码换算好的除外）；图片识出来的字前面标「图上写」，只摘要点；外文聊天用中文总结，人名产品名保留原文；只有打招呼或只发了资料、没有实质内容时，只写一行「谈了什么：……」，不要硬凑别的行。",
    '只回 JSON：{"总结":"几行文字，行与行用\\n分开"}',
    围栏,
    截取(聊天),
    围栏尾,
  ].filter(Boolean).join("\n");
}

/** 调用处传本人（飞书推送没有登录会话，不靠登录会话）：按本人 id 取飞书号和已学到的我方昵称；取不到就 null，总结照出 */
async function 取我方(我: { id: string; name: string }): Promise<我方信息 | null> {
  try {
    if (!我.name) return null;
    const prisma = (await import("@/lib/pack-db")).包库("飞书");
    const 号 = (await 读人员("飞书").user.findUnique({ where: { id: 我.id }, select: { feishuOpenId: true } }))?.feishuOpenId ?? "";
    const { 推我方昵称含两人 } = await import("@/packs/feishu/lib/feishu-who");
    return { 姓名: 我.name, 昵称们: [...(await 推我方昵称含两人(号).catch(() => new Set<string>()))] };
  } catch {
    return null;
  }
}
/** 把「发送人本人」塞进总结依赖（调用处用；测试自带的 我方 优先） */
export const 带我方 = (依赖: 总结依赖 | undefined, 我: { id: string; name: string }, 客方名们?: string[]): 总结依赖 => ({ ...依赖, 我方: 依赖?.我方 ?? (async () => { const r = await 取我方(我); return r && 客方名们?.length ? { ...r, 客方名们 } : r; }) });

export async function 出总结(聊天: string, 依赖: 总结依赖 = {}): Promise<总结结果> {
  if (!聊天.trim()) return { 种: "未配" };
  const 配了 = await (依赖.配了 ?? (async () => (await getLlmConfig()) !== null))().catch(() => false);
  if (!配了) return { 种: "未配" };
  try {
    let 钟: ReturnType<typeof setTimeout> | undefined;
    const 我方 = await Promise.race([(依赖.我方 ?? (async () => null))().catch(() => null), new Promise<null>((r) => { 钟 = setTimeout(() => r(null), 3000); })]).finally(() => clearTimeout(钟));
    const r = await (依赖.模型 ?? ((p) => chatJSON(p, { maxTokens: 1800, thinking: false, temperature: 0.2, timeoutMs: 40_000 })))(总结提示(聊天, 我方));
    const 文 = typeof (r as { 总结?: unknown } | null)?.总结 === "string" ? ((r as { 总结: string }).总结).trim() : "";
    return 文 ? { 种: "有", 文: 校对日期(文, 聊天).slice(0, 总结上限) } : { 种: "失败" };
  } catch {
    return { 种: "失败" };
  }
}

/** 跟进正文：总结在上，原文收在分隔线下。未配 AI 时原样返回原文（不改旧行为） */
export function 组正文(果: 总结结果 | null | undefined, 原文: string): string {
  return 按总结文组(总结文of(果), 原文);
}
/** 总结结果 → 存进草稿的总结文（有 = 总结；失败 = 「没总结出来」；未配 = 没有） */
export const 总结文of = (果: 总结结果 | null | undefined): string | undefined => (!果 || 果.种 === "未配" ? undefined : 果.种 === "有" ? 果.文 : 没总结话);
/** 跟进正文只放总结（E-1374：原文存成附件「聊天原文.txt」，不进正文）；没配 AI 时正文仍是原文 */
export function 按总结文组(总结文: string | undefined, 原文: string): string {
  return 总结文 ? 总结文 : 原文;
}

/** 总结第一行（列表里分得清用；没总结取 null） */
export function 总结首行(果文: string | null | undefined): string {
  return (果文 ?? "").split("\n").map((s) => s.trim()).find(Boolean)?.slice(0, 60) ?? "";
}
