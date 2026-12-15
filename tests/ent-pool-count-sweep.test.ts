import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { 缓存分组数, 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(1_700_000_000_000)); 测试里开公海分组缓存(true); });
afterEach(() => { 测试里开公海分组缓存(false); vi.useRealTimers(); });
it("过期的条目在下一次写缓存时就清掉，不等满 256 条", async () => {
  for (let i = 0; i < 50; i++) await 缓存分组数("x", [i], async () => i, 15000, ["Project"]);
  vi.setSystemTime(new Date(1_700_000_000_000 + 15_001));
  await 缓存分组数("x", ["新"], async () => 1, 15000, ["Project"]);
  expect((globalThis as unknown as { __公海分组缓存: Map<string, unknown> }).__公海分组缓存.size).toBe(1);
});
import { 摘要键 } from "@/lib/enterprise/pool-kw-count";
it("摘要键：同句同参数同键、不同参数不同键，长度固定很短", () => {
  const 长 = ["id", Array.from({ length: 5000 }, (_, i) => `c${i}`)];
  const a = 摘要键("select 1", 长), b = 摘要键("select 1", 长), c = 摘要键("select 1", [长[0], [...(长[1] as string[]).slice(0, 4999), "x"]]);
  expect(a).toBe(b);
  expect(a).not.toBe(c);
  expect(a.length).toBeLessThan(64);
  const 集 = new Set(Array.from({ length: 20000 }, (_, i) => 摘要键("q", [`词${i}`])));
  expect(集.size).toBe(20000);
});
