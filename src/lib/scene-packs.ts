/**
 * 场景包（P2-L3i 阶段 1，方案 P2-L3h.done.md 第二、三节）：三个包 = 一组「开关取值」+ 一组「能力开关取值」，一键切换前先出预览。
 *
 * 全是纯函数 / 纯数据：只 import 纯数据文件（switch-table、capability-data），不 import capability.ts（它带 capability-store），不碰库、不碰 action。
 * 「应用场景包」的 action、界面都在后面的阶段做。
 *
 * 取值表是方案里的建议值，**待 Even 确认**（标 ★ 的最不确定：强管控的 field_perm、repeat_sleep_assign、record_only_recall）。
 * 包只改开 / 关，不改数值和表（天数、上限个数、必填清单、字段权限表）；undefined = 这个开关不入包、保持现值。
 */
import { 开关表, 开关of, type 开关键 } from "@/lib/enterprise/switch-table";
import { 能力表, 能力层级, 轻量预设, 新功能默认关, type 能力key } from "@/lib/capability-data";

export type 包名 = "轻量" | "协同" | "强管控";
export const 包名们: readonly 包名[] = Object.freeze(["轻量", "协同", "强管控"] as 包名[]);

type 开关值 = boolean | string;

/** 待 Even 确认：下面所有取值。 */
const 值 = (轻: 开关值 | undefined, 协: 开关值 | undefined, 强: 开关值 | undefined): Record<包名, 开关值 | undefined> => ({ 轻量: 轻, 协同: 协, 强管控: 强 });

/** 开关取值（待 Even 确认）。undefined = 不入包。fill_period / feishu_push / sync_feishu / coach_rec / pending_claim_remind / market_judge 不入包（临时态 / 依赖凭据，客户亲手开） */
export const 包开关值: Readonly<Record<开关键, Readonly<Record<包名, 开关值 | undefined>>>> = Object.freeze({
  org_scope: 值(false, true, true),
  field_perm: 值(false, false, true), // ★ 表没配过则开了也不限，预览提示
  lead_assign: 值(false, true, true),
  no_quota: 值(true, true, false),
  scan_detect: 值(false, true, true),
  reply_overdue: 值(false, true, true),
  repeat_sleep_assign: 值(false, false, true), // ★
  lead_giveup: 值(false, true, false),
  market_review: 值(false, true, true),
  block_meaningless: 值(false, true, true),
  quiet_hours: 值(true, true, true),
  node_advance: 值(false, true, true), // 范围（新建 / 全部）不在开关里，阶段 3 应用时另定
  first_two: 值(false, false, true),
  record_only: 值(false, true, true),
  fill_period: 值(undefined, undefined, undefined),
  push_perm: 值("负责人可推", "负责人可推", "仅上级推"),
  hold_cap: 值(false, true, true),
  node_timeout: 值(false, false, true),
  record_only_recall: 值(false, false, true), // ★
  tri_state: 值(false, false, true),
  feishu_push: 值(undefined, undefined, undefined),
  sync_feishu: 值(undefined, undefined, undefined),
  coach_rec: 值(undefined, undefined, undefined),
  pending_claim_remind: 值(undefined, undefined, undefined), // 只发提醒、从打开时刻起算，客户亲手开
  paste_direct_write: 值(undefined, undefined, undefined), // 首页粘贴聊天 4 项：Even 逐项定，不入包
  paste_confirm_first: 值(undefined, undefined, undefined),
  paste_autofill: 值(undefined, undefined, undefined),
  paste_autoadvance: 值(undefined, undefined, undefined),
  market_judge: 值(undefined, undefined, undefined), // 从打开时刻起算、市场成员多一步判定，客户亲手开
});

/** 不入包的开关（三个包里都是 undefined） */
export const 不入包开关: readonly 开关键[] = Object.freeze(开关表.map((s) => s.k).filter((k) => 包开关值[k].轻量 === undefined && 包开关值[k].协同 === undefined && 包开关值[k].强管控 === undefined));

/**
 * 能力开关取值（待 Even 确认）。只含「增强」层 key；恒开 / 底线（soft-delete、recycle-bin、dedup-trace、audit-log）不入包；
 * `scene-pack` 本身不入包（它是入口，不是被切的东西）；二阶段新功能（新功能默认关，如查重留痕卡）也不入包：没签字前套哪个包都不替它动开关。
 * 轻量 = 轻量预设（新客户默认关五项：AI 助手 / AI 调研 / 教练录音 / 教练话题 / 异议判断，E-771）；协同 = 轻量 + ai-assistant、objection-judge；强管控 = 协同 + attachment-perm、follow-perm、release-cap 明写 true。
 */
export const 包能力值: Readonly<Record<包名, Readonly<Partial<Record<能力key, boolean>>>>> = (() => {
  const 增强 = Object.values(能力表).filter((k) => 能力层级(k) === "增强" && k !== "scene-pack" && !新功能默认关.includes(k));
  const 轻 = Object.fromEntries(增强.map((k) => [k, 轻量预设[k]])) as Partial<Record<能力key, boolean>>;
  const 协 = { ...轻, "ai-assistant": true, "objection-judge": true } as Partial<Record<能力key, boolean>>;
  const 强 = { ...协, "attachment-perm": true, "follow-perm": true, "release-cap": true } as Partial<Record<能力key, boolean>>;
  return Object.freeze({ 轻量: Object.freeze(轻), 协同: Object.freeze(协), 强管控: Object.freeze(强) });
})();

export type 高危 = "红" | "黄" | "无";
const 红键: readonly string[] = ["tri_state", "node_timeout", "org_scope"];
const 黄键: readonly string[] = ["field_perm", "hold_cap", "push_perm", "node_advance", "reply_overdue", "repeat_sleep_assign"];
/** 高危等级（方案 3.1）：红 = 当场动数据或改变全员看得到什么；黄 = 立即生效但不动存量；其余无。传开关键；能力 key 一律无 */
export function 高危等级(开关: string): 高危 {
  if (红键.includes(开关)) return "红";
  return 黄键.includes(开关) ? "黄" : "无";
}

/** 预览要的当前状态（调用方从库里取好传进来；纯函数不查库） */
export type 现状值 = {
  /** 各开关现在的取值；缺的按代码默认 */
  开关: Readonly<Partial<Record<开关键, 开关值>>>;
  /** 各能力现在的有效取值（`能力()` 的真实结果，必传；缺的 key 才当开） */
  能力: Readonly<Partial<Record<能力key, boolean>>>;
  /** 授权文件没包含的能力：包里写开也不生效，预览标灰 */
  授权未含?: readonly 能力key[];
  /** 在职人数，写进「要注意」 */
  全员?: number;
  /** 打开后会空转的开关 → 一句原因（如「超时回收的进程时长都没设」），调用方按 开关现状 算好 */
  空转?: Readonly<Partial<Record<开关键, string>>>;
  /** 打开当下会被动的数量（超时回收现有几个、客户回收几位），红项二次确认文案用 */
  当场数?: Readonly<Partial<Record<开关键, number>>>;
};

export type 预览条 = { 键: string; 名: string; 从: 开关值; 到: 开关值; 级: 高危; 话: string };
export type 场景包预览 = {
  关掉: 预览条[];
  打开: 预览条[];
  不动: { 已一致: number; 不入包: 开关键[]; 授权未含: 能力key[] };
  要注意: string[];
  /** 对「包名 + 会变的那些项的现值」取的指纹；应用时重算比对，不一致就拒绝（防两人同时改） */
  指纹: string;
  /** 要不要走第二步确认：含红项、或关掉 ≥3 项、或动 org_scope */
  需二次确认: boolean;
};

const 句1 = (s: string) => s.split("。")[0] ?? s;
const 严格值 = new Set<string>(["仅上级推"]);

function 现值(现状: 现状值, k: 开关键): 开关值 {
  return 现状.开关[k] ?? 开关of[k].默认;
}

/** 32 位 FNV-1a 的两路（不同种子）拼起来，够防「同时改」；不用 node:crypto，保持纯 */
export function 指纹of(文: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < 文.length; i++) {
    const c = 文.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
}

export function 预览(包: 包名, 现状: 现状值): 场景包预览 {
  const 关掉: 预览条[] = [];
  const 打开: 预览条[] = [];
  const 要注意: string[] = [];
  const 不入包: 开关键[] = [];
  const 授权未含: 能力key[] = [];
  const 指纹料: [string, 开关值][] = [];
  let 已一致 = 0;

  for (const s of 开关表) {
    const 到 = 包开关值[s.k][包];
    if (到 === undefined) {
      不入包.push(s.k);
      continue;
    }
    const 从 = 现值(现状, s.k);
    指纹料.push([s.k, 从]);
    if (从 === 到) {
      已一致++;
      continue;
    }
    const 变严 = typeof 到 === "boolean" ? 到 === true : 严格值.has(到);
    // 关掉 field_perm = 被限制的字段马上人人看得到，和关 org_scope 一样是扩大可见范围，至少标黄
    const 级 = s.k === "org_scope" ? "红" : 变严 ? 高危等级(s.k) : s.k === "field_perm" ? "黄" : "无";
    if (变严) {
      打开.push({ 键: s.k, 名: s.名, 从, 到, 级, 话: typeof 到 === "string" ? `改成「${到}」` : s.开后果 ?? 句1(s.what.replace(/^开着：|^关着时：/, "")) });
      if (s.危) 要注意.push(`「${s.名}」打开当下就会动数据：${s.危}${现状.当场数?.[s.k] !== undefined ? `（现在有 ${现状.当场数[s.k]} 项会被动到）` : ""}`);
      const 空 = 现状.空转?.[s.k];
      if (空) 要注意.push(`「${s.名}」打开了也不会起作用：${空}`);
    } else {
      // 多选值（push_perm）不是开关，不套「关掉」文案
      关掉.push({ 键: s.k, 名: s.名, 从, 到, 级, 话: typeof 到 === "string" ? `改成「${到}」` : s.off ? 句1(s.off) : "关掉后不再起作用" });
    }
    if (s.k === "org_scope") {
      要注意.push(到 === true ? "「按组织架构看客户」打开：销售马上只看得到自己的客户和公海，上级看整条下属链。" : "「按组织架构看客户」关掉：所有人马上能看到全部客户。");
    }
  }

  const 现能力 = 现状.能力 ?? {};
  const 未含 = new Set(现状.授权未含 ?? []);
  for (const [k, 到] of Object.entries(包能力值[包]) as [能力key, boolean][]) {
    if (未含.has(k)) {
      授权未含.push(k);
      continue;
    }
    const 从 = 现能力[k] ?? true;
    指纹料.push([`cap:${k}`, 从]);
    if (从 === 到) {
      已一致++;
      continue;
    }
    const 名 = (Object.entries(能力表).find(([, v]) => v === k)?.[0] ?? k) as string;
    (到 ? 打开 : 关掉).push({ 键: `cap:${k}`, 名: `功能模块「${名}」`, 从, 到, 级: "无", 话: 到 ? "打开这个功能模块" : "关掉这个功能模块" });
  }
  if (授权未含.length) 要注意.push(`授权未包含 ${授权未含.length} 个功能模块，包里写了也不会生效`);

  if (关掉.length >= 3) 要注意.push(`会关掉 ${关掉.length} 项现在开着的，请逐条看过`);
  if (现状.全员 !== undefined && (打开.length || 关掉.length)) 要注意.push(`立即影响全员（${现状.全员} 人）`);

  const 需二次确认 = 打开.some((x) => x.级 === "红") || 关掉.some((x) => x.级 === "红") || 关掉.length >= 3;
  const 指纹 = 指纹of(JSON.stringify([包, ...指纹料.sort((x, y) => (x[0] < y[0] ? -1 : 1))]));
  return { 关掉, 打开, 不动: { 已一致, 不入包, 授权未含 }, 要注意, 指纹, 需二次确认 };
}
