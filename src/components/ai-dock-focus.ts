/**
 * 浮窗「对话那一包晚到」后能不能补放光标（纯函数，AiDock 与用例共用）。
 * 不放：框不在 / 框 inert（面板收着）/ 对话收拢成一行 / 焦点已在页面别处（搜索框、正文输入）。
 * 放：焦点为空或在 body，或本来就在浮窗框内（点重试）。
 */
export function 可放光标(框: { inert: boolean; contains(n: Node | null): boolean } | null, 收拢: boolean, 当前焦点: Element | null): boolean {
  if (!框 || 框.inert || 收拢) return false;
  if (!当前焦点 || 当前焦点 === 当前焦点.ownerDocument.body) return true;
  return 框.contains(当前焦点);
}
