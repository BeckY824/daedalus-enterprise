/**
 * 设置页「6 组、一组一页」的组表与旧深链重定向表（12-07 单 2a，纯函数，客户端也用）。
 * 旧 ?tab=<key> 永久保留（终审 B2），不设下线日期；新地址 ?tab=<组key 或 段key>，可带 #<set-id>。
 * 单 2b 把各段搬进新段后，只改这里的「段 → 组 / 新段名」，注册表的「新位置」自动跟着变。
 */
export type 组 = { key: string; 名: string; 说明: string };

export const 组们: readonly 组[] = [
  { key: "me", 名: "我的", 说明: "资料、密码、外观、我能做什么" },
  { key: "people", 名: "成员与部门", 说明: "谁在哪个部门、什么角色、能看什么" },
  { key: "lead", 名: "线索分配", 说明: "线索怎么分、配额怎么轮" },
  { key: "project", 名: "项目与公海", 说明: "阶段、推进、卡点、回收、提成" },
  { key: "biz", 名: "业务与 AI", 说明: "业务基础、选项、模型与录音" },
  { key: "data", 名: "数据与记录", 说明: "导入导出、台账、回收站、日志" },
];

/** 现有各段（渲染单元）落在哪一组、在新结构里叫什么。2b 搬家后这里改成 24 段 */
export const 段新位置: Record<string, { 组: string; 新段: string }> = {
  profile: { 组: "me", 新段: "个人资料" },
  password: { 组: "me", 新段: "登录与密码" },
  keymap: { 组: "me", 新段: "外观与快捷键" },
  appearance: { 组: "me", 新段: "外观与快捷键" },
  perm: { 组: "me", 新段: "我能做什么" },
  rules: { 组: "me", 新段: "我能做什么" },
  members: { 组: "people", 新段: "成员与部门" },
  org: { 组: "people", 新段: "成员与部门" },
  switches: { 组: "people", 新段: "开关总览" },
  quota: { 组: "lead", 新段: "线索分配" },
  assign: { 组: "lead", 新段: "线索分配" },
  project: { 组: "project", 新段: "阶段与推进" },
  recycle: { 组: "project", 新段: "公海与回收" },
  business: { 组: "biz", 新段: "业务基础" },
  ai: { 组: "biz", 新段: "AI 与录音点评" },
  imports: { 组: "data", 新段: "导入" },
  enterprise: { 组: "data", 新段: "导入" },
  exports: { 组: "data", 新段: "导出记录" },
  merges: { 组: "data", 新段: "合并台账" },
  trash: { 组: "data", 新段: "回收站" },
  audit: { 组: "data", 新段: "操作日志" },
  blocks: { 组: "data", 新段: "必填拦截记录" },
};

export const 组名of = (组key: string) => 组们.find((g) => g.key === 组key)?.名 ?? 组key;

/** 注册表「新位置」：组 › 新段 */
export function 新位置of(段: string): string | undefined {
  const p = 段新位置[段];
  return p ? `${组名of(p.组)} › ${p.新段}` : undefined;
}

/**
 * 旧 / 新 ?tab= 值 → 落点（组 + 要滚到的段）。
 * 认三种：旧段 key（22 个，永久保留）、新组 key、都不认或没权限（不在场）→ null，由调用方落到第一个可见组的第一段。
 * 在场段 = 这个身份看得到的段 key。
 */
export function 落点(tab: string | null | undefined, 在场段: readonly string[]): { 组: string; 段: string | null } | null {
  if (!tab) return null;
  if (在场段.includes(tab)) return { 组: 段新位置[tab]?.组 ?? "me", 段: tab };
  if (组们.some((g) => g.key === tab)) {
    const 首 = 在场段.find((k) => 段新位置[k]?.组 === tab);
    return 首 ? { 组: tab, 段: null } : null;
  }
  return null;
}

/** 每个旧 key 的落点，给用例逐条断言（含不在场时的落点） */
export const 旧深链们: readonly string[] = Object.keys(段新位置);
