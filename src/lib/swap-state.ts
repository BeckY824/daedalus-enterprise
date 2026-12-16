/**
 * 首页 AI 几张卡一起换：要么全换、要么不换（T-0411 第四轮）。纯函数，不进 React。
 *
 * 流程：选好新客户 → 选范围（N 张一起换 / 只换这一张）→ 核对中（所有卡仍写原来那位，确认灰）→
 * 范围内每张要的东西（候选、现值、项目）全到齐 = 一次都换过去；任一张取不到 / 报错 / 8 秒没回 = 一张都不换，说清哪张、为什么，给重试。
 * 核对中又点了别人 = 前一次整个作废；已写入、已忽略的卡永远不在范围里。
 * 状态从「已写结果」初始化，草稿带回 / 清空走「带回」事件；写入用的客户编号 = 状态里的「现」。
 * 令号由调用方单调递增给，这里不碰时钟，测试可乱序投递。
 */
export type 候选态 = { 态: "无" | "取中" | "到了" | "没查到"; 文们: Readonly<Record<string, string>> };
export type 项目态 = "在途" | "到了" | "失败" | "超时";
export type 换人卡 = {
  id: string;
  原: string | undefined;
  可换: boolean;
  要现值: boolean;
  /** 这张卡现在写给哪一位（写入用的客户编号只认它） */
  现: string | undefined;
  候选: 候选态;
  /** 按客户记：只有记沟通卡要取项目；同一位客户已经到了的，之后的失败不清掉 */
  项目: Readonly<Record<string, 项目态>> | null;
  写: "idle" | "saving" | "done" | "denied";
  /** 取到的现值，换人落定那一刻放这里，卡把它带进草稿 */
  现值值?: Readonly<Record<string, string>>;
};
export type 换 = { 令: number; 来自: string; 目标: string; 文: string; 范围: readonly string[]; 阶段: "选" | "核对" | "败"; 值们: Readonly<Record<string, Readonly<Record<string, string>>>>; 败?: { id: string; 话: string } };
export type 换人态 = { 卡们: readonly 换人卡[]; 换: 换 | null; 成话: string };
export type 卡种 = { id: string; kind: string; customerId?: string; 写?: 换人卡["写"] };

/** 能换人的卡种类：只在这里定义一处 */
export const 可换种类 = ["set_status", "add_followup", "add_plan", "update_customer", "add_contract"];
export const 可换人的卡 = (p: { kind: string; customerId?: string }): boolean => 可换种类.includes(p.kind) && !!p.customerId;

export function 初始状态(卡们: readonly 卡种[]): 换人态 {
  return {
    卡们: 卡们.map((k) => {
      const 可换 = 可换人的卡(k);
      return { id: k.id, 原: k.customerId, 可换, 要现值: k.kind === "update_customer" || k.kind === "set_status", 现: k.customerId, 候选: { 态: 可换 ? "取中" : "无", 文们: {} }, 项目: k.kind === "add_followup" && k.customerId ? { [k.customerId]: "在途" } : null, 写: k.写 ?? "idle" };
    }),
    换: null,
    成话: "",
  };
}

export type 事件 =
  | { 类: "候选到"; id: string; 文们: Record<string, string> | null }
  | { 类: "候选败"; id: string }
  | { 类: "选人"; 来自: string; 目标: string; 文: string; 令: number }
  | { 类: "开始"; 全: boolean; 令: number }
  | { 类: "重试"; 令: number }
  | { 类: "取消" }
  | { 类: "带回"; id: string; 客户: string }
  | { 类: "现值到"; id: string; 令: number; 值: Record<string, string> }
  | { 类: "现值败"; id: string; 令: number; 话?: string }
  | { 类: "项目请求" | "项目到" | "项目败" | "项目超时"; id: string; 客户: string }
  | { 类: "写中" | "写好" | "写败" | "撤销好" | "忽略" | "卸载"; id: string };

const 找 = (s: 换人态, id: string) => s.卡们.find((c) => c.id === id);
const 改 = (s: 换人态, id: string, f: (c: 换人卡) => 换人卡): 换人态 => (找(s, id) ? { ...s, 卡们: s.卡们.map((c) => (c.id === id ? f(c) : c)) } : s);
const 第几张 = (s: 换人态, id: string) => `第 ${s.卡们.findIndex((c) => c.id === id) + 1} 张`;

/** 核对中：范围里每张到齐就一次全换；任一张败就一张都不换；没到齐继续等 */
function 核(s: 换人态): 换人态 {
  const w = s.换;
  if (!w || w.阶段 !== "核对") return s;
  const 范围 = w.范围.filter((id) => 找(s, id)?.写 === "idle");
  if (!范围.length) return { ...s, 换: null };
  let 败: 换["败"];
  let 等 = false;
  for (const id of 范围) {
    const c = 找(s, id)!;
    const 项目态 = c.项目?.[w.目标];
    if (c.候选.态 === "没查到") 败 ??= { id, 话: "没查到有没有重名" };
    else if (c.候选.态 === "到了" && w.目标 !== c.原 && !(w.目标 in c.候选.文们)) 败 ??= { id, 话: "这位不在这张卡的候选里" };
    else if (c.候选.态 !== "到了") 等 = true;
    if (项目态 === "失败") 败 ??= { id, 话: "没取到这位的项目" };
    else if (项目态 === "超时") 败 ??= { id, 话: "取项目超过 8 秒没回" };
    else if (c.项目 && 项目态 !== "到了") 等 = true;
    if (c.要现值 && !w.值们[id]) 等 = true;
  }
  if (败) return { ...s, 换: { ...w, 范围, 阶段: "败", 败: { id: 败.id, 话: `${第几张(s, 败.id)}：${败.话}` } } };
  if (等) return { ...s, 换: { ...w, 范围 } };
  return { 卡们: s.卡们.map((c) => (范围.includes(c.id) ? { ...c, 现: w.目标, 现值值: w.值们[c.id] } : c)), 换: null, 成话: 范围.length > 1 ? `${范围.length} 张都换成了${w.文}` : `换成了${w.文}` };
}

/** 范围内要取项目的卡，换到的那位没到过就记成在途（卡里的取项目钩子随后发请求）；上一回失败 / 超时的也重取（取消后再点同一位不直接报失败） */
const 备项目 = (s: 换人态, 重取失败 = false): 换人态 => (s.换 ? { ...s, 卡们: s.卡们.map((c) => (s.换!.范围.includes(c.id) && c.项目 && (重取失败 ? c.项目[s.换!.目标] !== "到了" : !c.项目[s.换!.目标]) ? { ...c, 项目: { ...c.项目, [s.换!.目标]: "在途" as const } } : c)) } : s);

export function 归约(s: 换人态, e: 事件): 换人态 {
  switch (e.类) {
    case "候选到":
      return 核(改(s, e.id, (c) => ({ ...c, 候选: { 态: "到了", 文们: e.文们 ?? {} } })));
    case "候选败":
      return 核(改(s, e.id, (c) => ({ ...c, 候选: { 态: "没查到", 文们: {} } })));
    case "选人": {
      const 她 = 找(s, e.来自);
      if (!她 || !换人钮可点(s, e.来自) || 她.现 === e.目标) return s;
      const 全 = s.卡们.filter((c) => c.可换 && c.写 === "idle" && c.原 === 她.原 && c.现 === 她.现).map((c) => c.id);
      const 范围 = 全.length > 1 ? 全 : [e.来自];
      return 核(备项目({ ...s, 成话: "", 换: { 令: e.令, 来自: e.来自, 目标: e.目标, 文: e.文, 范围, 阶段: 范围.length > 1 ? "选" : "核对", 值们: {} } }, true));
    }
    case "开始":
      return s.换?.阶段 === "选" ? 核(备项目({ ...s, 换: { ...s.换, 令: e.令, 阶段: "核对", 范围: e.全 ? s.换.范围 : [s.换.来自] } })) : s;
    case "重试": {
      const w = s.换;
      if (w?.阶段 !== "败") return s;
      const 范围 = w.范围.filter((id) => 找(s, id)?.写 === "idle");
      // 失败 / 超时的项目、没查到的候选回到「在途 / 取中」让卡重取；已到了的不动
      const 卡们 = s.卡们.map((c) => !范围.includes(c.id) ? c : { ...c, 候选: c.候选.态 === "没查到" ? { 态: "取中" as const, 文们: {} } : c.候选, 项目: c.项目 && c.项目[w.目标] && c.项目[w.目标] !== "到了" ? { ...c.项目, [w.目标]: "在途" as const } : c.项目 });
      return 核({ ...s, 卡们, 换: { ...w, 令: e.令, 范围, 阶段: "核对", 值们: {}, 败: undefined } });
    }
    case "取消":
      return { ...s, 换: null, 成话: "" };
    case "带回":
      return 改({ ...s, 换: null }, e.id, (c) => (c.写 !== "idle" ? c : { ...c, 现: e.客户, 项目: c.项目 ? { ...c.项目, [e.客户]: c.项目[e.客户] ?? "在途" } : null }));
    case "现值到":
      return s.换?.令 === e.令 && s.换.阶段 === "核对" ? 核({ ...s, 换: { ...s.换, 值们: { ...s.换.值们, [e.id]: e.值 } } }) : s;
    case "现值败":
      return s.换?.令 === e.令 && s.换.阶段 === "核对" && s.换.范围.includes(e.id) ? { ...s, 换: { ...s.换, 阶段: "败", 败: { id: e.id, 话: `${第几张(s, e.id)}：没取到这位的现值${e.话 ? `（${e.话}）` : ""}` } } } : s;
    case "项目请求":
      return 改(s, e.id, (c) => (c.项目 && c.项目[e.客户] !== "到了" ? { ...c, 项目: { ...c.项目, [e.客户]: "在途" } } : c));
    case "项目到":
      return 核(改(s, e.id, (c) => (c.项目 ? { ...c, 项目: { ...c.项目, [e.客户]: "到了" } } : c)));
    case "项目败":
      return 核(改(s, e.id, (c) => (c.项目 && c.项目[e.客户] !== "到了" ? { ...c, 项目: { ...c.项目, [e.客户]: "失败" } } : c)));
    case "项目超时":
      return 核(改(s, e.id, (c) => (c.项目?.[e.客户] === "在途" ? { ...c, 项目: { ...c.项目, [e.客户]: "超时" } } : c)));
    case "写中":
      return 改(s, e.id, (c) => ({ ...c, 写: "saving" }));
    case "写好":
      return 改(s, e.id, (c) => ({ ...c, 写: "done" }));
    case "写败":
      return 改(s, e.id, (c) => ({ ...c, 写: "idle" }));
    case "撤销好":
      return 改(s, e.id, (c) => ({ ...c, 写: "idle", 项目: c.项目 && c.现 ? { ...c.项目, [c.现]: "在途" } : c.项目 }));
    case "忽略":
      return 核(改(s, e.id, (c) => ({ ...c, 写: "denied" })));
    case "卸载":
      return s.换?.范围.includes(e.id) ? { ...s, 换: null } : s;
  }
}

// ── 派生：组件只读这些 ──
/** 选范围或核对中：确认、自动确认都灰（失败后恢复，写给原来那位） */
export const 在换 = (s: 换人态): boolean => !!s.换 && s.换.阶段 !== "败";
/** 这张卡自己能不能确认（不含勾、不含字段缺）：单卡、清单、自动确认都用它 */
export function 卡可确认(s: 换人态, id: string): boolean {
  const c = 找(s, id);
  if (!c) return true;
  if (c.写 === "saving" || 在换(s) || c.候选.态 === "取中") return false;
  return !c.项目 || c.项目[c.现 ?? ""] === "到了";
}
export const 批能确认 = (s: 换人态, 选中: readonly string[]): boolean => 选中.length > 0 && 选中.every((id) => 卡可确认(s, id));
export const 换人钮可点 = (s: 换人态, id: string): boolean => { const c = 找(s, id); return !!c && c.可换 && c.写 === "idle" && c.候选.态 === "到了"; };
/** 点确认那一刻这张卡写给谁 */
export const 写给谁 = (s: 换人态, id: string): string | undefined => 找(s, id)?.现;
/** 点确认那一刻：草稿里的编号、现值和状态里现在那位是不是同一位；不是就不写（换人落定了但草稿还没跟上） */
export function 草稿对得上(s: 换人态, id: string, 草稿: { customerId?: string; 现值?: Readonly<Record<string, string>> }): boolean {
  const c = 找(s, id);
  if (!c || !c.可换) return true;
  if (草稿.customerId !== c.现) return false;
  return !(c.要现值 && c.现值值 && JSON.stringify(草稿.现值 ?? null) !== JSON.stringify(c.现值值));
}
export const 项目提示 = (s: 换人态, id: string): "超时" | "失败" | null => { const c = 找(s, id); const t = c?.项目?.[c.现 ?? ""]; return t === "超时" || t === "失败" ? t : null; };
/** 清单行标签：写的是哪一位；没查到有没有重名的标明「没核对重名」 */
export function 行标(s: 换人态, id: string): { 文?: string; 没核对重名?: boolean } {
  const c = 找(s, id);
  if (!c || !c.可换 || !c.现) return {};
  if (c.候选.态 === "没查到") return { 文: s.卡们.map((x) => x.候选.文们[c.现!]).find(Boolean) ?? "", 没核对重名: true };
  const 文 = c.候选.文们[c.现];
  return 文 ? { 文 } : {};
}
/** 清单顶上那一行：{话, 钮} */
export function 说明句(s: 换人态): string {
  const w = s.换;
  if (!w) return s.成话;
  if (w.阶段 === "选") return `换成${w.文}：`;
  return w.阶段 === "核对" ? `正在核对${w.文}…` : `没换，仍写原来那位：${w.败!.话}`;
}
