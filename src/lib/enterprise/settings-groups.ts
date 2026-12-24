/**
 * 设置页「6 组、一组一页」的组表与旧深链重定向表（12-07 单 2a，纯函数，客户端也用）。
 * 旧 ?tab=<key> 永久保留（终审 B2），不设下线日期；新地址 ?tab=<组key 或 段key>，可带 #<set-id>。
 * 单 2b 把各段搬进新段后，只改这里的「段 → 组 / 新段名」，注册表的「新位置」自动跟着变。
 */
export type 组 = { key: string; 名: string; 说明: string };

export const 组们: readonly 组[] = [
  { key: "me", 名: "我的", 说明: "资料、密码、外观、我能做什么、授权信息" },
  { key: "people", 名: "成员与部门", 说明: "谁在哪个部门、什么角色、能看什么" },
  { key: "lead", 名: "线索分配", 说明: "线索怎么分、怎么轮" },
  { key: "project", 名: "项目与公海", 说明: "阶段、推进、卡点、回收、提成" },
  { key: "biz", 名: "业务与 AI", 说明: "业务基础、选项、模型与录音" },
  { key: "data", 名: "数据与记录", 说明: "导入导出、台账、回收站、日志" },
];

/** 现有各段（渲染单元）落在哪一组、在新结构里叫什么（项落点没覆盖到的项用它） */
export const 段新位置: Record<string, { 组: string; 新段: string }> = {
  profile: { 组: "me", 新段: "个人资料" },
  password: { 组: "me", 新段: "登录与密码" },
  keymap: { 组: "me", 新段: "外观与快捷键" },
  appearance: { 组: "me", 新段: "外观与快捷键" },
  perm: { 组: "me", 新段: "我能做什么" },
  rules: { 组: "me", 新段: "我能做什么" },
  license: { 组: "me", 新段: "授权信息" },
  members: { 组: "people", 新段: "成员与部门" },
  org: { 组: "people", 新段: "成员与部门" },
  scene: { 组: "people", 新段: "场景包" },
  health: { 组: "people", 新段: "系统自检" },
  quota: { 组: "lead", 新段: "线索分配" },
  assign: { 组: "lead", 新段: "线索分配" },
  project: { 组: "project", 新段: "阶段与推进" },
  rates: { 组: "project", 新段: "提成比例" },
  recycle: { 组: "project", 新段: "公海与回收" },
  business: { 组: "biz", 新段: "业务基础" },
  ai: { 组: "biz", 新段: "AI 与录音点评" },
  imports: { 组: "data", 新段: "导入" },
  enterprise: { 组: "data", 新段: "导入" },
  exports: { 组: "data", 新段: "导出记录" },
  merges: { 组: "data", 新段: "合并台账" },
  "attach-usage": { 组: "data", 新段: "附件占比" },
  "feature-usage": { 组: "data", 新段: "功能使用情况" },
  trash: { 组: "data", 新段: "回收站" },
  audit: { 组: "data", 新段: "操作日志" },
  blocks: { 组: "data", 新段: "必填拦截记录" },
};

export const 组名of = (组key: string) => 组们.find((g) => g.key === 组key)?.名 ?? 组key;

/**
 * 按设置项 id 前缀改写落点（单 2 拆段，方案第 6 节）：先按「最长前缀」找，没有就用所在段的落点。
 * 前缀后面不能紧跟字母（org.dept 命中 org.dept.name、org.act.orgtab3，不命中 org.deptx）。
 * 搬家后每个段文件（S/seg/*.tsx）对应这里的一个新段名。
 */
const 项新位置: ReadonlyArray<[string, { 组: string; 新段: string }]> = [
  // 组织规则卡（开关们）：线索分配、市场复核、超时自动转、主动放弃都落线索分配；不设配额、历史起算同
  ["org.rule", { 组: "lead", 新段: "线索分配" }],
  ["org.history_from", { 组: "lead", 新段: "线索分配" }],
  ["org.act.historyfromrow", { 组: "lead", 新段: "线索分配" }],
  // 「数据统计」卡实际在 OrgTab（成员与部门），不在线索分配段：落点照实际所在（常-5 r3，搜「数据统计」跳不到）
  ["org.stats_start", { 组: "people", 新段: "成员与部门" }],
  ["org.act.statsstartrow", { 组: "people", 新段: "成员与部门" }],
  ["org.line_dept", { 组: "lead", 新段: "线索分配" }],
  ["org.act.linedeptcard", { 组: "lead", 新段: "线索分配" }],
  ["org.orphan_reviewer", { 组: "lead", 新段: "线索分配" }],
  // 功能开关（FeatureSwitches）：市场判定、扫库检测、重复咨询沉睡分配落线索分配；待认领提醒落公海与回收
  ["org.switch.market_judge", { 组: "lead", 新段: "线索分配" }],
  ["org.switch.scan_detect", { 组: "lead", 新段: "线索分配" }],
  ["org.switch.repeat_sleep", { 组: "lead", 新段: "线索分配" }],
  ["org.switch.pending_claim", { 组: "project", 新段: "公海与回收" }],
  ["org.switch.coach_scope", { 组: "people", 新段: "成员与部门" }],
  ["org.finance_gate", { 组: "people", 新段: "成员与部门" }],
  ["org.finance_low_price", { 组: "people", 新段: "成员与部门" }],
  ["org.coach_scope.list", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.create_roles", { 组: "lead", 新段: "线索分配" }],
  ["org.switch.pool_by_line", { 组: "project", 新段: "公海与回收" }],
  // 首页粘贴聊天 4 项 + 飞书消息直写总入口（E-1084，12-08；功能开关里的第 5–9 个）：卡实际在 OrgTab（成员与部门），落点照实际所在
  ["org.switch.paste", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.feishu_inbound", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.feishu_notice_card", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.script_library", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.recording_star", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.finance_mgmt", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.multi_contract", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.invoice_ocr", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.finance_board", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.payment_fx", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.settle_pick", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.settle_base_off", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.attach_usage", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.onboarding_guide", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.dedup_trace_card", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.stop_clock", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.receive_calendar", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.auto_assign", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.bulk_transfer", { 组: "people", 新段: "成员与部门" }],
  ["org.switch.lead_quota", { 组: "people", 新段: "成员与部门" }],
  ["org.sync", { 组: "people", 新段: "飞书通讯录与推送" }],
  ["org.feishu_push", { 组: "people", 新段: "飞书通讯录与推送" }],
  ["org.act.orgsynccard", { 组: "people", 新段: "飞书通讯录与推送" }],
  ["org.act.feishuconnectcard", { 组: "people", 新段: "飞书通讯录与推送" }],
  ["org.field_perm", { 组: "people", 新段: "谁能看什么" }],
  ["org.list_cols", { 组: "people", 新段: "谁能看什么" }],
  ["org.act.orgtab1", { 组: "people", 新段: "谁能看什么" }],
  ["org.act.orgtab2", { 组: "people", 新段: "谁能看什么" }],
  ["org.settings_who", { 组: "people", 新段: "谁能改设置" }],
  ["org.trash_helpers", { 组: "people", 新段: "特殊职责" }],
  ["org.invoice_markers", { 组: "people", 新段: "特殊职责" }],
  ["org.finance_people", { 组: "people", 新段: "特殊职责" }],
  ["org.dept", { 组: "people", 新段: "成员与部门" }],
  ["org.member", { 组: "people", 新段: "成员与部门" }],
  ["org.act.orgtab", { 组: "people", 新段: "成员与部门" }],
  ["dict", { 组: "biz", 新段: "字段选项" }],
  ["project.roles", { 组: "biz", 新段: "下拉选项" }],
  ["project.exc_types", { 组: "biz", 新段: "下拉选项" }],
  ["project.dict", { 组: "biz", 新段: "字段选项" }],
  ["project.assign_use", { 组: "lead", 新段: "线索分配" }],
  ["project.limit", { 组: "project", 新段: "公海与回收" }],
  ["project.timeout", { 组: "project", 新段: "公海与回收" }],
  ["project.multi_pool", { 组: "project", 新段: "公海与回收" }],
  ["project.advance", { 组: "project", 新段: "阶段与推进" }],
  ["project.block_export", { 组: "project", 新段: "阶段与推进" }],
  ["project.stage", { 组: "project", 新段: "阶段与推进" }],
  ["project.act.reverttrial", { 组: "project", 新段: "阶段与推进" }],
  ["project.block_type", { 组: "project", 新段: "卡点与阻碍" }],
  ["project.block_impact", { 组: "project", 新段: "卡点与阻碍" }],
  ["project.block_roles", { 组: "project", 新段: "卡点与阻碍" }],
  ["project.reason", { 组: "project", 新段: "卡点与阻碍" }],
  ["project.commission", { 组: "project", 新段: "提成" }],
  ["business.grades", { 组: "biz", 新段: "下拉选项" }],
  ["business.sources", { 组: "biz", 新段: "下拉选项" }],
  ["business.industries", { 组: "biz", 新段: "下拉选项" }],
  ["business.holiday", { 组: "lead", 新段: "线索分配" }],
  ["business.star_confirmers", { 组: "biz", 新段: "AI 与录音点评" }],
  ["business.coach_desk", { 组: "biz", 新段: "AI 与录音点评" }],
  ["business.skill_score", { 组: "biz", 新段: "AI 与录音点评" }],
  ["business.skill_score_weights", { 组: "biz", 新段: "AI 与录音点评" }],
  ["business.skill_score_person", { 组: "biz", 新段: "AI 与录音点评" }],
  ["business.skill_score_parties", { 组: "biz", 新段: "AI 与录音点评" }],
  ["quota", { 组: "lead", 新段: "线索分配" }],
  ["assign", { 组: "lead", 新段: "线索分配" }],
];

function 前缀中(id: string, 前缀: string) {
  if (!id.startsWith(前缀)) return false;
  const 下 = id[前缀.length];
  return 下 === undefined || !/[a-z\u4e00-\u9fff]/i.test(下);
}

/** 一项的落点：先按 id 前缀（最长优先），没有就用所在段的落点 */
export function 项落点(段: string, id?: string): { 组: string; 新段: string } | undefined {
  if (id) {
    let best: { 组: string; 新段: string } | undefined;
    let 长 = -1;
    for (const [前缀, 点] of 项新位置) if (前缀.length > 长 && 前缀中(id, 前缀)) { best = 点; 长 = 前缀.length; }
    if (best) return best;
  }
  return 段新位置[段];
}

/** 注册表「新位置」：组 › 新段（给了 id 就按 id 前缀逐项映射） */
export function 新位置of(段: string, id?: string): string | undefined {
  const p = 项落点(段, id);
  return p ? `${组名of(p.组)} › ${p.新段}` : undefined;
}

/**
 * 旧 / 新 ?tab= 值 → 落点（组 + 要滚到的段）。
 * 认三种：旧段 key（永久保留）、新组 key、都不认或没权限（不在场）→ null，由调用方落到第一个可见组的第一段。
 * 旧 key「switches」（开关总览，12-07 已并入「只看开关」筛选）：只有能看开关的身份（系统管理员，传 可看开关）落到「成员与部门」组并带 只开关；其他身份照旧 null。
 * 在场段 = 这个身份看得到的段 key。
 */
export function 落点(tab: string | null | undefined, 在场段: readonly string[], 可看开关 = false): { 组: string; 段: string | null; 只开关?: true } | null {
  if (!tab) return null;
  if (tab === "switches") return 可看开关 && 在场段.some((k) => 段新位置[k]?.组 === "people") ? { 组: "people", 段: null, 只开关: true } : null;
  // 回收次数「确认恢复」通知链到 ?tab=quota：市场管理那一边没有「线索配额」段、只有「线索分配」（assign），落到那里
  if (tab === "quota" && !在场段.includes("quota") && 在场段.includes("assign")) return { 组: 段新位置.assign?.组 ?? "lead", 段: "assign" };
  if (在场段.includes(tab)) return { 组: 段新位置[tab]?.组 ?? "me", 段: tab };
  if (组们.some((g) => g.key === tab)) {
    const 首 = 在场段.find((k) => 段新位置[k]?.组 === tab);
    return 首 ? { 组: tab, 段: null } : null;
  }
  return null;
}

/** 每个旧 key 的落点，给用例逐条断言（含不在场时的落点） */
export const 旧深链们: readonly string[] = Object.keys(段新位置);
