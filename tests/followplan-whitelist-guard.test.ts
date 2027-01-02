/**
 * 静态守门（不连库）：followPlan 白名单（T-0563 联动 D，用户 12-19 定）。
 * 企业版项目模式里「下一步」有两处：客户跟进计划（FollowPlan）和项目下一步（Project.nextStepAt）。
 * 只看一边会漏、会和页面对不上，所以：src 里读 / 写 followPlan 的文件 = 下面这份白名单（建单时已核过的存量）；
 * 新增文件要碰 followPlan，必须同时看项目下一步（文件里出现 nextStepAt），否则红——要么两边都看，要么说明理由后加进白名单。
 * AI 跟进计划卡的落点（agent/plan-to-project.ts + dashboard/apply.ts add_plan 分支）单独守：落点只能由 定计划落点 决定。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
const 白名单 = new Set<string>([
  "src/app/(app)/@pane/roster-data.ts",
  "src/actions/customer-detail-actions.ts",
  "src/app/(app)/customers/[id]/page.tsx",
  "src/app/(app)/customers/[id]/restricted.ts",
  "src/actions/customer-actions.ts",
  "src/app/(app)/dashboard/page.tsx",
  "src/actions/todo-project-actions.ts", // 只读这一条计划现在挂在哪个项目（T-1360），不判有没有下一步
  "src/actions/demo-data.ts",
  "src/actions/follow-pick-actions.ts", // 只认完成的那条计划是不是售后回访（T-1798 从项目动作里搬出），不判有没有下一步
  "src/actions/task-actions.ts", // 勾待办、勾计划两个动作从 customers/[id]/actions.ts 整段搬来（T-1798），原文件已在名单
  "src/app/(app)/follow-ups/plans/load.ts",
  "src/lib/agent/plan-to-project-undo.ts", // 撤回写进项目下一步的计划卡：下一步本身经 下一步留痕 退回；followPlan 只按留痕 id 收掉本卡另记的那一条，不判有没有下一步
  "src/lib/agent/query.ts",
  "src/lib/agent/tools.ts",
  "src/lib/enterprise/carry-over-batch.ts",
  "src/lib/enterprise/carry-over-db.ts",
  "src/lib/enterprise/ai-card-after.ts", // 只核 AI 卡记的那条记录还在不在（客户计划、项目两张表都查），不判有没有下一步
  "src/lib/enterprise/auto-assign-undo.ts",
  "src/lib/enterprise/contact-merge.ts",
  "src/lib/enterprise/customer-merge.ts",
  "src/lib/enterprise/due-notice.ts",
  "src/lib/enterprise/follow-perm.ts",
  "src/lib/enterprise/merge-undo-stay.ts", // 从 customer-merge.ts 原样搬出（撤回合并时哪些行随整组留下），按计划挂的项目认归属，不判有没有下一步
  "src/lib/enterprise/notice-sources.ts",
  "src/lib/enterprise/objection-judge.ts",
  "src/lib/enterprise/offboard-handover.ts",
  "src/lib/enterprise/handover-split.ts", // 分两条线交接时，只按计划挂的客户 / 项目认它跟哪一笔走（T-1734）；不判有没有下一步，项目下一步是项目自己的字段，随项目转
  "src/lib/enterprise/plan-project-guard.ts",
  "src/lib/enterprise/prebrief-push.ts", // 见面提醒只认计划的「方式」是见面、线上会议（T-0738）；项目下一步没有方式这一格，认不出是不是见面
  "src/lib/pack-read/index.ts", // 只是只读表名的类型声明（和 pack-tables 同类），不查计划
  "src/lib/pack-tables.ts", // 只是各功能包能碰哪些表的声明，不查计划
  "src/lib/enterprise/project-attached.ts", // 只把计划的所属客户跟着项目改（T-0767 / T-0775），不判有没有下一步
  "src/lib/enterprise/project-merge.ts",
  "src/lib/enterprise/project-merge-tables.ts", // 只是合并时要搬哪些表的名单（T-1629 从 project-merge.ts 搬出），不判有没有下一步
  "src/lib/enterprise/project-merge-words.ts", // project-merge 挪出来的叫法表：followPlan 只是字典键，不读写
  "src/lib/biz-core/pool-line-ai.ts", // 只认计划挂在哪个项目、要不要遮主题（T-0803），不列计划；别线公海项目的下一步由各调用处按项目判
  "src/lib/biz-core/offboard-db.ts",
  "src/lib/enterprise/offboard-move.ts",
  "src/lib/overdue.ts",
  "src/lib/page-version.ts",
  "src/lib/biz-core/plans-page.ts",
  "src/lib/flows/after-sale-plan.ts", // 只给交付结清的项目建一条售后回访（T-1381），项目已结束、没有下一步可看
  "src/lib/project-core/carry-tasks.ts",
  "src/lib/biz-core/carry-tasks.ts",
  "src/lib/flows/project-follow.ts",
  "src/lib/project/ideas-db.ts", // 首页「见面」想法只认计划的「方式」是面谈（T-1691）；项目下一步没有方式这一格，也不据此判有没有下一步
  "src/lib/biz-core/lost-tasks.ts",
  "src/lib/project/mql.ts",
  "src/lib/project/nurture-hide-move.ts",
  "src/lib/project-core/nurture-plan.ts",
  "src/lib/biz-core/pool-owner.ts",
  "src/lib/project/wizard.ts",
  "src/lib/enterprise/reminders-db.ts",
  "src/lib/biz-core/sentinel-data.ts",
  "src/lib/shared-ws/dataset.ts",
]);

function 全部(目录: string): string[] {
  const 出: string[] = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = path.join(目录, e.name);
    if (e.isDirectory()) { if (e.name === "generated" || e.name === "node_modules") continue; 出.push(...全部(p)); }
    else if (/\.(ts|tsx)$/.test(e.name)) 出.push(p.split(path.sep).join("/"));
  }
  return 出;
}

describe("followPlan 白名单：新读 followPlan 的地方必须同时看项目下一步", () => {
  const 碰的 = 全部("src").filter((f) => /\bfollowPlan\b/.test(fs.readFileSync(path.join(根, f), "utf8")));
  it("白名单外碰 followPlan 的文件，必须同时出现 nextStepAt", () => {
    const 违 = 碰的.filter((f) => !白名单.has(f) && !/\bnextStepAt\b/.test(fs.readFileSync(path.join(根, f), "utf8")));
    expect(违, "新增读 followPlan 的文件要同时看项目下一步（nextStepAt），或说明理由后加进白名单").toEqual([]);
  });
  it("白名单里没有已经不碰 followPlan 的陈旧项", () => {
    expect([...白名单].filter((f) => !碰的.includes(f))).toEqual([]);
  });
  it("AI 跟进计划卡 add_plan 分支：企业版项目模式走 定计划落点，且两边（项目下一步 / 客户跟进计划）都有", () => {
    const s = fs.readFileSync(path.join(根, "src/actions/ai-apply.ts"), "utf8");
    const 分支 = s.slice(s.indexOf('p.kind === "add_plan"'), s.indexOf('p.kind === "add_lead"', s.indexOf('p.kind === "add_plan"')));
    expect(分支).toContain("落计划卡");
    expect(分支).toContain("savePlan");
    const 写 = fs.readFileSync(path.join(根, "src/lib/agent/plan-to-project.ts"), "utf8");
    expect(写).toContain("定计划落点");
    expect(写).toContain("写项目下一步");
  });
});
