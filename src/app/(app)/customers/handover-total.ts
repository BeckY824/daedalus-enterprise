/**
 * 客户页顶「交接待确认」聚合条的数（UI-1208e A1 修：原来离职交接各批次按 0 位算、总数偏小）。
 * 纯函数：每笔交接涉及的客户数 = 点名交的客户数（客户总数）；离职交接「全部」不点名时看 个数.客户（离职段那句同源）；
 * 总数 = 所有待确认交接（等我确认 + 我发起、还待确认的，含离职交接各批次）逐笔累加，不去重（同一位客户不会同时在两笔待确认里：服务端交接中拦重）。
 */
export type 交接计数行 = { kind: string; 客户总数: number; 个数?: Record<string, number> };

export function 一笔涉及客户数(h: 交接计数行): number {
  if (h.客户总数 > 0) return h.客户总数;
  return h.kind === "离职" ? Math.max(0, h.个数?.["客户"] ?? 0) : 0;
}

export function 交接涉及客户总数(行们: readonly 交接计数行[]): number {
  return 行们.reduce((n, h) => n + 一笔涉及客户数(h), 0);
}

/** 单独转项目的单（T-1777）：读数带 项目们；客户的单和离职交接不带 */
type 可能项目单 = { 项目们?: readonly unknown[] };
export const 交的 = (h: 可能项目单): "客户" | "项目" => (h.项目们 ? "项目" : "客户");

/** 项目单交几个：项目们 只有前几个名字，总数在 个数.项目 */
export const 一笔项目数 = (h: { 项目们?: readonly unknown[]; 个数?: Record<string, number> }): number => (h.项目们 ? Math.max(h.个数?.["项目"] ?? 0, h.项目们.length) : 0);

/** 几笔放一起说：全是项目单「项目」，一笔都没有「客户」，混着两样都写 */
export function 一起交的(行们: readonly 可能项目单[]): string {
  const 项 = 行们.filter((h) => h.项目们).length;
  return !项 ? "客户" : 项 === 行们.length ? "项目" : "客户和项目";
}

const 名列几个 = 10;
/** 「甲、乙 等 12 个」：最多列 10 个，和客户名同一个列法 */
export function 列项目名(名们: readonly string[], 总数 = 名们.length): string {
  const 列 = 名们.slice(0, 名列几个);
  if (!列.length) return 总数 > 0 ? `${总数} 个` : "";
  return `${列.join("、")}${总数 > 列.length ? ` 等 ${总数} 个` : ""}`;
}

/** 审核相关几行写的「客户：…」/「项目：…」；项目已经不在发起人名下、一个都列不出时不写 */
export function 审核行名单(r: { 客户名: string; 项目们?: readonly { 名: string }[] }): string {
  if (!r.项目们) return `客户：${r.客户名}`;
  const 名 = 列项目名(r.项目们.map((p) => p.名));
  return 名 ? `项目：${名}` : "";
}
