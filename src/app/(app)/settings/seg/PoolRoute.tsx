"use client";

import { Card } from "antd";

/** 客户名下有多个项目时两级公海怎么走：10-27 会议定项目随客户整体转让，不再二选一，这里只说明（规矩在 lib/enterprise/pool-link.ts） */
export default function PoolRouteCard() {
  return (
    <Card data-set-id="project.multi_pool" title="多项目客户的公海走法">
      <div style={{ color: "var(--text-muted)", lineHeight: "var(--lh-loose)" }}>
        项目退回、超时只进线索公海，客户不动；线索公海的项目可以单独领，客户负责人不变。
        客户放进客户公海时，负责人自己的线索 / 商机项目一起进线索公海；领客户连这些项目一起领。
      </div>
    </Card>
  );
}
