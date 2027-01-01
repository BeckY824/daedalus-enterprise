/**
 * 复盘「沟通」时间线按天分组（前端改版逐块确认 ov.talk）：今天 / 昨天 / 今年别的日子「M 月 D 日」/ 往年「YYYY 年 M 月 D 日」。
 * 行已经是时间倒序（服务端排好），分组只是按顺序切段，组里不重排。
 */
import { describe, expect, it } from "vitest";
import { dayjs } from "@/lib/utils";
import { 沟通按天 } from "@/lib/project-core/talk-days";

const 今 = dayjs("2026-11-15T15:00:00");
const 行 = (id: string, 时间: string) => ({ id, 时间 });

describe("沟通按天", () => {
  it("今天、昨天、今年、往年各叫各的；顺序照原样", () => {
    const g = 沟通按天([行("a", "2026-11-15T09:00:00"), 行("b", "2026-11-15T08:00:00"), 行("c", "2026-11-14T23:59:00"), 行("d", "2026-11-03T10:00:00"), 行("e", "2025-12-31T10:00:00")], 今);
    expect(g.map((x) => [x.叫法, x.行.map((r) => r.id).join("")])).toEqual([["今天", "ab"], ["昨天", "c"], ["11 月 3 日", "d"], ["2025 年 12 月 31 日", "e"]]);
  });
  it("没有行 → 没有组；同一天隔开（服务端排好的不会，但也不合并）", () => {
    expect(沟通按天([], 今)).toEqual([]);
    const g = 沟通按天([行("a", "2026-11-10T09:00:00"), 行("b", "2026-11-09T09:00:00"), 行("c", "2026-11-10T08:00:00")], 今);
    expect(g.map((x) => x.叫法)).toEqual(["11 月 10 日", "11 月 9 日", "11 月 10 日"]);
    expect(new Set(g.map((x) => x.键)).size).toBe(3);
  });
});

import { 有字 } from "@/lib/project-core/talk-days";

describe("有字", () => {
  it("空、空白、— 都当没有", () => {
    expect([有字(""), 有字(" "), 有字("—"), 有字(null), 有字("线下")]).toEqual([false, false, false, false, true]);
  });
});
