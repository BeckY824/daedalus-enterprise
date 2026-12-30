/**
 * 点选客户后补拟待办、没拟出要说一句（T-1255）的纯函数部分：卡片流要用，不碰库、不调模型、不看真实今天。
 */
import type { Proposal } from "@/lib/agent/proposals";
import type { 卡片 } from "@/packs/feishu/lib/feishu-card";
import type { 卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 换算表, 规范词, 词式 } from "@/lib/enterprise/feishu-summary-date";

export const 没拟出话 = "聊天里约了时间，没拟出待办，请到系统里补";

/** 入站行 draftJson 顶层的「补拟」：放在卡片态外面，别的点击整份存卡片态时冲不掉。起 = 开始时刻；完 = 模型那次已经结束（不论拟没拟出） */
export type 补拟记 = { 客户: string; 卡: Proposal[]; 起?: number; 完?: boolean };

/** 补拟来的待办卡记着是按哪位客户拟的（第一遍拟的没有这个记号） */
export const 记拟给 = (卡: Proposal, 客户: string): Proposal => Object.assign({}, 卡, { 拟给: 客户 });
/** 换客户时旧客户的东西不跟着走：模型标的改期拿掉，「原来有一条」（T-1461）不是这位的去掉 */
function 摘改期(卡: Proposal, 客户id: string | null): Proposal {
  if (卡.kind !== "add_plan") return 卡;
  const 原 = (卡 as { 原有?: { 客户: string } }).原有;
  const 底 = 原 && 原.客户 !== 客户id ? Object.assign({}, 卡, { 原有: undefined }) : 卡;
  if (!底.改下一步) return 底;
  return 客户id && (!底.customerId || 底.customerId === 客户id) ? 底 : { ...底, 改下一步: undefined };
}
/** 换客户（null = 还没定）：按别位客户补拟的待办不跟着走，第一遍拟的照旧 */
export function 清别家补拟(态: 卡片态, 客户id: string | null): 卡片态 {
  const { 补拟中: _, ...底 } = 态;
  void _;
  return { ...底, 待办卡: 底.待办卡.filter((c) => { const 给 = (c as { 拟给?: string }).拟给; return !给 || 给 === 客户id; }).map((c) => 摘改期(c, 客户id)) };
}
/** 草稿顶层的「补拟」同样只留现在这位的（值是 undefined 时存库会省掉） */
export const 清别家补拟记 = (记: unknown, 客户id: string | null): 补拟记 | undefined => ((记 as 补拟记 | undefined)?.客户 === 客户id ? (记 as 补拟记) : undefined);

/**
 * 原文里有没有约了晚于收到那天的日子：只认 词式 / 换算表 认得的相对说法，说不准就当没有。
 * 聊天包按「—— 日期 ——」分隔行算，没有分隔行不认；文字转发按收到日算。
 * 只认明确 = 只看 明天、后天、大后天、本周几、下周几（提示用）：裸「周一」可能说的是过去。
 */
export function 约了时间(文: string, 收到日: string, 是聊天包: boolean, 只认明确 = false): boolean {
  let 那天: string | null = 是聊天包 ? null : 收到日;
  for (const 行 of 文.split("\n")) {
    const 分 = /^—— (\d{4}-\d{2}-\d{2}) ——$/.exec(行);
    if (分) { 那天 = 分[1]; continue; }
    if (!那天) continue;
    const [y, m, d] = 那天.split("-").map(Number);
    const 表 = 换算表({ y, m, d });
    // 「上个周三」里的「周三」词式挡不住，先整个拿掉
    for (const [, 词] of 行.replace(/上个?(?:周|星期|礼拜)[一二三四五六日天]/g, "").matchAll(new RegExp(词式, "g"))) {
      const 规 = 规范词(词);
      if (只认明确 && 规.startsWith("周")) continue;
      const 日 = 表.get(规);
      if (日 && `${日.y}-${String(日.m).padStart(2, "0")}-${String(日.d).padStart(2, "0")}` > 收到日) return true;
    }
  }
  return false;
}

export const 缺待办 = (态: 卡片态): boolean => !!态.约了 && !态.待办卡.some((c) => c.kind === "add_plan");

/** 读卡片态时把补拟结果并进来（排在原有卡后面，已写记号的序号不动） */
export function 并补拟(态: 卡片态, 补: unknown, 客户id?: string | null): 卡片态 {
  const { 补拟中: _, ...底 } = 态;
  void _;
  const 记 = 补 as 补拟记 | undefined;
  if (!记 || !Array.isArray(记.卡) || 底.模式 === "选人" || (客户id !== undefined && 记.客户 !== 客户id)) return 底;
  if (!记.完) return { ...底, 补拟中: true };
  return 缺待办(底) && 记.卡.length ? { ...底, 待办卡: [...底.待办卡, ...记.卡] } : 底;
}

/** 明确约了时间却没有待办：卡顶上说一句。选人卡不说（点了客户还会补拟），补拟中不说 */
export function 挂没拟出话(态: 卡片态, 卡: 卡片): 卡片 {
  if (态.终 || 态.模式 === "选人" || 态.补拟中 || !态.要提示 || !缺待办(态)) return 卡;
  const body = (卡.body ?? {}) as { elements?: unknown[] };
  return { ...卡, body: { ...body, elements: [{ tag: "div", text: { tag: "plain_text", content: 没拟出话 } }, ...(body.elements ?? [])] } };
}
