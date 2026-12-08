/**
 * F-071：飞书原生录到 duration 上限（10 分钟）飞书自己先停、先触发 onStop，此后 停() 才来。
 * 原来这条被丢（「没在录」），最长的录音恰好丢；现在先读下来留着，停() 交出去。不开浏览器、不连库（假管理器 + 假 window.tt）
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { 包飞书管理器, 飞书录坏过, 忘掉飞书准备 } from "@/components/CoachRecorder/feishu-recorder";

type 停回调 = (r: { tempFilePath?: string }) => void;
let 停回调们: 停回调[] = [];
let 读次数 = 0;
let 读不回 = false;

beforeEach(() => {
  忘掉飞书准备();
  停回调们 = [];
  读次数 = 0;
  读不回 = false;
  停次数 = 0;
  (globalThis as unknown as { window: unknown }).window = {
    tt: { getFileSystemManager: () => ({ readFile: (o: { success: (r: { data: ArrayBuffer }) => void }) => { 读次数++; if (读不回) return; o.success({ data: new ArrayBuffer(777) }); } }) },
  };
});
afterEach(() => { delete (globalThis as unknown as { window?: unknown }).window; vi.useRealTimers(); });

let 停次数 = 0;
const 管理器 = (on停?: () => void) => ({
  start: () => {},
  stop: () => { 停次数++; on停?.(); },
  onStop: (f: 停回调) => { 停回调们.push(f); },
});

it("飞书先停（到上限）、之后才调 停()：文件不丢，字节和格式交出来", async () => {
  const r = 包飞书管理器(管理器());
  r.开始({});
  停回调们[0]({ tempFilePath: "ttfile://temp/long.aac" }); // 飞书自己到 10 分钟停了
  const 段 = await r.停();
  expect(段.数据.byteLength).toBe(777);
  expect(段.格式).toBe("aac");
  expect(读次数).toBe(1);
});

it("飞书先停但没给文件路径：停() 报错（界面走「飞书录音出错」那条），不是静默", async () => {
  const r = 包飞书管理器(管理器());
  r.开始({});
  停回调们[0]({});
  await expect(r.停()).rejects.toThrow("飞书没给录音文件");
});

it("平常松手：先调 停()、飞书再回 onStop，照旧读文件交出去", async () => {
  const r = 包飞书管理器(管理器(() => setTimeout(() => 停回调们[0]({ tempFilePath: "ttfile://temp/a.aac" }), 0)));
  r.开始({});
  const 段 = await r.停();
  expect(段.数据.byteLength).toBe(777);
  expect(读次数).toBe(1);
});

it("取消后飞书回的 onStop 不读文件", async () => {
  const r = 包飞书管理器(管理器(() => setTimeout(() => 停回调们[0]({ tempFilePath: "ttfile://temp/a.aac" }), 0)));
  r.开始({});
  r.取消();
  await new Promise((ok) => setTimeout(ok, 5));
  expect(读次数).toBe(0);
});

it("飞书先停、读文件一直不回：30 秒后 停() 报「飞书没回录音文件」，不会一直卡着", async () => {
  vi.useFakeTimers();
  读不回 = true;
  const r = 包飞书管理器(管理器());
  r.开始({});
  停回调们[0]({ tempFilePath: "ttfile://temp/long.aac" });
  const 结果 = r.停().then(() => "ok", (e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await 结果).toBe("飞书没回录音文件");
  expect(飞书录坏过()).toBe(true);
});

it("飞书已先停后取消：不再调 m.stop()，也不标「飞书录坏了」，之后能重新开始", async () => {
  const r = 包飞书管理器(管理器());
  r.开始({});
  停回调们[0]({ tempFilePath: "ttfile://temp/long.aac" });
  const 前 = 停次数;
  r.取消();
  expect(停次数).toBe(前);
  expect(飞书录坏过()).toBe(false);
  await expect(r.停()).rejects.toThrow("没在录");
});
