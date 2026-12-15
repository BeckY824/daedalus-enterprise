/**
 * 首页 AI 几张卡一起换：换人状态收成一份（T-0411 第三轮）。纯函数，不进 React。
 *
 * 每张卡一条：原来那位 / 现在写给的那位 / 要换到的那位（含取现值的令号）/ 候选、项目各自的结果 / 已写给谁。
 * 事件进、新状态出。组件只发事件、只读下面这些派生函数：能不能确认、按钮灰不灰、说明句、行标签都从这里算，不各处写死。
 *
 * 规矩（对应单子 5 条）：
 *  1. 「只换这一张」说明句按退完的真实张数说。
 *  2. 取现值 8 秒没回 = 这张没换成、仍是原来那位；晚到的（令号对不上）作废；别的卡不受拖。
 *  3. 取项目 8 秒没回只出提示和「重试」，不作废；同一位客户晚到照收并清掉提示；换了客户旧的作废。
 *  4. 自动确认和手点走同一个「能不能确认」。
 *  5. 取项目报错 = 没取到，不放行，给「重试」。
 * 令号由调用方单调递增给（组件里一个 ref 计数），这里不碰时钟，测试可乱序投递。
 */
export type 候选态 = { 态: "无" | "取中" | "到了" | "没查到"; 文们: Readonly<Record<string, string>> };
export type 项目态 = { 客户: string; 态: "在途" | "到了" | "失败" | "超时" };
export type 要换 = { 令: number; 目标: string; 文: string; 前: string; 跟随: boolean; 段: "等候选" | "取现值" };
export type 换人卡 = {
  id: string;
  原: string | undefined;
  可换: boolean;
  要现值: boolean;
  /** 这张卡现在写给哪一位 */
  现: string | undefined;
  要: 要换 | null;
  候选: 候选态;
  项目: 项目态 | null;
  写: "idle" | "saving" | "done" | "denied";
  /** 已写给谁（写入那一刻的现） */
  写给?: string;
  /** 取到的现值，换人落定那一刻放这里，卡把它带进草稿 */
  现值值?: Readonly<Record<string, string>>;
  话: string;
};
export type 跟记 = { 来自: string; 原: string; 前: string; 前文: string; 目标: string; 文: string; 跟: readonly string[] };
export type 换人态 = { 卡们: readonly 换人卡[]; 跟的: 跟记 | null; 阶段: "换" | "回" | null; 回: readonly string[] };
export type 卡种 = { id: string; kind: string; customerId?: string };

export const 取现值话 = "没换成，还是原来那位";
const 能换种类 = ["set_status", "add_followup", "add_plan", "update_customer", "add_contract"];

export function 初始状态(卡们: readonly 卡种[], 项目已有?: (id: string) => string | undefined): 换人态 {
  return {
    卡们: 卡们.map((k) => {
      const 可换 = 能换种类.includes(k.kind) && !!k.customerId;
      const 取项目 = k.kind === "add_followup" && !!k.customerId;
      return { id: k.id, 原: k.customerId, 可换, 要现值: k.kind === "update_customer" || k.kind === "set_status", 现: k.customerId, 要: null, 候选: { 态: 可换 ? "取中" : "无", 文们: {} }, 项目: 取项目 ? { 客户: k.customerId!, 态: "在途" } : null, 写: (项目已有?.(k.id) as 换人卡["写"] | undefined) ?? "idle", 话: "" };
    }),
    跟的: null,
    阶段: null,
    回: [],
  };
}

export type 事件 =
  | { 类: "候选到"; id: string; 文们: Record<string, string> | null }
  | { 类: "候选败"; id: string }
  | { 类: "点换"; 来自: string; 目标: string; 文: string; 令: number }
  | { 类: "只换这张"; 令: number }
  | { 类: "现值到"; id: string; 令: number; 值: Record<string, string> }
  | { 类: "现值败"; id: string; 令: number; 话?: string }
  | { 类: "项目请求"; id: string; 客户: string }
  | { 类: "项目到"; id: string; 客户: string }
  | { 类: "项目败"; id: string; 客户: string }
  | { 类: "项目超时"; id: string; 客户: string }
  | { 类: "写中"; id: string }
  | { 类: "写好"; id: string }
  | { 类: "写败"; id: string }
  | { 类: "撤销好"; id: string }
  | { 类: "忽略"; id: string }
  | { 类: "卸载"; id: string };

const 改 = (s: 换人态, id: string, f: (c: 换人卡) => 换人卡): 换人态 => (s.卡们.some((c) => c.id === id) ? { ...s, 卡们: s.卡们.map((c) => (c.id === id ? f(c) : c)) } : s);
const 找 = (s: 换人态, id: string) => s.卡们.find((c) => c.id === id);

/** 换到这位：落定（现 = 目标，项目随客户重取） */
function 落定(c: 换人卡, 值?: Record<string, string>): 换人卡 {
  const 目标 = c.要!.目标;
  return { ...c, 现: 目标, 要: null, 话: "", 现值值: 值, 项目: c.项目 ? { 客户: 目标, 态: "在途" } : null };
}
/** 候选已定后，要换的这张往下走：要现值就去取，不要就直接落定 */
function 推进(c: 换人卡): 换人卡 {
  const 要 = c.要;
  if (!要 || 要.段 !== "等候选") return c;
  if (c.候选.态 === "取中") return c;
  const 没话 = c.候选.态 === "没查到" ? "这张卡没跟着换：没查到有没有重名" : c.候选.态 === "到了" && 要.目标 !== c.原 && !(要.目标 in c.候选.文们) ? "这张卡没跟着换：这位不在这张卡的候选里" : c.候选.态 === "到了" ? "" : "没跟着换";
  if (c.候选.态 !== "到了" || 没话) return { ...c, 要: null, 话: 没话 === "没跟着换" ? "" : 没话 };
  return c.要现值 ? { ...c, 要: { ...要, 段: "取现值" } } : 落定(c);
}

export function 归约(s: 换人态, e: 事件): 换人态 {
  switch (e.类) {
    case "候选到":
      return 改(s, e.id, (c) => 推进({ ...c, 候选: { 态: "到了", 文们: e.文们 ?? {} } }));
    case "候选败":
      return 改(s, e.id, (c) => 推进({ ...c, 候选: { 态: "没查到", 文们: {} } }));
    case "点换": {
      const 她 = 找(s, e.来自);
      if (!她 || !她.可换 || 她.写 !== "idle" || !可点换(s, e.来自) || 她.现 === e.目标) return s;
      const 前 = 她.现!;
      const 前文 = 她.候选.文们[前] ?? "";
      const 跟 = s.卡们.filter((c) => c.id !== e.来自 && c.原 === 她.原 && c.可换 && c.写 === "idle" && c.现 === 前).map((c) => c.id);
      const 起 = (c: 换人卡, 跟随: boolean): 换人卡 => 推进({ ...c, 话: "", 要: { 令: e.令, 目标: e.目标, 文: e.文, 前, 跟随, 段: "等候选" } });
      return {
        卡们: s.卡们.map((c) => (c.id === e.来自 ? 起(c, false) : 跟.includes(c.id) ? 起(c, true) : c)),
        跟的: { 来自: e.来自, 原: 她.原!, 前, 前文, 目标: e.目标, 文: e.文, 跟 },
        阶段: "换",
        回: [],
      };
    }
    case "只换这张": {
      const 记 = s.跟的;
      if (!记 || s.阶段 !== "换" || 在换(s)) return s;
      const 回 = 记.跟.filter((k) => { const c = 找(s, k); return c && c.写 === "idle" && c.现 === 记.目标; });
      return {
        ...s,
        阶段: "回",
        回,
        卡们: s.卡们.map((c) => (回.includes(c.id) ? 推进({ ...c, 话: "", 要: { 令: e.令, 目标: 记.前, 文: 记.前文, 前: 记.目标, 跟随: true, 段: "等候选" } }) : c)),
      };
    }
    case "现值到":
      return 改(s, e.id, (c) => (c.要?.段 === "取现值" && c.要.令 === e.令 ? 落定(c, e.值) : c));
    case "现值败":
      return 改(s, e.id, (c) => (c.要?.段 === "取现值" && c.要.令 === e.令 ? { ...c, 要: null, 话: e.话 ? `${取现值话}：${e.话}` : 取现值话 } : c));
    case "项目请求":
      return 改(s, e.id, (c) => (c.项目 && c.现 === e.客户 ? { ...c, 项目: { 客户: e.客户, 态: "在途" } } : c));
    case "项目到":
      return 改(s, e.id, (c) => (c.项目?.客户 === e.客户 ? { ...c, 项目: { 客户: e.客户, 态: "到了" } } : c));
    case "项目败":
      return 改(s, e.id, (c) => (c.项目?.客户 === e.客户 && c.项目.态 !== "到了" ? { ...c, 项目: { 客户: e.客户, 态: "失败" } } : c));
    case "项目超时":
      return 改(s, e.id, (c) => (c.项目?.客户 === e.客户 && c.项目.态 === "在途" ? { ...c, 项目: { 客户: e.客户, 态: "超时" } } : c));
    case "写中":
      return 改(s, e.id, (c) => ({ ...c, 写: "saving" }));
    case "写好":
      return 改(s, e.id, (c) => ({ ...c, 写: "done", 写给: c.现 }));
    case "写败":
      return 改(s, e.id, (c) => ({ ...c, 写: "idle" }));
    case "撤销好":
      return 改(s, e.id, (c) => ({ ...c, 写: "idle", 写给: undefined, 项目: c.项目 ? { 客户: c.现!, 态: "在途" } : null }));
    case "忽略":
      return 改(s, e.id, (c) => ({ ...c, 写: "denied", 要: null }));
    case "卸载":
      return 改(s, e.id, (c) => ({ ...c, 要: null }));
  }
}

// ── 派生：组件只读这些 ──
/** 有卡在换（等候选 / 取现值）：换人按钮、只换这一张、确认都灰 */
export const 在换 = (s: 换人态): boolean => s.卡们.some((c) => c.要 !== null);
/** 这张卡自己能不能确认（不含勾、不含字段缺）：单卡、清单、自动确认都用它 */
export function 卡可确认(s: 换人态, id: string): boolean {
  const c = 找(s, id);
  if (!c) return true;
  if (c.写 === "saving" || c.要 || c.候选.态 === "取中") return false;
  return !c.项目 || c.项目.客户 !== c.现 ? !c.项目 : c.项目.态 === "到了";
}
export const 批能确认 = (s: 换人态, 选中: readonly string[]): boolean => !在换(s) && 选中.length > 0 && 选中.every((id) => 卡可确认(s, id));
/** 没人在换，或在换的只有这张自己（单张连点两位：以最后点的为准，先点那位晚到的令号对不上、作废） */
const 可点换 = (s: 换人态, id: string): boolean => !在换(s) || s.卡们.every((c) => c.要 === null || (c.id === id && !c.要.跟随));
export const 换人钮可点 = (s: 换人态, id: string): boolean => { const c = 找(s, id); return !!c && 可点换(s, id) && c.写 === "idle" && c.候选.态 === "到了"; };
export const 只换可点 = (s: 换人态): boolean => !!s.跟的 && s.阶段 === "换" && !在换(s) && s.跟的.跟.some((k) => 找(s, k)?.现 === s.跟的!.目标);
/** 点确认那一刻这张卡写给谁 */
export const 写给谁 = (s: 换人态, id: string): string | undefined => 找(s, id)?.现;
export const 项目提示 = (s: 换人态, id: string): "超时" | "失败" | null => { const c = 找(s, id); return c?.项目 && c.项目.客户 === c.现 && (c.项目.态 === "超时" || c.项目.态 === "失败") ? c.项目.态 : null; };
/** 清单行标签：写的是哪一位；没查到有没有重名的标明「没核对重名」 */
export function 行标(s: 换人态, id: string): { 文?: string; 没核对重名?: boolean } {
  const c = 找(s, id);
  if (!c || !c.可换 || !c.现) return {};
  if (c.候选.态 === "没查到") {
    const 见过 = s.卡们.map((x) => x.候选.文们[c.现!]).find(Boolean);
    return { 文: 见过 ?? "", 没核对重名: true };
  }
  const 文 = c.候选.文们[c.现];
  return 文 ? { 文 } : {};
}
export function 说明句(s: 换人态): string {
  const 记 = s.跟的;
  if (!记 || !s.阶段) return "";
  const 现 = (k: string) => 找(s, k)?.现;
  if (在换(s)) return s.阶段 === "换" ? (记.跟.length ? "正在一起换同一位客户的卡…" : "") : "正在改回…";
  if (s.阶段 === "换") {
    const 到 = 记.跟.filter((k) => 现(k) === 记.目标).length;
    const 没 = 记.跟.length - 到;
    return `${到 ? `同一位客户的 ${到 + 1} 张卡一起换了` : "只换了这一张"}${没 > 0 ? `，${没} 张没换成，还写原来那位` : ""}`;
  }
  const 改回 = s.回.filter((k) => 现(k) === 记.前).length;
  const 没回 = s.回.length - 改回;
  const 已写 = 记.跟.filter((k) => !s.回.includes(k) && 现(k) === 记.目标 && 找(s, k)?.写 === "done").length;
  return `已改回：只换了这一张${已写 ? `，${已写} 张已写入没改回` : ""}${没回 ? `，${没回} 张没改回还写${记.文.split(" · ")[0]}${记.文.includes(" · ") ? ` · ${记.文.split(" · ")[1]}` : ""}` : ""}`;
}
