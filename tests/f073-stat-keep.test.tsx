// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { act, renderHook } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
import { useUrlFilters } from "@/lib/url-filters";

/* F-073 遗留：stat / open / onlyNew 随翻页、排序、改筛选回传；清除筛选清掉它们 */
const 初始 = { keyword: "", phase: "", createdFrom: "d1", stat: "1", open: "1", onlyNew: "1", sort: "" };
const 最后参 = () => new URL(String(push.mock.calls.at(-1)![0]), "http://x").searchParams;

describe("F-073 口径参数随重建链接回传", () => {
  it("翻第 2 页：stat / open / onlyNew 仍在，筛选条件不变", () => {
    const { result } = renderHook(() => useUrlFilters("/projects", 初始, 20));
    act(() => result.current.翻页(2, 20));
    const q = 最后参();
    expect(q.get("page")).toBe("2");
    for (const k of ["stat", "open", "onlyNew"]) expect(q.get(k)).toBe("1");
    expect(q.get("createdFrom")).toBe("d1");
  });
  it("排序 / 改别的筛选：照样带着", () => {
    const { result } = renderHook(() => useUrlFilters("/projects", 初始, 20));
    act(() => result.current.apply({ sort: "created-asc" }));
    expect(最后参().get("stat")).toBe("1");
    act(() => result.current.apply({ keyword: "x" }));
    expect(最后参().get("open")).toBe("1");
    expect(最后参().get("onlyNew")).toBe("1");
  });
  it("标签上的去掉只去那一个", () => {
    const { result } = renderHook(() => useUrlFilters("/projects", 初始, 20));
    act(() => result.current.apply({ stat: "" }));
    const q = 最后参();
    expect(q.get("stat")).toBeNull();
    expect(q.get("open")).toBe("1");
  });
  it("清除筛选：三个都不含", () => {
    const { result } = renderHook(() => useUrlFilters("/projects", 初始, 20));
    act(() => result.current.reset());
    const q = 最后参();
    for (const k of ["stat", "open", "onlyNew"]) expect(q.has(k)).toBe(false);
  });
  it("服务端把三个参数回给界面、页头有可去掉的标签（源码守卫）", () => {
    const list = fs.readFileSync("src/lib/project/list.ts", "utf8");
    expect(list).toMatch(/stat: 企 && sp\.stat === "1" \? "1" : "", open: sp\.open === "1" \? "1" : "", onlyNew: sp\.onlyNew === "1" \? "1" : ""/);
    const v = fs.readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    expect(v).toContain('口径标("stat", "仅统计口径"');
    expect(v).toMatch(/apply\(\{ \[键\]: "" \}\)/);
  });
});
