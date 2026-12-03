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
 *      - 缺失 / 签名不对 / 过期 / 格式错误 / 读不了 → 一律按「现状能力」：现有功能照开关取值，二阶段新增的一律关；绝不全开。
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
import { 企业版 } from "@/lib/enterprise/switch";
import { 读能力开关 } from "@/lib/capability-store";

/**
 * 能力 key 常量表。取自现有 `企业版()` 判断里能归类的 23 处功能（按所在目录 / 文件归类，
 * 只建表、不改调用）。key 的值就是授权文件 `启用功能` 里写的字符串，一旦发出去不要改名。
 */
export const 能力表 = {
  项目: "project", // src/lib/project/*、app/(app)/projects
  客户公海: "customer-pool", // customers/pool-actions.ts、enterprise/pool-link.ts
  客户导入: "customer-import", // customers/import-actions.ts、lib/enterprise-import
  客户合并: "customer-merge", // enterprise/merge-request.ts、customers/merge-actions.ts
  软删除: "soft-delete", // enterprise/soft-delete.ts（恒开，不进开关）
  回收站: "recycle-bin", // 回收站入口（底线层，试验田下可关；已接：SettingsBody + trash-actions）
  查重留痕: "dedup-trace", // 底线：重复客户判定与处理留痕（已接：dupe-ledger.ts 记撞号）
  审计: "audit-log", // 底线：操作审计（恒写，无入口：recordAudit 无开关，不接 能力()）
  线索: "lead", // app/(app)/leads、project/lead-verify.ts
  自动分配: "auto-assign", // enterprise/cust-auto-assign.ts、assign-*.ts
  渠道: "channel", // app/(app)/channels、enterprise/channel-*.ts
  提成: "commission", // project/commission-db.ts
  项目阻塞: "project-blocker", // project/blocker.ts
  逾期回复: "reply-overdue", // enterprise/reply-overdue.ts
  异议判断: "objection-judge", // enterprise/objection-judge.ts
  AI助手: "ai-assistant", // agent/tools.ts、enterprise/ai-fab.ts
  AI调研: "ai-research", // lib/research/*
  教练录音: "coach-recording", // enterprise/coach-rec*.ts、asr
  教练话题: "coach-topic", // enterprise/coach-topic*.ts
  附件权限: "attachment-perm", // app/api/attachments/access.ts
  首页看板: "dashboard", // app/(app)/dashboard
  跟进权限: "follow-perm", // enterprise/follow-perm.ts
  释放上限: "release-cap", // enterprise/release-cap.ts
  场景包: "scene-pack", // 设置 → 开关全览的场景包入口（P2-L3i；新增，现状模式关）
} as const;

export type 能力名 = keyof typeof 能力表;
export type 能力key = (typeof 能力表)[能力名];

const 全部key: readonly 能力key[] = Object.values(能力表);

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
  /** 到期时刻（ISO 字符串），null 不到期 */
  到期: string | null;
  /** 每月点数额度，null 不限 */
  点数月额: number | null;
  /** true 只记账不拦截；false 余额不足就拦 */
  点数只记账: boolean;
  /** 启用的功能名（本表 key 字符串）；含 "*" 表示全开 */
  启用功能: string[];
  /** 签发时刻（ISO 字符串） */
  签发时间: string;
  /** 试验田授权（CGM）：全开、不限席位和到期；true 时 `启用功能` 被忽略。必须严格是布尔值 */
  试验田?: boolean;
};

export type 授权状态 =
  | { 状态: "有效"; 授权: 授权 }
  | { 状态: "缺失"; 原因: string }
  | { 状态: "读不了"; 原因: string }
  | { 状态: "签名不对"; 原因: string }
  | { 状态: "过期"; 原因: string; 授权: 授权 }
  | { 状态: "格式错误"; 原因: string };

/** 读授权文件，同步；读取方负责进程内缓存。L1 的 `读授权()` 就是这个形状。 */
export type 授权读取 = () => 授权状态;
/** 读某能力的运行时开关：显式 false = 关，true / undefined = 不干预。 */
export type 开关读取 = (key: 能力key) => boolean | undefined;

/** 二阶段之前就已有的功能 key（授权无效时照开关取值）。不在这里的 key 必须标「新增」（tests/capability.test.ts 有守卫）。 */
export const 二阶段前已有: readonly string[] = Object.freeze([
  "project", "customer-pool", "customer-import", "customer-merge", "soft-delete", "recycle-bin", "dedup-trace", "audit-log",
  "lead", "auto-assign", "channel", "commission", "project-blocker", "reply-overdue", "objection-judge", "ai-assistant",
  "ai-research", "coach-recording", "coach-topic", "attachment-perm", "dashboard", "follow-perm", "release-cap",
]);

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

/** 三层：恒开（任何模式都开、不进开关）/ 底线（非试验田授权恒开、不可关）/ 增强（全可关）。 */
export type 能力层 = "恒开" | "底线" | "增强";
export const 恒开能力: readonly 能力key[] = Object.freeze(["soft-delete"] as 能力key[]);
export const 底线能力: readonly 能力key[] = Object.freeze(["dedup-trace", "recycle-bin", "audit-log"] as 能力key[]);
export function 能力层级(key: 能力key): 能力层 {
  if (恒开能力.includes(key)) return "恒开";
  return 底线能力.includes(key) ? "底线" : "增强";
}

/**
 * 「轻量预设」：新客户开通时写进开关的默认值（开通脚本用）。恒开和底线恒 true；其余先全开，AI / 教练类默认关，客户要再开。
 * 这是一份建议值，待总控 / Even 确认。
 */
export const 轻量预设: Readonly<Record<能力key, boolean>> = Object.freeze(
  Object.fromEntries(
    全部key.map((k) => [k, 能力层级(k) !== "增强" || !["ai-assistant", "ai-research", "coach-recording", "coach-topic", "objection-judge"].includes(k)]),
  ) as Record<能力key, boolean>,
);

let 授权源: 授权读取 = () => ({ 状态: "缺失", 原因: "未注入授权读取" });
/** 默认读 Setting 表 `enterprise.cap.<key>`（进程内缓存，见 capability-store.ts）；库里没有这些键 = 全部不干预 = 和接线前一样 */
let 开关源: 开关读取 = (key) => 读能力开关(key);

/** 启动时 / 测试里换授权读取（L1 合入后在启动处注入 `读授权`）。返回还原函数。 */
export function 注入授权读取(f: 授权读取): () => void {
  const 旧 = 授权源;
  授权源 = f;
  return () => {
    授权源 = 旧;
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

/** 授权生效方式：试验田 = 全开；按授权 = 照「启用功能」；现状 = 无有效授权（缺失 / 读不了 / 签名不对 / 过期 / 格式错误，或读取抛异常）。 */
export type 授权模式 = "试验田" | "按授权" | "现状";

/** 读一次授权并判定模式。读取抛异常、启用功能不是数组（按格式错误）都走「现状」。 */
function 判定(): { 模式: 授权模式; 启用: readonly string[] } {
  let 状: 授权状态;
  try {
    状 = 授权源();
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

/** 这个能力现在能不能用。 */
export function 能力(key: 能力key): boolean {
  if (!企业版()) return false;
  const 层 = 能力层级(key);
  if (层 === "恒开") return true;
  const { 模式, 启用 } = 判定(); // 只读一次授权
  // 底线：只要不是试验田授权就恒开，不看授权和开关
  if (层 === "底线" && 模式 !== "试验田") return true;
  if (模式 === "现状") {
    if (来源(key) === "新增") return false;
  } else if (模式 === "按授权") {
    if (!启用.includes("*") && !启用.includes(key)) return false;
  }
  let 开关: boolean | undefined;
  try {
    开关 = 开关源(key);
  } catch {
    开关 = undefined; // 读不到 = 不干预
  }
  return 开关 !== false;
}
