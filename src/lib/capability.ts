/**
 * 能力注册表（第二阶段 L3，12-03）。
 *
 * 新功能一律挂在这里：`能力("教练录音")` = 企业版开着 && 授权文件启用了它 && 开关没关。
 * 现有的 `企业版()` 判断先不改（静态守卫 tests/capability-guard.test.ts 只许它不再增加），
 * 新代码和以后迁移的老代码都走 `能力()`。
 *
 * 三个来源，按顺序：
 *   1. `企业版()`（CRM_ENTERPRISE=1）不开 → 一律 false，和桌面端 / 团队版现在的行为一致。
 *   2. 授权文件（L1 的 `读授权()` 读取并验签，返回状态；本文件只定接口、不读文件）：
 *      - 有效 + `试验田:true` → 全开；
 *      - 有效、非试验田 → 只开 `启用功能` 里列的（含 "*" = 全开）；
 *      - 缺失 / 签名不对 / 格式错误 / 读不了 → 一律按「现状能力」：现有功能照开关取值，二阶段新增的一律关；绝不全开。
 *   3. 开关：每个能力自己的运行时开关（存 Setting，调用方注入读取函数），显式 false 才关；
 *      读不到 / 没设 = 不干预。
 *   4. 三层（见 `能力层级`）：
 *      - 恒开：`soft-delete`（删除走软删）。企业版下任何模式、任何开关都开，不进开关。
 *        注释口径：`软删开着()`（enterprise/soft-delete.ts）永不受开关影响，迁移时也不要改成读 `能力()` 的开关结果。
 *      - 底线（查重留痕、回收站入口、审计）：非试验田授权时恒开、不看授权和开关；试验田授权下保留开关取值。
 *      - 增强：其余，全部可关。
 *      查重留痕 `dedup-trace` 已接入台账写入（dupe-ledger.ts 记撞号）、回收站入口 `recycle-bin` 已接入（settings 回收站栏 + trash-actions.ts 三个动作）；审计 `audit-log` 现有 recordAudit 本来就恒写、没有入口，不接 `能力()`（恒写，无入口）。
 *
 * 读取函数都是可注入的（测试用 `注入授权读取` / `注入开关读取`），同步返回：
 * 授权文件由 L1 在进程内缓存后给同步读法，开关值由调用方预先读好（Setting 是异步的，不在这里 await）。
 * 读取函数抛异常一律降级：授权按「现状」，开关按「不干预」，绝不往业务入口抛、也绝不因此全开。
 *
 * **不要直接注入 L1 的 `读授权`**：它每次都 readFileSync + Ed25519 验签、不缓存。注入时必须包一层进程内缓存
 * （按文件 mtime 或定时刷新），否则每次 `能力()` 都会读盘验签。
 */
import { 有规矩 } from "@/lib/house-rules";
import { 读能力开关 } from "@/lib/capability-store";
import { 注册新功能判断 } from "@/lib/new-feature-gate";
import { 键没装 } from "@/lib/pack-keys";
import { 二阶段前已有, 能力表, 全部key, 恒开能力, 底线能力, 能力层级, 轻量预设, 新客户默认关, 现状放行新增, type 能力名, type 能力key, type 能力层 } from "@/lib/capability-data";

export { 能力表, 恒开能力, 底线能力, 能力层级, 轻量预设, 新客户默认关, 现状放行新增 };
export type { 能力名, 能力key, 能力层 };

/**
 * 授权内容。**镜像** L1 `src/lib/license.ts`（~/CRM/wt/p2-license-credit，head 8b91963921ffa0e3162317a0dc3a2acc18e06be2）的 `授权` / `授权状态`，
 * 字段和必填性与 L1 完全一致。合并后改为 `import type { 授权, 授权状态 } from "@/lib/license"`，删掉这里的镜像。
 */
export type 授权 = {
  版本: 1;
  /** 授权给谁，只做显示 */
  客户: string;
  /** 席位上限，null 不限 */
  席位: number | null;
  /** 只在设置页显示有效期至，不参与判定（ISO 字符串），null 不到期 */
  到期: string | null;
  /** 每月点数额度，null 不限 */
  点数月额: number | null;
  /** true 只记账不拦截；false 余额不足就拦 */
  点数只记账: boolean;
  /** 启用的功能名（本表 key 字符串）；含 "*" 表示全开 */
  启用功能: string[];
  /** 签发时刻（ISO 字符串） */
  签发时间: string;
  /** 试验田授权：全开、不限席位和到期；true 时 `启用功能` 被忽略。必须严格是布尔值 */
  试验田?: boolean;
};

export type 授权状态 =
  | { 状态: "有效"; 授权: 授权 }
  | { 状态: "缺失"; 原因: string }
  | { 状态: "读不了"; 原因: string }
  | { 状态: "签名不对"; 原因: string }
  | { 状态: "格式错误"; 原因: string };

/** 读授权文件，同步；读取方负责进程内缓存。L1 的 `读授权()` 就是这个形状。 */
export type 授权读取 = () => 授权状态;
/** 读某能力的运行时开关：显式 false = 关，true / undefined = 不干预。 */
export type 开关读取 = (key: 能力key) => boolean | undefined;

/** 二阶段之前就已有的功能 key：数据在 capability-data.ts（签发脚本也读它），这里重新导出，老 import 路径照旧能用。 */
export { 二阶段前已有 };

/** 每个 key 属于「现有」（二阶段之前就有的功能）还是「新增」（二阶段新做的）。授权无效时：现有照开关取值，新增一律关。只读（冻结）。 */
export const 能力来源: Readonly<Record<能力key, "现有" | "新增">> = Object.freeze(
  Object.fromEntries(全部key.map((k) => [k, 二阶段前已有.includes(k) ? "现有" : "新增"])) as Record<能力key, "现有" | "新增">,
);
let 来源覆盖: Partial<Record<能力key, "现有" | "新增">> = {};
/** 仅测试用：临时把某 key 标成「新增」/「现有」。返回还原函数。 */
export function 注入能力来源(覆盖: Partial<Record<能力key, "现有" | "新增">>): () => void {
  const 旧 = 来源覆盖;
  来源覆盖 = { ...旧, ...覆盖 };
  return () => {
    来源覆盖 = 旧;
  };
}
function 来源(key: 能力key): "现有" | "新增" {
  return 来源覆盖[key] ?? 能力来源[key];
}

let 放行表: readonly string[] = 现状放行新增;
function 现状放行(key: 能力key): boolean {
  return 放行表.includes(key);
}
/** 仅测试用：临时换「现状放行新增」白名单。返回还原函数。 */
export function 注入现状放行(list: readonly string[]): () => void {
  const 旧 = 放行表;
  放行表 = list;
  return () => {
    放行表 = 旧;
  };
}


// 授权源放 globalThis：instrumentation 和各路由 bundle 可能各有一份本模块，注入要全进程可见（同 capability-store 的 __capStore）
const 全局 = globalThis as unknown as { __capLicenseSrc?: 授权读取 };
const 默认授权源: 授权读取 = () => ({ 状态: "缺失", 原因: "未注入授权读取" });
function 取授权源(): 授权读取 {
  return 全局.__capLicenseSrc ?? 默认授权源;
}
/** 默认读 Setting 表 `enterprise.cap.<key>`（进程内缓存，见 capability-store.ts）；库里没有这些键 = 全部不干预 = 和接线前一样 */
let 开关源: 开关读取 = (key) => 读能力开关(key);

/** 启动时 / 测试里换授权读取（L1 合入后在启动处注入 `读授权`）。返回还原函数。 */
export function 注入授权读取(f: 授权读取): () => void {
  const 旧 = 全局.__capLicenseSrc;
  全局.__capLicenseSrc = f;
  return () => {
    全局.__capLicenseSrc = 旧;
  };
}
/** 换开关读取。返回还原函数。 */
export function 注入开关读取(f: 开关读取): () => void {
  const 旧 = 开关源;
  开关源 = f;
  return () => {
    开关源 = 旧;
  };
}

/** 授权生效方式：试验田 = 全开；按授权 = 照「启用功能」；现状 = 无有效授权（缺失 / 读不了 / 签名不对 / 格式错误，或读取抛异常）。 */
export type 授权模式 = "试验田" | "按授权" | "现状";

/** 读一次授权并判定模式。读取抛异常、启用功能不是数组（按格式错误）都走「现状」。 */
function 判定(): { 模式: 授权模式; 启用: readonly string[] } {
  let 状: 授权状态;
  try {
    状 = 取授权源()();
  } catch {
    return { 模式: "现状", 启用: [] };
  }
  if (!状 || 状.状态 !== "有效" || !状.授权) return { 模式: "现状", 启用: [] };
  if (!Array.isArray(状.授权.启用功能)) return { 模式: "现状", 启用: [] }; // 格式错误
  if (状.授权.试验田 === true) return { 模式: "试验田", 启用: [] };
  return { 模式: "按授权", 启用: 状.授权.启用功能 };
}
export function 授权模式判定(): 授权模式 {
  return 判定().模式;
}

/**
 * 企业版且授权文件有效（授权模式不是「现状」）。仅 ai-rate-limit（src/lib/ai-quota-db.ts）使用：
 * 它没有能力 key、授权清单签发不出，走 能力() 会因清单不含而永远关，所以单独设这一个前置。先判企业版，非企业版不读授权文件。
 * 不是新功能的通用做法：新功能一律走 能力()。tests/capability-guard.test.ts 限定本函数在本文件以外只许 1 处调用，新增须写理由。
 */
export function 企业版且授权有效(): boolean {
  return 有规矩("部署") && 判定().模式 !== "现状";
}

/** 授权这一层允不允许这个能力（不看运行时开关）。场景包预览用它标出「授权未含」。 */
export function 授权允许(key: 能力key): boolean {
  if (!有规矩("部署")) return false;
  if (键没装(key)) return false; // 包没装：恒开、底线也挡
  const 层 = 能力层级(key);
  if (层 === "恒开") return true;
  const { 模式, 启用 } = 判定();
  if (层 === "底线" && 模式 !== "试验田") return true;
  if (模式 === "现状") return 来源(key) !== "新增" || 现状放行(key);
  if (模式 === "按授权") return 启用.includes("*") || 启用.includes(key);
  return true;
}

/**
 * 给定开关值，这个能力有没有效（授权层 + 开关层）。`能力()` 和场景包预览共用这一份，判法只此一处。
 * 严格 = true：开关必须显式 true（同 `新功能开着`）；默认按来源：「新增」key 严格，「现有」key 没设 = 不干预。
 * 开关值由调用方给（场景包预览直接读库，不走进程缓存）。
 */
export function 能力有效(key: 能力key, 开关: boolean | undefined, 严格: boolean = 来源(key) === "新增"): boolean {
  if (!有规矩("部署")) return false;
  if (键没装(key)) return false;
  const 层 = 能力层级(key);
  if (层 === "恒开") return true;
  const { 模式, 启用 } = 判定(); // 只读一次授权
  // 底线：只要不是试验田授权就恒开，不看授权和开关
  if (层 === "底线" && 模式 !== "试验田") return true;
  if (模式 === "现状") {
    if (来源(key) === "新增" && !现状放行(key)) return false; // 白名单里的新增照常看开关
  } else if (模式 === "按授权") {
    if (!启用.includes("*") && !启用.includes(key)) return false;
  }
  return 严格 ? 开关 === true : 开关 !== false;
}

/** 这个能力现在能不能用。 */
export function 能力(key: 能力key): boolean {
  let 开关: boolean | undefined;
  try {
    开关 = 开关源(key);
  } catch {
    开关 = undefined; // 读不到 = 不干预
  }
  return 能力有效(key, 开关, false);
}

/**
 * 新功能开关（B1-2）：不动现有数据的二阶段新功能一律用它判断入口开不开，默认关、Even 签字后才开。
 * = `能力(key)`（企业版 + 授权层）且 开关值**显式 true**。
 * 和 `能力()` 的区别：`能力()` 把「没设」当不干预（现有功能照开）；这里没设 = 关。
 * 没设 / 读库出错 / 值非法 / 读取抛异常，一律关。上 c2 时库里没有这个键 → 关，部署即暗上。
 * 键要登记进 能力表，并列进 现状放行新增 和 新功能默认关：没登记的键签不进授权文件，普通授权的客户开关打开也不生效（T-0810、T-0818；守卫 tests/capability-registered-guard.test.ts）。
 * 开 = 写 true；回滚 = 写 false 或删键（`写能力开关`），读到的立刻回到关。只靠设置值，不看日期。
 */
export function 新功能开着(key: string): boolean {
  try {
    if (!能力(key as 能力key)) return false;
    return 开关源(key as 能力key) === true;
  } catch {
    return false;
  }
}

// 把真判断交给无依赖的 new-feature-gate（permissions.ts 经它读开关，客户端包不引本文件）；没加载本文件 = 没注册 = 一律关
注册新功能判断(新功能开着);
