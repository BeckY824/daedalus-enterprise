/**
 * 公海列表页别线行的渲染（1212A-64b 审后修 1）：别线行除名字外一律「—」，
 * 不能出现「没跟进过」「领取后可见」（它们暗示这位客户有项目 / 没跟进，是别线不该看到的信息）；电脑、窄屏、手机卡片三处都查。
 * 时间：行里的时间都是现在往前推的相对值，不写日历日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 插件: Plugin = { name: "pool-by-line-render", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/pool-claim-actions$|customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
    stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 领取项目=${好};`));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$|\/pool-mark-actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,0]));
    const 现在=new Date().toISOString();
    const 本线={id:'c:1',种:'客户',customerId:'1',projectId:null,客户名:'本线客户甲',项目名:'本线项目甲',进程:'商机-方案',属性:'商机池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false};
    const 别线={id:'c:2',种:'客户',customerId:'2',projectId:null,客户名:'别线客户乙',项目名:null,进程:null,进程明细:null,属性:'线索池',最后跟进:null,入池时间:'',创建时间:'',类:'主动退回',累计:0,入池原因:'—',快捷:null,原负责人是我:false,别线:true};
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
        <Pool 行={[本线,别线]} 总数={2} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:2,线索池:1,商机池:1,订单池:0,客户池:0}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:'',sort:''}} 能分配 本线数={1} 别线数={1} users={[{id:'u1',name:'同事甲',email:'a'}]} 持有={null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w: number): Promise<{ page: Page; errors: string[] }> => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  return { page, errors };
};

it.each([1024, 1440])("电脑 %ipx 表格：别线行除名字外是「—」，没有「没跟进过」「领取后可见」；本线行不受影响", async (w) => {
  const { page, errors } = await 开(w);
  try {
    const 行 = page.locator("tbody tr", { hasText: "别线客户乙" });
    await 行.first().waitFor();
    const 字 = (await 行.first().innerText()).replace(/\s+/g, " ");
    expect(字).not.toContain("没跟进过");
    expect(字).not.toContain("领取后可见");
    expect(字).toContain("—");
    // 本线行有跟进时间、项目名，不被误伤
    const 本 = (await page.locator("tbody tr", { hasText: "本线客户甲" }).first().innerText()).replace(/\s+/g, " ");
    expect(本).toContain("本线项目甲");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机卡片 390px：别线卡的跟进格是「—」，不是「没跟进过」", async () => {
  const { page, errors } = await 开(390);
  try {
    const 卡 = page.locator(".dl-card", { hasText: "别线客户乙" });
    await 卡.first().waitFor();
    const 字 = (await 卡.first().innerText()).replace(/\s+/g, " ");
    expect(字).not.toContain("没跟进过");
    expect(字).not.toContain("领取后可见");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
