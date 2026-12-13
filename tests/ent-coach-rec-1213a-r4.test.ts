/**
 * F-071 第四轮（不开浏览器、不连库；假 fetch + 内存存储 + 假 localStorage + 假时钟）：
 *   「存不下」记号竞态：清记号后迟到的失败不再记上（按这次录音的号认）；没清过的照记
 *   外壳清理：动态引入清理代码失败时静默、不抛、不崩外壳
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { 建片队列 } from "@/components/CoachRecorder/uploader";
import { 建内存片存储, 有存不下记号, 清存不下记号, type 片存储 } from "@/components/CoachRecorder/chunk-store";

const 假本机存储 = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("localStorage", 假本机存储()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); vi.doUnmock("@/components/CoachRecorder/stash-sweep"); vi.doUnmock("react"); });

const 块 = (n: number) => new Blob([new Uint8Array(n)]);
const 回 = (状态: number) => new Response("{}", { status: 状态, headers: { "content-type": "application/json" } });

/** 存一片要等外面放行才失败的存储（模拟 IndexedDB 写入很慢、过后才报配额满） */
function 迟失败存储() {
  const 内 = 建内存片存储();
  let 失败: () => void = () => {};
  const 等 = new Promise<void>((_, no) => { 失败 = () => no(new Error("配额满")); });
  等.catch(() => {});
  const 存: 片存储 = { ...内, 存: () => 等 };
  return { 存, 失败 };
}

it("存不下记号：这次录音的暂存被清掉后，迟到的写入失败不再把记号记回去", async () => {
  const { 存, 失败 } = 迟失败存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  q.清暂存(); // 丢段 / 丢掉 / 取消：片都不要了，记号也清
  失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(false);
  q.停();
});

it("存不下记号：组件那边（丢掉、保存后）直接清记号，迟到的失败同样不再记上", async () => {
  const { 存, 失败 } = 迟失败存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  清存不下记号("u1", "c1");
  失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(false);
  q.停();
});

it("存不下记号：这片还没传上去时失败照记（并叫一次提示）；清过之后新一轮暂存的失败照记（只挡清之前发起的写入）", async () => {
  const a = 迟失败存储();
  const 叫 = vi.fn();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: a.存, 存不下: 叫, 取: (async () => 回(503)) as typeof fetch }); // 传不上去（5xx 一直重试）：这片只在内存里
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  a.失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(true);
  expect(叫).toHaveBeenCalledTimes(1);
  清存不下记号("u1", "c1");
  expect(有存不下记号("u1", "c1")).toBe(false);
  const b = 迟失败存储();
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: b.存, 取: (async () => 回(503)) as typeof fetch });
  q2.给编号("c1");
  q2.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  b.失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(true);
  q.停(); q2.停();
});

it("存不下记号：片已经传成功（划掉记号之后），迟到的本机写入失败不再记「存不下」、也不叫提示（片在服务端，不丢）", async () => {
  const { 存, 失败 } = 迟失败存储();
  const 叫 = vi.fn();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: 存, 存不下: 叫, 取: (async () => 回(200)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  expect(q.状态().已传片).toBe(1); // 先传成功
  失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(false);
  expect(叫).not.toHaveBeenCalled();
});

it("存不下记号：片已传成功后，迟到的本机写入才成功，这片不能留在本机暂存里（否则草稿条白报「没传完」）", async () => {
  const 内 = 建内存片存储();
  let 放行: () => void = () => {};
  const 闸 = new Promise<void>((ok) => { 放行 = ok; });
  const 存: 片存储 = { ...内, 存: async (k, d) => { await 闸; await 内.存(k, d); } };
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: 存, 取: (async () => 回(200)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  expect(q.状态().已传片).toBe(1);
  放行();
  await vi.advanceTimersByTimeAsync(10);
  expect(内.全部()).toEqual([]);
});

it("存不下记号：别的录音被清，不影响这一条的迟到失败照记", async () => {
  const { 存, 失败 } = 迟失败存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "p1", 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  清存不下记号("u1", "c2");
  失败();
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(true);
  q.停();
});

// ---------- 外壳清理：动态引入失败 ----------

async function 挂清理(引入: () => unknown) {
  vi.useRealTimers(); // 动态 import 要真的走一遍模块加载，假时钟推不动
  vi.doMock("@/components/CoachRecorder/stash-sweep", 引入 as () => object);
  const 副作用: (() => void)[] = [];
  vi.doMock("react", async (原) => ({ ...(await 原<object>()), useEffect: (f: () => void) => { 副作用.push(f); } }));
  vi.stubGlobal("window", { requestIdleCallback: (f: () => void) => { f(); return 1; } });
  const 未处理: unknown[] = [];
  const 记 = (e: unknown) => 未处理.push(e);
  process.on("unhandledRejection", 记);
  const { default: 清理 } = await import("@/components/CoachRecStashSweep");
  清理({ 账号: "u1" });
  for (const f of 副作用) f();
  await new Promise((r) => setTimeout(r, 500)); // 给引入（成功或失败）和后面的 catch 一点真时间落地
  process.off("unhandledRejection", 记);
  return 未处理;
}

it("外壳清理：清理代码动态引入失败（模块加载错）时静默，不抛、没有未处理的拒绝", async () => {
  const 未处理 = await 挂清理(() => { throw new Error("chunk load failed"); });
  expect(未处理).toEqual([]);
});

it("外壳清理：引入成功时用本账号、注入的「现在」跑开机清理（对照：上面那条不是因为根本没跑）", async () => {
  const 调 = vi.fn(async () => 0);
  const 未处理 = await 挂清理(() => ({ 开机清暂存: 调 }));
  expect(未处理).toEqual([]);
  expect(调).toHaveBeenCalledTimes(1);
  expect((调.mock.calls[0] as unknown as [{ 账号: string }])[0].账号).toBe("u1");
});
