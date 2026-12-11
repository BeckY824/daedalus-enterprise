/** 导入同步「切换」按钮样式：自动同步关着（能同步的来源）时用普通默认钮，其余保持红色危险钮；任何时候都不因此禁用。 */
export function 切换按钮样式(p: { 能同步: boolean; 自动同步开: boolean; 忙: boolean }): { danger: boolean; disabled: boolean } {
  return { danger: !(p.能同步 && !p.自动同步开), disabled: p.忙 };
}
