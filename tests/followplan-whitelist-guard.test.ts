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
  "src/app/(app)/customers/[id]/actions.ts",
  "src/app/(app)/customers/[id]/page.tsx",
  "src/app/(app)/customers/[id]/restricted.ts",
  "src/app/(app)/customers/actions.ts",
  "src/app/(app)/dashboard/page.tsx",
  "src/app/(app)/demo-data.ts",
  "src/app/(app)/follow-ups/plans/load.ts",
  "src/lib/agent/query.ts",
  "src/lib/agent/tools.ts",
  "src/lib/carry-over-batch.ts",
  "src/lib/carry-over-db.ts",
  "src/lib/enterprise/auto-assign-undo.ts",
  "src/lib/enterprise/contact-merge.ts",
  "src/lib/enterprise/customer-merge.ts",
  "src/lib/enterprise/due-notice.ts",
  "src/lib/enterprise/feishu-notice-card.ts", // 只按已发出的提醒（跟进计划、项目下一步两种都在）重画卡片，不列计划、不判有没有下一步（T-0468）
  "src/lib/enterprise/follow-perm.ts",
  "src/lib/enterprise/notice-sources.ts",
  "src/lib/enterprise/objection-judge.ts",
  "src/lib/enterprise/offboard-handover.ts",
  "src/lib/enterprise/plan-project-guard.ts",
  "src/lib/enterprise/project-attached.ts", // 只把计划的所属客户跟着项目改（T-0767 / T-0775），不判有没有下一步
  "src/lib/enterprise/project-merge.ts",
  "src/lib/enterprise/pool-line-ai.ts", // 只认计划挂在哪个项目、要不要遮主题（T-0803），不列计划；别线公海项目的下一步由各调用处按项目判
  "src/lib/offboard-db.ts",
  "src/lib/offboard-move.ts",
  "src/lib/overdue.ts",
  "src/lib/page-version.ts",
  "src/lib/plans-page.ts",
  "src/lib/project/carry-tasks.ts",
  "src/lib/project/db.ts",
  "src/lib/project/mql.ts",
  "src/lib/project/nurture-hide-move.ts",
  "src/lib/project/nurture-plan.ts",
  "src/lib/project/pool-owner.ts",
  "src/lib/project/wizard.ts",
  "src/lib/reminders-db.ts",
  "src/lib/sentinel-data.ts",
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
    const s = fs.readFileSync(path.join(根, "src/app/(app)/dashboard/apply.ts"), "utf8");
    const 分支 = s.slice(s.indexOf('p.kind === "add_plan"'), s.indexOf('p.kind === "add_lead"', s.indexOf('p.kind === "add_plan"')));
    expect(分支).toContain("落计划卡");
    expect(分支).toContain("savePlan");
    const 写 = fs.readFileSync(path.join(根, "src/lib/agent/plan-to-project.ts"), "utf8");
    expect(写).toContain("定计划落点");
    expect(写).toContain("写项目下一步");
  });
});
