/**
 * 设置页「6 组、一组一页」的组表与旧深链重定向表（12-07 单 2a，纯函数，客户端也用）。
 * 旧 ?tab=<key> 永久保留（终审 B2），不设下线日期；新地址 ?tab=<组key 或 段key>，可带 #<set-id>。
 * 单 2b 把各段搬进新段后，只改这里的「段 → 组 / 新段名」，注册表的「新位置」自动跟着变。
 */
import { AI页签名 } from "@/lib/ai-tab-name";
export type 组 = { key: string; 名: string; 说明: string };

export const 组们: readonly 组[] = [
  { key: "people", 名: "成员与部门", 说明: "谁在哪个部门、什么角色、能看什么" },
  { key: "switches", 名: "功能开关", 说明: "功能和组织规则的开关" },
  { key: "lead", 名: "线索分配", 说明: "线索怎么分、怎么轮" },
  { key: "project", 名: "项目与公海", 说明: "阶段、推进、卡点、回收、提成" },
  { key: "biz", 名: "业务与 AI", 说明: "业务基础、选项、模型与录音" },
  { key: "data", 名: "数据与记录", 说明: "导入导出、台账、回收站、日志" },
  { key: "me", 名: "我的", 说明: "资料、密码、外观、我能做什么、授权信息" },
];

/** 各段（渲染单元）落在哪一组、叫什么名；书写顺序就是组内段序（整合方案-1207c §1.1） */
export const 段新位置: Record<string, { 组: string; 新段: string }> = {
  profile: { 组: "me", 新段: "个人资料" },
  password: { 组: "me", 新段: "登录与密码" },
  appearance: { 组: "me", 新段: "外观与快捷键" },
  perm: { 组: "me", 新段: "我能做什么" },
  license: { 组: "me", 新段: "授权信息" },
  members: { 组: "people", 新段: "成员与部门" },
  visibility: { 组: "people", 新段: "谁能看什么" },
  editwho: { 组: "people", 新段: "谁能改设置" },
  duties: { 组: "people", 新段: "特殊职责" },
  feishu: { 组: "people", 新段: "飞书通讯录与推送" },
  scene: { 组: "people", 新段: "场景包" },
  health: { 组: "people", 新段: "系统自检" },
  switches: { 组: "switches", 新段: "功能开关" },
  // 线索分配一段三种摆法：系统管理员 lead、销售管理 quota、市场管理 assign（各自只摆自己能改的）
  lead: { 组: "lead", 新段: "线索分配" },
  quota: { 组: "lead", 新段: "线索分配" },
  assign: { 组: "lead", 新段: "线索分配" },
  project: { 组: "project", 新段: "阶段与推进" },
  comm: { 组: "project", 新段: "沟通质量" },
  blockers: { 组: "project", 新段: "卡点与阻碍" },
  recycle: { 组: "project", 新段: "公海与回收" },
  // 提成：系统管理员 commission（三套比例 + 按人 + 结算开关），财务 rates（只有按人那一张）
  commission: { 组: "project", 新段: "提成与财务" },
  rates: { 组: "project", 新段: "提成" },
  business: { 组: "biz", 新段: "业务基础" },
  dicts: { 组: "biz", 新段: "下拉选项" },
  ai: { 组: "biz", 新段: AI页签名 },
  imports: { 组: "data", 新段: "导入" },
  exports: { 组: "data", 新段: "导出记录" },
  merges: { 组: "data", 新段: "合并台账" },
  "attach-usage": { 组: "data", 新段: "附件占比" },
  "feature-usage": { 组: "data", 新段: "功能使用情况" },
  trash: { 组: "data", 新段: "回收站" },
  audit: { 组: "data", 新段: "操作日志" },
  blocks: { 组: "data", 新段: "必填拦截记录" },
};

/**
 * 旧段 key → 新段 key（旧链接永久保留，终审 B1 / B2）。本身份看得到原 key 时（财务的 rates、销售管理的 quota）不换。
 * keymap、rules、enterprise 已并进别的段：注册表里这几项仍记原 key（谁搜得到不变），跳转时按这里换
 */
export const 段别名: Record<string, string> = {
  keymap: "appearance", rules: "perm", enterprise: "imports", org: "members", quota: "lead", assign: "lead", rates: "commission",
};

/** 这个身份看得到的段里，key（新旧都认）实际落在哪一段；没有 = null */
export function 实段(key: string, 在场段: readonly string[]): string | null {
  if (在场段.includes(key)) return key;
  // 回收次数「确认恢复」通知链到 ?tab=quota：市场管理那一边只有「线索分配」（assign）
  if (key === "quota" && 在场段.includes("assign")) return "assign";
  const 新 = 段别名[key];
  return 新 && 在场段.includes(新) ? 新 : null;
}

export const 组名of = (组key: string) => 组们.find((g) => g.key === 组key)?.名 ?? 组key;

/**
 * 组织架构 / 项目模式 / 业务配置 / 客户回收这几个老大段拆开以后，每一项归到哪个新段：按设置项 id 前缀（最长优先）。
 * 只对 原段 是这几个的项生效；改了段里摆什么，这里跟着改（页面和搜索用同一份段 key）
 */
const 拆开的原段: readonly string[] = ["org", "project", "business", "recycle"];
const 分到 = (段: string, ...前缀: string[]) => 前缀.map((p) => [p, 段] as const);
const 项归段: ReadonlyArray<readonly [string, string]> = [
  ...分到("lead", "org.rule", "org.history_from", "org.act.historyfromrow", "org.line_dept", "org.act.linedeptcard", "org.orphan_reviewer",
    "org.switch.market_judge", "org.switch.scan_detect", "org.switch.repeat_sleep", "org.switch.create_roles", "org.switch.dedup_trace_card",
    "org.switch.auto_assign", "org.switch.lead_quota", "org.switch.stop_clock", "org.switch.receive_calendar", "business.holiday", "business.act.holidaycard"),
  ...分到("visibility", "org.rule.field_perm", "org.switch.coach_scope", "org.coach_scope", "org.field_perm", "org.list_cols", "org.act.orgtab2"),
  ...分到("members", "org.dept", "org.member", "org.act.orgtab3", "org.act.orgtab4", "org.act.orgtab5", "org.act.orgtab6"),
  ...分到("comm", "recycle.label", "recycle.act.recycletab3"),
  ...分到("editwho", "org.settings_who"),
  ...分到("duties", "org.trash_helpers", "org.weekly_pool_release", "org.invoice_markers", "org.finance_people"),
  ...分到("feishu", "org.sync", "org.feishu_push", "org.act.orgsynccard", "org.act.feishuconnectcard"),
  ...分到("ai", "org.switch.recording_star", "business.star_confirmers", "business.playbook_reviewers", "business.coach_desk", "business.skill_score", "business.act.skillscorecard"),
  ...分到("recycle", "project.limit", "project.timeout", "project.multi_pool"),
  ...分到("commission", "project.act.projectsettingstab14", "org.switch.finance_board", "org.finance_gate", "org.finance_low_price", "org.finance_days", "project.commission"),
  ...分到("members", "org.stats_start", "org.act.statsstartrow"),
  // 没有明细设置的开关、规则只在「功能开关」页摆（T-1106）
  ...分到("switches", "org.rule.org_scope", "org.rule.share_confirm", "org.rule.block_meaningless", "org.rule.short_judge", "org.rule.wa_need_phone",
    "org.switch.feishu_inbound", "org.switch.feishu_notice_card", "org.switch.prebrief_push", "org.switch.paste", "org.switch.script_library", "org.switch.pending_claim", "org.switch.pool_by_line", "org.switch.pool_rating",
    "org.switch.finance_mgmt", "org.switch.invoice_ocr", "org.switch.receipt_ocr", "org.switch.contract_ocr", "org.switch.payment_fx", "org.switch.settle_pick", "org.switch.settle_base_off",
    "org.switch.bulk_transfer", "org.switch.attach_usage", "org.switch.onboarding_guide", "org.switch.multi_contract"),
  // 分配方式·谁能用挪进线索分配第③步（T-1090 U365）
  ...分到("lead", "dict.assign", "project.assign_use", "project.act.projectsettingstab1"),
  ...分到("dicts", "dict", "project.roles", "project.exc_types", "project.dict", "project.dict_new", "project.dict_rename", "project.dict_tabs", "project.act.projectsettingstab5", "project.act.projectsettingstab6"),
  ...分到("blockers", "project.block_type", "project.block_impact", "project.block_roles", "project.reason",
    "project.act.projectsettingstab9", "project.act.projectsettingstab10", "project.act.projectsettingstab11", "project.act.projectsettingstab12", "project.act.projectsettingstab13"),
];

function 前缀中(id: string, 前缀: string) {
  if (!id.startsWith(前缀)) return false;
  const 下 = id[前缀.length];
  // 前缀后面不能紧跟字母（org.dept 命中 org.dept.name、不命中 org.deptx；act 按钮项前缀后跟的是序号）
  return 下 === undefined || !/[a-z\u4e00-\u9fff]/i.test(下);
}

/** 同一个按钮 id 挂在几张卡上、这几张卡又分在不同段：第一个是主段，其余是 也在段 */
export const 跨段按钮: Readonly<Record<string, readonly string[]>> = {
  "org.act.orgtab1": ["duties", "visibility", "editwho", "lead"],
  "project.act.projectsettingstab2": ["dicts", "recycle", "blockers"],
  "project.act.projectsettingstab3": ["dicts", "blockers"],
  "project.act.projectsettingstab4": ["dicts", "blockers"],
  "project.act.projectsettingstab14": ["commission", "rates"],
};

/** 注册表一项现在归哪一段 */
export function 项段(原段: string, id: string): string {
  if (!拆开的原段.includes(原段)) return 原段;
  let best = 原段;
  let 长 = -1;
  for (const [前缀, 段] of 项归段) if (前缀.length > 长 && 前缀中(id, 前缀)) { best = 段; 长 = 前缀.length; }
  return best;
}

/** 注册表「新位置」：组 › 段名（原段 keymap、rules、enterprise 按并进去的段说） */
export function 新位置of(段: string): string | undefined {
  const p = 段新位置[段] ?? 段新位置[段别名[段] ?? ""];
  return p ? `${组名of(p.组)} › ${p.新段}` : undefined;
}

/**
 * 旧 / 新 ?tab= 值 → 落点（组 + 要滚到的段）。
 * 认三种：旧段 key（永久保留）、新组 key、都不认或没权限（不在场）→ null，由调用方落到第一个可见组的第一段。
 * 旧 key「switches」（开关总览）现在就是「功能开关」页的段 key。在场段 = 这个身份看得到的段 key。
 */
export function 落点(tab: string | null | undefined, 在场段: readonly string[]): { 组: string; 段: string | null } | null {
  if (!tab) return null;
  const 段 = 实段(tab, 在场段);
  if (段) return { 组: 段新位置[段]?.组 ?? "me", 段 };
  if (组们.some((g) => g.key === tab)) {
    const 首 = 在场段.find((k) => 段新位置[k]?.组 === tab);
    return 首 ? { 组: tab, 段: null } : null;
  }
  return null;
}

/** 每个旧 key 的落点，给用例逐条断言（含不在场时的落点） */
export const 旧深链们: readonly string[] = [...new Set([...Object.keys(段新位置), ...Object.keys(段别名)])];
