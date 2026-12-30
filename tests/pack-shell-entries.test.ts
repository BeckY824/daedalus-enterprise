import { beforeEach, describe, expect, it, vi } from "vitest";
import { 外壳口of } from "@/packs/shell-entries";

const 包里 = vi.hoisted(() => ({ 开票: vi.fn(), 教练台: vi.fn(), 矩阵: vi.fn(), 话术库: vi.fn(), 待确认: vi.fn(), 主题: vi.fn(), 岗位: vi.fn() }));
vi.mock("@/lib/auth", () => ({ 岗位登录人: 包里.岗位 }));
vi.mock("@/packs/finance/lib/invoice-list", () => ({ 能用开票列表: 包里.开票 }));
vi.mock("@/packs/coach/lib/coach-desk-config", () => ({ 教练台入口of: 包里.教练台 }));
vi.mock("@/packs/coach/lib/skill-score-db", () => ({ 能力矩阵入口of: 包里.矩阵 }));
vi.mock("@/packs/coach/lib/script-roles", () => ({ 能进话术库: 包里.话术库 }));
vi.mock("@/packs/coach/lib/recording-star", () => ({ 能进待确认: 包里.待确认 }));
vi.mock("@/packs/coach/lib/coach-topic-db", () => ({ 待回复主题of: 包里.主题 }));

const 人 = { id: "u1" } as never;
beforeEach(() => Object.values(包里).forEach((f) => f.mockReset().mockResolvedValue(true)));

describe("外壳口", () => {
  it("没装：没有入口、0 条，包里代码一个不调", async () => {
    const 口 = 外壳口of(() => false);
    expect([await 口.能用开票列表(人), await 口.教练台入口of(人), await 口.能力矩阵入口of(人), await 口.能进话术库(人, null), await 口.能进待确认(人, null)]).toEqual([false, false, false, false, false]);
    expect(await 口.待回复主题of("u1")).toEqual({ 条数: 0, 最早: null });
    expect(await 口.岗位登录人()).toBeNull();
    for (const f of Object.values(包里)) expect(f).not.toHaveBeenCalled();
  });

  it("装着：参数原样转给包里", async () => {
    const 口 = 外壳口of(() => true);
    await 口.能用开票列表(人);
    await 口.教练台入口of(人);
    await 口.能力矩阵入口of(人);
    await 口.能进话术库(人, null);
    await 口.能进待确认(人, null);
    await 口.待回复主题of("u1");
    await 口.岗位登录人();
    expect(包里.岗位.mock.calls).toEqual([[]]);
    expect(包里.开票.mock.calls).toEqual([[人]]);
    expect(包里.教练台.mock.calls).toEqual([[人]]);
    expect(包里.矩阵.mock.calls).toEqual([[人]]);
    expect(包里.话术库.mock.calls).toEqual([[人, null]]);
    expect(包里.待确认.mock.calls).toEqual([[人, null]]);
    expect(包里.主题.mock.calls).toEqual([["u1"]]);
  });
});
