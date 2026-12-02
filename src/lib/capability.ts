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
 *   4. 底线层（查重留痕、回收站、审计）：只要不是试验田授权，恒开、不可关（不看授权和开关）；试验田授权保留开关取值。
 *
 * 读取函数都是可注入的（测试用 `注入授权读取` / `注入开关读取`），同步返回：
 * 授权文件由 L1 在进程内缓存后给同步读法，开关值由调用方预先读好（Setting 是异步的，不在这里 await）。
 */
import { 企业版 } from "@/lib/enterprise/switch";

/**
 * 能力 key 常量表。取自现有 `企业版()` 判断里能归类的前 20 处功能（按所在目录 / 文件归类，
 * 只建表、不改调用）。key 的值就是授权文件 `启用` 里写的字符串，一旦发出去不要改名。
 */
export const 能力表 = {
  项目: "project", // src/lib/project/*、app/(app)/projects
  客户公海: "customer-pool", // customers/pool-actions.ts、enterprise/pool-link.ts
  客户导入: "customer-import", // customers/import-actions.ts、lib/enterprise-import
  客户合并: "customer-merge", // enterprise/merge-request.ts、customers/merge-actions.ts
  软删除: "soft-delete", // enterprise/soft-delete.ts
  查重留痕: "dedup-trace", // 底线：重复客户判定与处理留痕
  审计: "audit-log", // 底线：操作审计
  线索: "leads", // app/(app)/leads、project/lead-verify.ts
  自动分配: "auto-assign", // enterprise/cust-auto-assign.ts、assign-*.ts
  渠道: "channels", // app/(app)/channels、enterprise/channel-*.ts
  提成: "commission", // project/commission-db.ts
  项目阻塞: "project-blocker", // project/blocker.ts
  逾期回复: "reply-overdue", // enterprise/reply-overdue.ts
  异议判断: "objection-judge", // enterprise/objection-judge.ts
  AI助手: "ai-assistant", // agent/tools.ts、enterprise/ai-fab.ts
  AI调研: "ai-research", // lib/research/*
  教练录音: "coach-rec", // enterprise/coach-rec*.ts、asr
  教练话题: "coach-topic", // enterprise/coach-topic*.ts
  附件权限: "attachments", // app/api/attachments/access.ts
  首页看板: "dashboard", // app/(app)/dashboard
  跟进权限: "follow-perm", // enterprise/follow-perm.ts
  释放上限: "release-cap", // enterprise/release-cap.ts
} as const;

export type 能力名 = keyof typeof 能力表;
export type 能力key = (typeof 能力表)[能力名];

const 全部key: readonly 能力key[] = Object.values(能力表);

/**
 * 授权内容。**镜像** L1 `src/lib/license.ts`（~/CRM/wt/p2-license-credit，head 4eb8c11b7）的 `授权` 类型，
 * 只留能力判断用得到的字段。合并后改为 `import type { 授权, 授权状态 } from "@/lib/license"`，删掉这里的镜像。
 */
export type 授权 = {
  /** 试验田授权（CGM）：全开、不限席位和到期；true 时 `启用功能` 被忽略。 */
  试验田?: boolean;
  /** 启用的功能名（本表 key 字符串）；含 "*" 表示全开。 */
  启用功能: string[];
  席位?: number | null;
  到期?: string | null;
  点数月额?: number | null;
};

/** 镜像 L1 的 `授权状态`（五种 + L1 将新增的「读不了」）。合并后改为 import。 */
export type 授权状态 =
  | { 状态: "有效"; 授权: 授权 }
  | { 状态: "缺失"; 原因: string }
  | { 状态: "签名不对"; 原因: string }
  | { 状态: "过期"; 原因: string; 授权: 授权 }
  | { 状态: "格式错误"; 原因: string }
  | { 状态: "读不了"; 原因: string }; // L1 将新增：没权限、路径是目录等

/** 读授权文件，同步；读取方负责进程内缓存。L1 的 `读授权()` 就是这个形状。 */
export type 授权读取 = () => 授权状态;
/** 读某能力的运行时开关：显式 false = 关，true / undefined = 不干预。 */
export type 开关读取 = (key: 能力key) => boolean | undefined;

/** 每个 key 属于「现有」（二阶段之前就有的功能）还是「新增」（二阶段新做的）。授权无效时：现有照开关取值，新增一律关。 */
export const 能力来源: Record<能力key, "现有" | "新增"> = Object.fromEntries(全部key.map((k) => [k, "现有"])) as Record<能力key, "现有" | "新增">;

/** 三层：底线（非试验田授权恒开、不可关）/ 增强（全可关）。 */
export type 能力层 = "底线" | "增强";
export const 底线能力: readonly 能力key[] = ["dedup-trace", "soft-delete", "audit-log"];
export function 能力层级(key: 能力key): 能力层 {
  return 底线能力.includes(key) ? "底线" : "增强";
}

/**
 * 「轻量预设」：新客户开通时写进开关的默认值（开通脚本用）。底线恒 true；其余先全开，AI / 教练类默认关，客户要再开。
 * 这是一份建议值，待总控 / Even 确认。
 */
export const 轻量预设: Readonly<Record<能力key, boolean>> = Object.freeze(
  Object.fromEntries(
    全部key.map((k) => [k, 能力层级(k) === "底线" || !["ai-assistant", "ai-research", "coach-rec", "coach-topic", "objection-judge"].includes(k)]),
  ) as Record<能力key, boolean>,
);

let 授权源: 授权读取 = () => ({ 状态: "缺失", 原因: "未注入授权读取" });
let 开关源: 开关读取 = () => undefined;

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

/** 授权生效方式：试验田 = 全开；按授权 = 照「启用功能」；现状 = 无有效授权（缺失 / 签名不对 / 过期 / 格式错误）。 */
export type 授权模式 = "试验田" | "按授权" | "现状";
export function 授权模式判定(): 授权模式 {
  const 状 = 授权源();
  if (状.状态 !== "有效") return "现状";
  if (状.授权.试验田 === true) return "试验田";
  return "按授权";
}

/** 这个能力现在能不能用。 */
export function 能力(key: 能力key): boolean {
  if (!企业版()) return false;
  const 模式 = 授权模式判定();
  const 层 = 能力层级(key);
  // 底线：只要不是试验田授权就恒开，不看授权和开关
  if (层 === "底线" && 模式 !== "试验田") return true;
  if (模式 === "现状") {
    if (能力来源[key] === "新增") return false;
  } else if (模式 === "按授权") {
    const 状 = 授权源();
    const 启用 = 状.状态 === "有效" ? 状.授权.启用功能 : [];
    if (!启用.includes("*") && !启用.includes(key)) return false;
  }
  if (开关源(key) === false) return false;
  return true;
}
