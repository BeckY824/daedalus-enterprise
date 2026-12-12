/**
 * 离职交接页「筛选」（E-805 第二阶段，Even 12-03：可对客户的国家省市区、客户级别等信息进行筛选）。纯函数，浏览器（列表、预览）和服务端（重算名单）共用一份。
 * 条件：国家 / 省 / 市 / 区 / 级别（每项可多选）和业务线（内贸 / 外贸 / 未标，单选，1212A-70ui）；同一项里是「或」，不同项之间是「且」；某一项空着 = 不按这一项筛。
 * 取值就是客户页地址里的那几格（Customer.addrCountry / addrProvince / addrCity / addrDistrict）和客户级别（S / A / B / C），原样比；
 * 客户那一格没填的，只要筛了那一项就不算在内。条件只在本页、不存。
 */
import { 级别星 } from "./level-stars";

/** 业务线（1212A-70ui）：单选「内贸 / 外贸 / 未标」，和别的项不同形（不是数组）；约定见 ~/CRM/wt/70-接口.md */
export const 业务线取值 = ["内贸", "外贸", "未标"] as const;
export type 业务线值 = (typeof 业务线取值)[number];
export type 交接筛选 = { 国家?: string[]; 省?: string[]; 市?: string[]; 区?: string[]; 级别?: string[]; 业务线?: 业务线值 };
/** 数组型的五项（筛中 只判这五项；业务线要对象线、要组织，由界面 / 服务端各自按 业务线中 判） */
export type 筛选键 = Exclude<keyof 交接筛选, "业务线">;
export const 筛选键们: readonly 筛选键[] = ["国家", "省", "市", "区", "级别"];
export type 可筛客户 = { 国家?: string | null; 省?: string | null; 市?: string | null; 区?: string | null; 级别?: string | null };

const 每项最多 = 60;
const 单值最长 = 80;

/** 服务端收前端传来的条件：只认这五项、每项是字符串数组、去空去重、限个数和长度；其余（含伪造的客户 id）一概丢掉。全空返回 null */
export function 整理筛选(x: unknown): 交接筛选 | null {
  if (!x || typeof x !== "object") return null;
  const 出: 交接筛选 = {};
  for (const k of 筛选键们) {
    const v = (x as Record<string, unknown>)[k];
    if (!Array.isArray(v)) continue;
    const 们 = [...new Set(v.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter((s) => s && s.length <= 单值最长))].slice(0, 每项最多);
    if (们.length) 出[k] = 们;
  }
  const 线 = (x as Record<string, unknown>).业务线;
  if (typeof 线 === "string" && (业务线取值 as readonly string[]).includes(线.trim())) 出.业务线 = 线.trim() as 业务线值;
  return Object.keys(出).length ? 出 : null;
}

export const 筛选了 = (f: 交接筛选 | null | undefined): boolean => !!f && (!!f.业务线 || 筛选键们.some((k) => (f[k]?.length ?? 0) > 0));

/** 这位客户的对象线在不在业务线那一项里：没选 = 全在；「未标」= 判不出线（null） */
export function 业务线中(线: "内贸" | "外贸" | null | undefined, f: 交接筛选 | null | undefined): boolean {
  if (!f?.业务线) return true;
  return f.业务线 === "未标" ? !线 : 线 === f.业务线;
}

/** 这位客户在不在筛出的里面；没筛 = 全在 */
export function 筛中(c: 可筛客户, f: 交接筛选 | null | undefined): boolean {
  if (!f) return true;
  for (const k of 筛选键们) {
    const 要 = f[k];
    if (!要?.length) continue;
    const 值 = k === "级别" ? 级别星(c.级别) : (c[k] ?? "").trim();
    if (!值 || !要.includes(值)) return false;
  }
  return true;
}
