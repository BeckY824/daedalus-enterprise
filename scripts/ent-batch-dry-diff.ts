/**
 * 企业版正式库写入脚本共用（T-0581，1218A 收尾「结算 dry 101 vs 真写 100」）：①空跑按 ID 落清单、真写比对清单；②时间参数必须带时区。
 * 新文件，不改 ent-batch-audit-prefix.ts 的任何现有导出（另一分支在改那个文件）。
 *
 * ① ID 差分：
 *   空跑：写ID清单(路径, 元信息, ids)          → 落一份 JSON（脚本、批次、依据、生成时刻、条数、排序后的 id）
 *   真写（事务里、写完后、COMMIT 之前）：核对清单或抛(清单路径, 脚本名, 真写的ids) → 不一致抛错，调用方照常 ROLLBACK，整单不写，报「多写了 / 少写了」哪些 id
 *   纯函数：差分(空跑ids, 真写ids) → { 多: 真写有空跑没有, 少: 空跑有真写没有 }
 * ② 时间参数：解析带时区时间("…T22:30+08:00") → 毫秒；没带时区（含只写日期、写 Z / ±hh:mm 之外的）一律抛错，不猜时区。
 *   北京日界(ms) → 该时刻所在北京日 [起, 止)（止 = 次日 0 点），脚本内部按北京日界算「某天」，不看机器时区。
 *   取时间参数(argv, 键) → 脚本入口用：没传返回 undefined，格式不对打印提示并 exit 2（和 核参数 同一口径）。
 */
import { readFileSync, writeFileSync } from "node:fs";

const 北京偏移 = 8 * 3600e3;
const 日 = 24 * 3600e3;

export type 清单元信息 = { 脚本: string; 批次: string; 依据: string; 生成于: number };
export type ID清单 = 清单元信息 & { 版本: 1; 条数: number; ids: string[] };
export type 差分结果 = { 多: string[]; 少: string[] };

export function 差分(空跑: Iterable<string>, 真写: Iterable<string>): 差分结果 {
  const a = new Set(空跑), b = new Set(真写);
  return { 多: [...b].filter((x) => !a.has(x)).sort(), 少: [...a].filter((x) => !b.has(x)).sort() };
}

export function 写ID清单(路径: string, 元: 清单元信息, ids: Iterable<string>): ID清单 {
  const 排序 = [...new Set(ids)].sort();
  const 清单: ID清单 = { 版本: 1, ...元, 条数: 排序.length, ids: 排序 };
  writeFileSync(路径, JSON.stringify(清单, null, 1), { mode: 0o600 });
  return 清单;
}

export function 读ID清单(路径: string): ID清单 {
  let j: unknown;
  try { j = JSON.parse(readFileSync(路径, "utf8")); } catch (e) { throw new Error(`读不了空跑清单「${路径}」：${(e as Error).message}`); }
  const c = j as Partial<ID清单>;
  if (c?.版本 !== 1 || !Array.isArray(c.ids) || c.ids.some((x) => typeof x !== "string") || typeof c.脚本 !== "string") throw new Error(`「${路径}」不是空跑清单（版本 / ids / 脚本 对不上）`);
  return c as ID清单;
}

const 列 = (ids: string[]) => `${ids.length} 条：${ids.slice(0, 50).join("、")}${ids.length > 50 ? ` …（另 ${ids.length - 50} 条略）` : ""}`;

/** 真写的 id 集合和空跑清单不一致就抛；一致返回清单。调用方在事务里调，抛了就走自己的 ROLLBACK */
export function 核对清单或抛(路径: string, 脚本: string, 真写: Iterable<string>): ID清单 {
  const 清单 = 读ID清单(路径);
  if (清单.脚本 !== 脚本) throw new Error(`空跑清单是 ${清单.脚本} 生成的，不是 ${脚本}，整单不写`);
  const d = 差分(清单.ids, 真写);
  if (d.多.length || d.少.length) {
    throw new Error(`真写的 ID 集合和空跑清单（批次 ${清单.批次}，共 ${清单.条数} 条）不一致，整单回滚。真写多出 ${列(d.多)}；真写少了 ${列(d.少)}（空跑之后库又变了？重新空跑、重新报）`);
  }
  return 清单;
}

const 带时区式 = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** "YYYY-MM-DDTHH:mm[:ss[.SSS]]" 后面必须跟 Z 或 ±hh:mm；否则抛错。不给默认时区 */
export function 解析带时区时间(s: string): number {
  const m = 带时区式.exec(s.trim());
  if (!m) throw new Error(`时间「${s}」没带时区或格式不对：要写成 2025-01-02T22:30+08:00（北京时间写 +08:00，UTC 写 Z），不带时区不收`);
  const ms = Date.parse(s.trim().replace(" ", "T"));
  const 假 = () => new Error(`时间「${s}」不是一个真实存在的时刻`);
  if (Number.isNaN(ms)) throw 假();
  const [, y, mo, d, h, mi, sec] = m;
  // 回读核日历（2 月 30 日、25 点这类 Date.parse 不一定拒）：换回同偏移再比
  const 偏 = m[8] === "Z" ? 0 : (m[8][0] === "-" ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(4, 6))) * 60e3;
  const 回 = new Date(ms + 偏).toISOString();
  if (回.slice(0, 10) !== `${y}-${mo}-${d}` || 回.slice(11, 16) !== `${h}:${mi}` || (sec != null && 回.slice(17, 19) !== sec)) throw 假();
  return ms;
}

/** 该时刻所在的北京日 [起, 止)，止 = 次日 0 点；机器时区不影响 */
export function 北京日界(ms: number): { 起: number; 止: number } {
  const 起 = Math.floor((ms + 北京偏移) / 日) * 日 - 北京偏移;
  return { 起, 止: 起 + 日 };
}

/** 脚本入口用：没传返回 undefined；缺值 / 没带时区 / 不是真实时刻 → 打印提示、exit 2（什么都没写） */
export function 取时间参数(argv: readonly string[], 键: string): number | undefined {
  const i = argv.indexOf(键);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  try {
    if (v == null || v.startsWith("--")) throw new Error(`${键} 缺值：要写成 ${键} 2025-01-02T22:30+08:00`);
    return 解析带时区时间(v);
  } catch (e) {
    console.error(`${键}：${(e as Error).message}，不跑（什么都没写）`);
    process.exit(2);
  }
}

/** 取 --ids-out（空跑必带）/ --ids-from（真写必带）：路径参数，缺了 exit 2 */
export function 取清单路径(argv: readonly string[], 键: "--ids-out" | "--ids-from"): string {
  const i = argv.indexOf(键);
  const v = i >= 0 ? argv[i + 1] : undefined;
  if (v == null || v.startsWith("--") || !v.trim()) {
    console.error(`缺 ${键} <文件路径>（${键 === "--ids-out" ? "空跑把将改的 ID 清单落到这个文件" : "真写拿它和空跑清单比对，不一致整单回滚"}），不跑（什么都没写）`);
    process.exit(2);
  }
  return v.trim();
}
