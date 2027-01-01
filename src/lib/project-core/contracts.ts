/**
 * 多份合同的纯计算（金额第二刀 A 单）：不读库、不 import prisma，浏览器包里也能用（B、D、E 单的界面直接 import）。
 *
 * 口径（E-1146 第 7、8 条、E-1149 c、d）：
 *   - 一个项目多份合同：主合同 + 补充协议；补充协议金额可正可负（增减额），主合同必须 > 0；补充协议可以是 0（只改交期、规格，不改钱）。
 *   - 合同合计 = 所有「生效」合同的金额相加（主合同 + 补充协议增减额）；「作废」不计。
 *   - 币种不同的不相加：按币种分开合计，多于一种币种时标明（多币种 = true）。
 *   - 一个项目一份合同行都没有（开关刚打开、还没带入）：取项目上那一格，来源写「项目」，数字和关着时一样。
 */
import { 是币种, 规整币种 } from "@/lib/currency";

export const 合同类型们 = ["主合同", "补充协议"] as const;
export type 合同类型 = (typeof 合同类型们)[number];
export const 合同状态们 = ["生效", "作废"] as const;
export type 合同状态 = (typeof 合同状态们)[number];

export type 合同行 = { id: string; contractNo: string | null; kind: string; amount: number; currency: string; status: string };

export type 合同金额 = {
  /** 合计金额（主币种那一份）；没有任何合同金额 = null */
  数: number | null;
  /** 主币种：生效合同里最早建的那份的币种；没有合同行时取项目上的合同币种 */
  币种: string | null;
  /** 分币种合计（不同币种不相加）；关着 / 取项目上那一格时只有一项或为空 */
  分币种: { 币种: string; 数: number }[];
  /** 生效合同里有多于一种币种：界面要标明「另有币种」，别把 数 当总数 */
  多币种: boolean;
  /** 项目 = 取的项目上那一格（开关关着，或开着但这个项目还没有合同行）；合同表 = 取多份合同合计 */
  来源: "项目" | "合同表";
  生效份数: number;
  作废份数: number;
};

export const 两位 = (n: number): number => Math.round(n * 100) / 100;

/** 项目上那一格（单合同）：开关关着时的取法，和改之前逐字节一样 */
export function 取项目合同金额(p: { contractAmount?: number | null; contractCurrency?: string | null; currency?: string | null }): 合同金额 {
  const 数 = p.contractAmount ?? null;
  const 币 = 数 == null ? null : (p.contractCurrency || p.currency || null);
  return { 数, 币种: 币, 分币种: 数 == null || 币 == null ? [] : [{ 币种: 币, 数 }], 多币种: false, 来源: "项目", 生效份数: 数 == null ? 0 : 1, 作废份数: 0 };
}

/** 生效且有钱的合同行。0 元补充协议只改交期、规格，判断「还有没有生效的钱、按什么币」时不算它 */
export const 有钱的生效 = <T extends { amount: number; status: string }>(们: readonly T[]): T[] => 们.filter((c) => c.status === "生效" && c.amount !== 0);

/**
 * 合同合计。合同们按建的先后传入（主币种取最早一份生效的）。
 * 没有任何合同行 → 退回项目上那一格；全部作废 → 数 = 0（合同表有行，但都不计），币种取项目上的。
 */
export function 合计合同(合同们: readonly 合同行[], 项目: { contractAmount?: number | null; contractCurrency?: string | null; currency?: string | null }): 合同金额 {
  if (!合同们.length) return 取项目合同金额(项目);
  const 在 = 合同们.filter((c) => c.status === "生效");
  const m = new Map<string, number>();
  // 0 元的补充协议（只改交期、规格）不带出一个币种；全是 0 元时照它们的币种记
  const 有钱 = 有钱的生效(合同们);
  // 作废过、剩下的全是 0 元：和全部作废一样办（不拿 0 去比底价）
  const 生效 = !有钱.length && 在.length < 合同们.length ? [] : 在;
  const 算 = 有钱.length ? 有钱 : 生效;
  for (const c of 算) {
    const 币 = 规整币种(c.currency);
    m.set(币, (m.get(币) ?? 0) + c.amount);
  }
  const 分币种 = [...m.entries()].map(([币种, 数]) => ({ 币种, 数: 两位(数) }));
  const 主币 = 算.length ? 规整币种(算[0].currency) : (项目.contractCurrency || 项目.currency || null);
  const 数 = 生效.length ? (分币种.find((x) => x.币种 === 主币)?.数 ?? 0) : 0;
  return { 数, 币种: 主币, 分币种, 多币种: 分币种.length > 1, 来源: "合同表", 生效份数: 生效.length, 作废份数: 合同们.length - 在.length };
}

/** 分币种合计里有正又有负：减款用了合同里没有的币种。改合同只拦「从不混变成混」，原来就混着的旧单不拦 */
export const 减款混币 = (数们: readonly number[]): boolean => 数们.some((n) => n > 0) && 数们.some((n) => n < 0);
export const 减款混币话 = "减少的金额要用合同里的币种填。按别的币种谈的，先折成合同币种再填";
export const 变成混币 = (原: 合同金额, 后: 合同金额): boolean => !减款混币(原.分币种.map((x) => x.数)) && 减款混币(后.分币种.map((x) => x.数));

export type 合同提交 = { contractNo?: string | null; kind?: string; amount?: number; currency?: string };

const 号上限 = 60;
/** 规整一份合同：类型认得、金额有限（主合同要 > 0，补充协议可以是 0）、币种认得、合同号去空白。不对回一句人话 */
export function 规整合同(x: unknown): { contractNo: string | null; kind: 合同类型; amount: number; currency: string } | { error: string } {
  const v = (x ?? {}) as 合同提交;
  const kind = (v.kind ?? "主合同") as string;
  if (!(合同类型们 as readonly string[]).includes(kind)) return { error: "合同类型要选主合同或补充协议" };
  const amount = typeof v.amount === "number" ? v.amount : Number.NaN;
  if (!Number.isFinite(amount)) return { error: "合同金额要填" };
  if (kind === "主合同" && amount === 0) return { error: "合同金额要填，不能是 0" };
  if (kind === "主合同" && amount < 0) return { error: "主合同金额要大于 0，减少金额请录一份负数的补充协议" };
  if (Math.abs(amount) > 1e12) return { error: "合同金额太大了，看看是不是多打了几个 0" };
  if (!是币种(v.currency)) return { error: "币种要选一个" };
  const 号 = typeof v.contractNo === "string" ? v.contractNo.trim() : "";
  if (号.length > 号上限) return { error: `合同号最多 ${号上限} 个字` };
  return { contractNo: 号 || null, kind: kind as 合同类型, amount: 两位(amount) || 0, currency: v.currency as string };
}

/**
 * 别的币种（金额第二刀 G 单）：合同合计里除主币种外的每个币种各一份（不同币种不相加、各进各的合计）。
 * 只有取自合同表的才有；取项目上那一格的永远是空。看板 / 数据页 / 渠道统计 / 复盘 / AI 的合计在主币种那份之外，把这几份各记进各自币种的组（个数只算在主币种那一份上）。
 */
export function 别币种们(c: 合同金额): { 币种: string; 数: number }[] {
  return c.来源 === "合同表" ? c.分币种.filter((x) => x.币种 !== c.币种) : [];
}
