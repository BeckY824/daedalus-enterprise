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
    import FollowAttachments from '@/components/FollowAttachments';import AsrCard from '@/app/(app)/settings/AsrCard';import {记下停用清理} from '@/lib/enterprise/rec-pending-words';
    window.__render=(p)=>{ Object.assign(document.documentElement.dataset,{packsOff:p.没装??'',packsPaused:p.停付费??''}); 记下停用清理(!!p.停); let 概=p.概况;
      window.__act=(名,值,第二)=>{ if(名==='读转写设置')return 概; if(名==='设沟通录音开关')概={...概,沟通:{...概.沟通,开:值}}; if(名==='设沟通录音保留天'&&p.要删&&第二!==p.要删)return {ok:false,error:'要先确认',要删:p.要删}; if(名==='设沟通录音保留天')概={...概,沟通:{...概.沟通,保留天:值}}; return {ok:true,概况:概}; };
      window.__取=[]; window.fetch=async(u,o)=>{ if(!String(u).includes('/api/coach-rec/'))return new Response('{}'); window.__取.push((o?.method??'GET')+' '+u); return new Response(JSON.stringify(String(u).endsWith('/status')?{ok:true,录音:p.录音??{转写:'说话人1：编造的转写'}}:{ok:true})); };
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
      expect(await 块.innerText()).toContain("0:00 / 2:05");
      expect(await 块.locator("audio").getAttribute("src")).toBe("/api/coach-rec/r1/audio");
      await 块.getByRole("button", { name: "看文字" }).click();
      expect(await page.getByTestId("follow-rec-text").innerText()).toContain("编造的转写");
      await 块.getByRole("button", { name: "沟通录音 的更多操作" }).click();
      await page.getByRole("menuitem", { name: "删除" }).click();
      await expect.poll(() => 块.locator(".inlc-q").innerText()).toContain("删了找不回来");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await 块.locator(".inlc-yes").click();
      await expect.poll(() => 块.count()).toBe(0);
      expect(await page.evaluate(() => (window as unknown as { __取: string[] }).__取)).toEqual(["GET /api/coach-rec/r1/status", "POST /api/coach-rec/r1/abandon"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("删录音的确认话和实际一致：只删声音，不说删转写文字", async () => {
    const { page } = await 起({ 件们: [录] }, 390);
    try {
      await page.getByRole("button", { name: "沟通录音 的更多操作" }).click();
      await page.getByRole("menuitem", { name: "删除" }).click();
      await expect.poll(() => page.locator(".inlc-q").innerText()).toBe("删掉这条录音？删了找不回来，沟通记录留着");
      expect(await page.locator(".inlc-q").innerText()).not.toContain("转写文字");
    } finally { await page.close(); }
  });
  it("声音到期：不出播放条，写明文字保留、还能看；不能删的人没有删钮", async () => {
    const { page } = await 起({ 件们: [{ ...录, 可删: undefined, 有文件: false, 录音: { 时长毫秒: null, 声音已删: true } }] });
    try {
      const 块 = page.getByTestId("follow-recording");
      expect(await 块.innerText()).toContain("录音已到期删除，文字保留");
      expect(await 块.locator("audio").count()).toBe(0);
      expect(await 块.getByRole("button", { name: /删掉|更多操作/ }).count()).toBe(0);
      expect(await 块.getByRole("button", { name: "看文字" }).count()).toBe(1);
    } finally { await page.close(); }
  });
  it("没转成文字和没有转写文字分开写", async () => {
    for (const [没转成, 话] of [[true, "没转成文字"], [false, "没有转写文字"]] as const) {
      const { page } = await 起({ 件们: [录], 录音: { 转写: null, 没转成 } });
      try {
        await page.getByRole("button", { name: "看文字" }).click();
        await expect.poll(() => page.getByTestId("follow-recording").innerText()).toContain(话);
      } finally { await page.close(); }
    }
  });
  it("教练没装：以前的录音只列名字，没有播放条、看文字、删钮，别的附件照旧", async () => {
    const 到期 = { ...录, id: "r2", name: "到期录音", 有文件: false, 录音: { 时长毫秒: null, 声音已删: true } };
    const { page, errors } = await 起({ 件们: [录, 到期, 普通], 没装: "教练" }, 390);
    try {
      const 块们 = page.getByTestId("follow-recording");
      expect((await 块们.allInnerTexts()).map((x) => x.trim())).toEqual(["沟通录音 · 2 分 5 秒", "到期录音"]);
      expect(await 块们.getByRole("button").count()).toBe(0);
      expect(await page.locator("audio").getAttribute("src")).toBe("/api/attachments/a1");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("教练停付费（装着）：照样能听、看文字", async () => {
    const { page } = await 起({ 件们: [录], 停付费: "教练" });
    try {
      const 块 = page.getByTestId("follow-recording");
      expect(await 块.locator("audio").getAttribute("src")).toBe("/api/coach-rec/r1/audio");
      await 块.getByRole("button", { name: "看文字" }).click();
      expect(await page.getByTestId("follow-rec-text").innerText()).toContain("编造的转写");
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

describe("录音播放条（UI-1229）", () => {
  const 长名 = { ...普通, name: "编造的很长很长的通话录音文件名称用来看省略号效果.m4a", 可删: "总" };
  it("一行摆齐：没有浏览器自带播放条；下载、删除收进「⋯」，删除排最后；倍速轮着换；不预拉文件", async () => {
    const { page, errors } = await 起({ 件们: [长名] });
    try {
      const 条 = page.getByTestId("audio-player");
      expect(await 条.locator("audio").evaluate((a: HTMLAudioElement) => [a.controls, a.preload])).toEqual([false, "none"]);
      expect(await 条.innerText()).toContain("0:00 / —");
      const 中线 = await 条.locator(".aplay-row > :is(.aplay-go, .aplay-name, .aplay-bar, .aplay-time, .aplay-rate, .inlc)").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
      expect(中线).toHaveLength(6);
      expect(Math.max(...中线) - Math.min(...中线)).toBeLessThanOrEqual(2);
      const 钮 = 条.locator(".aplay-rate"), 原宽 = (await 钮.boundingBox())!.width;
      for (const 倍 of ["1.5 倍", "2 倍", "1 倍"]) {
        await 钮.click();
        expect(await 钮.innerText()).toBe(倍);
        const 框 = (await 钮.boundingBox())!;
        expect([框.height, 框.width], `${倍} 不折行、钮宽不变`).toEqual([32, 原宽]);
      }
      await 条.getByRole("button", { name: /的更多操作$/ }).click();
      expect(await page.getByRole("menuitem").allInnerTexts()).toEqual(["下载", "删除"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("390 宽：文件名单独一行、长了省略，其余在下一行，不横滚", async () => {
    const { page } = await 起({ 件们: [{ ...长名, name: `${"编造的很长的通话录音文件名称".repeat(4)}.m4a` }] }, 390);
    try {
      const 名 = (await page.locator(".aplay-name").boundingBox())!, 钮 = (await page.locator(".aplay-go").boundingBox())!, 更 = (await page.locator(".aplay-row > .inlc").boundingBox())!;
      expect(名.y + 名.height).toBeLessThanOrEqual(钮.y);
      expect(Math.abs(钮.y + 钮.height / 2 - (更.y + 更.height / 2))).toBeLessThanOrEqual(2);
      expect(await page.locator(".aplay-name").evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await page.locator(".aplay-rate").click();
      expect((await page.locator(".aplay-rate").boundingBox())!.height).toBe(32);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    } finally { await page.close(); }
  });
  it("有时长的：进度条左右键各走 5 秒；一条开始放，别条收到暂停", async () => {
    const { page } = await 起({ 件们: [录, 普通] });
    try {
      const 条 = page.getByTestId("follow-recording").getByTestId("audio-player");
      await 条.locator(".aplay-bar").focus();
      await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowLeft");
      await expect.poll(() => 条.locator(".aplay-time").innerText()).toBe("0:05 / 2:05");
      const 停了 = await page.evaluate(() => {
        const 们 = [...document.querySelectorAll("audio")];
        const 停: number[] = [];
        们.forEach((a, i) => { a.pause = () => { 停.push(i); }; });
        们[0]!.dispatchEvent(new Event("play"));
        return 停;
      });
      expect(停了).toEqual([1]);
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
  it("390 宽：调小会删到声音先就地问，取消不存，确认才存", async () => {
    const { page, errors } = await 起({ 概况: 概况({ 沟通: { 开: true, 保留天: 60, 最长天: 180 } }), 要删: 3 }, 390);
    try {
      const 存们 = async () => (await 调用们(page)).filter(([n]) => n === "设沟通录音保留天").map(([, a]) => a);
      const 块 = page.getByTestId("asr-follow");
      await page.getByRole("spinbutton", { name: "沟通录音声音保留天数" }).fill("7");
      await page.getByRole("button", { name: "保存天数" }).click();
      await expect.poll(() => 块.locator(".inlc-q").innerText()).toBe("会删掉 3 段已超期的声音，删了找不回来，文字保留");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await 块.locator(".inlc-no").click();
      await expect.poll(() => 块.locator(".inlc-q").count()).toBe(0);
      expect(await 存们()).toEqual([[7]]);
      await page.getByRole("button", { name: "保存天数" }).click();
      await 块.locator(".inlc-yes").click();
      await expect.poll(存们).toEqual([[7], [7], [7, 3]]);
      await expect.poll(() => page.getByRole("button", { name: "保存天数" }).isDisabled()).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("空间满了那句：停用清理开着不写草稿到期自动删（发出的点评音频照删，仍写）", async () => {
    for (const 停 of [false, true]) {
      const { page } = await 起({ 停, 概况: 概况({ 存储: { 用了: 6 * GB, 剩: 20 * GB, 满了: true, 沟通用了: GB / 2, 沟通上限: GB, 沟通不能录: null } }) });
      try {
        const 字 = await page.getByTestId("asr-storage").innerText();
        expect(字).toContain("等过期的录音自动删");
        expect(字).toContain("音频 180 天");
        expect(字.includes("草稿 7 天")).toBe(!停);
      } finally { await page.close(); }
    }
  });
  it("开关打不开：原因直接写在开关下面", async () => {
    const { page } = await 起({ 概况: 概况({ 密钥: "未配置", ffmpeg: { ok: false, 话: "编造：没装 ffmpeg" } }) }, 390);
    try {
      const 们 = page.getByTestId("asr-why-off");
      expect(await 们.count()).toBe(2);
      for (const 话 of await 们.allInnerTexts()) { expect(话).toContain("打不开"); expect(话).toContain("语音识别的接入信息"); expect(话).toContain("录音处理组件"); expect(话).not.toMatch(/ffmpeg|密钥/); }
    } finally { await page.close(); }
  });
  it("密钥未配置 / 解不开 / 已配置：卡都画得出，打不开时原因写对应的话", async () => {
    for (const [密钥, 词] of [["未配置", "接入信息还没配好"], ["解不开", "接入信息读不出来"], ["已配置", null]] as const) {
      const { page, errors } = await 起({ 概况: 概况({ 密钥 }) }, 390);
      try {
        await page.getByRole("switch", { name: "沟通录音" }).waitFor();
        const 因 = await page.getByTestId("asr-why-off").allInnerTexts();
        if (词) expect(因[0]).toContain(词); else expect(因).toEqual([]);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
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
