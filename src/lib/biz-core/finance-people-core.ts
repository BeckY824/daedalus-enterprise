/** 财务板块的指定人名单（T-1056）：键和解析，纯函数，不碰库（org.ts 读组织时用）。存取和判定见 finance-people.ts */
import type { 组织 } from "@/lib/project-core/org-core";

/** Setting 键，值 = { 财务?: string[], 生产?: string[], 发运?: string[] }，人是 User.id */
export const 指定人键 = "enterprise.finance_people";
export const 指定人岗位们 = ["财务", "生产", "发运"] as const;
export type 指定人岗位 = (typeof 指定人岗位们)[number];
/** 财务名单只收有业务角色的人：服务端拦和设置页置灰共用这一句 */
export const 缺业务角色话 = "TA 还没有业务角色，先在成员里设好角色再加";
/** 拿着「打开时看到的」改出来的名单，合到最新名单上：只加减自己动过的人，别人刚加、刚去掉的照旧（T-1581） */
export const 合名单 = (看到的: readonly string[], 改成: readonly string[], 最新: readonly string[]): string[] => [
  ...new Set([...最新.filter((id) => 改成.includes(id) || !看到的.includes(id)), ...改成.filter((id) => !看到的.includes(id))]),
];

/** 拿掉的 = 从生产 / 发运名单里去掉过的人（财务名单只记去掉时已经没有业务角色的）：没有业务角色时照旧只当岗位账号，不变回能看公海的普通账号 */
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

/** 只留在职的。存过就算设过：一个在职的都不剩也是空名单（财务的事由系统管理员代办），不回到写死的两位 */
export function 解指定人(v: string | null | undefined, org: 组织): NonNullable<组织["指定人"]> {
  const 出: NonNullable<组织["指定人"]> = {};
  const 原 = 指定人原文of(v);
  for (const k of 指定人岗位们) {
    const xs = 原[k];
    if (!xs) continue;
    出[k] = new Set(xs.filter((x) => org.成员.has(x)));
  }
  return 出;
}
