/**
 * 场景包（P2-L3i 阶段 1，方案 P2-L3h.done.md 第二、三节）：三个包 = 一组「开关取值」+ 一组「能力开关取值」，一键切换前先出预览。
 *
 * 全是纯函数 / 纯数据：只 import 纯数据文件（switch-table、capability-data），不 import capability.ts（它带 capability-store），不碰库、不碰 action。
 * 「应用场景包」的 action、界面都在后面的阶段做。
 *
 * 取值表是方案里的建议值，**待 Even 确认**（标 ★ 的最不确定：强管控的 field_perm、repeat_sleep_assign）。
 * 包只改开 / 关，不改数值和表（天数、上限个数、必填清单、字段权限表）；undefined = 这个开关不入包、保持现值。
 */
import { 开关表, 开关of, type 开关键 } from "@/lib/enterprise/switch-table";
import { 能力表, 能力层级, 轻量预设, 新功能默认关, 没界面的能力, type 能力key } from "@/lib/capability-data";

export type 包名 = "轻量" | "协同" | "强管控";
export const 包名们: readonly 包名[] = Object.freeze(["轻量", "协同", "强管控"] as 包名[]);

type 开关值 = boolean | string;

/** 待 Even 确认：下面所有取值。 */
const 值 = (轻: 开关值 | undefined, 协: 开关值 | undefined, 强: 开关值 | undefined): Record<包名, 开关值 | undefined> => ({ 轻量: 轻, 协同: 协, 强管控: 强 });

/** 开关取值（待 Even 确认）。undefined = 不入包。hide_nurture / feishu_push / sync_feishu / coach_rec / pending_claim_remind / market_judge 不入包（临时态 / 依赖凭据，客户亲手开） */
export const 包开关值: Readonly<Record<开关键, Readonly<Record<包名, 开关值 | undefined>>>> = Object.freeze({
  org_scope: 值(false, true, true),
  field_perm: 值(false, false, true), // ★ 表没配过则开了也不限，预览提示
  lead_assign: 值(false, true, true),
  no_quota: 值(undefined, true, false), // 轻量不写（Even 认过的预览稿轻量不动不设配额）
  scan_detect: 值(false, true, true),
  reply_overdue: 值(false, true, true),
  repeat_sleep_assign: 值(false, false, true), // ★
  coach_scope: 值(undefined, undefined, undefined), // 教练范围收窄：要 Even 给名单才开，不进场景包
  create_roles: 值(undefined, undefined, undefined), // 谁能新建要先让 Even 补勾角色再开（E-1251），不进场景包
  pool_by_line: 值(undefined, undefined, undefined), // 上线闸在 P-公海-33（抽样结果出来前不上），不进场景包
  pool_rating: 值(undefined, undefined, undefined), // 口径要 Even 定了由人打开（T-1176），不进场景包
  lead_giveup: 值(false, true, true), // E-827：强管控也开，同协同档（Even 12-04 认）
  market_review: 值(false, true, true),
  block_meaningless: 值(false, true, true),
  short_judge: 值(undefined, undefined, undefined), // 由人单独打开，不进场景包（T-1384）
  wa_need_phone: 值(undefined, undefined, undefined), // 到日子由人打开，不进场景包
  quiet_hours: 值(true, true, true),
  weekend_clock: 值(undefined, undefined, undefined), // 上线前先告诉 Even、通知全员，再单独打开，不进场景包（1213A-69）
  share_confirm: 值(undefined, undefined, undefined), // 上线前先告诉 Even、通知全员，再单独打开，不进场景包（1213A-H10）
  return_judge: 值(undefined, undefined, undefined), // Even 定默认不启用、启用前按她定的做，不进场景包（T-0853）
  no_reach: 值(undefined, undefined, undefined), // 默认关、由人单独打开，不进场景包（T-1372）
  node_advance: 值(false, true, true), // 范围见下面 包节点范围
  first_two: 值(false, false, true),
  hide_nurture: 值(undefined, undefined, undefined), // 要开之前先发清单给 Even、确认后才挪，客户亲手开
  push_perm: 值("负责人可推", "负责人可推", "仅上级推"),
  hold_cap: 值(false, true, true),
  node_timeout: 值(false, false, true),
  tri_state: 值(false, false, true),
  feishu_push: 值(undefined, undefined, undefined),
  sync_feishu: 值(undefined, undefined, undefined),
  coach_rec: 值(undefined, undefined, undefined),
  follow_rec: 值(undefined, undefined, undefined), // 录音传腾讯云、占磁盘，客户亲手开
  pending_claim_remind: 值(undefined, undefined, undefined), // 只发提醒、从打开时刻起算，客户亲手开
  paste_direct_write: 值(undefined, undefined, undefined), // 首页粘贴聊天 4 项：Even 逐项定，不入包
  paste_confirm_first: 值(undefined, undefined, undefined),
  paste_autofill: 值(undefined, undefined, undefined),
  paste_autoadvance: 值(undefined, undefined, undefined),
  feishu_inbound: 值(undefined, undefined, undefined), // 飞书入站总入口：新功能，不入包
  script_library: 值(undefined, undefined, undefined), // 话术库：新功能，不入包
  feishu_notice_card: 值(undefined, undefined, undefined), // 飞书提醒带按钮：新功能，要先配飞书回调和名单，不入包
  recording_star: 值(undefined, undefined, undefined), // 录音加精：新功能，不入包
  finance_mgmt: 值(undefined, undefined, undefined), // 财务管理：新功能，客户亲手开，不入包
  multi_contract: 值(undefined, undefined, undefined), // 多合同：新功能，随财务管理，客户亲手开，不入包
  invoice_ocr: 值(undefined, undefined, undefined), // 发票自动识别：新功能，随财务管理，客户亲手开，不入包
  payment_fx: 值(undefined, undefined, undefined), // 回款汇率：新功能，随财务管理，客户亲手开，不入包
  receipt_ocr: 值(undefined, undefined, undefined), // 到账截图识别（T-1182）：新功能，随财务板块，客户亲手开，不入包
  contract_ocr: 值(undefined, undefined, undefined), // 合同自动识别：新功能，随财务板块，客户亲手开，不入包
  finance_board: 值(undefined, undefined, undefined), // 财务板块（T-1056）：新功能，随财务管理，客户亲手开，不入包
  settle_pick: 值(undefined, undefined, undefined), // 每人选结算口径：新功能，随财务管理，客户亲手开，不入包
  settle_base_off: 值(undefined, undefined, undefined), // 隐藏结算底价：新功能，随每人选结算口径，客户亲手开，不入包
  attach_usage: 值(undefined, undefined, undefined), // 附件占比：新功能，系统管理员只读统计，不入包
  onboarding_guide: 值(undefined, undefined, undefined), // 场景引导：新功能，客户亲手开，不入包
  dedup_trace_card: 值(undefined, undefined, undefined), // 查重留痕卡：新功能，客户亲手开，不入包
  prebrief_push: 值(undefined, undefined, undefined), // 见面提醒（付费，T-0738）：新功能，上线由总控写开关，不入包
  stop_clock: 值(undefined, undefined, undefined), // 按人停表总开关：新功能，上线由系统管理员在设置里手开（T-0701），不入包
  receive_calendar: 值(undefined, undefined, undefined), // 接收日历（付费）：新功能，上线由总控写开关，不入包
  auto_assign: 值(undefined, undefined, undefined), // 自动分配（付费）：能力键 auto-assign 本来就在包的能力那一半里，开关这一半不重复写
  bulk_transfer: 值(undefined, undefined, undefined), // 批量转让、每人每月限额（付费）：同自动分配，在能力那一半里
  lead_quota: 值(undefined, undefined, undefined),
  market_judge: 值(undefined, undefined, undefined), // 从打开时刻起算、市场成员多一步判定，客户亲手开
});

/** 节点推进管哪些项目（E-806 预览稿：协同 = 开启之后新建的，强管控 = 全部）；轻量不开节点推进，不写范围 */
export const 包节点范围: Readonly<Record<包名, "新建" | "全部" | undefined>> = Object.freeze({ 轻量: undefined, 协同: "新建", 强管控: "全部" });
export const 范围话 = (v: boolean | string) => (v === "新建" ? "开启之后新建的项目" : v === "全部" ? "全部项目" : String(v));

/** 不入包的开关（三个包里都是 undefined） */
export const 不入包开关: readonly 开关键[] = Object.freeze(开关表.map((s) => s.k).filter((k) => 包开关值[k].轻量 === undefined && 包开关值[k].协同 === undefined && 包开关值[k].强管控 === undefined));

/**
 * 能力开关取值（待 Even 确认）。只含「增强」层 key；恒开 / 底线（soft-delete、recycle-bin、dedup-trace、audit-log）不入包；
 * `scene-pack` 本身不入包（它是入口，不是被切的东西）；二阶段新功能（新功能默认关，如查重留痕卡）也不入包：没签字前套哪个包都不替它动开关。
 * 轻量 = 轻量预设（新客户默认关七项：AI 助手 / AI 调研 / 教练录音 / 教练话题 / 异议判断（E-771）+ 战前速览 / 复盘卡（E-1018））；协同 = 轻量 + ai-assistant、objection-judge；强管控 = 协同 + attachment-perm、follow-perm、release-cap 明写 true。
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
  /** 节点推进现在管哪些项目；缺 = 全部 */
  节点范围?: "新建" | "全部";
  /** 字段权限表有没有改过一格；缺 = 不判「表没改过」 */
  字段权限表改过?: boolean;
  /** 节点推进配了必填的进程数；缺 = 不判「没配必填」 */
  必填进程数?: number;
  /** 打开当下会被动的数量（超时回收现有几个、客户回收几位），红项二次确认文案用 */
  当场数?: Readonly<Partial<Record<开关键, number>>>;
};

export type 预览条 = { 键: string; 名: string; 从: 开关值; 到: 开关值; 级: 高危; 话: string };
/** 提示旁的跳转：到设置的哪一页签、滚到哪张卡（同开关总览的「在 X 里看」） */
export type 去处 = { tab: string; 找: string; /** 哪个开关：界面按它的注册项落到那一行 */ 键?: 开关键; 名: string };
export type 场景包预览 = {
  关掉: 预览条[];
  打开: 预览条[];
  不动: { 已一致: number; 不入包: 开关键[]; 授权未含: 能力key[] };
  要注意: string[];
  /** 同 要注意 逐条对应，带「去看」跳转（没有就没链接） */
  提示们: { 话: string; 去?: 去处 }[];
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
  const 提示们: 场景包预览["提示们"] = [];
  const 注 = (话: string, 键?: 开关键) => {
    const d = 键 ? 开关of[键] : undefined;
    要注意.push(话);
    提示们.push({ 话, ...(d?.tab && d.找 ? { 去: { tab: d.tab, 找: d.找, 键: d.k, 名: 键 === "tri_state" || 键 === "node_timeout" ? "去看天数" : `去看「${d.位 ?? d.名}」` } } : {}) });
  };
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
    // 豁免（付费）：授权没含就不写（设规则也不给开）
    if (s.k === "lead_giveup" && 现状.授权未含?.includes(能力表.豁免)) {
      授权未含.push(能力表.豁免);
      continue;
    }
    // 每人限额（付费，T-0813）：授权没含就不碰「不设配额」（设了也被拒）；限额这个模块本身在下面能力那一半里记「授权未含」
    if (s.k === "no_quota" && 现状.授权未含?.includes(能力表.每人限额)) continue;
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
      if (s.危) 注(`「${s.名}」打开当下就会动数据：${s.危}${现状.当场数?.[s.k] !== undefined ? `（现在有 ${现状.当场数[s.k]} 项会被动到）` : ""}`, s.k);
      // 「开了也不起作用」三条（E-806 Even 要保留）：字段权限表没改过、节点推进没配必填、仅上级推但没开按组织看客户
      const 空: string | undefined =
        现状.空转?.[s.k] ??
        (s.k === "field_perm" && 现状.字段权限表改过 === false ? "字段权限表还没改过任何一格，开了也不限制任何人" : undefined) ??
        (s.k === "node_advance" && 现状.必填进程数 === 0 ? "还没给任何进程配必填项，开了也拦不住任何推进" : undefined) ??
        (s.k === "push_perm" && 到 === "仅上级推" && (包开关值.org_scope[包] ?? 现值(现状, "org_scope")) !== true ? "还没开「按组织架构看客户」，没有上下级关系，只有上级能推就推不动" : undefined);
      if (空) 注(`「${s.名}」打开了也不会起作用：${空}`, s.k === "push_perm" ? "org_scope" : s.k);
    } else {
      // 多选值（push_perm）不是开关，不套「关掉」文案
      关掉.push({ 键: s.k, 名: s.名, 从, 到, 级, 话: typeof 到 === "string" ? `改成「${到}」` : s.off ? 句1(s.off) : "关掉后不再起作用" });
    }
    if (s.k === "org_scope") {
      注(到 === true ? "「按组织架构看客户」打开：销售马上只看得到自己的客户和公海，上级看整条下属链。" : "「按组织架构看客户」关掉：所有人马上能看到全部客户。", "org_scope");
    }
  }

  // 节点推进范围（协同 = 开启之后新建的，强管控 = 全部项目）：随包写、随包留痕、算进差异
  const 到范围 = 包节点范围[包];
  if (到范围 !== undefined) {
    const 从 = 现状.节点范围 ?? "全部";
    指纹料.push(["node_range", 从]);
    if (从 === 到范围) 已一致++;
    else 打开.push({ 键: "node_range", 名: "节点推进管哪些项目", 从, 到: 到范围, 级: "无", 话: `改成「${范围话(到范围)}」` });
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
  if (授权未含.length) 注(`授权未包含 ${授权未含.length} 个功能模块，包里写了也不会生效`);

  if (关掉.length >= 3) 注(`会关掉 ${关掉.length} 项现在开着的，请逐条看过`);
  if (现状.全员 !== undefined && (打开.length || 关掉.length)) 注(`立即影响全员（${现状.全员} 人）`);

  const 需二次确认 = 打开.some((x) => x.级 === "红") || 关掉.some((x) => x.级 === "红") || 关掉.length >= 3;
  const 指纹 = 指纹of(JSON.stringify([包, ...指纹料.sort((x, y) => (x[0] < y[0] ? -1 : 1))]));
  return { 关掉, 打开, 不动: { 已一致, 不入包, 授权未含 }, 要注意, 提示们, 指纹, 需二次确认 };
}

/**
 * 新客户开通时要按授权额外写 `enterprise.cap.<key> = true` 的能力（纯函数，开通脚本用）：
 * 增强层、不在场景包「轻量」里（scene-pack 入口、二阶段新功能默认关那批），且授权 `启用功能` 里明列了的。
 * 授权含 "*" 或试验田时只写 scene-pack（入口，不开它七项默认关功能依旧开不了）；不替没签字的新功能开。
 */
/**
 * 授权明列也不由开通脚本写 true、要人确认后在设置里手动开的能力（默认关、开的时机由人定）：
 * - finance-mgmt / invoice-ocr / multi-contract：机制表 M-金额-09「财务管理随授权开通，默认关」（E-1135 第 8 条、E-1146 第 9 条认可；发票识别、多合同随它）
 * - script-library / recording-star：机制表 M-版本-17「录音加精开关默认关，何时开由我方定，与话术库同一天开，先在 3703 按角色实操」
 * - settle-pick / settle-base-off / payment-fx（随财务管理）、attach-usage、home-paste-direct-write：T-0810 补登记，不按授权写 true；其中 settle-pick / settle-base-off 空库开通时由 ent-provision.ts「新客户默认开」另写（E-1486），其余三项由人手动开
 * - feishu-notice-card：T-0468，要先在飞书后台配回调、再写名单，由人手动开
 * - 没界面的能力（引导助手、手机底栏、冷项目新口径、开票按金额、财务确认）：T-0818 补登记，由我方确认后写库开
 * 其余同类（P-全局-18 只管现状白名单放行，不是「手动开」）无明文，不在此列。
 */
export const 开通不写的能力: readonly 能力key[] = Object.freeze([能力表.财务管理, 能力表.发票识别, 能力表.多合同, 能力表.话术库, 能力表.录音加精, 能力表.每人选结算口径, 能力表.藏底价, 能力表.回款汇率, 能力表.附件占比, 能力表.粘贴直写, 能力表.飞书提醒按钮, ...没界面的能力] as 能力key[]);

export function 授权要写的能力(启用功能: readonly string[], 试验田 = false): 能力key[] {
  const 已写 = new Set<string>(Object.keys(包能力值.轻量));
  const 通配 = 试验田 || 启用功能.includes("*");
  return Object.values(能力表).filter((k) => 能力层级(k) === "增强" && !已写.has(k) && !开通不写的能力.includes(k) && (启用功能.includes(k) || (通配 && k === "scene-pack")));
}
