/**
 * UI-1226 看图修（巳四）：手机「记一条」往下滚收起、往上滚或到底出来；手机首页顶部几条同左边同宽、放不下折行。
 * 真组件、真浏览器、真滚动真点击，数据编造。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser, 包: string;
const 页样式 = readFileSync(path.resolve("src/app/(app)/projects/[id]/timeline.css"), "utf8");
const plugin: Plugin = { name: "kantu-si4", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  stub(/(^|\/)project-process-actions$/, "export const 改项目进程Action=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = "window.process={env:{}};\n" + (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,Button} from 'antd';
      import {PhoneGlance} from '@/app/(app)/projects/[id]/Timeline';
      import ReceiveStatusLine from '@/app/(app)/dashboard/ReceiveStatusLine';
      import HomeDots from '@/app/(app)/dashboard/HomeDots';
      import HomeSummary from '@/app/(app)/dashboard/HomeSummary';
      import GiveUpHomeTodo from '@/app/(app)/dashboard/GiveUpHomeTodo';
      import AssignEtaLine from '@/app/(app)/dashboard/AssignEtaLine';
      const 根=()=>createRoot(document.getElementById('root'));
      window.__钮=()=>根().render(<App>
        <div style={{height:1200}}/>
        <div style={{height:40}}><Button id="add" style={{marginLeft:16}} onClick={()=>{window.__添=(window.__添||0)+1}}>添加</Button></div>
        <div style={{height:1200}}/>
        <PhoneGlance 上次={null} 之后={null} 跳={()=>{}} 记={()=>{window.__记=(window.__记||0)+1}}/>
      </App>);
      const 取=async()=>({天:Array.from({length:28},(_,i)=>({日:'d'+i,档:i%5})),本周:2,上周同期:1});
      window.__首页=(话们)=>根().render(<App><div className="cli cli-empty"><div className="cli-ck">
        <div className="home-top"><ReceiveStatusLine 状态={{语气:'ok',短:'正常接收线索 · 夜间 22:00–08:30 免打扰',全:'说明'}}/><HomeDots 取={取}/></div>
        <div className="cli-ck-g"><div className="cli-col cli-frame">
          <HomeSummary 话们={话们}><GiveUpHomeTodo 们={[{projectId:'p1',name:'仓储管理套件华东区域二期扩建',接手于:'x',时限话:'还剩 3 天 超时自动转走',次:0}]}/></HomeSummary>
          <AssignEtaLine 轮到={{数:1,待补:0,放弃待补:0,人工待补:0,非日常:true}}/>
          <div className="cli-composer"><div className="cli-input cli-input-rich"><textarea/></div></div>
        </div></div>
      </div></div></App>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(reducedMotion: "reduce" | "no-preference" = "reduce"): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion }); page.setDefaultTimeout(5000);
  await page.route("http://si4.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0'><main style='padding:12px'><div id='root'></div></main>" }));
  await page.goto("http://si4.test");
  await page.addStyleTag({ content: 读全局样式() + "\n" + 页样式 });
  await page.addScriptTag({ content: 包 });
  return page;
}
const 滚到 = (page: Page, y: number) => page.evaluate((y) => new Promise<void>((ok) => { window.scrollTo(0, y); requestAnimationFrame(() => requestAnimationFrame(() => ok())); }), y);

it("390「记一条」：往下滚收起、不挡「添加」；往上滚、滚到底出来；键盘和读屏够得着；减少动态时不过渡", async () => {
  const page = await 开();
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__钮());
  const 钮 = page.getByRole("button", { name: "记一条" });
  await 钮.waitFor();
  const 透明 = () => 钮.evaluate((e) => getComputedStyle(e).opacity);
  expect(await 钮.evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration))).toBeLessThan(0.001);
  // 把「添加」滚到浮钮那个位置
  const 添 = (await page.locator("#add").boundingBox())!, f = (await 钮.boundingBox())!;
  await 滚到(page, Math.round(添.y + 添.height / 2 - (f.y + f.height / 2)));
  expect(await 透明()).toBe("0");
  await page.locator("#add").click();
  expect(await page.evaluate(() => (window as unknown as { __添?: number }).__添)).toBe(1);
  // 仍在无障碍树里，键盘走到就现身、能按
  await 钮.focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  expect(await 透明()).toBe("1");
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => (window as unknown as { __记?: number }).__记)).toBe(1);
  await 钮.blur();
  const 现位 = await page.evaluate(() => window.scrollY);
  await 滚到(page, 现位 - 40);
  expect(await 透明()).toBe("1");
  await 滚到(page, 现位 + 100);
  expect(await 透明()).toBe("0");
  await 滚到(page, 100_000);
  expect(await 透明()).toBe("1");
  await 钮.click();
  expect(await page.evaluate(() => (window as unknown as { __记?: number }).__记)).toBe(2);
  await page.close();
});

it("390 首页顶部几条：同左边、同宽，字放不下折行不截；「去跟进」点得到", async () => {
  for (const 话们 of [[], ["有 3 条交接待你确认，确认之后才归到你名下", "还剩 2 天要补下一步，过期自动转走"]]) {
    const page = await 开();
    await page.evaluate((x) => (window as unknown as Record<string, (x: string[]) => void>).__首页(x), 话们);
    await page.locator(".home-dots").waitFor();
    const 条 = [".home-receive-status > .sc-status", ".home-dots", ".cli-frame > .sc-status", 话们.length ? ".home-remind-sum" : ".home-giveup-row"];
    const 框 = [];
    for (const s of 条) 框.push((await page.locator(s).boundingBox())!);
    for (let i = 0; i < 框.length; i++) {
      expect(Math.abs(框[i].x - 框[0].x), 条[i]).toBeLessThanOrEqual(1);
      expect(Math.abs(框[i].width - 框[0].width), 条[i]).toBeLessThanOrEqual(1);
    }
    const 截了 = await page.locator(".cli").evaluate((e) => [...e.querySelectorAll<HTMLElement>(".sc-status-text, .sc-bar-text")].filter((t) => t.offsetParent && t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent));
    expect(截了).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (!话们.length) {
      await page.getByRole("button", { name: "去跟进" }).click();
      expect(await page.evaluate(() => (window as unknown as { __去?: string[] }).__去)).toEqual(["/projects/p1"]);
    }
    await page.close();
  }
});
