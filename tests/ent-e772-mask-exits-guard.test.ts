/**
 * E-772 守卫（按源码扫）：公海号码型名字打码的出口。下面这些文件会把客户 / 项目名带到界面或飞书正文，
 * 必须仍然经过打码函数（号码型名打码 / 公海名打码 / 详情展示名 / 抬头里的号码型名 / 引号里的号码型名 / 受限页头名 / 通知打码）。
 * 删掉打码、改成直接取 customer.name 展示，这里会红。新增出口先把文件加进名单。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const 打码写法 = /号码型名打码|公海名打码|详情展示名|抬头里的号码型名|引号里的号码型名|受限页头名|notice-mask|通知打码|公海通知名/;
const 出口 = [
  "src/actions/global-search.ts",
  "src/lib/enterprise/customer-list-query.ts",
  "src/app/(app)/customers/export-action.ts",
  "src/app/(app)/follow-ups/plans/load.ts", // 取数从 page.tsx 挪到 load.ts（客户页右侧抽屉共用，UI-1208e B1）
  "src/lib/biz-core/plans-page.ts",
  "src/lib/enterprise/reminders-db.ts",
  "src/lib/enterprise/notice-sources.ts",
  "src/packs/feishu/lib/feishu-push.ts",
  "src/lib/enterprise/digest-round.ts",
  "src/lib/enterprise/tri-state-notice.ts",
  "src/lib/enterprise/due-notice.ts",
  "src/lib/enterprise/unified-pool-db.ts",
  "src/lib/enterprise/objection.ts",
  "src/lib/enterprise/objection-judge.ts",
  "src/lib/enterprise/customer-merge.ts",
  "src/lib/agent/find-name.ts",
  "src/packs/board/ui/overview/data.ts",
  "src/lib/biz-core/blocker.ts",
  "src/packs/coach/lib/coach-topic-db.ts",
];

describe("E-772 公海号码型名字打码出口守卫", () => {
  for (const f of 出口) {
    it(`${f} 仍经过打码`, () => {
      const 源 = readFileSync(path.resolve(__dirname, "..", f), "utf8");
      expect(打码写法.test(源), `${f} 里找不到打码写法`).toBe(true);
    });
  }
  it("搜索入口不再把公海普通名拼成 id 列表（只取号码型例外）", () => {
    const 源 = readFileSync(path.resolve(__dirname, "../src/lib/biz-core/search-keyword.ts"), "utf8");
    expect(源).not.toContain("公海名字命中");
    expect(源).toContain("公海名字例外");
  });
});
