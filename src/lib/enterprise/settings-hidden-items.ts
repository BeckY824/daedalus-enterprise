/** 本版设置页不渲染的项，从 settings-registry.ts 搬出 */

/** 接收日历里的项（默认收着，搜到 / 带 # 指过来要先展开）；付费项 receive-calendar 关着时整块不渲染 */
export const 接收日历项ids: readonly string[] = ["profile.receive_night", "profile.receive_cal_weekend", "profile.receive_holiday", "profile.receive_leave_on", "profile.receive_leave_from", "profile.receive_leave_to"];

/**
 * 本版这一页不渲染的项（T-1120）：登记不删，只是别让人搜到。条件和各卡的渲染条件一一对应：
 * 按人停表开着 → 旧的「周末、节假日也接收」那一行不出；接收日历没开 → 日历里的项不出（停表关着时日历也不出）；
 * 导入认列用不了 → AI 接入页那一块不出；企业版没有表单里的「项目模式」开关
 */
export function 本版不渲染项(条件: { 企业版: boolean; 停表开: boolean; 接收日历开: boolean; 认列可用: boolean; 外部AI可接?: boolean }): string[] {
  return [
    ...(条件.外部AI可接 ? [] : ["profile.mcp", "profile.act.mcpmake", "profile.act.mcpremake", "profile.act.mcprevoke", "profile.act.mcphide"]),
    // 企业版没有共用令牌那一块了
    ...(条件.企业版 ? ["ai.act.aisettingstab3", "ai.act.aisettingstab4"] : []),
    ...(条件.停表开 ? ["profile.receive_weekend"] : []),
    ...(条件.停表开 && 条件.接收日历开 ? [] : 接收日历项ids),
    ...(条件.认列可用 ? [] : ["ai.import_clean"]),
    ...(条件.企业版 ? ["business.project_mode"] : []),
  ];
}
