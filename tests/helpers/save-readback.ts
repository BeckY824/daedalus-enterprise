/**
 * 保存后回读（T-1751）：交了几个字段，库里就该有几个。保存动作跑完，把提交的那份和从库里读回的那份逐项比。
 *
 * 比法（两边都按「提交的键」走；提交里套着的对象先由调用方摊平、读库函数按同样的键名返回）：
 * - 读回的对象里没有这个键：算丢（哪怕交的是空值），防读库函数漏选一列还照样绿。
 * - 交的值是 undefined：算没交，不比、不计数。
 * - 空值：null 和 "" 算一样；0、false、纯空格都不算空。
 * - 日期：有一边是 Date 时按毫秒时刻比，另一边可以是 Date 或带时间的 ISO 串；
 *   另一边是只到日的串（年-月-日）时，按北京时间取 Date 的那一天比。
 * - 小数：有一边是 number、另一边是 number 或库里的 Decimal 对象时按数值比（差小于 1e-9）；字符串不和数字互认。
 * - 字符串原样比，不去首尾空白；数组和普通对象按 JSON 文本比。
 * - 放过的字段要写理由；理由空着、或放过了没交的字段，直接报错。
 */
export type 回读行 = Record<string, unknown>;
export type 放过表 = Record<string, string>;

const 空 = (v: unknown) => v === null || v === undefined || v === "";
const 只到日 = /^\d{4}-\d{2}-\d{2}$/;
const 是小数对象 = (v: unknown): v is { toNumber: () => number } => typeof (v as { toNumber?: unknown } | null)?.toNumber === "function";

function 日期一样(日: Date, 另: unknown): boolean {
  if (另 instanceof Date) return 日.getTime() === 另.getTime();
  if (typeof 另 !== "string") return false;
  if (只到日.test(另)) return new Date(日.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10) === 另;
  return 日.getTime() === new Date(另).getTime();
}

export function 值一样(交: unknown, 库: unknown): boolean {
  if (空(交) || 空(库)) return 空(交) && 空(库);
  if (库 instanceof Date) return 日期一样(库, 交);
  if (交 instanceof Date) return 日期一样(交, 库);
  const 数 = (v: unknown) => (typeof v === "number" ? v : 是小数对象(v) ? v.toNumber() : null);
  const a = 数(交), b = 数(库);
  if (a !== null || b !== null) return a !== null && b !== null && Math.abs(a - b) < 1e-9;
  if (typeof 交 === "object" || typeof 库 === "object") return JSON.stringify(交) === JSON.stringify(库);
  return 交 === 库;
}

/** 逐项比，回「对不上的字段名」和「比了哪些」。不抛对不上，只抛放过表写错 */
export function 逐项比(提交: 回读行, 库行: 回读行, 放过: 放过表 = {}): { 比了: string[]; 对不上: string[] } {
  for (const [键, 理由] of Object.entries(放过)) {
    if (!String(理由 ?? "").trim()) throw new Error(`放过「${键}」没写理由`);
    if (提交[键] === undefined) throw new Error(`放过「${键}」：提交里没有这个字段，从放过表里去掉`);
  }
  const 比了 = Object.keys(提交).filter((k) => 提交[k] !== undefined && !(k in 放过));
  return { 比了, 对不上: 比了.filter((k) => !(k in 库行) || !值一样(提交[k], 库行[k])) };
}

/** 保存动作跑完后调：读库、逐项比，有一项对不上就抛错并报出字段名。回比了哪些字段 */
export async function 保存后回读(提交: 回读行, 读库: () => Promise<回读行 | null | undefined>, 放过: 放过表 = {}): Promise<string[]> {
  const 库行 = await 读库();
  if (!库行) throw new Error("库里读不到这条记录");
  const { 比了, 对不上 } = 逐项比(提交, 库行, 放过);
  if (!比了.length) throw new Error("一个字段都没比");
  if (对不上.length) {
    const 说 = 对不上.map((k) => `${k}：交的 ${JSON.stringify(提交[k])}，库里 ${k in 库行 ? JSON.stringify(库行[k]) : "没有这一项"}`);
    throw new Error(`保存后回读对不上 ${对不上.length} 项（${对不上.join("、")}）\n${说.join("\n")}`);
  }
  return 比了;
}
