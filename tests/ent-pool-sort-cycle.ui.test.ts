/**
 * 公海列表表头排序来回切（E-1095，T-0074 补界面用例）：默认（入池时间新的在前，不写进地址）→ pooled-asc → 回默认；
 * 最后跟进列 follow → follow-asc → 回默认；1024 宽两列时间并成的「入池 / 跟进」列按入池时间排。
 * 撤掉 PoolView 的 点排序 里 `v === 默认排序 ? "" : v`、`时间: "pooled"` 或 序列 的 sortOrder 会红。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 插件: Plugin = { name: "pool-sort-cycle", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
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
    const 现在=new Date(1_800_000_000_000).toISOString();
    const 本线={id:'c:1',种:'客户',customerId:'1',projectId:null,客户名:'本线客户甲',项目名:'本线项目甲',进程:'商机-方案',属性:'商机池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false};
    const 别线={id:'c:2',种:'客户',customerId:'2',projectId:null,客户名:'别线客户乙',项目名:null,进程:null,进程明细:null,属性:'线索池',最后跟进:null,入池时间:'',创建时间:'',类:'主动退回',累计:0,入池原因:'—',快捷:null,原负责人是我:false,别线:true};
    window.__render=(sort)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
        <Pool 行={[本线,别线]} 总数={2} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:2,线索池:1,商机池:1,订单池:0,客户池:0}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:'',sort}} 能分配 本线数={1} 别线数={1} users={[{id:'u1',name:'同事甲',email:'a'}]} 持有={null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 带着地址里的 sort 画一遍，点表头，回写进地址的 sort（没带 = 空串） */
const 点表头 = async (w: number, sort: string, 列名: string): Promise<string> => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.clock.setFixedTime(1_800_000_000_000); // 同夹具里的「现在」：真实年份不同会把两列时间并成一列
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate((s) => (window as unknown as { __render: (s: string) => void }).__render(s), sort);
    await page.locator("thead th", { hasText: 列名 }).first().click();
    const 去 = () => page.evaluate(() => (window as unknown as { __去?: string[] }).__去 ?? []);
    await expect.poll(async () => (await 去()).length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    return new URL((await 去()).at(-1)!, "http://route.test").searchParams.get("sort") ?? "";
  } finally { await page.close(); }
};

it.each([
  [1440, "入池时间", "", "pooled-asc"],
  [1440, "入池时间", "pooled-asc", ""],
  [1440, "入池时间", "follow", ""], // 从别的列点回默认列：默认值不写进地址
  [1440, "最后跟进", "", "follow"],
  [1440, "最后跟进", "follow", "follow-asc"],
  [1440, "最后跟进", "follow-asc", ""],
  [1024, "入池 / 跟进", "", "pooled-asc"],
  [1024, "入池 / 跟进", "pooled-asc", ""],
])("%ipx 点「%s」：sort=%j → %j", async (w, 列名, 起, 到) => {
  expect(await 点表头(w, 起, 列名)).toBe(到);
});
