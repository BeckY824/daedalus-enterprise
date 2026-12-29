/**
 * 按格三方合并（T-1581）：一张「节点 / 人 → 值」的表，几个人各开一页同时改，按打开时看到的那份分清谁改了哪格，
 * 后存的不把先存的盖掉。界面和服务端共用，纯函数
 */
export type 格表 = Record<string, unknown>;

/** 没设的几种写法（没这个键、null、空串、空数组）算同一个；0 是有效值；3 和 "3" 同值；数组不论先后 */
const 格值 = (v: unknown): string => {
  if (v === null || v === undefined || v === "") return "";
  if (Array.isArray(v)) return v.length ? JSON.stringify(v.map(String).sort()) : "";
  return String(v);
};

export const 同格 = (a: unknown, b: unknown): boolean => 格值(a) === 格值(b);

export const 键们 = (...表: 格表[]): string[] => [...new Set(表.flatMap((t) => Object.keys(t)))];

export const 同表 = (a: 格表, b: 格表): boolean => 键们(a, b).every((k) => 同格(a[k], b[k]));

/**
 * 我没改的格留最新的；我改了、最新的还是我看到的那样（或已经和我改的一样）就用我的；
 * 两人改同一格改得不同 = 撞，合里先放我的，要不要存由调用方看「撞」定。没设的格不进「合」
 */
export function 三方合格(看到的: 格表, 我: 格表, 最新: 格表): { 合: 格表; 撞: string[] } {
  const 合: 格表 = {};
  const 撞: string[] = [];
  for (const k of 键们(最新, 看到的, 我)) {
    const 我改了 = !同格(我[k], 看到的[k]);
    const v = 我改了 ? 我[k] : 最新[k];
    if (我改了 && !同格(最新[k], 看到的[k]) && !同格(最新[k], 我[k])) 撞.push(k);
    if (格值(v) !== "") 合[k] = v;
  }
  return { 合, 撞 };
}
