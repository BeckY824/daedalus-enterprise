/**
 * 守卫基线（4.3 C）：改前复盘数据页纯函数的原样拷贝。
 * 线索节点of / 线索转商机of（project-stats.ts）、项目漏斗of（funnel.ts）：与 ent/main 逐字相同。
 * 按id汇总 / 签约总额（data.ts）：branch 上 P2-L4d-r1 的「原样抽出」，函数体与 ent/main 加载复盘 里内联那几行逐字相同。
 */
import { 本套位置 } from "@/lib/project/nodes";
import { 字典of, 是交付, 后售培育名, type 阶段, type 阶段字典 } from "@/lib/project/stage-dict";

type Agg = { id: string; name: string; amount: number; count: number };
type 拆出类 = "项目合并" | "重复线索";
type 线索行 = { phase: string; node: string; result: string | null; pooledAt?: Date | null; 判无效?: boolean; 拆出?: 拆出类; n?: number; 后售?: boolean };
const 个数 = (rows: readonly { n?: number }[]) => rows.reduce((s, p) => s + (p.n ?? 1), 0);
const 后售行名 = 后售培育名;

function 统计节点们(phase: 阶段, 字典: 阶段字典): string[] {
  const 们 = [...字典.节点们[phase]];
  const i = phase === "线索" ? 们.indexOf("潜客培育") : -1;
  if (i >= 0) 们.splice(i + 1, 0, 后售行名);
  return 们;
}
const 拆后的节点 = <T extends { phase: string; node: string; 后售?: boolean }>(p: T): T => (p.后售 && p.phase === "线索" ? { ...p, node: 后售行名 } : p);

export function 线索节点of(rows: readonly 线索行[], 字典: 阶段字典 = 字典of(false)) {
  const 在线索 = rows.filter((p) => p.phase === "线索").map((p) => 拆后的节点(本套位置(p, 字典)));
  return 统计节点们("线索", 字典).map((node) => {
    const 这里 = 在线索.filter((p) => p.node === node);
    const 死了 = 这里.filter((p) => p.result === "线索流失");
    return {
      node,
      count: 个数(这里.filter((p) => !p.result && !p.pooledAt)),
      流失: 个数(死了.filter((p) => !p.拆出 && !p.判无效)),
      判无效: 个数(死了.filter((p) => !p.拆出 && p.判无效)),
      项目合并: 个数(死了.filter((p) => p.拆出 === "项目合并")),
      重复线索: 个数(死了.filter((p) => p.拆出 === "重复线索")),
      退回公海: 个数(这里.filter((p) => !p.result && p.pooledAt)),
    };
  });
}
export function 线索转商机of(rows: readonly 线索行[]): number {
  return 个数(rows.filter((p) => p.phase !== "线索" && p.result !== "线索流失"));
}

const 漏斗段们 = ["线索", "商机", "订单", "交付"] as const;
export function 项目漏斗of(rows: readonly { phase: string; result: string | null; n?: number }[]) {
  const 几个 = (xs: typeof rows) => xs.reduce((s, p) => s + (p.n ?? 1), 0);
  const 数 = [
    几个(rows),
    几个(rows.filter((p) => p.phase === "商机" || p.phase === "订单")),
    几个(rows.filter((p) => p.phase === "订单")),
    几个(rows.filter((p) => 是交付(p.result))),
  ];
  return 漏斗段们.map((段, i) => ({ 段, count: 数[i], 转化率: i === 0 || 数[i - 1] === 0 ? null : 数[i] / 数[i - 1] }));
}

export function 按id汇总<C extends { amount: number }>(
  笔们: readonly C[],
  pick: (c: C) => { id: string; name: string } | null,
  空值名: string,
): Agg[] {
  const m = new Map<string, Agg>();
  for (const c of 笔们) {
    const e = pick(c);
    const id = e?.id ?? "__none__";
    const cur = m.get(id) ?? { id, name: e?.name ?? 空值名, amount: 0, count: 0 };
    m.set(id, { ...cur, amount: cur.amount + c.amount, count: cur.count + 1 });
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}
export function 签约总额(笔们: readonly { amount: number }[]): { amount: number; count: number } {
  return { amount: 笔们.reduce((s, c) => s + c.amount, 0), count: 笔们.length };
}
