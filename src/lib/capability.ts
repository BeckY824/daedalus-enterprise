/**
 * 能力注册表（第二阶段 L3，12-03）。
 *
 * 新功能一律挂在这里：`能力("教练录音")` = 企业版开着 && 授权文件启用了它 && 开关没关。
 * 现有的 `企业版()` 判断先不改（静态守卫 tests/capability-guard.test.ts 只许它不再增加），
 * 新代码和以后迁移的老代码都走 `能力()`。
 *
 * 三个来源，按顺序：
 *   1. `企业版()`（CRM_ENTERPRISE=1）不开 → 一律 false，和桌面端 / 团队版现在的行为一致。
 *   2. 授权文件（L1 的 `读授权()` 读取并验签，本文件只定接口、不读文件）：
 *      - 读不到（`null`）= 没有授权文件 → 按「试验田授权」：全开、不设席位和到期；
 *      - 读到了 → 只启用 `启用` 里列的能力。
 *      验签不过时 L1 的 `读授权()` 应返回 null 还是单独的失败值，由 L1 / 总控定（见交回说明）。
 *   3. 开关：每个能力自己的运行时开关（存 Setting，调用方注入读取函数），显式 false 才关；
 *      读不到 / 没设 = 不干预。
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

/** 授权文件解开后的内容（Ed25519 验签由 L1 做，这里只收结果）。 */
export type 授权 = {
  /** 试验田授权（CGM）：全开、不设席位和到期；true 时 `启用` 被忽略。 */
  试验田?: boolean;
  /** 启用的能力 key；不在里面的一律关。 */
  启用: readonly 能力key[];
  /** 席位数，null / 缺省 = 不限。能力判断不看它（L1 / 2.2 界面用）。 */
  席位?: number | null;
  /** 到期日（YYYY-MM-DD），null / 缺省 = 不限。能力判断不看它（L1 / 2.2 界面用）。 */
  到期?: string | null;
  /** 点数月额，null / 缺省 = 不限。能力判断不看它（8.x 计量用）。 */
  点数月额?: number | null;
};

/** 读授权文件：读不到返回 null。L1 的 `读授权()` 就是这个形状。 */
export type 授权读取 = () => 授权 | null;
/** 读某能力的运行时开关：显式 false = 关，true / undefined = 不干预。 */
export type 开关读取 = (key: 能力key) => boolean | undefined;

/** 没有授权文件时的默认：试验田授权，全开。 */
export const 试验田授权: 授权 = Object.freeze({ 试验田: true, 启用: 全部key, 席位: null, 到期: null, 点数月额: null });

let 授权源: 授权读取 = () => null;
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

/** 当前生效的授权（没有授权文件 = 试验田授权）。 */
export function 当前授权(): 授权 {
  return 授权源() ?? 试验田授权;
}

/** 这个能力现在能不能用。 */
export function 能力(key: 能力key): boolean {
  if (!企业版()) return false;
  const 授 = 当前授权();
  if (!授.试验田 && !授.启用.includes(key)) return false;
  if (开关源(key) === false) return false;
  return true;
}
