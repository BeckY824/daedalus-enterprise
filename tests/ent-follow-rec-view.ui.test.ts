/** 沟通录音的界面（T-0519 单 3）：沟通上听、看文字、删；设置里的开关、保留天数、两行用量。真浏览器 + 真组件，接口和动作是假的 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
const GB = 1024 ** 3;
const 录 = { id: "r1", name: "沟通录音", mime: "audio/mp4", size: 9, 有文件: true, 可删: "总", 录音: { 时长毫秒: 125_000, 声音已删: false } };
const 普通 = { id: "a1", name: "旧录音.m4a", mime: "audio/mp4", size: 9, 有文件: true };
const 概况 = (x: object = {}) => ({ 开: false, 能改: true, 密钥: "已配置", 沟通: { 开: false, 保留天: 7, 最长天: 180 }, ffmpeg: { ok: true, 话: "正常" }, 配了地址: true, 交法: "切段", 上次测试: null, 转写失败: 0,
  存储: { 用了: 2 * GB, 剩: 20 * GB, 满了: false, 沟通用了: GB / 2, 沟通上限: GB, 沟通不能录: null }, ...x });
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import FollowAttachments from '@/components/FollowAttachments';import AsrCard from '@/app/(app)/settings/AsrCard';
    window.__render=(p)=>{ let 概=p.概况;
      window.__act=(名,值)=>{ if(名==='读转写设置')return 概; if(名==='设沟通录音开关')概={...概,沟通:{...概.沟通,开:值}}; if(名==='设沟通录音保留天')概={...概,沟通:{...概.沟通,保留天:值}}; return {ok:true,概况:概}; };
      window.__取=[]; window.fetch=async(u,o)=>{ if(!String(u).includes('/api/coach-rec/'))return new Response('{}'); window.__取.push((o?.method??'GET')+' '+u); return new Response(JSON.stringify(String(u).endsWith('/status')?{ok:true,录音:{转写:'说话人1：编造的转写'}}:{ok:true})); };
      createRoot(document.getElementById('root')).render(<ConfigProvider><App>{p.概况?<AsrCard/>:<FollowAttachments followUpId="f1" 附件={p.件们} 能传={false}/>}</App></ConfigProvider>); };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
const 起 = (props: object, 宽 = 1366) => 开页(browser, bundle, props, 宽);

describe("沟通上的录音", () => {
  it("390 宽：能放、看文字、删前说清，删走录音接口，不出横向滚动", async () => {
    const { page, errors } = await 起({ 件们: [录, 普通] }, 390);
    try {
      const 块 = page.getByTestId("follow-recording");
      expect(await 块.count()).toBe(1);
      expect(await 块.innerText()).toContain("2 分 5 秒");
      expect(await 块.locator("audio").getAttribute("src")).toBe("/api/coach-rec/r1/audio");
      await 块.getByRole("button", { name: "看文字" }).click();
      expect(await page.getByTestId("follow-rec-text").innerText()).toContain("编造的转写");
      await 块.getByRole("button", { name: "删掉 沟通录音" }).click();
      await expect.poll(() => 块.locator(".inlc-q").innerText()).toContain("删了找不回来");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await 块.locator(".inlc-yes").click();
      await expect.poll(() => 块.count()).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { __取: string[] }).__取)).toEqual(["GET /api/coach-rec/r1/status", "POST /api/coach-rec/r1/abandon"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("声音到期：不出播放条，写明文字保留、还能看；不能删的人没有删钮", async () => {
    const { page } = await 起({ 件们: [{ ...录, 可删: undefined, 有文件: false, 录音: { 时长毫秒: null, 声音已删: true } }] });
    try {
      const 块 = page.getByTestId("follow-recording");
      expect(await 块.innerText()).toContain("录音已到期删除，文字保留");
      expect(await 块.locator("audio").count()).toBe(0);
      expect(await 块.getByRole("button", { name: /删掉/ }).count()).toBe(0);
      expect(await 块.getByRole("button", { name: "看文字" }).count()).toBe(1);
    } finally { await page.close(); }
  });
  it("没有沟通录音：只有原来的附件", async () => {
    const { page } = await 起({ 件们: [普通] });
    try {
      expect(await page.getByTestId("follow-recording").count()).toBe(0);
      expect(await page.locator("audio").getAttribute("src")).toBe("/api/attachments/a1");
    } finally { await page.close(); }
  });
});

describe("设置", () => {
  it("390 宽：默认关、两行用量分开；开关、天数各走各的动作", async () => {
    const { page, errors } = await 起({ 概况: 概况() }, 390);
    try {
      const 开关 = page.getByRole("switch", { name: "沟通录音" });
      expect(await 开关.getAttribute("aria-checked")).toBe("false");
      expect(await page.getByTestId("asr-storage").innerText()).toContain("点评录音占 2.0GB");
      expect(await page.getByTestId("asr-follow-storage").innerText()).toContain("沟通录音占 512MB（上限 1.0GB");
      await 开关.click();
      await expect.poll(() => 开关.getAttribute("aria-checked")).toBe("true");
      await page.getByRole("spinbutton", { name: "沟通录音声音保留天数" }).fill("30");
      await page.getByRole("button", { name: "保存天数" }).click();
      await expect.poll(async () => (await 调用们(page)).filter(([n]) => n.startsWith("设"))).toEqual([["设沟通录音开关", [true]], ["设沟通录音保留天", [30]]]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("天数的值坏了写明要重设；不能改的人全灰", async () => {
    const { page } = await 起({ 概况: 概况({ 能改: false, 沟通: { 开: true, 保留天: null, 最长天: 180 } }) });
    try {
      expect(await page.getByTestId("asr-follow").innerText()).toContain("设置值不对，请重设");
      expect(await page.getByRole("switch", { name: "沟通录音" }).isDisabled()).toBe(true);
      expect(await page.getByRole("spinbutton", { name: "沟通录音声音保留天数" }).isDisabled()).toBe(true);
      expect(await page.getByRole("button", { name: "保存天数" }).isDisabled()).toBe(true);
    } finally { await page.close(); }
  });
});
