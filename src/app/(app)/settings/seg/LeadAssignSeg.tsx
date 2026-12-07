"use client";

import LeadAssignCard from "../LeadAssignCard";
import LineDeptCard from "../LineDeptCard";
import type { OrgCtx } from "./org-shared";

export default function LeadAssignSeg({ ctx }: { ctx: OrgCtx }) {
  const { value, 部门选项, 不设配额 } = ctx;

  return (
    <>
      {value.线索分配 && <LeadAssignCard rows={value.线索分配} 不限额={不设配额} 回收上限={value.回收上限 ?? null} />}
      {!value.线索分配 && value.回收暂停们 && <LeadAssignCard rows={[]} 回收上限={value.回收上限 ?? null} 仅回收暂停={value.回收暂停们} />}
      {value.线索分配 && <LineDeptCard 部门={value.部门} 部门选项={部门选项} 成员={value.成员} />}
    </>
  );
}
