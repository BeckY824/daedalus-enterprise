/** 财务板块的指定人名单（T-1056）：键和解析，纯函数，不碰库（org.ts 读组织时用）。存取和判定见 finance-people.ts */
import type { 组织 } from "./org-core";

/** Setting 键，值 = { 财务?: string[], 生产?: string[], 发运?: string[] }，人是 User.id */
export const 指定人键 = "enterprise.finance_people";
export const 指定人岗位们 = ["财务", "生产", "发运"] as const;
export type 指定人岗位 = (typeof 指定人岗位们)[number];
/** 拿掉的 = 从生产 / 发运名单里去掉过的人：没有业务角色时照旧只当岗位账号，不变回能看公海的普通账号 */
export type 指定人原文 = Partial<Record<指定人岗位 | "拿掉的", string[]>>;

/** 原文里的名单（不按在职过滤，设置页要看得到停用的）；不是数组的那份当没设 */
export function 指定人原文of(v: string | null | undefined): 指定人原文 {
  let 解: unknown;
  try { 解 = v ? JSON.parse(v) : null; } catch { return {}; }
  if (!解 || typeof 解 !== "object" || Array.isArray(解)) return {};
  const 出: 指定人原文 = {};
  for (const k of [...指定人岗位们, "拿掉的"] as const) {
    const xs = (解 as Record<string, unknown>)[k];
    if (Array.isArray(xs)) 出[k] = [...new Set(xs.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()))];
  }
  return 出;
}

/** 只留在职的。财务那份存了但一个在职的都不剩 = 当没设（回到写死的两位），不让财务整个没人 */
export function 解指定人(v: string | null | undefined, org: 组织): NonNullable<组织["指定人"]> {
  const 出: NonNullable<组织["指定人"]> = {};
  const 原 = 指定人原文of(v);
  for (const k of 指定人岗位们) {
    const xs = 原[k];
    if (!xs) continue;
    const 在 = new Set(xs.filter((x) => org.成员.has(x)));
    if (k !== "财务" || 在.size) 出[k] = 在;
  }
  return 出;
}
