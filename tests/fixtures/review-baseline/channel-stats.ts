/**
 * 守卫基线（4.3 C）：改前页面函数的原样拷贝，只用来和改后页面函数逐项比，不被任何页面 import。
 * 取自 channel-stats.ts 改前版本（与 ent/main 逐字相同，该文件 ent/main 无改动）。别改这里的算法。
 */
import { businessTimeZone } from "@/lib/business-clock";
import { 字典of, 项目在阶段, type 阶段字典 } from "@/lib/project/stage-dict";
import type { 币种合计, 转化, 渠道统计, 统计用投入, 统计用渠道, 统计用项目 } from "@/lib/enterprise/channel-stats";

const 阶段序: Record<string, number> = { 线索: 0, 商机: 1, 订单: 2 };
const 序 = (阶段: string | null | undefined) => 阶段序[阶段 ?? ""] ?? 0;

/** 这个项目走到过的最远阶段（线索 < 商机 < 订单）：眼下的阶段和日志里到过的取最远，退回去的也算到过 */
export function 最远阶段(p: 统计用项目): number {
  return Math.max(序(p.phase), ...(p.到过阶段们 ?? []).map(序));
}

/**
 * 两个转化率（10-30 B5）。「到过」按最远阶段算，不看眼下停在哪：
 * - 眼下在商机 / 订单的当然到过商机；后来退回线索的（导入覆盖、团队版能倒退）日志里到过也算——只看眼下会漏；
 * - 丢单、线索流失这些结果不挪阶段，照它所在阶段算到过。
 * - 线索→商机：分母 = 从「线索」起步的项目；分子 = 其中到过商机（含后来进了订单）的。
 * 分母 0 → 比例 null（界面「—」）。比例是 0~1 的小数，不取整，显示交给 转化率字()
 */
export function 算转化(项目们: 统计用项目[]): { 线索转商机: 转化; 商机转订单: 转化 } {
  const 比 = (分子: number, 分母: number): 转化 => ({ 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null });
  let 线索起 = 0, 线索到商机 = 0, 商机底 = 0, 商机到订单 = 0;
  for (const p of 项目们) {
    const 起 = 序(p.起步阶段 ?? "线索");
    const 远 = Math.max(最远阶段(p), 起);
    if (起 === 0) {
      线索起++;
      if (远 >= 1) 线索到商机++;
    }
    if (起 <= 1 && 远 >= 1) {
      商机底++;
      if (远 >= 2) 商机到订单++;
    }
  }
  return { 线索转商机: 比(线索到商机, 线索起), 商机转订单: 比(商机到订单, 商机底) };
}

/** 有效线索：线索验证判了「有效线索」的（同看板 channel-dash.ts 的「有效」，审核 11-18 统计 P1-3） */
export function 是有效线索(p: Pick<统计用项目, "判定">): boolean {
  return p.判定 === "有效线索";
}

/** 落定了的判定才算「已判定」：有效线索、无效线索；初验无效还在等复核、暂未判定没判（看板 channel-dash.ts 也用这一个） */
export function 判定落定(判定: string | null | undefined): boolean {
  return 判定 === "有效线索" || 判定 === "无效线索";
}

/**
 * 有效线索格子里写什么（列表、详情抽屉、主渠道合计同一个，客户 11-18 第 10 题选 A）：
 * 一条都没判过 → null（界面「—」，同看板）；判过 → 有效线索数（可以是 0）
 */
export function 有效线索显示(s: Pick<渠道统计, "有效线索" | "已判定"> | undefined): number | null {
  return s && s.已判定 > 0 ? s.有效线索 : null;
}

/** 关联线索：眼下还在线索阶段——在线索阶段（stage-dict.ts 项目在阶段）且没结局 */
export function 还在线索(p: Pick<统计用项目, "phase" | "result">, 字典: 阶段字典): boolean {
  return !p.result && 项目在阶段(p, "线索", 字典);
}

/** 在线索阶段、已有结局（线索流失）的：关联线索不数它，只在旁边写「不含已流失 N 条」 */
export function 已流失线索(p: Pick<统计用项目, "phase" | "result">, 字典: 阶段字典): boolean {
  return !!p.result && 项目在阶段(p, "线索", 字典);
}

export function 算成交(p: Pick<统计用项目, "phase" | "result">): boolean {
  return p.phase === "订单" && p.result !== "异常状态";
}

const 一天 = 86_400_000;
/** 日历天的序号：企业版固定北京（UTC+8，没有夏令时），不看进程时区；没开业务钟的按本机 */
const 第几天 = (d: Date) => Math.floor((d.getTime() + (businessTimeZone() ? 480 : -d.getTimezoneOffset()) * 60_000) / 一天);

export function 运营天数(创建: Date, 结束: Date | null, 今天: Date): number {
  return Math.max(0, 第几天(结束 ?? 今天) - 第几天(创建));
}

const 分 = (x: number) => Math.round(x * 100) / 100;

/** 只有明确标了「充值」才不进投入合计。没标、空串、老数据都当消耗，加列前的数不变 */
export function 是消耗(kind: string | null | undefined): boolean {
  return kind !== "充值";
}

/** 从一笔笔投入里留下消耗。产出比、当前投入、看板投入、CPL 都先过这一道 */
export function 消耗投入<T extends { kind?: string | null }>(行: readonly T[]): T[] {
export function 合计(行: { amount: number; currency: string }[]): 币种合计[] {
  const m = new Map<string, number>();
  for (const r of 行) {
    const v = Number(r.amount) || 0;
    if (v === 0) continue;
    m.set(r.currency, (m.get(r.currency) ?? 0) + v);
  }
  return [...m.entries()].map(([币种, 合]) => ({ 币种, 合计: 分(合) })).sort((a, b) => b.合计 - a.合计);
}

/** 累计成交里待核的单数（算成交 那批里 amountPending 的）；0 = 不给这一项 */
export function 成交待核数(们: Pick<统计用项目, "amountPending">[]): { 累计成交待核?: number } {
  const n = 们.filter((p) => p.amountPending).length;
  return n > 0 ? { 累计成交待核: n } : {};
}

/**
 * 总投入产出比，两位小数。投入须是消耗合计（算渠道统计、算看板底数先过 消耗投入）。
 * 这个函数只做除法，不看种类：调用方把充值加进来，这里分不出来。
 */
export function 算产出比(成交: 币种合计[], 投入: 币种合计[]): { 产出比: number | null; 产出比说明: string | null } {
  const 投 = 投入.filter((x) => x.合计 !== 0);
  if (投.length === 0) return { 产出比: null, 产出比说明: "还没录投入" };
  if (投.length > 1) return { 产出比: null, 产出比说明: "投入有几种币种，不换汇，算不了" };
  const 币 = 投[0].币种;
  if (成交.some((x) => x.币种 !== 币)) return { 产出比: null, 产出比说明: `成交里有${币}以外的币种，不换汇，算不了` };
  const 成 = 成交.reduce((s, x) => s + x.合计, 0);
  return { 产出比: 分(成 / 投[0].合计), 产出比说明: null };
}

export function 算渠道统计(渠道们: 统计用渠道[], 项目们: 统计用项目[], 投入们: 统计用投入[], 今天: Date = new Date(), 字典: 阶段字典 = 字典of(true)): Record<string, 渠道统计> {
  const 项目按渠道 = new Map<string, 统计用项目[]>();
  for (const p of 项目们) {
    if (!p.channelId) continue;
    (项目按渠道.get(p.channelId) ?? 项目按渠道.set(p.channelId, []).get(p.channelId)!).push(p);
  }
  const 投入按渠道 = new Map<string, 统计用投入[]>();
  for (const x of 投入们) (投入按渠道.get(x.channelId) ?? 投入按渠道.set(x.channelId, []).get(x.channelId)!).push(x);

  // 读库带了「在不在列表」才算名单（单测直接调、团队版不带）
  const 带名单 = 项目们.some((p) => p.在列表 !== undefined);
  const 名单of = (们: 统计用项目[]) => ({ 列表: 们.filter((p) => p.在列表).length, 公海: 们.filter((p) => !p.在列表 && p.在公海).length });
  const out: Record<string, 渠道统计> = {};
  for (const c of 渠道们) {
    const 全项 = 项目按渠道.get(c.id) ?? [];
    const 项 = 全项.filter((p) => !p.待认领);
    const 待认领数 = 全项.length - 项.length;
    const 在 = (阶段: "线索" | "商机" | "订单") => 项.filter((p) => 项目在阶段(p, 阶段, 字典));
    const 线索 = 项.filter((p) => 还在线索(p, 字典));
    const 已流失 = 项.filter((p) => 已流失线索(p, 字典)).length;
    const 有效 = 项.filter(是有效线索);
    const 已判定 = 项.filter((p) => 判定落定(p.判定)).length;
    const 商机 = 在("商机");
    const 订单 = 在("订单");
    const 累计成交 = 合计(项.filter(算成交));
    const 成交待核 = 成交待核数(项.filter(算成交));
    const 当前投入 = 合计(消耗投入(投入按渠道.get(c.id) ?? []));
    out[c.id] = {
      关联线索: 线索.length,
      已流失,
      有效线索: 有效.length,
      已判定,
      关联商机: 商机.length,
      关联订单: 订单.length,
      关联项目: 项.length,
      ...(待认领数 > 0 ? { 待认领: 待认领数 } : {}),
      累计成交,
      ...成交待核,
      当前投入,
      ...算产出比(累计成交, 当前投入),
      累计运营天数: 运营天数(c.createdAt, c.endDate, 今天),
      ...算转化(项),
      ...(带名单 ? { 名单: { 关联线索: 名单of(线索), 有效线索: 名单of(有效), 关联商机: 名单of(商机), 关联订单: 名单of(订单), 关联项目: 名单of(项) } } : {}),
    };
  }
  return out;
}

/**
 * 按主渠道合计（P-渠道-01 附.5，11-10）：同一个主渠道下各子渠道的统计并成一行。
 * - 个数（线索、商机、订单、项目、已判定）直接加：一个项目只算一个渠道，不会重复；
 * - 两个转化率按分子、分母各自加再重算比例（不是把比例平均）；
 * - 累计成交、当前投入按币种加，产出比照 算产出比 用合起来的两个数重算；
 * - 累计运营天数取最长的那个子渠道。
 * 一个子渠道都没有给全 0（同空统计）
 */
export function 合并统计(统计们: 渠道统计[]): 渠道统计 {
  const 加 = (k: "关联线索" | "已流失" | "有效线索" | "已判定" | "关联商机" | "关联订单" | "关联项目") => 统计们.reduce((s, x) => s + (x[k] ?? 0), 0);
  const 并转化 = (k: "线索转商机" | "商机转订单"): 转化 => {
    const 分子 = 统计们.reduce((s, x) => s + x[k].分子, 0);
    const 分母 = 统计们.reduce((s, x) => s + x[k].分母, 0);
    return { 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null };
  };
  const 并钱 = (k: "累计成交" | "当前投入") => 合计(统计们.flatMap((x) => x[k].map((y) => ({ amount: y.合计, currency: y.币种 }))));
  const 累计成交 = 并钱("累计成交");
  const 当前投入 = 并钱("当前投入");
  return {
    关联线索: 加("关联线索"),
    已流失: 加("已流失"),
    有效线索: 加("有效线索"),
    已判定: 加("已判定"),
    关联商机: 加("关联商机"),
    关联订单: 加("关联订单"),
    关联项目: 加("关联项目"),
    ...(统计们.some((x) => x.待认领) ? { 待认领: 统计们.reduce((s, x) => s + (x.待认领 ?? 0), 0) } : {}),
    累计成交,
    ...(统计们.some((x) => x.累计成交待核) ? { 累计成交待核: 统计们.reduce((s, x) => s + (x.累计成交待核 ?? 0), 0) } : {}),
    当前投入,
    ...算产出比(累计成交, 当前投入),
    累计运营天数: 统计们.reduce((m, x) => Math.max(m, x.累计运营天数), 0),
    线索转商机: 并转化("线索转商机"),
    商机转订单: 并转化("商机转订单"),
  };
}

/**
 * 产出比分布：一组渠道（列表里是同一个「渠道名称」下的各个来源）的投入产出比平均值 / 最高值 / 最低值。
 * - 平均是各来源产出比的简单平均（不按投入加权），保留两位；
 * - 算不了产出比的（没录投入、混了币种）不进，个数 = 进了的几个；一个都算不了给 null。
 * 对方只说要这三个数，没说加权；要改加权只改这里
 */
export function 产出比分布(统计们: 渠道统计[]): { 平均: number; 最高: number; 最低: number; 个数: number } | null {
  const 比 = 统计们.map((s) => s.产出比).filter((x): x is number => x !== null);
  if (比.length === 0) return null;
  return { 平均: 分(比.reduce((s, x) => s + x, 0) / 比.length), 最高: Math.max(...比), 最低: Math.min(...比), 个数: 比.length };
}
