/**
 * 1214A-ui25 源码守卫：界面用例（ui25-measure.ui.test.ts）里有两处用「真类名最小片段」代替整页渲染，这里守住源码里这些类名还在；
 * 再守 T-0275 页头徽章的取数口径（只认业务角色、不加查询）。
 */
import fs from "node:fs";
import { describe, it, expect } from "vitest";

const 读 = (p: string) => fs.readFileSync(p, "utf8");

describe("T-0254 沟通页片段用的真类名还在 RecordView 里", () => {
  // 「这位客户全部」的条目挪进了 SummaryTalk / TalkRow（T-1127）
  const 源 = ["customers/[id]/RecordView.tsx", "customers/[id]/SummaryTalk.tsx", "projects/[id]/TalkRow.tsx"].map((f) => 读(`src/app/(app)/${f}`)).join("\n");
  it.each(["rec-filters", "rec-chip", "rec-chip-on", "rec-tl-item", "rec-tl-meta", "rec-tl-head", "rec-tl-order", "rec-tl-title", "rec-tl-when", "rec-sum-item", "rec-sum-title", "rec-sum-proj", "rec-tl-time", "rec-tl-content", "rec-tl-body"])("类名 %s", (c) => {
    expect(源).toContain(c);
  });
  it("只读汇总挂 rec-sum，页壳是 rec-page ui-v2", () => {
    expect(源).toContain("rec-col rec-col-blocks rec-sum");
    expect(源).toContain('className="rec-page ui-v2"');
  });
});

describe("T-0257 圆角：菜单和关联选择器挂的类", () => {
  it("发起点评、更多操作的下拉都挂 rec-head-menu；关联组织选择器弹层挂 rec-link-pop", () => {
    expect(读("src/app/(app)/projects/[id]/CoachTopics.tsx")).toContain('className: "rec-head-menu"');
    expect(读("src/app/(app)/customers/[id]/RestrictedCustomerDetail.tsx")).toContain('className: "rec-head-menu"');
    expect(读("src/app/(app)/customers/[id]/LinkedCustomers.tsx")).toContain('popup: { root: "rec-link-pop" }');
  });
});

describe("T-0261 计划和待办同一个行组件", () => {
  it("计划、待办同一段 .plan-row + .plan-row-act，没有按类型分叉的操作钮", () => {
    const 源 = 读("src/app/(app)/follow-ups/plans/PlansView.tsx");
    expect(源.match(/className="plan-row-act"/g)).toHaveLength(1);
    expect(源).toContain("{x.kind === \"plan\" ? \"跟进计划\" : \"待办\"}");
  });
});

describe("T-0275 条线总管理页头徽章", () => {
  it("客户、项目、公海、复盘四页的 PageHead 都要徽章", () => {
    expect(读("src/app/(app)/customers/CustomersView.tsx")).toContain("<PageHead 条线范围");
    expect(读("src/app/(app)/projects/ProjectsView.tsx")).toContain("<PageHead 条线范围");
    expect(读("src/app/(app)/pool/PoolView.tsx")).toContain("<PageHead 条线范围");
    expect(读("src/app/(app)/overview/DataShell.tsx")).toContain("<PageHead 条线范围={项目}");
  });
  it("业务线名只认业务角色（条线的线），用布局已读的组织，不查库、不看账号角色", () => {
    const 布局 = 读("src/app/(app)/layout.tsx");
    expect(布局).toContain("条线的线(org, user.id)");
    expect(布局).toContain("<条线范围Provider value={条线名}>");
    const 行 = 布局.split("\n").filter((l) => l.includes("条线名 ="));
    expect(行).toHaveLength(1);
    expect(行[0]).not.toMatch(/prisma|user\.role|企业版\(\)/); // 不新增 企业版() 调用（capability-guard 计数）：权限组织() 非企业版本来就回 null
  });
  it("徽章是只读小字：不是按钮、不挂原生 title", () => {
    const 源 = 读("src/components/LineScopeBadge.tsx");
    expect(源).not.toMatch(/<button|onClick|title=/);
    expect(源).toContain("当前范围：");
  });
});
