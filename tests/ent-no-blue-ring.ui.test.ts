/**
 * T-0901 返修：真 antd 配置 + 全站样式，在真浏览器里量「选中的按钮、AI 浮窗、原生输入框、上传框、水波」都不画蓝框；正在打字的框细边照旧。
 * Chromium 必跑；本机装了 WebKit 就一起跑（没装跳过，不为它下载）
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { chromium, webkit, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { 读全局样式, 读样式文件, 源 } from "./css-read";

const 走 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 走(path.join(d, e.name)) : e.name.endsWith(".css") ? [path.join(d, e.name)] : []));
const 样式 = [读全局样式(), 读样式文件("dark.css"), 读样式文件("antd-dark.css"), ...["app/(app)", "components"].flatMap((d) => 走(path.join(源, d))).map((f) => fs.readFileSync(f, "utf8"))].join("\n");
const 库 = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), "Library/Caches/ms-playwright");
const 苹果 = fs.existsSync(库) ? fs.readdirSync(库).filter((x) => /^webkit-\d+$/.test(x)).map((x) => path.join(库, x, "pw_run.sh")).find((x) => fs.existsSync(x)) : undefined;

let 包 = "";
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import AntdConfig from '@/components/AntdConfig';
    import {Button,Form,Input,Modal,Space,Upload} from 'antd';import {顺排下次跟进} from '@/app/(app)/customers/[id]/NextPlanPick';
    function 排(){const [form]=Form.useForm();return <Form form={form}><顺排下次跟进 form={form} 选={3} 改了={()=>{}}/></Form>}
    const 场=()=><AntdConfig><div style={{width:760,display:'grid',gap:12,padding:20}}>
      <Space wrap><Button id='plain'>没选</Button><Button id='sel' type='primary' ghost aria-pressed>选中</Button><Button id='bin' className='pool-bin' aria-pressed='true'>回收站那颗</Button>
        <Button id='dis' type='primary' ghost disabled>不可点</Button><Button id='red' type='primary' danger ghost>危险</Button><Button id='pri' type='primary'>主要</Button></Space>
      <排/>
      <Space wrap><button className='inv-formula-pill' id='pill'>公式说明</button><Button size='small' className='inv-mark' id='mark'>标为已开票</Button><button className='rec-chip rec-chip-main' id='chip'>起草</button></Space>
      <div className='receive-cal-grid' style={{width:300}}>{[1,2,3].map(i=><button key={i} type='button' className='receive-cal-day' data-on={i<3?'1':'0'}>{i}</button>)}</div>
      <div className='dock dock-float' id='dock' style={{position:'static',transform:'none',translate:'none',margin:0,width:400,height:'auto'}}><div className='dock-h dock-float-h'>AI</div><div className='dock-body cli-narrow'><div className='cli-col'><div className='cli-composer'><div className='cli-input cli-input-rich' id='ask-box'><textarea id='ask' aria-label='问'/><button id='ask-btn' className='cli-link'>附件</button></div></div></div></div></div>
      <div className='rec-composer' id='memo-box'><Input.TextArea id='memo'/><Button id='memo-btn' size='small'>直接记</Button></div>
      <div className='rec-composer' id='q-box'><Input id='q' variant='borderless' suffix={<Button id='q-btn' size='small'>问</Button>}/></div>
      <Input id='std' placeholder='antd 输入框'/>
      <div className='rs-pick'><input className='raw' placeholder='背调'/></div><div className='rs-save'><div className='rs-save-row'><input className='raw' placeholder='背调存客户'/></div></div><input className='raw cp-input' placeholder='搜话术'/><div className='receive-leave'><input className='raw' type='date'/></div>
      <div className='att-panel'><Upload.Dragger beforeUpload={()=>false}>附件拖到这里</Upload.Dragger></div>
      <div id='imp'><Upload.Dragger beforeUpload={()=>false}>表格拖到这里</Upload.Dragger></div>
      <div className='cd-person'><button className='cd-row' id='row0'>没展开</button></div><div className='cd-person on'><button className='cd-row' id='row1'>展开</button><div className='cd-detail'>内容</div></div>
    </div></AntdConfig>;
    window.__问=()=>Modal.confirm({title:'问一句',okText:'好',cancelText:'先不',onOk:()=>new Promise(()=>{})});
    createRoot(document.getElementById('root')).render(<场/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
}, 120_000);

/** 画面上的蓝框：outline、四边边框（和底同色的实心不算框）、不带位移的影 */
const 装 = () => {
  const 笔 = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const 点 = (c: string) => { 笔.clearRect(0, 0, 1, 1); 笔.fillStyle = "#000"; 笔.fillStyle = c; 笔.fillRect(0, 0, 1, 1); return [...笔.getImageData(0, 0, 1, 1).data]; };
  const 蓝 = (c: string) => { const [r, g, b, a] = 点(c); return a > 12 && b > r + 30 && b >= g; };
  const w = window as unknown as Record<string, unknown>;
  w.__蓝 = 蓝;
  // 12-26「小筛选黑字加框」：回收站按下那颗、起草这颗带里面那圈 --ring-chip，是定好的样子；只放过这两颗、且影恰好是它
  const 量 = document.createElement("span"); 量.style.boxShadow = "var(--ring-chip)"; document.body.append(量); const 圈 = getComputedStyle(量).boxShadow; 量.remove();
  w.__扫 = () => {
    const 出: string[] = [];
    for (const e of document.querySelectorAll("body *")) {
      const s = getComputedStyle(e), b = e.getBoundingClientRect();
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.02 || !b.width || !b.height) continue;
      const 名 = `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}.${(e.getAttribute("class") ?? "").replace(/css-\S+/g, "").trim().split(/\s+/).slice(0, 3).join(".")}`;
      if (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) 出.push(`${名} outline`);
      if (!(e.matches("#bin, #chip, .receive-cal-day[data-on='1']") && s.boxShadow === 圈)) for (const m of s.boxShadow.matchAll(/((?:rgba?|color|oklab)\([^)]*\)) 0px 0px ([\d.]+)px ([\d.]+)px/g)) if (Number(m[2]) + Number(m[3]) > 0 && 蓝(m[1])) 出.push(`${名} 影`);
      if ((["Top", "Right", "Bottom", "Left"] as const).every((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== "none" && 蓝(s[`border${k}Color`])) && s.borderTopColor !== s.backgroundColor) 出.push(`${名} 边`);
    }
    return 出;
  };
};
type 样 = { 底: string; 边: string; 字: string; 影: string; 廓: string };
const 看 = (p: Page, s: string) => p.locator(s).first().evaluate((e) => { const c = getComputedStyle(e); return { 底: c.backgroundColor, 边: c.borderTopColor, 字: c.color, 影: c.boxShadow, 廓: c.outlineStyle }; }) as Promise<样>;
const 扫 = (p: Page) => p.evaluate(() => (window as unknown as { __扫: () => string[] }).__扫());
const 透明 = "rgba(0, 0, 0, 0)";

for (const [器, 开] of [["Chromium", () => chromium.launch()], ["WebKit", () => webkit.launch({ executablePath: 苹果 })]] as [string, () => Promise<Browser>][]) describe.skipIf(器 === "WebKit" && !苹果)(`T-0901 返修 ${器}`, () => {
  let browser: Browser;
  beforeAll(async () => { browser = await 开(); }, 60_000);
  afterAll(async () => { await browser?.close(); });
  for (const 深 of [false, true]) {
    const 用 = (名: string, f: (p: Page) => Promise<void>) => it(`${深 ? "深色" : "浅色"}：${名}`, async () => {
      const p = await browser.newPage({ viewport: { width: 800, height: 1300 } }); p.setDefaultTimeout(5000);
      try {
        await p.route("http://ring.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
        await p.goto("http://ring.test/"); await p.addStyleTag({ content: 样式 });
        await p.addStyleTag({ content: "*,*::before,*::after{transition:none!important}" });
        if (深) await p.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
        await p.addScriptTag({ content: 包 }); await p.locator("#row1").waitFor(); await p.evaluate(装);
        await f(p);
      } finally { await p.close(); }
    }, 60_000);
    const 图 = async (p: Page, 名: string) => { if (process.env.T0901_SHOT) await p.screenshot({ path: `${process.env.T0901_SHOT}-${器}-${深 ? "深" : "浅"}-${名}.png` }); };

    用("什么都没碰时一处蓝框都没有；选中 = 浅底、透明边、深蓝字；公海回收站那颗是黑字加框", async (p) => {
      await 图(p, "静态");
      expect(await 扫(p)).toEqual([]);
      const 准 = await 看(p, "#sel");
      const 圈 = await p.evaluate(() => { const s = document.createElement("span"); s.style.boxShadow = "var(--ring-chip)"; s.style.color = "var(--ink)"; document.body.append(s); const c = getComputedStyle(s); const r = { 影: c.boxShadow, 字: c.color }; s.remove(); return r; });
      expect(圈.影).toContain("inset");
      expect(await 看(p, "#bin")).toMatchObject({ 边: 透明, 影: 圈.影, 字: 圈.字 });
      for (const s of ["[data-testid=fu-next-plan] [aria-pressed=true]"]) expect(await 看(p, s), s).toMatchObject({ 底: 准.底, 边: 透明, 字: 准.字 });
      expect((await 看(p, "#plain")).底).not.toBe(准.底);
      expect(await 看(p, ".receive-cal-day[data-on='1']")).toMatchObject({ 底: 透明, 边: 透明, 影: 圈.影 });
      expect((await 看(p, "#row1")).底).not.toBe((await 看(p, "#row0")).底);
    });
    用("幽灵按钮平时 / 悬停 / 按下 / 禁用分得清；能点的没有边，禁用只留细线边、不铺灰底；红色危险类照旧", async (p) => {
      const 平 = await 看(p, "#sel"), 禁 = await 看(p, "#dis");
      await p.hover("#sel"); const 悬 = await 看(p, "#sel");
      await p.mouse.down(); const 按 = await 看(p, "#sel"); await 图(p, "按下"); await p.mouse.up();
      expect(new Set([平, 悬, 按, 禁].map((x) => x.底)).size).toBe(4);
      const 细线 = await p.evaluate(() => { const s = document.createElement("span"); s.style.color = "var(--line)"; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
      expect([平, 悬, 按].map((x) => x.边)).toEqual([透明, 透明, 透明]);
      // 12-25「灰底钮全站换掉」（styles/12-antd-skin.css）：禁用 = 透明底 + --line 细边 + 淡字
      expect({ 底: 禁.底, 边: 禁.边 }).toEqual({ 底: 透明, 边: 细线 });
      expect(禁.字).not.toBe(平.字);
      const 红 = await 看(p, "#red");
      expect(红.底).toBe(透明); expect(红.边).toBe(红.字);
      expect(await p.evaluate((c) => (window as unknown as { __蓝: (c: string) => boolean }).__蓝(c), 红.边)).toBe(false);
    });
    用("AI 浮窗、记一笔：打字时细边只在输入框上；点框里的按钮没有框", async (p) => {
      await p.click("#ask"); await p.keyboard.type("abc"); await 图(p, "浮窗打字");
      expect(new Set((await 扫(p)).map((x) => x.split(".")[0]))).toEqual(new Set(["div#ask-box"]));
      await p.click("#ask-btn"); await p.locator("#ask-btn").focus(); await 图(p, "浮窗点附件");
      expect(await 扫(p)).toEqual([]);
      await p.click("#memo"); expect((await 扫(p)).filter((x) => !x.includes("#memo."))).toEqual([]);
      expect((await 扫(p)).length).toBeGreaterThan(0);
      await p.locator("#memo-btn").focus(); expect(await 扫(p)).toEqual([]);
      await p.click("#q"); expect(new Set((await 扫(p)).map((x) => x.split(" ")[0]))).toEqual(new Set(["div#q-box.rec-composer"]));
      await p.locator("#q-btn").focus(); expect(await 扫(p)).toEqual([]);
    });
    用("原生输入框打字时和 antd 输入框同一道细边，不露浏览器自带的框", async (p) => {
      await p.locator("#std").focus(); const 准 = await 看(p, "#std");
      const 们 = p.locator("input.raw"); expect(await 们.count()).toBe(4);
      for (let i = 0; i < 4; i++) {
        await 们.nth(i).focus(); if (!i) await 图(p, "原生输入框");
        const c = await 们.nth(i).evaluate((e) => { const s = getComputedStyle(e); return { 边: s.borderTopColor, 影: s.boxShadow, 廓: s.outlineStyle }; });
        expect(c, String(i)).toEqual({ 边: 准.边, 影: 准.影, 廓: "none" });
      }
    });
    用("上传框：悬停不变蓝，真拖着文件才变", async (p) => {
      for (const s of [".att-panel .ant-upload-drag", "#imp .ant-upload-drag"]) {
        await p.hover(s); await 图(p, "上传悬停");
        expect(await 扫(p), s).toEqual([]);
        await p.locator(`${s} .ant-upload-btn`).evaluate((e) => { const d = new DataTransfer(); e.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: d })); });
        await expect.poll(async () => (await 扫(p)).some((x) => x.includes("ant-upload-drag"))).toBe(true);
        await p.locator(`${s} .ant-upload-btn`).evaluate((e) => { e.dispatchEvent(new DragEvent("dragleave", { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })); });
        await expect.poll(() => 扫(p)).toEqual([]);
      }
    });
    用("点按钮没有水波节点残留；直接弹的确认框也没有，它的取消钮悬停、按下不描蓝边", async (p) => {
      const 波 = () => p.locator(".ant-wave").count();
      for (let i = 0; i < 5; i++) { await p.click("#pri"); await p.waitForTimeout(60); }
      expect(await 波()).toBe(0);
      await p.evaluate(() => (window as unknown as { __问: () => void }).__问());
      const 消 = p.locator(".ant-modal-confirm-btns .ant-btn").first(); await 消.waitFor();
      await 消.hover(); expect(await 扫(p)).toEqual([]);
      await p.mouse.down(); expect(await 扫(p)).toEqual([]); await p.mouse.move(790, 1290); await p.mouse.up();
      await p.locator(".ant-modal-confirm-btns .ant-btn").nth(1).click(); await p.waitForTimeout(60);
      expect(await 波()).toBe(0);
    });
  }
  it.skipIf(器 === "WebKit")("手机上点按钮、链接不闪浅蓝", async () => {
    const c = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 800 } });
    try {
      const p = await c.newPage(); await p.setContent("<button>甲</button><a href='#x'>乙</a>"); await p.addStyleTag({ content: 样式 });
      expect(await p.evaluate(() => ["button", "a"].map((s) => getComputedStyle(document.querySelector(s)!).getPropertyValue("-webkit-tap-highlight-color")))).toEqual([透明, 透明]);
    } finally { await c.close(); }
  });
});
