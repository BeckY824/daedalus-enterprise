/**
 * 守卫基线（4.3 C）：改前 channel-dash.ts 页面函数的原样拷贝（与 ent/main 逐字相同）。依赖的是同目录的 channel-stats 基线，不是现行页面。
 */
import type { 币种合计 } from "@/lib/currency";
import { 字典of, type 阶段字典 } from "@/lib/project/stage-dict";
import type { 周期, 档, 看板区间, 看板项目, 看板投入, 渠道期数, 看板底数, 看板渠道, 环形, 预警项, 预警, 看板, 期名单, 分期统计 } from "@/lib/enterprise/channel-dash";
import type { 渠道统计, 统计用投入, 统计用渠道, 统计用项目 } from "@/lib/enterprise/channel-stats";
import { 合计, 判定落定, 成交待核数, 算产出比, 算成交, 算渠道统计, 消耗投入 } from "./channel-stats";

const 周期们 = ["本月", "本季", "全部"] as const;
const 自定义 = "自定义";
const 判够占比 = 0.5;
const 预警线索下限 = 30;
const 预警最多 = 3;
const 环最多 = 5;

const 北京 = 480 * 60_000;

/** 周期从哪一刻起（北京时间当月 / 当季第一天零点）；全部 = null 不限 */
export function 周期起点(周期: 周期, 今: Date): Date | null {
  if (周期 === "全部") return null;
  const 墙 = new Date(今.getTime() + 北京);
  const 月 = 周期 === "本月" ? 墙.getUTCMonth() : Math.floor(墙.getUTCMonth() / 3) * 3;
  return new Date(Date.UTC(墙.getUTCFullYear(), 月, 1) - 北京);
}

const 空期: 渠道期数 = { 线索: 0, 已流失: 0, 关联线索: 0, 已转: 0, 已判定: 0, 有效: 0, 商机: 0, 订单: 0, 成交: [], 投入: [], 起线索: 0, 起有效: 0, 起转商机: 0 };

const 早 = (ts: Date[]) => (ts.length ? new Date(Math.min(...ts.map((t) => t.getTime()))) : null);

/** 算到达时间只要这三样（看板项目、列表的 统计用项目 都能给） */
type 到达用 = Pick<看板项目, "phase" | "createdAt" | "节点们">;

/** 头一回到商机（或直接到订单）的时间；没到过 = null */
export function 商机时间(p: 到达用): Date | null {
  const t = 早(p.节点们.filter((l) => l.toPhase === "商机" || l.toPhase === "订单").map((l) => l.at));
  return t ?? (p.phase === "商机" || p.phase === "订单" ? p.createdAt : null);
}

/** 头一回进订单的时间；没进过 = null */
export function 订单时间(p: 到达用): Date | null {
  return 早(p.节点们.filter((l) => l.toPhase === "订单").map((l) => l.at)) ?? (p.phase === "订单" ? p.createdAt : null);
}

/** 落定了的判定才算「已判定」（列表、详情同一个，channel-stats.ts 判定落定） */
export const 已判定 = 判定落定;

/** 几份按币种的合计再加起来（同列表的累计成交、当前投入一个算法） */
const 合 = (份: 币种合计[][]) => 合计(份.flat().map((x) => ({ amount: x.合计, currency: x.币种 })));

/** 各档的 [起, 止]（两头都含）：预设档没有上限；自定义 = 地址栏那一段 */
export function 看板各档(今: Date, 区间?: 看板区间 | null): [档, number, number][] {
  const 预设 = 周期们.map((期): [档, number, number] => [期, 周期起点(期, 今)?.getTime() ?? -Infinity, Infinity]);
  return 区间 ? [...预设, [自定义, 区间.from.getTime(), 区间.to.getTime()]] : 预设;
}

/**
 * 渠道列表统计跟看板时间段（员工反馈第 2 批 2D）：列表那一排数按看板同一档再算一份，界面切档直接换、不回服务端（自定义除外，同看板）。
 * 列表各同名列合起来 = 看板同一档的数（本月 / 本季 / 自定义）：
 * - 关联项目：创建时间落在这一档的 = 看板「总线索」；关联线索、有效线索、两个转化率也按这批（这一档新建的）算。
 * - 关联商机 / 关联订单 / 累计成交：和看板同一个算法——头一回到商机（或直接到订单）/ 头一回进订单的时间落在这一档（商机时间 / 订单时间），
 *   成交 = 其中 算成交 的金额。不看是不是这一档新建的、也不看眼下停在哪。
 * - 投入：投入日期落在这一档的消耗（算渠道统计 里过 消耗投入）；产出比 = 这一档的成交 ÷ 这一档的消耗（同看板 ROI）。
 * - 累计运营天数不分档（渠道自己的创建到结束）。
 * - 「全部」不动：就是原来的列表（关联商机 / 订单 = 眼下在这个阶段的），和看板「全部」的商机 / 订单（到过的）本来就是两个口径。
 * - 没给创建时间 / 投入日期的（单测、老调用）只进「全部」。
 * - 补建的项目（老客户补的潜客培育）不算哪一档新建的：分档的关联项目不带它，「全部」照算；商机 / 订单按到达时间照算。
 */

export function 算分期统计(渠道们: 统计用渠道[], 项目们: 统计用项目[], 投入们: 统计用投入[], 今: Date = new Date(), 字典: 阶段字典 = 字典of(true), 区间?: 看板区间 | null): 分期统计 {
  const out = {} as 分期统计;
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    if (期 === "全部") {
      out[期] = 算渠道统计(渠道们, 项目们, 投入们, 今, 字典);
      continue;
    }
    const 在 = (t: Date | null | undefined) => t != null && t.getTime() >= 起 && t.getTime() <= 止;
    const 表 = 算渠道统计(渠道们, 项目们.filter((p) => !p.补建 && 在(p.createdAt)), 投入们.filter((x) => 在(x.date)), 今, 字典);
    // 商机、订单、成交按到达时间（同看板）重数；没有创建时间的项目算不了时间，不进
    const 到 = new Map<string, { 商机: 统计用项目[]; 订单: 统计用项目[] }>();
    for (const p of 项目们) {
      if (!p.channelId || !表[p.channelId] || !p.createdAt) continue;
      const 板 = { phase: p.phase, createdAt: p.createdAt, 节点们: p.节点们 ?? [] };
      const 格 = 到.get(p.channelId) ?? 到.set(p.channelId, { 商机: [], 订单: [] }).get(p.channelId)!;
      if (在(商机时间(板))) 格.商机.push(p);
      if (在(订单时间(板))) 格.订单.push(p);
    }
    for (const c of 渠道们) {
      const s = 表[c.id];
      const 格 = 到.get(c.id) ?? { 商机: [], 订单: [] };
      s.关联商机 = 格.商机.length;
      s.关联订单 = 格.订单.length;
      s.累计成交 = 合计(格.订单.filter(算成交));
      delete s.累计成交待核;
      Object.assign(s, 成交待核数(格.订单.filter(算成交)));
      Object.assign(s, 算产出比(s.累计成交, s.当前投入));
      if (s.名单) {
        const 名单of = (们: 统计用项目[]) => ({ 列表: 们.filter((p) => p.在列表).length, 公海: 们.filter((p) => !p.在列表 && p.在公海).length });
        s.名单.关联商机 = 名单of(格.商机);
        s.名单.关联订单 = 名单of(格.订单);
      }
    }
    out[期] = 表;
  }
  return out;
}

/** 每个渠道 × 每个周期的底数，一次算好交给界面；界面按筛选结果再合。带了区间多算一份 自定义 */
export function 算看板底数(渠道ids: string[], 项目们: 看板项目[], 投入们: 看板投入[], 今: Date = new Date(), 区间?: 看板区间 | null): 看板底数 {
  const out = {} as 看板底数;
  const 带名单 = 项目们.some((p) => p.名单 !== undefined);
  for (const [期, 起, 止] of 看板各档(今, 区间)) {
    const 在 = (t: Date | null) => t !== null && t.getTime() >= 起 && t.getTime() <= 止;
    const 表: Record<string, 渠道期数> = {};
    const 成交行 = new Map<string, 看板项目[]>();
    for (const id of 渠道ids) 表[id] = { ...空期, ...(带名单 ? { 名单: { 列表: 0, 公海: 0, 商机公海: 0, 订单公海: 0 } } : {}) };
    for (const p of 项目们) {
      const 格 = p.channelId ? 表[p.channelId] : undefined;
      if (!格) continue;
      const 线索起步 = (p.起步 ?? "线索") === "线索";
      // 补建的不算哪一档新建的（「全部」= 关联项目总数，照算）
      if ((期 === "全部" || !p.补建) && 在(p.createdAt)) {
        格.线索++;
        if (p.result === "线索流失") 格.已流失 = (格.已流失 ?? 0) + 1;
        else if (!p.result && p.phase === "线索") 格.关联线索 = (格.关联线索 ?? 0) + 1;
        else 格.已转 = (格.已转 ?? 0) + 1;
        if (格.名单 && p.名单) 格.名单[p.名单]++;
        if (已判定(p.判定)) 格.已判定++;
        if (p.判定 === "有效线索") 格.有效++;
        if (线索起步) {
          格.起线索++;
          if (p.判定 === "有效线索") 格.起有效++;
        }
      }
      if (在(商机时间(p))) {
        格.商机++;
        if (格.名单 && p.名单 === "公海") 格.名单.商机公海++;
        if (线索起步) 格.起转商机++;
      }
      const 进订单 = 订单时间(p);
      if (在(进订单)) {
        格.订单++;
        if (格.名单 && p.名单 === "公海") 格.名单.订单公海++;
        if (算成交(p)) 成交行.set(p.channelId!, [...(成交行.get(p.channelId!) ?? []), p]);
      }
    }
    for (const [id, 行] of 成交行) 表[id].成交 = 合计(行);
    const 投入按渠道 = new Map<string, 看板投入[]>();
    for (const x of 消耗投入(投入们)) if (表[x.channelId] && 在(x.date)) 投入按渠道.set(x.channelId, [...(投入按渠道.get(x.channelId) ?? []), x]);
    for (const [id, 行] of 投入按渠道) 表[id].投入 = 合计(行);
    out[期] = 表;
  }
  return out;
}

const 比 = (a: number, b: number) => (b > 0 ? a / b : null);

/**
 * 环形图摆什么：筛了负责人 → 收起；这批渠道有两种以上属性 → 按属性；只剩一种属性（属性单选）→ 同一格换成按负责人
 * （只有一个负责人也照样摆一整圈，格子不跳）。段 = 各自的同期线索，多的在前，超过 环最多 的并成「其他」
 */
export function 环形of(渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean): 环形 | null {
  if (筛了负责人) return null;
  const 按: 环形["按"] = new Set(渠道们.map((c) => c.attr || "未填属性")).size >= 2 ? "属性" : "负责人";
  const m = new Map<string, number>();
  for (const c of 渠道们) {
    const 名 = 按 === "属性" ? c.attr || "未填属性" : c.channelOwnerName;
    m.set(名, (m.get(名) ?? 0) + (底[c.id]?.线索 ?? 0));
  }
  const 段 = [...m.entries()].filter(([, 数]) => 数 > 0).map(([名, 数]) => ({ 名, 数 })).sort((a, b) => b.数 - a.数);
  if (段.length <= 环最多) return { 按, 段 };
  const 其他 = 段.slice(环最多 - 1).reduce((s, x) => s + x.数, 0);
  return { 按, 段: [...段.slice(0, 环最多 - 1), { 名: "其他", 数: 其他 }] };
}

/** 判够了没有：已判定占同期总线索到 判够占比 */
export function 判够(已判定数: number, 线索: number): boolean {
  return 已判定数 > 0 && 已判定数 >= 线索 * 判够占比;
}

/** 低效渠道预警，规则见文件头 */
export function 低效预警(渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 全员: { 有效率: number | null; 转商机: number | null }, 分母: "总线索" | "有效线索"): 预警[] {
  const out: 预警[] = [];
  for (const c of 渠道们) {
    const d = 底[c.id] ?? 空期;
    if (d.线索 < 预警线索下限) continue;
    const 有效率 = 比(d.有效, d.已判定);
    const 转 = 比(d.起转商机, 分母 === "有效线索" ? d.起有效 : d.起线索);
    const 零 = 转 === 0;
    const 转低 = 零 || (全员.转商机 !== null && 转 !== null && 转 < 全员.转商机 / 2);
    const 效低 = 全员.有效率 !== null && 有效率 !== null && 有效率 < 全员.有效率 / 2;
    const 项: 预警项[] = 零
      ? [{ 指标: "转化", 值: "0%" }, ...(效低 ? [{ 指标: "有效率", 值: "低" }] : [])]
      : 转低 && 效低 ? [{ 指标: "有效率/转化", 值: "双低" }]
      : 转低 ? [{ 指标: "转化", 值: "低" }]
      : 效低 ? [{ 指标: "有效率", 值: "低" }]
      : [];
    if (项.length) out.push({ id: c.id, name: c.name, 线索: d.线索, 项 });
  }
  return out.sort((a, b) => b.线索 - a.线索).slice(0, 预警最多);
}

/** 看板这一屏的数：渠道们 = 列表筛出来的那批（同顺序），底 = 选中周期那一份 */
export function 算看板(渠道们: 看板渠道[], 底: Record<string, 渠道期数>, 筛了负责人: boolean): 看板 {
  const 期 = 渠道们.map((c) => 底[c.id] ?? 空期);
  const 加 = (k: "线索" | "已流失" | "关联线索" | "已转" | "已判定" | "有效" | "商机" | "订单" | "起线索" | "起有效" | "起转商机") => 期.reduce((s, d) => s + (d[k] ?? 0), 0);
  const 线索 = 加("线索"), 已流失 = 加("已流失"), 已判定数 = 加("已判定"), 有效 = 加("有效"), 商机 = 加("商机"), 订单 = 加("订单");
  const 成交 = 合(期.map((d) => d.成交));
  const 投入 = 合(期.map((d) => d.投入));
  const 有效率 = 比(有效, 已判定数);
  const 分母 = 判够(已判定数, 线索) ? "有效线索" : "总线索";
  const 转商机 = 比(加("起转商机"), 加(分母 === "有效线索" ? "起有效" : "起线索"));
  const 未录 = 渠道们.filter((c) => !c.投入数);
  const 带名单 = 期.some((d) => d.名单);
  const 名加 = (k: keyof 期名单) => 期.reduce((s, d) => s + (d.名单?.[k] ?? 0), 0);
  return {
    渠道数: 渠道们.length,
    线索, 已流失, 关联线索: 加("关联线索"), 已转: 加("已转"), 已判定: 已判定数, 有效, 商机, 订单, 成交, 投入,
    有效率,
    转商机: { 比例: 转商机, 分母 },
    转订单: 比(订单, 商机),
    ...算产出比(成交, 投入),
    环: 环形of(渠道们, 底, 筛了负责人),
    预警: 低效预警(渠道们, 底, { 有效率, 转商机 }, 分母),
    榜: 渠道们
      .map((c) => {
        const 名 = 底[c.id]?.名单;
        return { id: c.id, name: c.name, 线索: 底[c.id]?.线索 ?? 0, ...(名 ? { 名单: { 列表: 名.列表, 公海: 名.公海 } } : {}) };
      })
      .filter((x) => x.线索 > 0)
      .sort((a, b) => b.线索 - a.线索),
    未录投入: 未录.length,
    首个未录: 未录[0]?.id ?? null,
    ...(带名单 ? { 公海: { 线索: 名加("公海"), 商机: 名加("商机公海"), 订单: 名加("订单公海") } } : {}),
  };
}

/**
 * TOP5 一行点进去（11-11）：这个渠道 + 同一段创建时间。线索 = 这段时间新建的项目、不分阶段，所以不带阶段。
 * 时间段写成北京日 createdFrom / createdTo（项目列表、公海页同名同读法，custom-date-range.ts 创建时间段）：
 * 本月 / 本季 = 从第一天起、不写止（看板这两档也没有上限，写成「今天」的话页面开过零点就差几条），自定义 = 那一段，全部 = 不带
