/**
 * 点了「新建对话」：光标落进问话框。立刻聚一次（手机要在点击手势里才弹键盘），下一帧再聚一次（换屏重挂、抽屉关上时把焦点还给了开它的那颗键）。
 * 默认首页那一屏；AI 面板传 ".cli-narrow"
 */
export function 聚焦问话框(范围 = ".cli:not(.cli-narrow)") {
  const 聚 = () => document.querySelector<HTMLTextAreaElement>(`${范围} .cli-composer textarea`)?.focus();
  聚();
  requestAnimationFrame(聚);
}
