/**
 * 组织规则几个人同时改（T-1581）：几张表和结束状态叫法按格、几个单独的上限按数，拿「打开时看到的」和库里最新的三方合（lib/three-way.ts）。
 * 没交「看到的」（场景包、开关总览、开着旧页面的）照旧整份替换。纯函数，界面和服务端共用
 */
import { 同格, 三方合格, type 格表 } from "@/lib/three-way";
import { 挡时限改动, type 时限范围 } from "@/lib/enterprise/edit-perm-table";
import { 合上改动, type 组织规则, type 规则改动 } from "@/lib/project-core/org-rules";

/** 页面打开时看到的：只交这次要存的那几样 */
export type 看到的规则 = { 默认上限?: number | null; 每人上限?: 格表; 必填?: 格表; 节点天数?: 格表; 外贸节点天数?: 格表; 出口叫法?: 格表; 培育计划上限?: number | null; 无效原因上限?: number | null };
/** 结束状态叫法摊成一格一个：「阶段·第几个」→ 叫法，空着的不留（StageRule.tsx 的草稿也用这个键） */
export const 叫法格 = (阶段: string, i: 0 | 1): string => `${阶段}·${i}`;
export function 摊平叫法(叫法: Readonly<Record<string, readonly (string | null)[] | null | undefined>>): Record<string, string> {
  return Object.fromEntries(Object.entries(叫法).flatMap(([s, v]) => ([0, 1] as const).flatMap((i) => (v?.[i] ? [[叫法格(s, i), v[i]]] : []))));
}
/** 存成后回给页面的：合出来、真存下的那份 */
export type 规则表 = Pick<组织规则["公海"], "默认上限" | "每人上限"> & Pick<组织规则["节点推进"], "必填"> & Pick<组织规则["超时回收"], "节点天数" | "外贸节点天数"> & Pick<组织规则["阶段"], "培育计划上限" | "无效原因上限"> & { 出口叫法: Record<string, string> };
export const 规则表of = (r: 组织规则): 规则表 => ({
  默认上限: r.公海.默认上限, 每人上限: r.公海.每人上限, 必填: r.节点推进.必填, 节点天数: r.超时回收.节点天数, 外贸节点天数: r.超时回收.外贸节点天数,
  出口叫法: 摊平叫法(r.阶段.出口叫法), 培育计划上限: r.阶段.培育计划上限, 无效原因上限: r.阶段.无效原因上限,
});

/** 撞的格：人 = 每人上限那张，键是人的 id，名字由服务端查；别的直接带写进话里的叫法 */
export type 撞格 = { 人: string } | { 叫: string };

const 是表 = (x: unknown): x is 格表 => !!x && typeof x === "object" && !Array.isArray(x);

export function 合四张表(现在: 组织规则, 改: 规则改动, 看到的?: 看到的规则 | null): { 改: 规则改动; 撞: 撞格[] } {
  if (!是表(看到的) || !是表(改)) return { 改, 撞: [] };
  const 看 = 看到的 as 看到的规则;
  const 撞: 撞格[] = [];
  const 出: 规则改动 = { ...改 };
  const 合表 = (我: unknown, 看的: unknown, 最新: 格表, 叫: (k: string) => 撞格): 格表 | null => {
    if (!是表(我) || !是表(看的)) return null;
    const r = 三方合格(看的, 我, 最新);
    撞.push(...r.撞.map(叫));
    return r.合;
  };
  if (是表(改.公海)) {
    const g = { ...改.公海 };
    const 每人 = 合表(g.每人上限, 看.每人上限, 现在.公海.每人上限, (人) => ({ 人 }));
    if (每人) g.每人上限 = 每人 as typeof g.每人上限;
    if (g.默认上限 !== undefined && 看.默认上限 !== undefined) {
      const 最新 = 现在.公海.默认上限;
      if (同格(g.默认上限, 看.默认上限)) g.默认上限 = 最新;
      else if (!同格(最新, 看.默认上限) && !同格(最新, g.默认上限)) 撞.push({ 叫: "「默认每人最多几个」" });
    }
    出.公海 = g;
  }
  if (是表(改.超时回收)) {
    const t = { ...改.超时回收 };
    const 内 = 合表(t.节点天数, 看.节点天数, 现在.超时回收.节点天数, (k) => ({ 叫: `「${k}」` }));
    if (内) t.节点天数 = 内 as typeof t.节点天数;
    const 外 = 合表(t.外贸节点天数, 看.外贸节点天数, 现在.超时回收.外贸节点天数 ?? {}, (k) => ({ 叫: `外贸「${k}」` }));
    if (外) t.外贸节点天数 = 外 as typeof t.外贸节点天数;
    出.超时回收 = t;
  }
  if (是表(改.节点推进)) {
    const 必填 = 合表(改.节点推进.必填, 看.必填, 现在.节点推进.必填, (k) => ({ 叫: `「${k}」` }));
    if (必填) 出.节点推进 = { ...改.节点推进, 必填: 必填 as NonNullable<规则改动["节点推进"]>["必填"] };
  }
  if (是表(改.阶段)) {
    const a = { ...改.阶段 };
    const 我的 = a.出口叫法 as unknown;
    // 形状不对的不合，原样交给 合上改动 报错
    if (是表(我的) && Object.values(我的).every((v) => v == null || (Array.isArray(v) && v.length === 2 && v.every((x) => x === null || typeof x === "string")))) {
      const 剪 = Object.fromEntries(Object.entries(我的 as Record<string, (string | null)[] | null>).map(([s, v]) => [s, v && v.map((x) => x?.trim() || null)]));
      const 合 = 合表(摊平叫法(剪), 看.出口叫法, 摊平叫法(现在.阶段.出口叫法), (k) => ({ 叫: `「${k.split("·")[0]}阶段${k.endsWith("·0") ? "走成" : "没走成"}的叫法」` }));
      if (合) {
        const 阶段们 = [...new Set([...Object.keys(剪), ...Object.keys(合).map((k) => k.split("·")[0])])];
        a.出口叫法 = Object.fromEntries(阶段们.map((s) => [s, [(合[叫法格(s, 0)] as string) ?? null, (合[叫法格(s, 1)] as string) ?? null] as const]));
      }
    }
    for (const k of ["培育计划上限", "无效原因上限"] as const) {
      if (a[k] === undefined || 看[k] === undefined) continue;
      const 最新 = 现在.阶段[k];
      if (同格(a[k], 看[k])) a[k] = 最新;
      else if (!同格(最新, 看[k]) && !同格(最新, a[k])) 撞.push({ 叫: `「${k.slice(0, 4)}」的字数上限` });
    }
    出.阶段 = a;
  }
  return { 改: 出, 撞 };
}

/**
 * 拿最新的那份算出要存的：先合表，再按合出来的实际改动判时限权限（别人刚改的不算成 TA 的），再报撞格，最后过 合上改动 的填错检查。
 * 范围 = 这人能改哪几个节点的时限；没碰超时回收时用不上
 */
export function 算组织规则(现在: 组织规则, 改: 规则改动, 看到的: 看到的规则 | null | undefined, 范围: 时限范围, 选项: { 冷新口径开?: boolean } = {}):
  { 新: 组织规则 } | { error: string } | { 撞: 撞格[] } {
  const 合 = 合四张表(现在, 改, 看到的);
  const 挡 = 合.改?.超时回收 !== undefined ? 挡时限改动(范围, 现在.超时回收, 合.改.超时回收) : null;
  if (挡) return { error: 挡 };
  if (合.撞.length) return { 撞: 合.撞 };
  const 新 = 合上改动(现在, 合.改, new Date(), 选项);
  return "error" in 新 ? { error: 新.error } : { 新 };
}
