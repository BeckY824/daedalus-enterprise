import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

// U-11②：逾期数三处（客户页角标、复盘待办卡头、计划页逾期组）都要写清是「我的」还是「团队」
const 读 = (p: string) => readFileSync(p, "utf8");

it("客户页跟进计划角标的提示写「我的」和口径", () => {
  const s = 读("src/app/(app)/customers/CustomersView.tsx");
  expect(s).toContain("我的跟进计划和待办：要跟 ${要跟数} 条（逾期 + 今天）");
});

it("复盘待办卡头前面带范围词，页面按所选人传", () => {
  expect(读("src/packs/board/ui/overview/BoardTodos.tsx")).toContain("{范围词}{待办卡叫法[卡]}");
  expect(读("src/app/(app)/overview/page.tsx")).toContain('范围词={只看 === user.id ? "我的" : 人.选 ? "所选成员" : "团队"}');
});

it("计划页逾期组说明按「我的 / 全部成员」写范围", () => {
  expect(读("src/app/(app)/follow-ups/plans/PlansView.tsx")).toContain('`${scope === "我的" ? "我名下" : "全部成员"}，计划时间已经过去了，先处理这些`');
});
