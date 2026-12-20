/**
 * T-0641 守门：项目「在公海 / 不在公海」的 Prisma 条件走 src/lib/project/pool-cond.ts 的 项目在公海 / 项目不在公海，
 * 不许新写 `pooledAt: null` / `pooledAt: { not: null }`。已有未换的按文件记条数（T-0641 第 2 包逐步换掉）。
 * 清单只减不增：新文件不许出现；清单内文件条数超过记录即红；换掉了就把记录改小（条数少于记录也红，逼着同步收紧）。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.join(process.cwd(), "src");
const 正则 = /pooledAt:\s*(null\b|\{\s*not:\s*null)/g;
const 常量文件 = "lib/project/pool-cond.ts";
/** 相对 src 的路径 -> 允许的手写条数（T-0641 第 2 包） */
const 允许: Record<string, number> = {
  "app/(app)/customers/[id]/page.tsx": 2,
  "app/(app)/customers/[id]/project-zone.ts": 3,
  "app/(app)/customers/[id]/restricted.ts": 1,
  "app/(app)/customers/merge-actions.ts": 1,
  "app/(app)/customers/pool-actions.ts": 4,
  "app/(app)/follow-ups/plans/load.ts": 1,
  "app/(app)/leads/assign-actions.ts": 3,
  "app/(app)/leads/schedule-actions.ts": 1,
  "app/(app)/pool/actions.ts": 1,
  "app/(app)/projects/[id]/load.ts": 1,
  "app/api/attachments/access.ts": 1,
  "lib/agent/prebrief.ts": 1,
  "lib/agent/tools.ts": 2,
  "lib/carry-over-batch.ts": 2,
  "lib/carry-over-db.ts": 24,
  "lib/enterprise-import/project-target.ts": 1,
  "lib/enterprise/auto-assign-undo.ts": 1,
  "lib/enterprise/await-assign-core.ts": 1,
  "lib/enterprise/await-assign.ts": 3,
  "lib/enterprise/channel-dash-db.ts": 2,
  "lib/enterprise/coach-desk-db.ts": 1,
  "lib/enterprise/coach-topic-db.ts": 2,
  "lib/enterprise/cold-choice-list.ts": 1,
  "lib/enterprise/cold-choice.ts": 2,
  "lib/enterprise/cold-project-remind.ts": 1,
  "lib/enterprise/cust-auto-assign.ts": 1,
  "lib/enterprise/cust-status-undo.ts": 1,
  "lib/enterprise/customer-follow-feed.ts": 3,
  "lib/enterprise/customer-readonly-card.ts": 1,
  "lib/enterprise/dedupe-claim.ts": 2,
  "lib/enterprise/follow-perm.ts": 4,
  "lib/enterprise/history-hide.ts": 1,
  "lib/enterprise/lead-giveup.ts": 1,
  "lib/enterprise/line-viewer.ts": 1,
  "lib/enterprise/market-assign-node.ts": 2,
  "lib/enterprise/market-transfer.ts": 2,
  "lib/enterprise/market-view-db.ts": 4,
  "lib/enterprise/market-view.ts": 2,
  "lib/enterprise/objection-judge.ts": 2,
  "lib/enterprise/offboard-handover.ts": 5,
  "lib/enterprise/owner-sales-only.ts": 1,
  "lib/enterprise/owner-same-line.ts": 2,
  "lib/enterprise/pool-assign-projects.ts": 1,
  "lib/enterprise/pool-link.ts": 1,
  "lib/enterprise/pool-owner-backfill.ts": 1,
  "lib/enterprise/pool-prev-owner-backfill.ts": 1,
  "lib/enterprise/pool-prev-owner-compare.ts": 4,
  "lib/enterprise/project-merge.ts": 1,
  "lib/enterprise/project-only-customers.ts": 2,
  "lib/enterprise/project-only-list-rows.ts": 1,
  "lib/enterprise/release-cap.ts": 4,
  "lib/enterprise/repeat-inquiry-v1-run.ts": 1,
  "lib/enterprise/repeat-inquiry.ts": 1,
  "lib/enterprise/repeat-sleep.ts": 1,
  "lib/enterprise/reply-notice.ts": 2,
  "lib/enterprise/reply-overdue.ts": 4,
  "lib/enterprise/restore-count.ts": 1,
  "lib/enterprise/restore-inactive-owner.ts": 1,
  "lib/enterprise/return-contact-check.ts": 1,
  "lib/enterprise/same-number-collab.ts": 1,
  "lib/enterprise/scheduled-assign.ts": 2,
  "lib/enterprise/soft-delete.ts": 1,
  "lib/enterprise/stats-start-trial.ts": 1,
  "lib/enterprise/stats-start.ts": 2,
  "lib/enterprise/tri-state-list.ts": 2,
  "lib/enterprise/unified-pool-db.ts": 2,
  "lib/enterprise/visibility.ts": 1,
  "lib/offboard-db.ts": 3,
  "lib/offboard-move.ts": 7,
  "lib/project/active.ts": 1,
  "lib/project/amount-mask.ts": 2,
  "lib/project/blocker.ts": 4,
  "lib/project/commission-db.ts": 1,
  "lib/project/customer-list-projects.ts": 6,
  "lib/project/db.ts": 7,
  "lib/project/first-node-db.ts": 1,
  "lib/project/follow-needs-project.ts": 1,
  "lib/project/home-cards-db.ts": 1,
  "lib/project/home-cards.ts": 1,
  "lib/project/import-history-db.ts": 3,
  "lib/project/import-history.ts": 1,
  "lib/project/invoice-list.ts": 1,
  "lib/project/lead-verify-guard.ts": 2,
  "lib/project/lead-verify-timeout.ts": 1,
  "lib/project/lead-verify.ts": 1,
  "lib/project/list.ts": 11,
  "lib/project/next-step-time.ts": 1,
  "lib/project/nurture-hide-move.ts": 1,
  "lib/project/nurture.ts": 2,
  "lib/project/pending-claim-db.ts": 1,
  "lib/project/pending-claim.ts": 1,
  "lib/project/pool-owner.ts": 1,
  "lib/project/required-trial.ts": 2,
  "lib/project/review-extras-db.ts": 3,
  "lib/project/review-tabs.ts": 1,
  "lib/team-scope.ts": 8,
};

function 走(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      走(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("项目公海条件守门", () => {
  it("手写 pooledAt: null / not null 只出现在允许清单里，且条数只减不增", () => {
    const 实际: Record<string, number> = {};
    for (const f of 走(根)) {
      const rel = path.relative(根, f).split(path.sep).join("/");
      if (rel === 常量文件) continue;
      const n = (fs.readFileSync(f, "utf8").match(正则) ?? []).length;
      if (n) 实际[rel] = n;
    }
    const 多了 = Object.entries(实际).filter(([k, n]) => n > (允许[k] ?? 0)).map(([k, n]) => `${k}: ${n} > ${允许[k] ?? 0}`);
    const 少了 = Object.entries(允许).filter(([k, n]) => (实际[k] ?? 0) < n).map(([k, n]) => `${k}: ${实际[k] ?? 0} < ${n}（请把清单改小）`);
    expect({ 多了, 少了 }).toEqual({ 多了: [], 少了: [] });
  });
});
