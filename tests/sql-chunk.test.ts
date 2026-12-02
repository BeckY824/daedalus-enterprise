import { describe, it, expect, vi } from "vitest";
import { SQL_每段, 分片, 分段查, 分段写 } from "../src/lib/sql-chunk";

const 数们 = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

describe("分片", () => {
  it("空数组返回 []", () => expect(分片([])).toEqual([]));
  it.each([[1, [1]], [500, [500]], [501, [500, 1]], [1001, [500, 500, 1]]])("%i 条 → 各段大小 %j", (n, 大小们) => {
    expect(分片(数们(n)).map((s) => s.length)).toEqual(大小们);
  });
  it("自定段大小", () => expect(分片([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]));
  it("默认每段 500、不过 999", () => expect(SQL_每段).toBe(500));
});

describe("分段查", () => {
  it("空数组不发查询", async () => {
    const 查 = vi.fn(async (s: string[]) => s);
    expect(await 分段查([], 查)).toEqual([]);
    expect(查).not.toHaveBeenCalled();
  });
  it.each([[1, 1], [500, 1], [501, 2], [1001, 3]])("%i 条发 %i 次查询，每次不超过 500，结果拼全且保持段序", async (n, 次) => {
    const 各段: number[] = [];
    const 出 = await 分段查(数们(n), async (s) => { 各段.push(s.length); return s.map((id) => ({ id })); });
    expect(各段.length).toBe(次);
    expect(Math.max(...各段)).toBeLessThanOrEqual(500);
    expect(出.map((r) => r.id)).toEqual(数们(n));
  });
  it("段是依次跑的，不并发", async () => {
    let 在跑 = 0, 最多 = 0;
    await 分段查(数们(1500), async (s) => { 在跑++; 最多 = Math.max(最多, 在跑); await Promise.resolve(); 在跑--; return s; });
    expect(最多).toBe(1);
  });
  it("保序：按 ids 原顺序重排，不在 ids 里的排最后", async () => {
    const ids = ["c", "a", "b"];
    const 出 = await 分段查(ids, async (s) => [...s].sort().map((id) => ({ id })).concat(s.includes("b") ? [{ id: "zz" }] : []), { 每段: 2, 保序: (r) => r.id });
    expect(出.map((r) => r.id)).toEqual(["c", "a", "b", "zz"]);
  });
  it("自定每段", async () => {
    const 各段: number[] = [];
    await 分段查(数们(10), async (s) => { 各段.push(s.length); return s; }, { 每段: 4 });
    expect(各段).toEqual([4, 4, 2]);
  });
});

describe("分段写", () => {
  it("空数组不发写、count 为 0", async () => {
    const 写 = vi.fn(async () => ({ count: 9 }));
    expect(await 分段写([], 写)).toEqual({ count: 0 });
    expect(写).not.toHaveBeenCalled();
  });
  it.each([[1, 1], [500, 1], [501, 2], [1001, 3]])("%i 条发 %i 次写，count 加总", async (n, 次) => {
    const 写 = vi.fn(async (s: string[]) => ({ count: s.length }));
    expect(await 分段写(数们(n), 写)).toEqual({ count: n });
    expect(写).toHaveBeenCalledTimes(次);
  });
});

describe("分片 的段大小检查", () => {
  it.each([0, -1, NaN, 1.5, 1000])("每段 %s 直接抛", (n) => {
    expect(() => 分片([1, 2, 3], n)).toThrow(/1 到 999/);
  });
  it("999 可以", () => {
    expect(分片(数们(1000), 999).map((x) => x.length)).toEqual([999, 1]);
  });
  it("一段返回很多行也不爆栈", async () => {
    const 大 = Array.from({ length: 300000 }, (_, i) => i);
    const 出 = await 分段查(["a"], async () => 大);
    expect(出.length).toBe(300000);
  });
});
