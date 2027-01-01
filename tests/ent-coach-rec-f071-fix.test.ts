/**
 * F-071 录音断网续传：审后修（不连库、不开浏览器；假 fetch + 注入时钟 + 内存存储 + 假 Web Locks）。
 *   1 接着传不冲掉项目和原存入时刻；2 到期清理（登录后外壳：别的账号过期直接清，自己账号先问服务端、上传中 / 未知都留）；6 403 不清片；
 *   5 清暂存；9 Web Locks；10 存不下记号；其余界面约定用源码守门
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { 建片队列, 再传没用 } from "@/components/CoachRecorder/uploader";
import { 建内存片存储, 清到期暂存, 清死暂存, 按录音分组, 记存不下, 有存不下记号, type 服务端状态, type 片存储 } from "@/components/CoachRecorder/chunk-store";
import { 开机清暂存, 查服务端状态 } from "@/components/CoachRecorder/stash-sweep";
import { 别窗在录, 占录音锁 } from "@/components/CoachRecorder/rec-lock";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const 回 = (状态: number, 体: unknown = {}) => new Response(JSON.stringify(体), { status: 状态, headers: { "content-type": "application/json" } });
const 块 = (n: number) => new Blob([new Uint8Array(n)]);
const 天 = 24 * 60 * 60 * 1000;
const 起点 = 1_000_000_000_000; // 注入的固定时钟，不是日历日期
const 保留 = 7 * 天;
const 种 = async (存: 片存储, 账号: string, 录音: string, 项目: string | undefined, 存入于: number | undefined, 片 = 0) => 存.存({ 账号, 录音, 段: 1, 片, 项目, 存入于 }, 块(5));
const 余 = async (存: ReturnType<typeof 建内存片存储>) => 存.全部().map((x) => `${x.账号}/${x.录音}`).sort();

it("接着传 → 停下 → 到期能清：重新写进暂存时项目和原存入时刻不被冲掉", async () => {
  const 存 = 建内存片存储();
  await 种(存, "u1", "c1", "pA", 起点);
  // 三天后点接着传：带上原来的项目和存入时刻；断网，停下（保留暂存）
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "pA", 钟: () => 起点 + 3 * 天, 存储: 存, 取: (async () => { throw new TypeError("断网"); }) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5), { 项目: "pA", 存入于: 起点 });
  await vi.advanceTimersByTimeAsync(10);
  q.停(true);
  expect(存.全部()[0]).toMatchObject({ 项目: "pA", 存入于: 起点 });
  // 没带原来的（老写法）会被冲成三天后的时刻：证明这一条用例抓得到
  const 存2 = 建内存片存储();
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 钟: () => 起点 + 3 * 天, 存储: 存2, 取: (async () => { throw new TypeError("断网"); }) as typeof fetch });
  q2.给编号("c1");
  q2.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  q2.停(true);
  expect(存2.全部()[0].存入于).toBe(起点 + 3 * 天);
  // 到期（保留天 + 1 天）后外壳清理清得掉；没到不清
  const 查: string[] = [];
  let 答: 服务端状态 = "上传中";
  const 清 = (现在: number) => 清到期暂存({ 库: 存, 账号: "u1", 现在, 保留毫秒: 保留, 查: async (id) => { 查.push(id); return 答; } });
  expect(await 清(起点 + 8 * 天)).toEqual([]);
  // 续传过、第 9 天、服务端仍在上传中：自己的片不清（取代旧写法「过期就一律清」）；未知（断网 / 5xx）也不清
  expect(await 清(起点 + 9 * 天)).toEqual([]);
  答 = "未知";
  expect(await 清(起点 + 9 * 天)).toEqual([]);
  expect(存.全部().length).toBe(1);
  // 服务端明确不在上传中才清
  答 = "不在上传中";
  expect(await 清(起点 + 9 * 天)).toEqual([{ 账号: "u1", 录音: "c1" }]);
  expect(存.全部()).toEqual([]);
});

it("到期清理：别的账号过期的直接清（不发请求）；自己账号的先问服务端，上传中 / 未知都留，明说不在才清", async () => {
  const 存 = 建内存片存储();
  const 过 = 起点 - 8 * 天 - 1;
  await 种(存, "u2", "old-other", "pX", 过); // 别的账号、过期：直接清
  await 种(存, "u2", "old-noproj", undefined, 过); // 别的账号、没记项目、过期：直接清
  await 种(存, "u1", "old-mine-dead", "pA", 过); // 自己、过期、服务端不在
  await 种(存, "u1", "old-mine-live", "pA", 过); // 自己、过期、服务端仍在上传中（续传过）：留
  await 种(存, "u1", "old-mine-unknown", "pA", 过); // 自己、过期、查不到：留
  await 种(存, "u2", "fresh-other", "pX", 起点 - 天); // 别的账号、没到期：不动
  await 种(存, "u1", "fresh-dead", "pA", 起点 - 天); // 自己、没到期、服务端不在
  await 种(存, "u1", "fresh-live", "pA", 起点 - 天); // 自己、没到期、还在上传中
  await 种(存, "u1", "fresh-unknown", "pA", 起点 - 天); // 查不到
  await 种(存, "u1", "legacy", undefined, undefined); // 旧片没记时刻：服务端还在上传中就留着
  const 查: string[] = [];
  const 状: Record<string, 服务端状态> = { "old-mine-dead": "不在上传中", "old-mine-live": "上传中", "fresh-dead": "不在上传中", "fresh-live": "上传中", "fresh-unknown": "未知", legacy: "上传中" };
  const 清了 = await 清到期暂存({ 库: 存, 账号: "u1", 现在: 起点, 保留毫秒: 保留, 查: async (id) => { 查.push(id); return 状[id] ?? "未知"; } });
  expect(清了.map((x) => `${x.账号}/${x.录音}`).sort()).toEqual(["u1/fresh-dead", "u1/old-mine-dead", "u2/old-noproj", "u2/old-other"]);
  expect(await 余(存)).toEqual(["u1/fresh-live", "u1/fresh-unknown", "u1/legacy", "u1/old-mine-live", "u1/old-mine-unknown", "u2/fresh-other"].sort());
  // 别的账号的一个请求也不发；自己的每条都问
  expect(查.sort()).toEqual(["fresh-dead", "fresh-live", "fresh-unknown", "legacy", "old-mine-dead", "old-mine-live", "old-mine-unknown"].sort());
});

it("时钟被调快 9 天：刚存的自己的片不丢（服务端上传中 / 查不到都留）", async () => {
  const 存 = 建内存片存储();
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 项目: "pA", 钟: () => 起点, 存储: 存, 取: (async () => { throw new TypeError("断网"); }) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(5));
  await vi.advanceTimersByTimeAsync(10);
  q.停(true);
  for (const 答 of ["上传中", "未知"] as const) {
    expect(await 清到期暂存({ 库: 存, 账号: "u1", 现在: 起点 + 9 * 天, 保留毫秒: 保留, 查: async () => 答 })).toEqual([]);
  }
  expect(存.全部().length).toBe(1);
});

it("到期清理：本机没有暂存时一个请求也不发；面板在录时让开；查询抛错静默", async () => {
  let 请求 = 0;
  const 查 = async () => { 请求 += 1; return "不在上传中" as 服务端状态; };
  expect(await 清到期暂存({ 库: 建内存片存储(), 账号: "u1", 现在: 起点, 保留毫秒: 保留, 查 })).toEqual([]);
  expect(请求).toBe(0);
  const 存 = 建内存片存储();
  await 种(存, "u1", "a", "pA", 起点 - 天);
  await 种(存, "u2", "b", "pA", 起点 - 9 * 天);
  expect(await 清到期暂存({ 库: 存, 账号: "u1", 现在: 起点, 保留毫秒: 保留, 查, 在录: () => true })).toEqual([]);
  expect(请求).toBe(0);
  expect((await 余(存)).length).toBe(2);
  await expect(清到期暂存({ 库: 存, 账号: "u1", 现在: 起点, 保留毫秒: 保留, 查: async () => { throw new Error("断网"); } })).resolves.toBeDefined();
});

it("开机清暂存：没有 IndexedDB（库 = null）回 0；查服务端状态只认「找不到这条录音」的 404 为不在", async () => {
  expect(await 开机清暂存({ 账号: "u1", 现在: 起点, 保留毫秒: 保留, 库: null })).toBe(0);
  const 取 = (r: () => Response | Promise<Response>) => (async () => r()) as unknown as typeof fetch;
  expect(await 查服务端状态("c1", 取(() => 回(200, { 录音: { status: "上传中" } })))).toBe("上传中");
  expect(await 查服务端状态("c1", 取(() => 回(200, { 录音: { status: "待提交" } })))).toBe("不在上传中");
  expect(await 查服务端状态("c1", 取(() => 回(404, { error: "找不到这条录音" })))).toBe("不在上传中");
  expect(await 查服务端状态("c1", 取(() => 回(404, { error: "录音点评还没开放" })))).toBe("未知");
  expect(await 查服务端状态("c1", 取(() => { throw new TypeError("断网"); }))).toBe("未知");
});

it("切换视图的 403 和 404 / 409 一样：不清片；本应用 JSON 带 error 的别的 4xx、网关自己的 400 / 413（HTML / 空体）也都不清（T-0871：不许静默丢）；再传没用 只认本应用明说的", async () => {
  const 网关 = (码: number) => new Response("<html><body>Request Entity Too Large</body></html>", { status: 码, headers: { "content-type": "text/html" } });
  const 例: [number, () => Response, boolean][] = [
    [403, () => 回(403, { error: "不行" }), false], [404, () => 回(404, { error: "不行" }), false], [409, () => 回(409, { error: "不行" }), false],
    [400, () => 回(400, { error: "不行" }), true], [413, () => 回(413, { error: "录音超过 200MB" }), true], [415, () => 回(415, { error: "格式不对" }), true],
    [400, () => 网关(400), false], [413, () => 网关(413), false], [413, () => new Response(null, { status: 413 }), false], [400, () => 回(400, { message: "没有 error 字段" }), false],
  ];
  for (const [码, 造, 没用] of 例) {
    const 存 = 建内存片存储();
    const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => 造()) as typeof fetch });
    q.给编号("c1");
    q.放(1, 0, 块(10));
    await vi.advanceTimersByTimeAsync(50);
    expect(存.全部().length, `状态码 ${码} 片要留着`).toBe(1);
    expect(再传没用(q.状态()), `状态码 ${码} 再传没用=${没用}`).toBe(没用);
    expect(q.状态().错码).toBe(码); // 都停下报错，片留不留是另一回事
    expect(q.状态().错).not.toBeNull();
  }
});

it("存不下记号在取消 / 丢段（队列停、清暂存）、清死暂存、到期清理时一起清", async () => {
  const 仓 = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => 仓.get(k) ?? null, setItem: (k: string, v: string) => { 仓.set(k, v); }, removeItem: (k: string) => { 仓.delete(k); } });
  const 离线 = (async () => { throw new TypeError("断网"); }) as typeof fetch;
  // 取消：停() 不留暂存
  { const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 建内存片存储(), 取: 离线 }); q.给编号("k1"); 记存不下("u1", "k1", 1, 0); q.停(); expect(有存不下记号("u1", "k1")).toBe(false); }
  // 丢段：清暂存()
  { const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 建内存片存储(), 取: 离线 }); q.给编号("k2"); 记存不下("u1", "k2", 1, 0); q.清暂存(); expect(有存不下记号("u1", "k2")).toBe(false); }
  // 停(保留暂存)：记号留着（页面又被杀时靠它提醒）
  { const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 建内存片存储(), 取: 离线 }); q.给编号("k3"); 记存不下("u1", "k3", 1, 0); q.停(true); expect(有存不下记号("u1", "k3")).toBe(true); }
  // 清死暂存
  { const 存 = 建内存片存储(); await 种(存, "u1", "k4", "pA", 起点); 记存不下("u1", "k4", 1, 0);
    const 清了 = await 清死暂存({ 库: 存, 账号: "u1", 组们: 按录音分组(await 存.列("u1")), 项目: "pA", 在草稿: new Set(), 现在: 起点, 保留毫秒: 保留, 查: async () => "不在上传中" });
    expect(清了).toEqual(["k4"]); expect(有存不下记号("u1", "k4")).toBe(false); }
  // 到期清理：别的账号过期直接清、自己的问过服务端后清
  { const 存 = 建内存片存储(); await 种(存, "u2", "k5", "pX", 起点 - 9 * 天); await 种(存, "u1", "k6", "pA", 起点 - 9 * 天); 记存不下("u2", "k5", 1, 0); 记存不下("u1", "k6", 1, 0);
    await 清到期暂存({ 库: 存, 账号: "u1", 现在: 起点, 保留毫秒: 保留, 查: async () => "不在上传中" });
    expect(有存不下记号("u2", "k5")).toBe(false); expect(有存不下记号("u1", "k6")).toBe(false); }
});

it("清暂存：补段被拒、drop 成功后清这条录音在本机的片（别的录音不动）", async () => {
  const 存 = 建内存片存储();
  await 种(存, "u1", "c2", "pA", 起点);
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 存, 取: (async () => { throw new TypeError("断网"); }) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(存.全部().length).toBe(2);
  q.清暂存();
  await vi.advanceTimersByTimeAsync(10);
  expect(await 余(存)).toEqual(["u1/c2"]);
  q.停(true);
});

it("存不下记号：暂存写不进去的片记下来，传上去就划掉；没传上去记号还在", async () => {
  const 仓 = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => 仓.get(k) ?? null, setItem: (k: string, v: string) => { 仓.set(k, v); }, removeItem: (k: string) => { 仓.delete(k); } });
  const 满: 片存储 = { 存: async () => { throw new Error("QuotaExceededError"); }, 删: async () => {}, 列: async () => [], 清录音: async () => {} };
  let 断 = true;
  const q = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 满, 取: (async () => (断 ? Promise.reject(new TypeError("断网")) : 回(200))) as typeof fetch });
  q.给编号("c1");
  q.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c1")).toBe(true); // 页面这时被杀：记号还在
  expect(有存不下记号("u2", "c1")).toBe(false);
  断 = false;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(有存不下记号("u1", "c1")).toBe(false); // 传上去了：划掉
  // localStorage 也写不进：不报错、没有记号
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("Quota"); }, removeItem: () => {} });
  const q2 = 建片队列({ 每秒字节: 3000, 账号: "u1", 存储: 满, 取: (async () => 回(503)) as typeof fetch });
  q2.给编号("c9");
  q2.放(1, 0, 块(10));
  await vi.advanceTimersByTimeAsync(10);
  expect(有存不下记号("u1", "c9")).toBe(false);
  q.停(); q2.停();
});

function 假锁() {
  const 占 = new Set<string>();
  return {
    request: async (name: string, opt: { ifAvailable?: boolean }, cb: (l: unknown) => unknown) => {
      if (opt?.ifAvailable && 占.has(name)) return cb(null);
      占.add(name);
      try { return await cb({ name }); } finally { 占.delete(name); }
    },
  };
}

it("Web Locks：录的窗口占着，另一个窗口认得出「正在录这条」；放了就不是；不支持 = 认不出（false）", async () => {
  const 锁 = 假锁();
  expect(await 别窗在录("c1", 锁)).toBe(false);
  const 放 = await 占录音锁("c1", 锁);
  expect(await 别窗在录("c1", 锁)).toBe(true);
  expect(await 别窗在录("c2", 锁)).toBe(false);
  放();
  await vi.advanceTimersByTimeAsync(0);
  expect(await 别窗在录("c1", 锁)).toBe(false);
  expect(await 别窗在录("c1", null)).toBe(false);
  (await 占录音锁("c1", null))();
});

// ---- 界面约定（源码守门）----
const 草稿条 = readFileSync("src/components/CoachRecorder/CoachRecUpload.tsx", "utf8");
const 面板 = readFileSync("src/components/CoachRecorder/HoldToTalkPanel.tsx", "utf8");
const 外壳 = readFileSync("src/components/AppShell.tsx", "utf8");
const 清扫 = readFileSync("src/components/CoachRecStashSweep.tsx", "utf8");

it("外壳挂开机清理：企业版、非切换视图、空闲时、一次打开最多一次；不再只挂在草稿条上", () => {
  // 电脑外壳和小屏外壳两个分支都挂
  expect(外壳.match(/企业版 && !正在视图 && <CoachRecStashSweep 账号=\{user\.id\} 留旧=\{留旧录音\} \/>/g)?.length).toBe(2);
  const 小屏起 = 外壳.indexOf("if (小屏) {");
  const 小屏止 = 外壳.lastIndexOf("return 摆({");
  expect(小屏起).toBeGreaterThan(0);
  expect(外壳.match(/return 摆\(\{/g)?.length, "小屏一支、电脑一支").toBe(2);
  expect(小屏止).toBeGreaterThan(外壳.indexOf("return 摆({", 小屏起));
  expect(外壳.slice(小屏起, 小屏止)).toContain("<CoachRecStashSweep");
  expect(外壳.slice(小屏止)).toContain("<CoachRecStashSweep");
  // 清理代码空闲时才动态引入，不进首屏包
  expect(清扫).not.toMatch(/^import .*stash-sweep/m);
  expect(清扫).not.toMatch(/^import .*chunk-store/m);
  expect(清扫).toContain('import("@/components/CoachRecorder/stash-sweep")');
  expect(清扫).toContain("requestIdleCallback");
  expect(清扫).toContain("本页已跑");
  expect(清扫).toContain("草稿保留天 * 24 * 60 * 60 * 1000");
  expect(清扫).toContain("Date.now()");
});

it("接着传暂存：点的时候重新读本机列表，带上原项目和存入时刻；先认另一个窗口", () => {
  const i = 草稿条.indexOf("const 接着传暂存");
  const 段 = 草稿条.slice(i, i + 4000);
  expect(段).toContain("await 别窗在录(");
  expect(段).toContain("await 占录音锁(旧.录音)"); // 接着传期间也占同一把锁
  expect(段).toMatch(/finally \{\s*放\(\);/); // 不论怎么结束都放
  expect(段).toContain("await 重读(");
  expect(段).toContain("项目: g.项目 ?? projectId");
  expect(段).toMatch(/q\.放\(x\.段, x\.片, x\.数据, \{ 项目: x\.项目, 存入于: x\.存入于 \}\)/);
  expect(草稿条).toContain("这条正在录或正在传（可能在另一个窗口），等它完了再点");
});

it("保存已传的：本机还有没传的片先问（开关关着也问），给「先接着传」「仍然保存」；点的时候重新读", () => {
  // 守：本机有没传的片时确认条要写明「还有 N 段没传完，保存后这几段就不要了」（N 取本机读到的段数）；读不出来时另有一句不当「没有」（见 1213a-r6.ui）
  expect(草稿条).toContain("`还有 ${问保存.段数} 段没传完，保存后这几段就不要了`");
  expect(草稿条).toContain("仍然保存");
  // 守：开关关着（已暂停）时按钮写「先不保存」（只收起这句）；第六轮起读不出本机（段数 null）时也写「先不保存」（读不出就没有可接着传的东西）；其余写「先接着传」
  expect(草稿条).toContain('{已暂停 || 问保存.段数 === null ? "先不保存" : "先接着传"}');
  // 「先接着传」点了直接开始接着传；开关关着（先不保存）只收起这句
  const 先 = 草稿条.slice(草稿条.indexOf("{/* 「先接着传」"), 草稿条.indexOf('data-testid="crec-save-ask-back"'));
  expect(先).toContain("set问保存(null)");
  expect(先).toContain("if (已暂停 || 问保存.段数 === null) return;"); // 守：已暂停（及读不出本机）时点它不开始传，只收起
  expect(先).toContain("void 接着传暂存({ 录音: d.id })"); // 不从旧列表里找；行为见 1213a-r4.ui
  expect(草稿条.match(/onClick=\{\(\) => void 请保存\(d\)\} data-testid="crec-save-left"/g)?.length).toBe(2); // 开关开 / 关两处都走先问
  const i = 草稿条.indexOf("const 请保存");
  expect(草稿条.slice(i, i + 400)).toContain("await 重读(d.id)");
  expect(草稿条).toContain("await 别窗在录(d.id)");
});

it("「丢掉」先确认（和「删掉」同一写法）；续传完说「最后一小段没存上」", () => {
  expect(草稿条).toContain('onClick={() => set问丢(g.录音)} data-testid="crec-local-drop"');
  expect(草稿条).toContain("丢掉后这台设备上没传的片就没了，不能恢复");
  expect(草稿条).toContain('className="pd-del-band"');
  expect(草稿条).toContain('set话说(`${尾 ?? "最后一小段没存上"}，时长可能偏短`)'); // 估得出丢了多少就说多少（尾丢话），估不出照旧这句
  expect(草稿条).toContain("说漏了(g.录音)");
  expect(草稿条).toContain("说漏了(d.id)");
});

it("面板：新的一段开始复位「存不下」；录着占 Web Lock", () => {
  const i = 面板.indexOf("set存不下(false);");
  expect(i).toBeGreaterThan(0);
  expect(i).toBeLessThan(面板.indexOf("建片队列({ 令牌, 每秒字节, 变了: ")); // 守：先复位「存不下」，再建这一段的队列（队列现在多带幂等号，其余不变）
  expect(面板).toContain("占录音锁(x.id)");
});

// 「接着传失败后行还在 / 去掉」改成行为用例，见 tests/ent-coach-rec-1213a-r4.ui.test.ts（网关 413、本应用明说不行后行都还在（T-0871）、先接着传列表为空照样传）

it("面板的锁跟着这一次录音走：收尾真正结束才放；锁后到手、面板先关的到手即放；不再在 阶 = 空 或卸载时抢先放", () => {
  expect(readFileSync("src/components/CoachRecorder/rec-once.ts", "utf8")).toContain("const 放这次锁 = (x: 一次)");
  expect(面板).toMatch(/try \{\s*await 收尾内\(x, 怎么\);\s*\} finally \{\s*放这次锁\(x\)/);
  expect(面板).toMatch(/if \(!本 \|\| 本\.完了\) \{ 放\(\); return; \}/);
  expect(面板).not.toContain("放锁.current");
  // 开录抛错那条路：不在 catch 里抢先放，放在 drop / finish 那段 then 的 finally 里；时序见 1213a-r4.ui 行为用例
  expect(面板).not.toMatch(/这次\.current = null;\s*放这次锁\(x\);/);
});
