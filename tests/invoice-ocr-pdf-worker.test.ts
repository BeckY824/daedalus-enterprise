/**
 * 发票 PDF 解析线程：坏文件不卡主进程、到时掐得断、掐完下一张正常票还能认。
 * 嵌套表单 / 文字炸弹 / 多张大图 / 压缩炸弹都是自己造的（几百 KB 的文件解开要几百 MB 到几 GB）。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { 备好解析线程, 嵌套表单PDF, 文字炸弹PDF, 大图PDF, 压缩炸弹PDF } from "./helpers/invoice-pdf-worker";
import { 开PDF, 发票文件错, 解析占着吗 } from "@/lib/invoice-ocr/pdf";

beforeAll(async () => { await 备好解析线程(); }, 60_000);

/** 跑 fn 的同时，主线程每 20 毫秒打一次点：量最长的一次间隔（主线程被卡住就会很大） */
async function 量主线程间隔<T>(fn: () => Promise<T>): Promise<{ 值: T; 最长间隔: number }> {
  let 上次 = performance.now();
  let 最长 = 0;
  const 表 = setInterval(() => { const n = performance.now(); 最长 = Math.max(最长, n - 上次); 上次 = n; }, 20);
  try { return { 值: await fn(), 最长间隔: 最长 }; } finally { clearInterval(表); }
}

const 取字全 = async (pdf: Uint8Array, 毫秒?: number) => { const f = await 开PDF(pdf, 毫秒); try { return await f.取字(); } finally { f.关(); } };
const 正常票 = () => 文字炸弹PDF(3);

describe("坏 PDF 不卡主进程", () => {
  it("嵌套表单 PDF（19 层、每层调下一层两次）：限时内返回超时 / 失败，期间主线程定时器照常响，之后正常票还能认", async () => {
    const 文件 = 嵌套表单PDF(19);
    const t0 = performance.now();
    const { 值, 最长间隔 } = await 量主线程间隔(async () => {
      try { return await 取字全(文件, 2000); } catch (e) { return e; }
    });
    const 用时 = performance.now() - t0;
    // 要么掐掉（超时 / 失败），要么真算完了：都不许拖过限时太多
    if (值 instanceof 发票文件错) expect(["超时", "超量", "解析失败"]).toContain(值.码);
    expect(用时).toBeLessThan(2000 + 1500);
    expect(最长间隔).toBeLessThan(500);
    expect(解析占着吗()).toBe(false);
    expect((await 取字全(正常票())).length).toBe(3);
  }, 30_000);

  it("文字炸弹（5 万条文字）：只读到上限就停，不读完", async () => {
    const 块们 = await 取字全(文字炸弹PDF(50_000), 8000);
    expect(块们.length).toBeGreaterThan(0);
    expect(块们.length).toBeLessThanOrEqual(20_000);
  }, 30_000);

  it("4 张 6000×6000 的图：解码前就拒（不取图、不涨内存），之后正常票还能认", async () => {
    const f = await 开PDF(大图PDF(4, 6000, 6000), 8000);
    try { expect(await f.取图()).toBeNull(); } finally { f.关(); }
    expect((await 取字全(正常票())).length).toBe(3);
  }, 30_000);

  it("压缩炸弹（几 MB 压缩数据、连压两层，解开约 600 MB）：到内存线 / 到时前掐断，之后正常票还能认", async () => {
    const 炸弹 = 压缩炸弹PDF(600 * 1024 * 1024); // 造文件本身要同步压缩，放在量之前
    const t0 = performance.now();
    const { 值, 最长间隔 } = await 量主线程间隔(async () => {
      try { return await 取字全(炸弹, 6000); } catch (e) { return e; }
    });
    expect(performance.now() - t0).toBeLessThan(6000 + 1500);
    if (值 instanceof 发票文件错) expect(["超时", "超量", "解析失败"]).toContain(值.码);
    expect(最长间隔).toBeLessThan(500);
    expect(解析占着吗()).toBe(false);
    expect((await 取字全(正常票())).length).toBe(3);
  }, 60_000);
});

describe("同时只跑 1 个", () => {
  it("第一个没关时第二个直接 忙（按没认出回），关了就能再开", async () => {
    const 甲 = await 开PDF(正常票());
    await expect(开PDF(正常票())).rejects.toMatchObject({ 码: "忙" });
    甲.关();
    const 乙 = await 开PDF(正常票());
    乙.关();
  });
  it("坏文件开不了也把位置还回来", async () => {
    await expect(开PDF(new TextEncoder().encode("%PDF-1.4 not a pdf"))).rejects.toBeInstanceOf(发票文件错);
    expect(解析占着吗()).toBe(false);
  });
});
