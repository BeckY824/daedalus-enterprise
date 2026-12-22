/**
 * 「更多筛选」里按字段类型筛（E-1095 第 3 条，1214A-filt）：列表里显示的字段，按它的类型给筛法。
 * 类型四种：multi 选项多选、date 起止日期、num 数字区间、has 有 / 无（电话、邮箱这类只给有无，不许按片段试探）。
 *
 * 地址栏只占一个参数 xf：`键:值;键:值`。值的写法
 *  - multi：各项各自 encodeURIComponent 后用逗号连（项里的逗号、分号、冒号都被转掉）
 *  - date / num：`起~止`，可以只写一头
 *  - has：`1` 有、`0` 无
 * 服务端只认「这个人看得到的条目」：调用方把看不到的条目（字段权限藏的、金额按行遮的）从名单里拿掉再传进来，
 * 地址栏手写那一项就和没写一样，不报错、不提示。纯函数、不连库，前后端同用。
 */
import { 创建时间段, 是日期 } from "@/lib/custom-date-range";

export type 额外类型 = "multi" | "date" | "num" | "has";

export type 额外值 =
  | { 类型: "multi"; 值: string[] }
  | { 类型: "date"; 起: string; 止: string }
  | { 类型: "num"; 小?: number; 大?: number }
  | { 类型: "has"; 有: boolean };

/** 一个能筛的字段：键只许小写字母数字和下划线（进地址栏） */
export type 额外条目<W> = {
  键: string;
  名: string;
  类型: 额外类型;
  /** multi 的候选（值、显示字）；认值只认这里的 */
  选项?: readonly { value: string; label: string }[];
  /** 换成库里的条件；返回 null = 这个值筛不出东西，当没筛 */
  条件: (v: 额外值) => W | null;
  /** 要先查库才写得出条件的（按排第一的联系人判这类）：有它就用它、不用 条件。返回 null 同样当没筛 */
  异步条件?: (v: 额外值) => Promise<W | null>;
};

const 最长 = 2000, 最多段 = 24, 最多选 = 60;

const 是数 = (s: string) => /^-?\d{1,15}(\.\d{1,4})?$/.test(s);

function 解值(类型: 额外类型, 原: string, 选项?: readonly { value: string }[]): 额外值 | null {
  if (类型 === "has") return 原 === "1" ? { 类型, 有: true } : 原 === "0" ? { 类型, 有: false } : null;
  if (类型 === "multi") {
    const 认 = 选项 ? new Set(选项.map((o) => o.value)) : null;
    const 值 = [...new Set(原.split(",").map((x) => { try { return decodeURIComponent(x); } catch { return ""; } }).filter(Boolean))]
      .filter((x) => !认 || 认.has(x)).slice(0, 最多选);
    return 值.length ? { 类型, 值 } : null;
  }
  const [a = "", b = "", ...多] = 原.split("~");
  if (多.length) return null;
  if (类型 === "date") {
    const 段 = 创建时间段(a, b);
    if (!段) return null;
    // 只留认得的日期，倒过来的对调（同创建时间段）
    const x = 是日期(a) ? a : "", y = 是日期(b) ? b : "";
    return x && y && x > y ? { 类型, 起: y, 止: x } : { 类型, 起: x, 止: y };
  }
  const 小 = 是数(a) ? Number(a) : undefined, 大 = 是数(b) ? Number(b) : undefined;
  if (小 === undefined && 大 === undefined) return null;
  return 小 !== undefined && 大 !== undefined && 小 > 大 ? { 类型, 小: 大, 大: 小 } : { 类型, 小, 大 };
}

/** 读地址栏的 xf：只留名单里有的键、值合格的；重复键以最后一个为准 */
export function 解析额外筛选<W>(raw: string | undefined | null, 条目们: readonly 额外条目<W>[]): Map<string, 额外值> {
  const 出 = new Map<string, 额外值>();
  if (!raw || typeof raw !== "string" || raw.length > 最长) return 出;
  for (const 段 of raw.split(";").slice(0, 最多段)) {
    const i = 段.indexOf(":");
    if (i < 1) continue;
    const 条 = 条目们.find((x) => x.键 === 段.slice(0, i));
    if (!条) continue;
    const v = 解值(条.类型, 段.slice(i + 1), 条.选项);
    if (v) 出.set(条.键, v);
  }
  return 出;
}

export function 写额外筛选(m: ReadonlyMap<string, 额外值>): string {
  const 段: string[] = [];
  for (const [k, v] of m) {
    if (v.类型 === "has") 段.push(`${k}:${v.有 ? 1 : 0}`);
    else if (v.类型 === "multi") 段.push(`${k}:${v.值.map(encodeURIComponent).join(",")}`);
    else if (v.类型 === "date") 段.push(`${k}:${v.起}~${v.止}`);
    else 段.push(`${k}:${v.小 ?? ""}~${v.大 ?? ""}`);
  }
  return 段.join(";");
}

/** 改其中一项（v 为 null = 清掉这一项），回写好的 xf 字符串 */
export function 改额外筛选<W>(raw: string | undefined, 条目们: readonly 额外条目<W>[], 键: string, v: 额外值 | null): string {
  const m = 解析额外筛选(raw, 条目们);
  if (v) m.set(键, v); else m.delete(键);
  return 写额外筛选(m);
}

/** 换成库里的条件（AND 一起用）。传进来的名单就是这个人看得到的名单 */
export async function 额外筛选条件<W>(raw: string | undefined | null, 条目们: readonly 额外条目<W>[]): Promise<W[]> {
  const m = 解析额外筛选(raw, 条目们);
  const 出: W[] = [];
  for (const 条 of 条目们) {
    const v = m.get(条.键);
    if (!v) continue;
    const w = 条.异步条件 ? await 条.异步条件(v) : 条.条件(v);
    if (w) 出.push(w);
  }
  return 出;
}

/** 有没有真在筛（快路径要不要让位给老路） */
export const 额外筛选有 = <W>(raw: string | undefined | null, 条目们: readonly 额外条目<W>[]): boolean => 解析额外筛选(raw, 条目们).size > 0;

/** 日期值 → { gte, lte }（北京日界线，同创建时间段） */
export const 日期段 = (v: 额外值): { gte?: Date; lte?: Date } | null => (v.类型 === "date" ? 创建时间段(v.起, v.止) : null);
