import BackToList from "@/components/BackToList";
import type { 我写的一页 } from "@/lib/enterprise/pool-line-own-talk";
import PoolLineOwnTalk from "./PoolLineOwnTalk";

/**
 * 别线公海客户详情（P-公海-21，E-881「别线公海客户只显示客户名」；开关「公海按业务线」开着时）：
 * 页面照常打开、整页只读，只给客户名、归属「公海（别线）」、一句说明和「我写的沟通」（只读、号码打码，没有就不摆）；联系人、档案、备注、别人的沟通、项目、各按钮都不出。
 * 项目自己在别线公海、客户不在公海的项目页也用它（T-0759）：只给项目名、客户名。
 * 说明文字一行省略号（版式借客户详情类名，不另加样式）。判定见 lib/enterprise/pool-line-view.ts
 */
export default function PoolLineReadonly({ 名, 客户名, 客户id, 沟通 }: { 名: string; /** 给了 = 这是项目页（项目自己在别线公海） */ 客户名?: string; /** 客户页才给：翻页用 */ 客户id?: string; 沟通?: 我写的一页 }) {
  const 说明 = `这是其他业务线的公海${客户名 === undefined ? "客户" : "项目"}，只显示名称`;
  return (
    <div className="rec-page ui-v2" data-testid="pool-line-readonly">
      <div className="back-to-list-row"><BackToList /></div>
      <div className="rec-head">
        <div className="rec-head-id">
          <div className="rec-head-line">
            <h1 className="rec-head-name rcd-name">{名}</h1>
          </div>
          <div className="rcd-name" data-testid="pool-line-note">公海（别线）· {说明}</div>
          {客户名 !== undefined && <div className="rcd-name" data-testid="pool-line-customer">客户：{客户名}</div>}
        </div>
      </div>
      {沟通 && 沟通.rows.length > 0 && <PoolLineOwnTalk 首页={沟通} 客户={客户id} />}
    </div>
  );
}
