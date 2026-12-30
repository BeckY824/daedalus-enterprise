/**
 * 跟账号走的界面偏好（T-0289，P-界面-81）：键白名单和校验。纯函数，前后端共用；读写库在 user-pref-db.ts。
 * 键：cols:<页> = DataList 的列显示；shown:<页> = 筛选栏哪些摆外面；chips:<页> = 常用筛选胶囊（T-0860，结构和校验在 quick-chips.ts，不走 验偏好、不整格覆盖）。
 * 每人行数由白名单封顶，不另设条数。新加列表页（DataList 的 页 / useCustomFilters 的 页）要在这里登记，漏了 tests/user-pref.test.ts 会红。
 */
import type { 胶囊 } from "@/lib/quick-chips";

const 列页 = ["customers", "pool", "contacts", "leads", "invoicing", "channels", "channels-main", "cold-projects", "ent-projects", "ent-projects-market", "ent-leads-v2", "projects", "invoice-asks"];
const 外露页 = ["customers", "projects", "pool", "channels"];
const 常用筛选页 = ["customers", "projects"];

/** null = 恢复默认（没调过的样子） */
export type 偏好值 = string[] | null;
/** 布局带下来的一格：cols / shown 是偏好值，chips 是胶囊 */
export type 存着的值 = 偏好值 | 胶囊[];
export type 偏好类 = "cols" | "shown" | "chips";

const 白名单 = new Map<string, 偏好类>([
  ...列页.map((p): [string, 偏好类] => [`cols:${p}`, "cols"]),
  ["shown:reply-suggest", "shown"], // 建议回复本人开没开（T-0660）：["开"] 是开着
  ["cols:density", "cols"], // 列表行高两档（T-1094），不是哪一页的列：全站一个选择
  ...外露页.map((p): [string, 偏好类] => [`shown:${p}`, "shown"]),
  ...常用筛选页.map((p): [string, 偏好类] => [`chips:${p}`, "chips"]),
]);

export const 偏好键类 = (键: unknown): 偏好类 | undefined => (typeof 键 === "string" ? 白名单.get(键) : undefined);

/** 本机旧键（list-cols:<页> / list-filters:<页>）对应的账号键；不在白名单的页回 null（照旧只存本机） */
export function 账号键of(本机键: string): string | null {
  const 键 = 本机键.replace(/^list-cols:/, "cols:").replace(/^list-filters:/, "shown:");
  return 键 !== 本机键 && 白名单.has(键) ? 键 : null;
}

/** 单值上限（UTF-8 字节） */
export const 偏好值上限 = 4096;

const 是列清单 = (v: unknown): v is 偏好值 => v === null || (Array.isArray(v) && v.every((x) => typeof x === "string"));

/** 写之前验：键在白名单、是字符串数组或 null、不超长。文 = 要落库的 JSON */
export function 验偏好(键: unknown, 值: unknown): { ok: true; 键: string; 文: string } | { ok: false; error: string } {
  const 类 = 偏好键类(键);
  if (!类 || 类 === "chips") return { ok: false, error: "不认识这一项偏好" };
  if (!是列清单(值)) return { ok: false, error: "偏好的格式不对" };
  const 文 = JSON.stringify(值);
  if (new TextEncoder().encode(文).length > 偏好值上限) return { ok: false, error: "偏好太长，存不下" };
  return { ok: true, 键: 键 as string, 文 };
}

/** 读出来的旧勾选里混了不是字的（如 [1,null]）：滤掉坏的、留好的，不然列表整页打不开（T-0848）。没坏的原样返回同一个数组；一个好的都没有、或不是清单回 undefined（当没存过） */
export function 滤坏勾选(v: unknown): 偏好值 | undefined {
  if (是列清单(v)) return v;
  const 好 = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return 好.length ? 好 : undefined;
}

/** 库里那一格读成值；坏的回 undefined（当没存过） */
export function 读偏好文(文: string): 偏好值 | undefined {
  try {
    return 滤坏勾选(JSON.parse(文));
  } catch {
    return undefined;
  }
}
