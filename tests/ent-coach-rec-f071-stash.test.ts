/**
 * F-071 第二批：录音片本机暂存、保存失败重试、开关关时草稿条（不连库、不开浏览器；假 fetch + 假时钟 + 内存存储）。
 *   - 每片先存、传成功再删；断网时留着；编号晚到时编号一到就存；服务器明说不行 / 停掉：清掉本条的暂存
 *   - 没有账号 = 不暂存；存储为空（IndexedDB 不可用）= 退回内存、不报错、照常传
 *   - 同一浏览器换账号：列出来只有本账号的；按录音分组数「几段」
 *   - 面板 / 草稿条源码约定：重试保存按钮、续传走同一 finish、开关关时只留保存 / 删掉
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { 建片队列 } from "@/components/CoachRecorder/uploader";
import { 建内存片存储, 建浏览器片存储, 按录音分组, type 片存储 } from "@/components/CoachRecorder/chunk-store";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const 回 = (状态: number, 体: unknown = {}) => new Response(JSON.stringify(体), { status: 状态, headers: { "content-type": "application/json" } });
const 块 = (n: number) => new Blob([new Uint8Array(n)]);
const 键们 = (s: ReturnType<typeof 建内存片存储>) => s.全部().map((x) => `${x.账号}/${x.录音}/${x.段}/${x.片}`);

it("每片先存、传成功再删：传的过程中暂存里有，传完空了", async () => {
  const 存 = 建内存片存储();
  let 看到: string[] = [];
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => { 看到 = 键们(存); return 回(200); }) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  const 好 = q.等传完(5_000);
  await vi.advanceTimersByTimeAsync(10);
  expect(await 好).toBe(true);
  expect(看到).toEqual(["u1/c1/1/0"]);
  expect(键们(存)).toEqual([]);
});

it("断网时片留在暂存里；网好了传上去才删", async () => {
  const 存 = 建内存片存储();
  let 断 = true;
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => (断 ? Promise.reject(new TypeError("断网")) : 回(200))) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  q.放(1, 1, 块(10));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(键们(存).sort()).toEqual(["u1/c1/1/0", "u1/c1/1/1"]);
  断 = false;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(键们(存)).toEqual([]);
});

it("断网后恢复：每片只成功上传一次，不丢不重", async () => {
  const 存 = 建内存片存储();
  let 断 = true;
  const 成功: string[] = [];
  const q = 建片队列({
    每秒字节: 3000, 账号: "u1", 存储: 存,
    取: (async (_u: unknown, init?: { headers?: Record<string, string> }) => {
      if (断) return Promise.reject(new TypeError("断网"));
      成功.push(String(_u));
      return 回(200);
    }) as typeof fetch,
  });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  q.放(1, 1, 块(10));
  q.放(1, 2, 块(10));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(键们(存).length).toBe(3);
  断 = false;
  await vi.advanceTimersByTimeAsync(30_000);
  expect(键们(存)).toEqual([]);
  expect(成功.length).toBe(3);
  expect(new Set(成功).size).toBe(3);
});

it("编号晚到：编号一到就把攒着的片写进暂存", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(键们(存)).toEqual([]);
  q.给编号("c9");
  await vi.advanceTimersByTimeAsync(10);
  expect(键们(存)).toEqual(["u1/c9/1/0"]);
  q.停();
});

it("服务器明说不行（4xx）或调用方叫停：清掉这条录音的暂存，别的录音不动", async () => {
  const 存 = 建内存片存储();
  await 存.存({ 账号: "u1", 录音: "别条", 段: 1, 片: 0 }, 块(5));
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(415, { error: "格式不对" })) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(50);
  expect(q.状态().错).toBe("格式不对");
  expect(键们(存)).toEqual(["u1/别条/1/0"]);
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q2.给编号("c2");
  q2.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(键们(存)).toContain("u1/c2/1/0");
  q2.停();
  await vi.advanceTimersByTimeAsync(10);
  expect(键们(存)).toEqual(["u1/别条/1/0"]);
});

it("401 登录过期不清暂存（片还要等重新登录后传）", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(401)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(100);
  expect(q.状态().待登录).toBe(true);
  expect(键们(存)).toEqual(["u1/c1/1/0"]);
  q.停();
});

it("没有账号 = 不暂存；存储给 null（IndexedDB 不可用）照常传、不报错", async () => {
  const 存 = 建内存片存储();
  const 记: string[] = [];
  const 取 = (async (u: string) => { 记.push(u); return 回(200); }) as typeof fetch;
  const a = 建片队列({ 每秒字节: 3000, 存储: 存, 取 });
  a.给编号("c1"); a.放(1, 0, 块(10));
  const b = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: null, 取 });
  b.给编号("c2"); b.放(1, 0, 块(10));
  const 好 = Promise.all([a.等传完(5_000), b.等传完(5_000)]);
  await vi.advanceTimersByTimeAsync(10);
  expect(await 好).toEqual([true, true]);
  expect(记.sort()).toEqual(["/api/coach-rec/c1/chunk/1/0", "/api/coach-rec/c2/chunk/1/0"]);
  expect(键们(存)).toEqual([]);
});

it("存储自己抛错也不影响上传", async () => {
  const 坏: 片存储 = { 存: async () => { throw new Error("满了"); }, 删: async () => { throw new Error("x"); }, 列: async () => [], 清录音: async () => { throw new Error("x"); } };
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 坏, 取: (async () => 回(200)) as typeof fetch });
  q.给编号("c1"); q.放(1, 0, 块(10));
  const 好 = q.等传完(5_000);
  await vi.advanceTimersByTimeAsync(10);
  expect(await 好).toBe(true);
});

it("换账号：列出来只有本账号的；清录音只清本账号那条；分组数段数", async () => {
  const 存 = 建内存片存储();
  await 存.存({ 账号: "u1", 录音: "c1", 段: 1, 片: 1 }, 块(1));
  await 存.存({ 账号: "u1", 录音: "c1", 段: 1, 片: 0 }, 块(1));
  await 存.存({ 账号: "u1", 录音: "c1", 段: 2, 片: 0 }, 块(1));
  await 存.存({ 账号: "u2", 录音: "c1", 段: 1, 片: 0 }, 块(1));
  expect((await 存.列("u2")).map((x) => x.账号)).toEqual(["u2"]);
  const 组 = 按录音分组(await 存.列("u1"));
  expect(组).toHaveLength(1);
  expect(组[0]).toMatchObject({ 录音: "c1", 段数: 2, 片数: 3 });
  expect(组[0].片们.map((x) => `${x.段}.${x.片}`)).toEqual(["1.0", "1.1", "2.0"]);
  await 存.清录音("u1", "c1");
  expect(键们(存)).toEqual(["u2/c1/1/0"]);
});

it("没有 indexedDB（隐私模式、node）：建浏览器片存储 = null，不抛", () => {
  expect(建浏览器片存储()).toBeNull();
});

const 面板 = readFileSync("src/components/CoachRecorder/HoldToTalkPanel.tsx", "utf8");
const 草稿条 = readFileSync("src/app/(app)/projects/[id]/CoachRecUpload.tsx", "utf8");

it("finish 失败：面板留参数、给「重试保存」，重试只调同一 finish，不重新上传；失败原因照服务端原话", () => {
  expect(面板).toContain("重试保存");
  expect(面板).toContain('data-testid="ptt-retry-finish"');
  const i = 面板.indexOf("const 重试保存");
  const 段 = 面板.slice(i, i + 600);
  expect(段).toContain("/finish`, f.体");
  expect(段).not.toContain("建片队列");
  expect(段).toContain('话(r, "没存上，请重试")');
  expect(面板).toMatch(/set存失败\(\{ id, 体, 合计, 打断, 式, 上限 \}\)/);
});

it("面板建队列时带账号和本机暂存；草稿条续传走同一队列 + finish", () => {
  expect(面板).toMatch(/建片队列\(\{ 每秒字节, 变了: set队, 账号, 存储: 账号 \? 建浏览器片存储\(\) : null \}\)/);
  expect(草稿条).toContain("有 {g.段数} 段没传完");
  expect(草稿条).toContain('data-testid="crec-local-resume"');
  expect(草稿条).toContain('data-testid="crec-local-drop"');
  expect(草稿条).toMatch(/q\.放\(x\.段, x\.片, x\.数据\)/);
});

it("开关关时（已暂停）：草稿行只有保存已传的 / 删掉，没有接着传、提交、补段", () => {
  const i = 草稿条.indexOf("{已暂停 ? (");
  const 段 = 草稿条.slice(i, 草稿条.indexOf(") : d.status === \"上传中\" && d.sourceKind !== \"上传\" ? (", i));
  expect(段).toContain("保存已传的");
  expect(段).toContain("删掉");
  expect(段).not.toMatch(/接着传|提交整理|补段|set续|set补/);
  expect(草稿条).toContain("{!已暂停 && 补?.id !== d.id");
});

it("409「正在合成」只是这会儿不收：不清暂存；别的 4xx 照清", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(409, { error: "正在合成录音文件，稍等几秒再看" })) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(50);
  expect(q.状态().错).toContain("正在合成");
  expect(键们(存)).toEqual(["u1/c1/1/0"]);
  const 存2 = 建内存片存储();
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存2, 取: (async () => 回(400, { error: "不行" })) as typeof fetch });
  q2.给编号("c2");
  q2.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(50);
  expect(键们(存2)).toEqual([]);
});

it("停(true) 保留暂存、停(不带) 清暂存；一直断网时等传完到点返回 false，不无限等", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => Promise.reject(new TypeError("断网"))) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  const 等完 = q.等传完(5_000);
  await vi.advanceTimersByTimeAsync(6_000);
  expect(await 等完).toBe(false);
  q.停(true);
  expect(键们(存)).toEqual(["u1/c1/1/0"]);
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => Promise.reject(new TypeError("断网"))) as typeof fetch });
  q2.给编号("c1");
  q2.停();
  await vi.advanceTimersByTimeAsync(10);
  expect(键们(存)).toEqual([]);
});

it("草稿条源码约定：接着传有总时长上限 + 先停下按钮；清暂存和草稿上的提示在面板录着时让开", () => {
  expect(草稿条).toContain("续传总上限毫秒");
  expect(草稿条).toContain("没传完，稍后再点「接着传」");
  expect(草稿条).toContain('data-testid="crec-local-stop"');
  expect(草稿条).toContain("q.停(true)");
  expect(草稿条).not.toMatch(/for \(;;\) \{\n\s+if \(await q\.等传完\(60_000\)\)/);
  expect(草稿条).toContain("if (!面板在录()) for (const g of 组们)");
  expect(草稿条).toContain("补?.id !== d.id && !(d.status");
});
