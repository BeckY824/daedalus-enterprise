/**
 * T-1101 c1（U063）：给人看的日期写法收在 lib/utils.ts。
 * 一边钉两个月-日函数的写法，一边扫点过名的文件不再自己拼格式串。时间按当前时钟推，不写死日历日期。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dayjs, fmtMonthDay, fmtMonthDayTime } from "@/lib/utils";

describe("月-日写法", () => {
  const t = dayjs().month(0).date(5).hour(9).minute(7);

  it("月-日、月-日 时:分都补零", () => {
    expect(fmtMonthDay(t.toDate())).toBe("01-05");
    expect(fmtMonthDayTime(t.toDate())).toBe("01-05 09:07");
  });

  it("ISO 串、毫秒数和 Date 写出来一样", () => {
    for (const v of [t.toDate().toISOString(), t.valueOf()]) expect(fmtMonthDayTime(v)).toBe("01-05 09:07");
  });

  it("空值写「—」", () => {
    for (const v of [null, undefined, ""]) {
      expect(fmtMonthDay(v)).toBe("—");
      expect(fmtMonthDayTime(v)).toBe("—");
    }
  });
});

const 读 = (f: string) => readFileSync(`src/${f}`, "utf8");

describe("点过名的文件不再自写格式", () => {
  it.each([
    "app/(app)/customers/[id]/useCustomerResearch.tsx",
    "app/(app)/projects/[id]/load-process.ts",
    "app/(app)/projects/[id]/ProjectExtras.tsx",
    "app/(app)/projects/ProjectsView.tsx",
    "app/(app)/dashboard/ConversationList.tsx",
    "app/(app)/dashboard/TurnView.tsx",
    "app/(app)/settings/HolidayCard.tsx",
    "app/(app)/pool/pool-body.tsx",
  ])("月-日走公用函数：%s", (f) => {
    expect(读(f)).not.toMatch(/format\(\s*["'`]MM-DD/);
    expect(读(f)).toMatch(/fmtMonthDay(Time)?\(/);
  });

  it.each([
    "app/(app)/customers/merge-requests/ProjectMergeRequests.tsx",
    "app/(app)/customers/merge-requests/MergeRequestsView.tsx",
    "app/(app)/settings/MergeLedgerTab.tsx",
    "app/(app)/settings/audit-ai-detail.ts",
    "app/(app)/projects/attach/AttachView.tsx",
    "app/(app)/projects/attach/RepeatCards.tsx",
    "app/(app)/projects/attach/UnbuiltCard.tsx",
    "packs/finance/lib/invoiced.ts",
  ])("「时刻」函数走 fmtDateTime：%s", (f) => {
    expect(读(f)).not.toMatch(/format\(\s*["'`]YYYY-MM-DD HH:mm["'`]/);
    expect(读(f)).toMatch(/fmtDateTime\(/);
  });
});
