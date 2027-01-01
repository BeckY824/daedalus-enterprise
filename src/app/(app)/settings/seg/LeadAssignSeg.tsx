"use client";

import LeadAssignCard from "../LeadAssignCard";
import LineDeptCard from "../LineDeptCard";
import { 拆角色, 角色们算市场成员 } from "@/lib/project-core/org-core";
import { 规则 } from "@/lib/enterprise/rules-table";
import type { OrgCtx } from "./org-shared";

/** 市场成员按业务角色认（E-858，12-04）：纯说明，没有可操作项，原「市场成员」卡并到这里 */
export function 市场成员说明({ ctx }: { ctx: OrgCtx }) {
  const { value } = ctx;
  const 市场成员 = value.成员.filter((m) => !(value.只看某人 ?? {})[m.id] && 角色们算市场成员(拆角色(m.bizRole))).map((m) => m.name);
  return (
    <p className="muted" data-testid="org-market-depts">
      市场成员（打开「{规则.按组织看客户.名}」才生效）：业务角色是市场管理或渠道运营、且不兼销售成员 / 销售管理、没设「只看某人」的人。
      他们建的、负责过的客户，转给销售以后还看得到这位客户和自己建的项目，只能看，不能改、不能记沟通、不能转。市场管理看得到所有市场成员看得到的。市场成员建的项目，线索验证判无效照旧交市场复核。
      想改谁算市场成员，请在「成员与部门」里点他那一行改业务角色。
      <span data-testid="org-market-members">现在算市场成员的：{市场成员.length ? 市场成员.join("、") : "没有"}</span>
    </p>
  );
}

/** ② 分给谁：参与部门 + 参与名单 */
export default function LeadAssignSeg({ ctx }: { ctx: OrgCtx }) {
  const { value, 部门选项, 不设配额 } = ctx;
  return (
    <>
      {value.线索分配 && <LineDeptCard 部门={value.部门} 部门选项={部门选项} 成员={value.成员} />}
      {value.线索分配 && <LeadAssignCard rows={value.线索分配} 表外暂停们={value.表外暂停们} 不限额={不设配额} 回收上限={value.回收上限 ?? null} />}
      {!value.线索分配 && value.回收暂停们 && <LeadAssignCard rows={[]} 回收上限={value.回收上限 ?? null} 仅回收暂停={value.回收暂停们} 规则没限额={value.没限额} />}
    </>
  );
}
