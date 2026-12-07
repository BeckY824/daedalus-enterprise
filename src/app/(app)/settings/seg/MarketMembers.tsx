"use client";

import { Card } from "antd";
import { 拆角色, 角色们算市场成员 } from "@/lib/enterprise/org-core";
import { 规则 } from "@/lib/enterprise/rules-table";
import type { OrgCtx } from "./org-shared";

export default function MarketMembersCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 只看 } = ctx;
  // 市场成员改按业务角色认（E-858，12-04）：市场管理 / 渠道运营、不兼销售 / 销售管理、没设只看某人。以前的「市场部门」「逐人设的」两项不再起作用，这里只读展示
  const 市场成员 = value.成员.filter((m) => {
    return !(value.只看某人 ?? {})[m.id] && 角色们算市场成员(拆角色(m.bizRole));
  }).map((m) => m.name);
  return (
      <Card title="市场成员" extra={只看} data-testid="org-market-depts">
        <p className="muted">
          打开「{规则.按组织看客户.名}」才生效。市场成员 = 业务角色是市场管理或渠道运营、且不兼销售成员 / 销售管理、没设「只看某人」的人（兼了销售的按销售算）；
          他们建的、负责过的客户，转给销售以后还看得到这位客户和自己建的项目，只能看，不能改、不能记沟通、不能转。市场管理看得到所有市场成员看得到的。
          市场成员建的项目，线索验证判无效照旧交市场复核。想改谁算市场成员，请在下面「每个人的部门、角色和上级」里改他的业务角色；原来的「市场部门」「单独设的市场成员」两项已不再起作用（12-04 起按业务角色认，已隐藏）。
        </p>
        <p className="muted" style={{ margin: "8px 0 0" }} data-testid="org-market-members">
          现在算市场成员的：{市场成员.length ? 市场成员.join("、") : "没有"}
        </p>
      </Card>
  );
}
