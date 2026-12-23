/**
 * 常用筛选胶囊（T-0860）：一组筛选条件起个名字存到账号（UserPref 的 chips:<页>）。纯函数，前后端同用；读写库在 user-pref-db.ts。
 * 存的是条件、不是权限：套用就是把条件放回地址栏，查什么照常按本人范围。
 * 只收下面名单里的筛选键：搜索词、手机号、排序、页码、从别处点进来的子集（导入批次、渠道口径……）都不在里面，手写提交也拒。
 */
import { 是日期 } from "@/lib/custom-date-range";
import { 读多选, 写多选 } from "@/lib/multi-value";

export type 筛组 = Record<string, string>;
export type 胶囊 = { id: string; 名: string; 筛: 筛组 };
export type 胶囊页 = "customers" | "projects";
export type 胶囊操作 =
  | { 做: "存"; 名: string; 筛: 筛组 }
  | { 做: "改名"; id: string; 名: string }
  | { 做: "删"; id: string };

export const 胶囊最多 = 8;
export const 胶囊名最长 = 12;
/** 一项的值最长（多选各值连在一起算）；整格另有 4096 字节上限 */
const 值最长 = 1000;

/** 每页能存的筛选键 → 跳过时说给人听的名字 */
export const 胶囊键名: Record<胶囊页, Record<string, string>> = {
  customers: {
    custStatus: "客户状态", salesOwnerId: "负责人", dept: "部门", scope: "范围", phase: "阶段", node: "进程", triState: "回收状态", grade: "职位",
    level: "级别", customerType: "客户类型", archiveTier: "归档档位", channelId: "客户来源", country: "国家", source: "来源", idleDays: "久未跟进",
    createdFrom: "创建时间", createdTo: "创建时间", xf: "更多条件",
  },
  projects: {
    ownerId: "负责人", creator: "创建人", phase: "阶段", node: "进程", pc: "待认领", channelId: "渠道", level: "级别", projTag: "项目标签", source: "数据来源",
    createdFrom: "创建时间", createdTo: "创建时间",
  },
};
/** 客户页 xf 里能存的条目（customers/extra-filters.ts 客户额外条目们 同一份，用例对着） */
export const 胶囊xf键 = ["lastfollow", "expectedsign", "assignway", "bizline", "hasemail", "haswechat", "haswebsite", "hasaddress", "hasreferrer", "hasphone"];

const 是编号 = (v: string) => /^[\w-]{1,64}$/.test(v);
const 怪字 = /[\p{Cc}\p{Cf}]/u;
/** 字典项、阶段、来源这类短词：每个值不过 60 字、没有控制字符 */
const 是短词 = (v: string) => { const 们 = 读多选(v); return 们.length > 0 && 们.every((x) => x.length <= 60 && !怪字.test(x)); };
const 是xf = (v: string) => v.split(";").every((段) => {
  const i = 段.indexOf(":");
  if (!胶囊xf键.includes(段.slice(0, Math.max(0, i)))) return false;
  const 值 = 段.slice(i + 1), 键 = 段.slice(0, i);
  if (键.startsWith("has")) return 值 === "0" || 值 === "1";
  if (键 === "lastfollow" || 键 === "expectedsign") { const 头尾 = 值.split("~"); return 头尾.length === 2 && 头尾.some(Boolean) && 头尾.every((d) => !d || 是日期(d)); }
  return 值.length > 0 && 值.split(",").every((x) => { try { const 字 = decodeURIComponent(x); return 字.length > 0 && 字.length <= 60 && !怪字.test(字); } catch { return false; } });
});
const 专查: Record<string, (v: string) => boolean> = {
  salesOwnerId: 是编号, ownerId: 是编号, creator: 是编号,
  scope: (v) => ["mine", "joined", "visible"].includes(v),
  pc: (v) => v === "1" || v === "14",
  idleDays: (v) => /^[1-9]\d{0,3}$/.test(v) && Number(v) <= 3650,
  createdFrom: (v) => 是日期(v), createdTo: (v) => 是日期(v),
  xf: 是xf,
};

export const 是胶囊页 = (v: unknown): v is 胶囊页 => v === "customers" || v === "projects";
const 是对象 = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 整组条件验一遍：至少一项、键都在这页名单里、值对得上样子；有一项不对就整组不收 */
export function 验筛组(页: 胶囊页, v: unknown): 筛组 | null {
  if (!是对象(v)) return null;
  const 对 = Object.entries(v);
  if (!对.length) return null;
  for (const [k, x] of 对) {
    if (!Object.hasOwn(胶囊键名[页], k) || typeof x !== "string" || !x || x.length > 值最长) return null;
    if (!(Object.hasOwn(专查, k) ? 专查[k](x) : 是短词(x))) return null;
  }
  return Object.fromEntries(对) as 筛组;
}

/** 名字去头尾空白、中间连着的空白收成一个；空的、超长、带控制字符的 = null */
export function 验胶囊名(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const 名 = v.trim().replace(/\s+/g, " ");
  return 名 && [...名].length <= 胶囊名最长 && !怪字.test(名) ? 名 : null;
}

/** 库里那一格读成胶囊：整格坏了 = undefined（当没存过），坏的单颗丢掉（含以后新版本多出来的写法），多出的不要 */
export function 读胶囊文(页: 胶囊页, 文: string): 胶囊[] | undefined {
  let v: unknown;
  try { v = JSON.parse(文); } catch { return undefined; }
  if (!Array.isArray(v)) return undefined;
  const 出: 胶囊[] = [];
  for (const x of v) {
    if (!是对象(x) || typeof x.id !== "string" || !是编号(x.id) || 出.some((y) => y.id === x.id)) continue;
    const 名 = 验胶囊名(x.名), 筛 = 验筛组(页, x.筛);
    if (名 && 筛) 出.push({ id: x.id, 名, 筛 });
  }
  return 出.slice(0, 胶囊最多);
}

/** 在库里最新那份上做一步（存 / 改名 / 删一颗），别的颗一个字不动：两台设备同时改也不会互相盖掉 */
export function 改胶囊(页: 胶囊页, 旧: readonly 胶囊[], 操作: unknown, 新id: () => string): { ok: true; 值: 胶囊[] } | { ok: false; error: string } {
  const 错 = (error: string) => ({ ok: false as const, error });
  if (!是对象(操作)) return 错("操作的格式不对");
  if (操作.做 === "删") return { ok: true, 值: 旧.filter((x) => x.id !== 操作.id) };
  if (操作.做 !== "存" && 操作.做 !== "改名") return 错("操作的格式不对");
  const 名 = 验胶囊名(操作.名);
  if (!名) return 错(`名字要 1 到 ${胶囊名最长} 个字`);
  if (旧.some((x) => x.名 === 名 && x.id !== 操作.id)) return 错("已经有一个同名的，换个名字");
  if (操作.做 === "改名") {
    if (!旧.some((x) => x.id === 操作.id)) return 错("这个常用筛选已经删掉了");
    return { ok: true, 值: 旧.map((x) => (x.id === 操作.id ? { ...x, 名 } : x)) };
  }
  const 筛 = 验筛组(页, 操作.筛);
  if (!筛) return 错("这组筛选存不了");
  if (旧.length >= 胶囊最多) return 错(`最多存 ${胶囊最多} 个，先删一个再存`);
  return { ok: true, 值: [...旧, { id: 新id(), 名, 筛 }] };
}

/** 现在页面上能不能用这一项：回留下的值（空 = 整项用不了）和被跳过的名字 */
export type 认项 = (值: string) => { 值: string; 跳过: boolean };
export const 都认: 认项 = (值) => ({ 值, 跳过: false });
/** 只认下拉里现有的（停用的、看不到的调用方先拿掉）；多选逐个认，剩几个用几个 */
export function 认选项(现有: Iterable<string>, 多选 = false): 认项 {
  const 有 = new Set(现有);
  return (值) => {
    if (!多选) return 有.has(值) ? { 值, 跳过: false } : { 值: "", 跳过: true };
    const 全 = 读多选(值), 留 = 全.filter((x) => 有.has(x));
    return { 值: 写多选(留), 跳过: 留.length < 全.length };
  };
}

/** 套用前过一遍：没有的筛选项、停用的、看不到的值跳过。跳过 只有筛选项的名字，不带那个值是谁 */
export function 能用的(页: 胶囊页, 筛: 筛组, 认: Partial<Record<string, 认项>>): { 筛: 筛组; 跳过: string[] } {
  const 出: 筛组 = {}, 跳过 = new Set<string>();
  for (const [k, v] of Object.entries(筛)) {
    const r = 认[k]?.(v) ?? { 值: "", 跳过: true };
    if (r.值) 出[k] = r.值;
    if (r.跳过) 跳过.add(胶囊键名[页][k] ?? "其他条件");
  }
  return { 筛: 出, 跳过: [...跳过] };
}

/** 页面现在筛着的、能存的那几项；停在默认值上的不算（如「范围」的默认） */
export function 取筛组(页: 胶囊页, f: Readonly<Record<string, string | undefined>>, 默认: 筛组 = {}): 筛组 {
  return Object.fromEntries(Object.keys(胶囊键名[页]).filter((k) => f[k] && f[k] !== 默认[k]).map((k) => [k, f[k]!]));
}
const 理顺 = (v: string) => (v.startsWith("~") ? 写多选([...读多选(v)].sort()) : v);
/** 两组条件一不一样：键的先后、多选里的先后不算 */
export function 同一组(a: 筛组, b: 筛组): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && 理顺(a[k]) === 理顺(b[k]));
}
