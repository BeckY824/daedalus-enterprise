/** ⌘K 最近访问的客户（K2-6）本地记录：按用户分键、去重最近在前、最多 20 条、坏数据不炸 */
import { describe, it, expect } from "vitest";
import { 读最近客户, 记最近客户, 详情页客户id, 最近客户上限 } from "@/lib/recent-customers";

const 新存 = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("最近访问的客户记录", () => {
  it("去重、最近在前；不同用户互不看见", () => {
    const s = 新存();
    for (const id of ["a", "b", "c", "a"]) 记最近客户(s, "u1", id);
    记最近客户(s, "u2", "z");
    expect(读最近客户(s, "u1")).toEqual(["a", "c", "b"]);
    expect(读最近客户(s, "u1", 2)).toEqual(["a", "c"]);
    expect(读最近客户(s, "u2")).toEqual(["z"]);
  });
  it("最多 20 条，挤掉最旧的", () => {
    const s = 新存();
    for (let i = 0; i < 25; i++) 记最近客户(s, "u1", `c${i}`);
    const r = 读最近客户(s, "u1");
    expect(r).toHaveLength(最近客户上限);
    expect(r[0]).toBe("c24");
    expect(r).not.toContain("c0");
  });
  it("坏数据读成空、不抛", () => {
    const s = 新存();
    s.setItem("recent-customers:u1", "{坏");
    expect(读最近客户(s, "u1")).toEqual([]);
    s.setItem("recent-customers:u1", JSON.stringify([1, null, "ok"]));
    expect(读最近客户(s, "u1")).toEqual(["ok"]);
  });
  it("只认客户详情页地址", () => {
    expect(详情页客户id("/customers/abc123")).toBe("abc123");
    expect(详情页客户id("/customers/abc123/")).toBe("abc123");
    expect(详情页客户id("/customers/dupes")).toBeNull();
    expect(详情页客户id("/customers/merge-requests")).toBeNull();
    expect(详情页客户id("/customers/important-days")).toBeNull();
    expect(详情页客户id("/customers")).toBeNull();
    expect(详情页客户id("/customers/abc/merge")).toBeNull();
    expect(详情页客户id(null)).toBeNull();
  });
});
