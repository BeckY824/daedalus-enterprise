/**
 * 待认领两个「沟通起点」（补建那支、卡着那支）：12-05 起不写死在代码里，存在 Setting（部署迁移补入原值），进程里按 globalThis 存一份。
 * 为什么 globalThis：Next 把页面、动作、instrumentation 打成多个 bundle，模块级变量互不共享（同 lib/settings.ts 的缓存）；
 * 待认领条件 是同步取用的 Prisma where，不能每次 await 读库，所以由 settings.ts 读库时顺手换上（loadAll 之后），instrumentation.register 启动时预读一次。
 * 只有常量和取值，不碰 prisma（settings.ts 引它，不能成环）。
 * 读不到 = null：补建那支、卡着那支都不启用（等于取不到任何项目）并记一次日志，不会把条件放宽成「全算待认领」。
 * 影响面：读不到期间这些项目不算待认领，计入持有 / 在跟，可能有人超持有上限、卡着项目计入回复超时起算。
 * 库里删掉键不会清掉进程里已换上的值，重启后才变 null。
 */
export const 补建起点key = "enterprise.pending_claim_since";
export const 卡着起点key = "enterprise.pending_claim_stuck_since";
export const 待认领起点们key = [补建起点key, 卡着起点key] as const;

type 起点们 = { 补建: Date | null; 卡着: Date | null; 提醒过: Set<string> };
const g = globalThis as unknown as { __pendingClaimStarts?: 起点们 };
function 存(): 起点们 {
  return (g.__pendingClaimStarts ??= { 补建: null, 卡着: null, 提醒过: new Set() });
}

function 解析(v: unknown): Date | null {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 换上起点（传 Date / ISO 串；不传的那个不动，传 null 清掉）。测试直接设；settings.ts 读库后调 */
export function 设待认领起点(v: { 补建?: Date | string | null; 卡着?: Date | string | null }): void {
  const s = 存();
  if (v.补建 !== undefined) s.补建 = v.补建 instanceof Date ? v.补建 : 解析(v.补建);
  if (v.卡着 !== undefined) s.卡着 = v.卡着 instanceof Date ? v.卡着 : 解析(v.卡着);
}

/** settings.ts 读完整张表后调：库里有这个键且是合法时刻就换上，没有的键保持原值 */
export function 从设置换上待认领起点(取: (key: string) => string | undefined): void {
  const 一 = (k: string): Date | undefined => {
    const raw = 取(k);
    if (raw === undefined) return undefined;
    try {
      return 解析(JSON.parse(raw)) ?? undefined;
    } catch {
      return undefined;
    }
  };
  const 补 = 一(补建起点key), 卡 = 一(卡着起点key);
  if (补) 存().补建 = 补;
  if (卡) 存().卡着 = 卡;
}

function 取(哪: "补建" | "卡着", key: string): Date | null {
  const s = 存();
  const v = s[哪];
  if (!v && !s.提醒过.has(哪)) {
    s.提醒过.add(哪);
    console.warn(`[待认领] Setting ${key} 没读到，「${哪}」那一支先不启用（不当待认领）；期间待认领项目不算待认领、计入持有 / 在跟，可能有人超持有上限、卡着项目计入回复超时起算；部署迁移会补这一项`);
  }
  return v;
}
export function 取补建起点(): Date | null {
  return 取("补建", 补建起点key);
}
export function 取卡着起点(): Date | null {
  return 取("卡着", 卡着起点key);
}
