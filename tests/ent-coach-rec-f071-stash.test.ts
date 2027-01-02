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
import { 建内存片存储, 建浏览器片存储, 按录音分组, 清死暂存, type 服务端状态, type 片存储 } from "@/components/CoachRecorder/chunk-store";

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
    取: (async (_u: unknown) => {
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

it("服务器明说不行（4xx）：片留着（T-0871）；调用方叫停：清掉这条录音的暂存，别的录音不动", async () => {
  const 存 = 建内存片存储();
  await 存.存({ 账号: "u1", 录音: "别条", 段: 1, 片: 0 }, 块(5));
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(415, { error: "格式不对" })) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(50);
  expect(q.状态().错).toBe("格式不对");
  expect(键们(存).sort()).toEqual(["u1/c1/1/0", "u1/别条/1/0"].sort());
  q.停();
  await vi.advanceTimersByTimeAsync(10);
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
const 草稿条 = readFileSync("src/components/CoachRecorder/CoachRecUpload.tsx", "utf8");

it("finish 失败：面板留参数、给「重试保存」，重试只调同一 finish，不重新上传；失败原因照服务端原话", () => {
  expect(面板).toContain("重试保存");
  expect(面板).toContain('data-testid="ptt-retry-finish"');
  const i = 面板.indexOf("const 重试保存");
  const 段 = 面板.slice(i, i + 600);
  expect(段).toContain("/finish`, f.体");
  expect(段).not.toContain("建片队列");
  expect(段).toContain('话(r, "没存上，请重试")');
  expect(面板).toMatch(/set存失败\(\{ id, 体, 合计, 打断, 式, 上限, 次: x \}\)/);
});

it("面板建队列时带账号和本机暂存；草稿条续传走同一队列 + finish", () => {
  expect(面板).toMatch(/建片队列\(\{ 令牌, 每秒字节, 变了: \(s\) => \{ set队\(s\); .+ \}, 账号, 项目: projectId, 存储: 暂存库, 存不下: \(\) => \{ 本段存不下 = true; set存不下\(true\); \} \}\)/);
  expect(面板).toContain("const 暂存库 = 账号 ? 建浏览器片存储() : null;");
  expect(草稿条).toContain("有 {g.段数} 段没传完");
  expect(草稿条).toContain('data-testid="crec-local-resume"');
  expect(草稿条).toContain('data-testid="crec-local-drop"');
  expect(草稿条).toMatch(/q\.放\(x\.段, x\.片, x\.数据, \{ 项目: x\.项目, 存入于: x\.存入于 \}\)/); // 带原项目和存入时刻（f071-fix 另有用例）
});

it("停了以后，已经交上去的（转写中、待确认）照原来的卡片看和确认，不当「还没提交」（T-1816）", () => {
  expect(草稿条).toContain('草稿们.some((d) => !交过(d)) && <div className="crec-hint" data-testid="crec-paused">');
  expect(草稿条).toContain("补段={已暂停 ? undefined : 开补}");
  expect(草稿条).toContain('const 交过 = (d: 录音给界面) => d.status !== "上传中" && d.status !== "待提交";');
});

it("开关关时（已暂停）：草稿行只有保存已传的 / 删掉，没有接着传、提交、补段", () => {
  const i = 草稿条.indexOf("{已暂停 && !交过(d) ? (");
  const 段 = 草稿条.slice(i, 草稿条.indexOf(") : d.status === \"上传中\" && d.sourceKind !== \"上传\" ? (", i));
  expect(段).toContain("保存已传的");
  expect(段).toContain("删掉");
  expect(段).not.toMatch(/接着传|提交整理|补段|set续|set补/);
  expect(草稿条).toContain("{!已暂停 && 补?.id !== d.id");
});

it("409「正在合成」只是这会儿不收：不清暂存；别的 4xx 也留着（T-0871）", async () => {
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
  expect(键们(存2)).toEqual(["u1/c2/1/0"]);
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
  expect(草稿条).toContain("if (!面板在录()) 清了 = await 清死暂存(");
  expect(草稿条).toContain("补?.id !== d.id && !(d.status");
});

/* ── opus 复审必改 3 条 ── */
const 天 = 24 * 60 * 60 * 1000;
const 起点 = 1_000_000_000_000; // 注入的固定时钟，不是日历日期
const 片 = (录音: string, 项目: string | undefined, 存入于: number | undefined, 片号 = 0) => ({ 账号: "u1", 录音, 段: 1, 片: 片号, 项目, 存入于 });

it("A/B 两项目各有暂存：打开 B 草稿条（草稿里只有 B 的）后 A 的片仍在", async () => {
  const 存 = 建内存片存储();
  await 存.存(片("a1", "pA", 起点), 块(1));
  await 存.存(片("b1", "pB", 起点), 块(1));
  const 查: string[] = [];
  const 清 = await 清死暂存({ 库: 存, 账号: "u1", 组们: 按录音分组(await 存.列("u1")), 项目: "pB", 在草稿: new Set(["b1"]), 现在: 起点 + 1000, 保留毫秒: 7 * 天, 查: async (id) => { 查.push(id); return "不在上传中"; } });
  expect(清).toEqual([]);
  expect(查).toEqual([]);
  expect(键们(存).sort()).toEqual(["u1/a1/1/0", "u1/b1/1/0"]);
});

it("本项目里对不上草稿的片：服务端明说不在上传中才清；上传中（另一标签页在录）/ 未知（失败）都不清", async () => {
  for (const [状, 清吗] of [["不在上传中", true], ["上传中", false], ["未知", false]] as const) {
    const 存 = 建内存片存储();
    await 存.存(片("b9", "pB", 起点), 块(1));
    const 清 = await 清死暂存({ 库: 存, 账号: "u1", 组们: 按录音分组(await 存.列("u1")), 项目: "pB", 在草稿: new Set(), 现在: 起点 + 1000, 保留毫秒: 7 * 天, 查: async () => 状 as 服务端状态 });
    expect(清.length === 1).toBe(清吗);
    expect(键们(存).length).toBe(清吗 ? 0 : 1);
  }
  const 存 = 建内存片存储();
  await 存.存(片("b9", "pB", 起点), 块(1));
  await 清死暂存({ 库: 存, 账号: "u1", 组们: 按录音分组(await 存.列("u1")), 项目: "pB", 在草稿: new Set(), 现在: 起点, 保留毫秒: 7 * 天, 查: async () => { throw new Error("断网"); } });
  expect(键们(存)).toEqual(["u1/b9/1/0"]);
});

it("旧片（没记项目 / 存入时刻）永不清", async () => {
  const 存 = 建内存片存储();
  await 存.存(片("old", undefined, undefined), 块(1));
  await 存.存(片("old2", "pB", undefined), 块(1));
  const 清 = await 清死暂存({ 库: 存, 账号: "u1", 组们: 按录音分组(await 存.列("u1")), 项目: "pX", 在草稿: new Set(), 现在: 起点 + 100 * 天, 保留毫秒: 7 * 天, 查: async () => "不在上传中" });
  expect(清).toEqual([]);
  expect(键们(存).length).toBe(2);
});

it("别的项目的片：存入未满草稿到期不清、满了且服务端不在才清（注入时钟）；到期了但服务端还在上传中不清", async () => {
  const 存 = 建内存片存储();
  await 存.存(片("a1", "pA", 起点), 块(1));
  const 组 = async () => 按录音分组(await 存.列("u1"));
  const 清 = async (现在: number, 状: 服务端状态) => 清死暂存({ 库: 存, 账号: "u1", 组们: await 组(), 项目: "pB", 在草稿: new Set(), 现在, 保留毫秒: 7 * 天, 查: async () => 状 });
  expect(await 清(起点 + 7 * 天 - 1, "不在上传中")).toEqual([]);
  expect(await 清(起点 + 7 * 天, "上传中")).toEqual([]);
  expect(await 清(起点 + 7 * 天, "未知")).toEqual([]);
  expect(键们(存)).toEqual(["u1/a1/1/0"]);
  expect(await 清(起点 + 7 * 天, "不在上传中")).toEqual(["a1"]);
  expect(键们(存)).toEqual([]);
});

it("队列暂存时带项目和注入时钟的存入时刻", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "pA", 钟: () => 起点 + 5, 存储: 存, 取: (async () => 回(503)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(存.全部()[0]).toMatchObject({ 项目: "pA", 存入于: 起点 + 5 });
  q.停();
});

it("写入失败（配额满）叫一次「存不下」，仍照常传；面板显示提示行、保留天数取服务端常量", async () => {
  const 满: 片存储 = { 存: async () => { throw new Error("QuotaExceededError"); }, 删: async () => {}, 列: async () => [], 清录音: async () => {} };
  let 叫 = 0;
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "pA", 存储: 满, 存不下: () => { 叫 += 1; }, 取: (async () => 回(200)) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  const 好 = q.等传完(5_000);
  await vi.advanceTimersByTimeAsync(10);
  expect(await 好).toBe(true);
  expect(叫).toBe(1);
  expect(面板).toContain('data-testid="ptt-nostash"');
  expect(面板).toContain("这台设备存不下暂存");
  expect(面板).not.toMatch(/ptt-nostash[^\n]*title=/);
  expect(草稿条).toContain("草稿保留天 * 24 * 60 * 60 * 1000");
  expect(readFileSync("src/components/CoachRecorder/stash-sweep.ts", "utf8")).toContain('r.status === 404 && 体.error === "找不到这条录音"'); // 查服务端状态已抽到 stash-sweep.ts
});

// ---- 1213A 重上追加：换人登录 / 手机切后台回来 / 存不下说明 ----
it("换人登录：服务端对别人的录音答 404「找不到这条录音」，不能把上个人的暂存清掉（片还留在原账号名下）", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 回(404, { error: "找不到这条录音" })) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(q.状态().错).toBe("找不到这条录音");
  expect(键们(存)).toEqual(["u1/c1/1/0"]);
  // 换了账号只看得到自己的
  expect(await 存.列("u2")).toEqual([]);
});

it("手机切后台回来 / 网络恢复（online）：不等退避计时，马上重试一次", async () => {
  const 监听: Record<string, (() => void)[]> = {};
  const 假窗 = { addEventListener: (n: string, f: () => void) => { (监听[n] ??= []).push(f); }, removeEventListener: (n: string, f: () => void) => { 监听[n] = (监听[n] ?? []).filter((x) => x !== f); } };
  const 假文档 = { ...假窗, visibilityState: "visible" };
  vi.stubGlobal("window", 假窗);
  vi.stubGlobal("document", 假文档);
  try {
    let 断 = true;
    let 次数 = 0;
    const q = 建片队列({ 每秒字节: 3000, 取: (async () => { 次数 += 1; return 断 ? Promise.reject(new TypeError("断网")) : 回(200); }) as typeof fetch });
    q.给编号("c1");
    q.放(1, 0, 块(10));
    await vi.advanceTimersByTimeAsync(2_500);
    const 之前 = 次数;
    断 = false;
    // 退避最长 15 秒；回前台 / online 后 1 秒内必须已经传上去
    for (const f of [...(监听.online ?? []), ...(监听.visibilitychange ?? [])]) f();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(次数).toBeGreaterThan(之前);
    expect(q.状态().已传片).toBe(1);
  } finally { vi.unstubAllGlobals(); }
});

it("存不下暂存的话说清楚：传完前别关页、浏览器不支持 / 空间满都算（原「录完前别关页」改掉）", () => {
  const 面板 = readFileSync("src/components/CoachRecorder/HoldToTalkPanel.tsx", "utf8");
  expect(面板).not.toContain("录完前别关页");
  expect(面板).toContain("传完前别关页");
  expect(面板).toContain("当前这段录音不受影响");
});

it("草稿条「再录一段」补段的面板也带账号（补的这一段同样本机暂存）", () => {
  const 草稿条 = readFileSync("src/components/CoachRecorder/CoachRecUpload.tsx", "utf8");
  expect(草稿条).toMatch(/开录音面板\(\{ 面板: HoldToTalkPanel, [^\n]*续: d, 账号,/);
});
