import BackToList from "@/components/BackToList";

/**
 * 别线公海客户详情（P-公海-21，E-881「别线公海客户只显示客户名」；开关「公海按业务线」开着时）：
 * 页面照常打开、整页只读，只给客户名、归属「公海（别线）」和一句说明；联系人、档案、备注、沟通、项目、附件、各按钮都不出。
 * 说明文字一行省略号（版式借客户详情类名，不另加样式）。判定见 lib/enterprise/pool-line-view.ts
 */
export default function PoolLineReadonly({ 名 }: { 名: string }) {
  const 说明 = "这是其他业务线的公海客户，只显示名称";
  return (
    <div className="rec-page ui-v2" data-testid="pool-line-readonly">
      <div className="back-to-list-row"><BackToList /></div>
      <div className="rec-head">
        <div className="rec-head-id">
          <div className="rec-head-line">
            <h1 className="rec-head-name rcd-name" title={名}>{名}</h1>
          </div>
          <div className="rcd-name" title={说明} data-testid="pool-line-note">公海（别线）· {说明}</div>
        </div>
      </div>
    </div>
  );
}
