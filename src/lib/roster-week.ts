/**
 * 客户名单「本周要跟」页签的纯逻辑（F-085 审查必改 1、2）：候选合并、文案。放在这里是为了不用起页面就能测。
 */

/** 服务端「本周要跟」最多回多少位客户（取整行的上限） */
export const 本周要跟上限 = 200;

/**
 * 项目候选每段最多取多少个。依据：c2 上 8 天内（含逾期）的进行中项目约 570、逾期约 420 且还在涨，×3 留余量。
 * 分「今天起」「逾期」两段各取这么多：逾期再多也挤不掉本周到期的
 */
export const 项目候选上限 = 1_700;

/** 北京今天 00:00 的时刻（北京没有夏令时，固定 +8） */
export function 北京今天零点(现在: Date): Date {
  const 日 = 86_400_000, 八 = 8 * 3_600_000;
  return new Date(Math.floor((现在.getTime() + 八) / 日) * 日 - 八);
}

/**
 * 候选顺序：先「今天 00:00 起 → 截止」按时间升序（最快到期的在前），再逾期的按时间降序（最近逾期的在前）；
 * 一个客户只留第一次出现的位置
 */
export function 排候选(项们: ReadonlyArray<{ customerId: string; 时刻: number }>, 零点: number): string[] {
  const 今起 = 项们.filter((x) => x.时刻 >= 零点).sort((a, b) => a.时刻 - b.时刻);
  const 逾期 = 项们.filter((x) => x.时刻 < 零点).sort((a, b) => b.时刻 - a.时刻);
  return [...new Set([...今起, ...逾期].map((x) => x.customerId))];
}

type 行 = { id: string };

/** 「本周要跟」页签的候选 = 全部那份 + 我的那份 + 服务端另取的本周要跟，按 id 去重（先出现的留；不再因为 weekRows 为空就丢掉「我的」） */
export function 合并本周候选<T extends 行>(rows: T[], 我的rows: T[] | null | undefined, 周rows: T[] | null | undefined): T[] {
  const 已有 = new Set<string>();
  const 全: T[] = [];
  for (const r of [...rows, ...(我的rows ?? []), ...(周rows ?? [])]) if (!已有.has(r.id)) { 已有.add(r.id); 全.push(r); }
  return 全;
}

/** 页签上方那句；null = 不写。截断了（总数 > 返回条数）如实写总数，不写「就这」 */
export function 本周说明(o: { 条数: number; 周总数?: number; 周条数?: number; 总数: number; 全部条数: number; 有周数据: boolean }): string | null {
  if (o.条数 <= 0) return null;
  if (o.周总数 !== undefined && o.周条数 !== undefined && o.周总数 > o.周条数) return `本周要跟 ${o.周总数} 位，这里列最近到期的 ${o.周条数} 位`;
  if (!o.有周数据 && o.总数 > o.全部条数) return `最近 ${o.全部条数} 位里本周要跟的有 ${o.条数} 位`;
  return `本周要跟就这 ${o.条数} 位`;
}
