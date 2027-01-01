/** 记沟通的摊开入口（12-25 改版第 16 条）：样子像输入框，点它就是点「新建沟通」，开的还是那张表单。没权限新建的地方不摆 */
export default function CommQuick({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return <button type="button" className="comm-quick" data-testid="comm-quick" disabled={disabled} onClick={onClick}>记一笔跟进…</button>;
}
