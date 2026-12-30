/**
 * UI-1208f D3 复盘「沟通 / 主题」守门：脏数据三条（缺渠道整段省略、项目名 = 客户名只写一次、时间统一格式）、
 * 右栏 sticky top 16px（窄屏取消）、主题发起人不截断、空身份整段省略。日期一律用 2000 年，不依赖今天。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ui-1208f-d3", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import BoardTalks from '@/packs/board/ui/overview/BoardTalks';
    import BoardTopics from '@/packs/board/ui/overview/BoardTopics';
    const 行=(i,o)=>({id:'f'+i,时间:'2000-03-0'+(i+1)+'T09:00:00.000Z',projectId:'p'+i,项目:'项目'+i,节点:'潜客培育',客户:'客户'+i,方式:'线下拜访',标题:'标题'+i,内容:'内容'+i,负责人:'记录人'+i,发起:null,编号:null,附件:0,...o});
    const 缺行=[{id:'q0',名:'没沟通的项目',客户:'某客户',节点:'潜客培育',负责人:'小',建于:'2000-03-01T09:00:00.000Z'}];
    window.__画=(o)=>{
      let 里;
      if(o.页==='topic'){
        里=<BoardTopics 数={{总数:2,页:1,行:[
          {id:'t0',时间:'2000-03-01T09:00:00.000Z',projectId:'p0',项目:'项目0',节点:'潜客培育',状态:'待回复',标题:'主题0',发起人:'某某某',身份:'销售教练或者很长很长的角色名称',回复数:2},
          {id:'t1',时间:'2000-03-02T09:00:00.000Z',projectId:'p1',项目:'项目1',节点:'',状态:'已回复',标题:'主题1',发起人:'某某',身份:'',回复数:0}]}} 范围="all"/>;
      } else {
        里=<BoardTalks 数={{总数:3,页:1,行:[行(0,{方式:'—'}),行(1,{客户:'项目1'}),行(2,{节点:'—',发起:'客户主动'})]}} 段="all" 方式="" 只看自己={false} 缺={o.无缺?undefined:{总数:1,行:缺行}}/>;
      }
      createRoot(document.getElementById('root')).render(<App><main className="page">{里}</main></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(o: Record<string, unknown>, width = 1280): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 700 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/overview");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator("main > *").first().waitFor();
  return { page, errors };
}

it("沟通卡脏数据：缺渠道不留「—」且整行省略、项目名 = 客户名只写一次、缺节点不留「 · —」", async () => {
  const { page, errors } = await 打开({});
  const 卡 = page.locator(".rtalk-k");
  // 缺渠道：没有别的字段时整条末行不画
  expect(await 卡.nth(0).locator(".rtalk-foot").innerText()).toBe("记录人0");
  expect(await 卡.nth(0).innerText()).not.toContain("—");
  // 项目名 = 客户名
  expect(await 卡.nth(1).locator(".rtalk-proj").innerText()).toBe("项目1 · 潜客培育");
  expect(await 卡.nth(0).locator(".rtalk-proj").innerText()).toBe("项目0 · 潜客培育 · 客户0");
  // 缺节点
  expect(await 卡.nth(2).locator(".rtalk-proj").innerText()).toBe("项目2 · 客户2");
  expect(await 卡.nth(2).locator(".rtalk-foot").innerText()).toBe("线下拜访 · 客户主动 · 记录人2");
  expect(errors).toEqual([]); await page.close();
});

it("右栏 sticky top 16px；窄屏取消（上下摆）", async () => {
  const { page } = await 打开({});
  const s = await page.locator(".rtalk-side").evaluate((e) => { const c = getComputedStyle(e); return [c.position, c.top]; });
  expect(s).toEqual(["sticky", "16px"]);
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.locator(".rtalk-side").evaluate((e) => getComputedStyle(e).position)).toBe("static");
  await page.close();
});

it("主题：发起人（身份）完整不截断、空身份整段省略、缺节点不留 ·、时间统一写法", async () => {
  const { page, errors } = await 打开({ 页: "topic" });
  const 谁 = page.locator(".rtalk-who");
  expect(await 谁.nth(0).innerText()).toBe("某某某（销售教练或者很长很长的角色名称）");
  expect(await 谁.nth(0).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await 谁.nth(1).innerText()).toBe("某某");
  expect(await page.locator(".rtopic-k").nth(1).locator(".rtalk-proj").innerText()).toBe("项目1");
  // T-1098 第 2 条：列表里走 smartTime（跨年只写日期），钟点悬停看全
  expect(await page.locator(".rtopic-k time").nth(0).innerText()).toBe("2000 年 3 月 1 日");
  expect(await page.locator(".rtopic-k time").nth(0).getAttribute("title")).toMatch(/17:00$/);
  expect(errors).toEqual([]); await page.close();
});
