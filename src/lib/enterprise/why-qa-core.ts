/**
 * T-0205「为什么？」自助问答 · 纯函数（不碰库、不碰网络；模型调用由调用方注入，测试用桩）。
 *
 * 口径（E-1104 一 A / E-1105「都按建议」；总控按口径推定：AI 讲的范围 = 看的人在历史变更里本来能看到的范围，不多讲）：
 *   - 销售类（负责人本人 / 经手过的人）：只讲到自己那一段；之后接手的只说「转给了下一位同事」，之前的只留「上一位同事把它转给了你」。比弹窗更严，以此为准
 *   - 销售管理、总管理、系统管理员（角色含 sales_mgr / director）：讲历史变更弹窗里本来看得到的整条链（取数范围由调用方用 history-data 同一道可见裁剪给），
 *     人名只用「第 N 位负责人」
 *   - 所有角色：客户名、电话、邮箱、金额原值、同事真名、理由原文一律不进这里——输入只收 id 和固定枚举，输出只有固定句式
 *
 * 输出的句子同时是 AI 讲的素材和失败时的退回模板（模板句 = 事件句顺序拼起来）。
 */

import { beijingDay } from "@/lib/business-clock";

export type 种 = "assign" | "market-assign" | "claim" | "pool-assign" | "deactivate" | "pool-release" | "node" | "state";

/** 一条原始事件：只收 id 和枚举，不收任何文字（理由、备注、人名都不进） */
export type 原始事件 = {
  /** 哪条链：客户本身 "customer"，项目用项目 id */
  链: string;
  at: Date | string;
  种: 种;
  /** 操作人 id；系统 / 自动为 null */
  操作人: string | null;
  从: string | null;
  到: string | null;
  /** 种 = state 时：到哪个状态、怎么来的（只认白名单枚举，别的当「其他」） */
  状态?: string;
  方式?: string;
};

export type 讲的范围 = "自己那段" | "整条链";
export type 脱敏事件 = { 序: number; 日: string; 链: string; 句: string };

const 状态白名单 = ["活跃", "沉睡", "待回收", "公海"];
const 方式白名单 = ["自动", "本人", "上级代选", "总管理代选", "总管理裁决", "撤销转让", "撤销转让·计次"];

/** 角色决定讲多少：含销售管理 / 总管理（含系统管理员）的看整条链，其余（销售、市管、渠运、组员、只读管理员、教练）只讲自己那段 */
export function 讲的范围of(角色们: readonly string[]): 讲的范围 {
  return 角色们.some((r) => r === "director" || r === "sales_mgr") ? "整条链" : "自己那段";
}

const 北京日 = (d: Date | string): string => beijingDay(new Date(d));
const 先后 = (a: 原始事件, b: 原始事件) => new Date(a.at).getTime() - new Date(b.at).getTime();

/** 一个人 id 在这条链里叫什么 */
type 叫法 = (id: string | null) => string;

function 句子(e: 原始事件, 叫: { 操作: 叫法; 从: 叫法; 到: 叫法 }, 前缀: string, 自己段: boolean, 我: string): string {
  const 头 = 前缀;
  if (e.种 === "state") {
    const 状 = 状态白名单.includes(e.状态 ?? "") ? e.状态 : "其他";
    const 方 = 方式白名单.includes(e.方式 ?? "") ? e.方式 : "其他";
    return `${头}状态记为「${状}」（方式：${方}）`;
  }
  if (e.种 === "node") return `${头}${叫.操作(e.操作人)}把它推进了一个节点`;
  const A = 叫.操作(e.操作人), F = 叫.从(e.从), T = 叫.到(e.到);
  // 自己那段：从我手里转走的，只说转给了下一位同事（不透露是谁、之后发生了什么）
  if (自己段 && e.从 === 我 && e.到 !== 我) {
    if (e.种 === "pool-release") return A === "你" ? `${头}你把它放回了公海` : `${头}它被放回了公海`;
    return e.操作人 === 我 ? `${头}你把它转给了下一位同事` : `${头}它被转给了下一位同事`;
  }
  switch (e.种) {
    case "pool-release": return `${头}${A}把它放回了公海（原负责人：${F}）`;
    case "claim": return `${头}${T}从公海领取了它`;
    case "pool-assign": return `${头}${A}从公海把它分给了${T}`;
    case "market-assign": return `${头}${A}把它从市场分给了${T}`;
    case "deactivate": return `${头}${F}的账号停用，它被交接给了${T}`;
    default: return A === F ? `${头}${A}把它转给了${T}` : `${头}${A}把它从${F}转给了${T}`;
  }
}

/**
 * 按看的人裁剪 + 脱敏。公海ids = 公海占位账号 id（叫「公海」）；系统 = 操作人为 null 或 "system"。
 * 返回按时间排好的脱敏事件，里面只有日期和固定句式
 */
export function 裁剪脱敏(事件们: readonly 原始事件[], 我: string, 范围: 讲的范围, 公海ids: ReadonlySet<string> = new Set()): 脱敏事件[] {
  const 链们 = [...new Set(事件们.map((e) => e.链))].sort((a, b) => (a === "customer" ? -1 : b === "customer" ? 1 : 0));
  const 出: 脱敏事件[] = [];
  const 时刻们: number[] = [];
  链们.forEach((链) => {
    const 前缀 = 链 === "customer" ? "" : `项目${链们.filter((x) => x !== "customer").indexOf(链) + 1}：`;
    const 本链 = 事件们.filter((e) => e.链 === 链).sort(先后);
    const 人 = (id: string | null) => (id === null || id === "system" ? null : id);
    // 整条链：负责人按首次出现编号（只数出现在从 / 到上的人）
    const 编号 = new Map<string, number>();
    if (范围 === "整条链") for (const e of 本链) for (const id of [e.从, e.到]) if (id && !公海ids.has(id) && !编号.has(id)) 编号.set(id, 编号.size + 1);
    const 整条叫: 叫法 = (id) => {
      const p = 人(id);
      if (p === null) return "系统";
      if (公海ids.has(p)) return "公海";
      const n = 编号.get(p);
      return n ? `第 ${n} 位负责人` : "一位同事";
    };
    let 当前负责人: string | null = null;
    // 起点：第一条换人事件的「从」就是首任
    const 首换 = 本链.find((e) => e.种 !== "node" && e.种 !== "state");
    if (首换) 当前负责人 = 首换.从;
    for (const e of 本链) {
      const 换人 = e.种 !== "node" && e.种 !== "state";
      const 之前负责人 = 当前负责人;
      if (换人) 当前负责人 = e.到;
      let 句: string;
      if (范围 === "整条链") {
        句 = 句子(e, { 操作: 整条叫, 从: 整条叫, 到: 整条叫 }, 前缀, false, 我);
      } else {
        const 涉及 = e.操作人 === 我 || e.从 === 我 || e.到 === 我 || (!换人 && 之前负责人 === 我);
        if (!涉及) continue;
        const 别人 = (id: string | null, 之后: boolean): string => {
          const p = 人(id);
          if (p === null) return "系统";
          if (p === 我) return "你";
          if (公海ids.has(p)) return "公海";
          return 之后 ? "下一位同事" : "上一位同事";
        };
        // 同一条里，从 = 上一位、到 = 下一位；操作人只在等于从 / 到时沿用对应叫法，其余一位同事
        const 叫操作: 叫法 = (id) => (人(id) === null ? "系统" : id === 我 ? "你" : id === e.从 ? 别人(id, false) : id === e.到 ? 别人(id, true) : "一位同事");
        句 = 句子(e, { 操作: 叫操作, 从: (id) => 别人(id, false), 到: (id) => 别人(id, true) }, 前缀, true, 我);
      }
      出.push({ 序: 0, 日: 北京日(e.at), 链, 句 });
      时刻们.push(new Date(e.at).getTime());
    }
  });
  // 按发生时刻排（同日跨链也分先后；时刻相同保持原顺序）
  const 次序 = 出.map((_, i) => i).sort((a, b) => 时刻们[a] - 时刻们[b] || a - b);
  return 次序.map((k, i) => ({ ...出[k], 序: i + 1 }));
}

/* ============================ 模板句（AI 失败时用） ============================ */

export const 没有经过话 = "这里还没有可讲的变更记录。";
export const 角色裁空话 = "按你的角色只讲你经手的部分。";

/** 裁空 = 原本有记录、只因看的人角色裁剪才一条不剩（真无记录仍用原句） */
export function 模板句(事件们: readonly 脱敏事件[], 范围: 讲的范围, 裁空 = false): string {
  if (!事件们.length) return 裁空 && 范围 === "自己那段" ? 角色裁空话 : 没有经过话;
  const 头 = 范围 === "自己那段" ? "按你经手的这一段，它的经过是：" : "按历史变更里看得到的记录，它的经过是：";
  return `${头}${事件们.map((e) => `${e.序}. ${e.日}，${e.句}`).join("；")}。`;
}

/* ============================ AI 讲 ============================ */

export const 系统提示 = [
  "你是 CRM 里的讲解助手，用简体中文、两到四句话，向销售讲清楚「这位客户为什么到了现在这个样子」。",
  "只能依据下面给的经过记录，不要猜、不要补记录里没有的事，不要编人名、电话、邮箱、金额。",
  "记录里的称呼（你 / 上一位同事 / 下一位同事 / 第 N 位负责人 / 系统）原样使用。",
  "记录里没写的原因就说「记录里没写原因」。",
].join("\n");

export function 用户提示(事件们: readonly 脱敏事件[], 范围: 讲的范围): string {
  const 行 = 事件们.map((e) => `${e.序}. ${e.日} ${e.句}`).join("\n");
  return `${范围 === "自己那段" ? "（只含看的人自己经手的那一段）\n" : ""}经过记录：\n${行}\n\n问题：为什么它会到现在这样？`;
}

export type 问模型 = (系统: string, 用户: string) => Promise<string>;
export type 讲的结果 = { 来源: "AI" | "模板"; 文: string };

/** AI 回的话里不该出现的：长数字串（像号码 / 金额）、邮箱 */
const 不该出现 = /\d{6,}|[\w.+-]+@[\w-]+\.[\w.]+/;
export const AI等多久毫秒 = 20_000;

/**
 * 让 AI 讲；超时、报错、空回、回的话里带号码 / 邮箱，一律退回模板句（不报错）。
 * 没有事件时不调模型。超时用 Promise.race，等到点就放弃（调用方的请求自己也带超时）
 */
export async function 讲为什么(事件们: readonly 脱敏事件[], 范围: 讲的范围, 问: 问模型, 超时毫秒 = AI等多久毫秒, 裁空 = false): Promise<讲的结果> {
  const 退 = (): 讲的结果 => ({ 来源: "模板", 文: 模板句(事件们, 范围, 裁空) });
  if (!事件们.length) return 退();
  let 钟: ReturnType<typeof setTimeout> | undefined;
  try {
    const 话 = await Promise.race([
      问(系统提示, 用户提示(事件们, 范围)),
      new Promise<never>((_, 拒) => { 钟 = setTimeout(() => 拒(new Error("超时")), 超时毫秒); }),
    ]);
    const 文 = typeof 话 === "string" ? 话.trim() : "";
    if (!文 || 不该出现.test(文)) return 退();
    return { 来源: "AI", 文 };
  } catch {
    return 退();
  } finally {
    if (钟) clearTimeout(钟);
  }
}
