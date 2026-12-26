/**
 * 客户的「历史负责人」怎么摆（企业版 D-36，2026-10-24）。只管排和说，界面也引（不能碰 prisma）；
 * 读库在 owner-log-db.ts 的 历史负责人of
 */
import { 无负责人占位名 } from "./pool";

export type 换负责人记录 = {
  at: string;
  /** 谁转的；人删了是 null */
  操作人: string | null;
  从: string | null;
  到: string | null;
  kind: string;
  /** 客户三态：这次换负责人把钟归零了（转让、离职交接算出来的；没算过 / 不归零 = 没有这一项） */
  三态归零?: true;
  /** 12-22 逐项选：直接转时填的原因、转的那一刻的最近一次跟进（ISO）、重复咨询次数；没有就不带 */
  原因?: string;
  最近跟进?: string | null;
  重复咨询?: number | null;
  /** 出公海那两种（claim / pool-assign）：操作人就是接手人 = 自己领的（按 id 比，不按名字）；没存 = 认不出，按「出公海」说 */
  自己领?: boolean;
  /** T-1176：领取那一刻的认领评级（「A，82 分」/「未评」）；只给上级链、本线条线总管理、系统管理员 */
  领取评级?: string;
};

const 种类说法: Record<string, string> = {
  assign: "改负责人",
  "market-assign": "分配",
  "overdue-assign": "超时未跟进自动转",
  "repeat-sleep-assign": "重复咨询遇沉睡自动分配",
  claim: "出公海·自己领取",
  "pool-assign": "出公海·他人分配",
  deactivate: "成员停用转交",
  undo: "撤销",
  "pool-release": "进公海",
};
export const 换负责人怎么来的 = (kind: string) => 种类说法[kind] ?? "改负责人";

/**
 * 出客户公海归销售那两种换人（E-797 第 2 条）说「自己领取」还是「他人分配」：
 *   - 操作人就是接手人 → 自己领取（只有自己点领取才会这样；管理分配给自己也是自己，写自己领取不算错：他确实自己拿的）；
 *   - 操作人不是接手人（管理分配、脚本放出公海）→ 他人分配（操作人名）；
 *   - 认不出谁操作的（操作人没了、老记录没存「自己领」）→ 只说「出公海」，不猜。
 * 不是这两种返回 null
 */
export function 出公海怎么来的(r: Pick<换负责人记录, "kind" | "操作人" | "自己领">): string | null {
  if (r.kind !== "claim" && r.kind !== "pool-assign") return null;
  if (r.自己领 === true) return "自己领取";
  if (r.自己领 === false && r.操作人) return `他人分配（${r.操作人}）`;
  return "出公海";
}

/**
 * 历史负责人：原负责人们，最近换走的在前，同一个人只出现一次；现任不算（转走又转回来的，眼下就是他）。
 * 记录按时间正序传进来
 */
export function 历史负责人们(记录: 换负责人记录[], 现任: string): string[] {
  const 们: string[] = [];
  for (let i = 记录.length - 1; i >= 0; i--) {
    const 从 = 记录[i].从;
    // 占位账号不是人（进公海清负责人后领走：从 = 占位账号），不列
    if (从 && 从 !== 现任 && 从 !== 无负责人占位名 && !们.includes(从)) 们.push(从);
  }
  return 们;
}

/**
 * 最近一条换负责人记录的 kind：不信传进来的数组顺序，显式按 at 取最大（同时刻取靠后的）。
 * 详情页撤回入口按它判；来源 历史负责人of 本来按时间正序、且不截可见范围，这里是兜底
 */
export function 最近一条kind(记录: Pick<换负责人记录, "at" | "kind">[]): string | undefined {
  let 最: Pick<换负责人记录, "at" | "kind"> | undefined;
  for (const r of 记录) if (!最 || Date.parse(r.at) >= Date.parse(最.at)) 最 = r;
  return 最?.kind;
}

/** 悬停里那一行：「王五 把负责人从 张三 换成 李四（改负责人）」，时间另摆 */
export function 换负责人一句(r: 换负责人记录): string {
  const 公海 = 出公海怎么来的(r);
  const 头 = 公海
    ? `出公海归 ${r.到 ?? "（没有）"}（${公海}）`
    : `${r.操作人 ?? "已删除的成员"} 把负责人从 ${r.从 ?? "（没有）"} 换成 ${r.到 ?? "（没有）"}（${换负责人怎么来的(r.kind)}）`;
  const 话 = r.原因 === undefined ? 头 : `${头}；${转让留痕一句(r)}`;
  return r.领取评级 ? `${话}；领取时评级：${r.领取评级}` : 话;
}

/** 12-22：「原因：…；最近一次跟进：11-18；重复咨询：2 次」，取不到的写「—」（判定页 #9） */
export function 转让留痕一句(r: Pick<换负责人记录, "原因" | "最近跟进" | "重复咨询">): string {
  const 日 = r.最近跟进 ? r.最近跟进.slice(0, 10) : "—";
  return `原因：${r.原因 || "—"}；最近一次跟进：${日}；重复咨询：${r.重复咨询 == null ? "—" : `${r.重复咨询} 次`}`;
}
