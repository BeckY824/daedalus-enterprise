/**
 * 整份保存的设置卡，两个人先后存不互相盖（T-1594）：拿「打开时看到的」分清谁改了哪一处，再和库里最新的合。
 * 表逐格合；名单按加了谁、去掉谁合；同一格两人改得不同 = 撞，整笔不存，由调用方说清是哪一格。纯函数
 */
import { 同格, type 格表 } from "./three-way";

const 是表 = (v: unknown): v is 格表 => !!v && typeof v === "object" && !Array.isArray(v);
const 是名单 = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
/** 键的先后不算不同；没设的几种写法算同一个 */
const 排 = (v: unknown): unknown => (Array.isArray(v) ? v.map(排) : 是表(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, 排(v[k])])) : v);
const 同 = (a: unknown, b: unknown): boolean => (typeof (a ?? "") !== "object" && typeof (b ?? "") !== "object" ? 同格(a, b) : JSON.stringify(排(a)) === JSON.stringify(排(b)));

function 合值(看: unknown, 我: unknown, 新: unknown, 路: string[], 撞: string[][]): unknown {
  if (同(我, 看) || 同(我, 新)) return 新;
  if (同(新, 看)) return 我;
  if (是名单(看) && 是名单(我) && 是名单(新)) {
    // 我只换了先后：按我的先后摆，别人去掉的不回来、新加的接在后面
    const 只换先后 = (x: string[]) => 同([...看].sort(), [...x].sort());
    if (只换先后(我) && 只换先后(新)) { 撞.push(路); return 我; } // 两人排得不一样，分不出听谁的
    if (只换先后(我)) return [...我.filter((x) => 新.includes(x)), ...新.filter((x) => !我.includes(x))];
    return [...新.filter((x) => !看.includes(x) || 我.includes(x)), ...我.filter((x) => !看.includes(x) && !新.includes(x))];
  }
  if (是表(看) && 是表(我) && 是表(新)) {
    const 键 = [...new Set([...Object.keys(新), ...Object.keys(我), ...Object.keys(看)])];
    const 取 = (t: 格表, k: string) => (Object.hasOwn(t, k) ? t[k] : undefined);
    return Object.fromEntries(键.map((k) => [k, 合值(取(看, k), 取(我, k), 取(新, k), [...路, k], 撞)]).filter(([, v]) => v !== undefined));
  }
  撞.push(路);
  return 我;
}

/** 撞 = 每一处从外到里的键 */
export function 三方合整份(看到的: 格表, 我: 格表, 最新: 格表): { 合: 格表; 撞: string[][] } {
  const 撞: string[][] = [];
  return { 合: 合值(看到的, 我, 最新, [], 撞) as 格表, 撞 };
}

export const 撞了话 = (哪些: readonly string[]): string => `${[...new Set(哪些)].map((x) => `「${x}」`).join("、")}刚被别人改过，没存上。刷新后再改`;
