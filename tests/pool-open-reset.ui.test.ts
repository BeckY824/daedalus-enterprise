/**
 * 公海页只带「公海里进行中的项目」（open=1）一个筛选时的「重置」（T-0493）：
 *   「在筛」要算上 open，重置按钮才亮；点重置后地址清空（标签、列表跟着地址走，服务端按空地址重查）、重置按钮回到收起。
 * 真渲染（esbuild 打包 PoolView + chromium）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "pool-open-reset", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 好 = "async()=>({ok:true,updated:0})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/pool-claim-actions$|customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 领取项目=${好};`));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/actions$|\/pool-mark-actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,0]));
    const 现在=new Date(0).toISOString();
    const 本线={id:'c:1',种:'客户',customerId:'1',projectId:null,客户名:'本线客户甲',项目名:'本线项目甲',进程:'商机-方案',属性:'商机池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false};
    window.__画=(o)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
        <Pool 行={[本线]} 总数={1} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:7,线索池:1,商机池:1,订单池:0,客户池:0}} 截断={false} 库里有
          filters={{keyword:'',attr:'',quick:'',sort:'',channelId:'',projChannel:'',phase:'',createdFrom:'',createdTo:'',batch:'',open:'',onlyNew:'',ss:'',...(o.筛||{})}}
          渠道筛选项={[{value:'ch1',label:'渠道甲'}]} 能分配={!o.只读} 能标无效={false} 能恢复={!!o.能恢复} 只读={!!o.只读}
          本线数={1} 别线数={0} users={[{id:'u1',name:'同事甲',email:'a'}]} 持有={null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 筛?: Record<string, string>; 只读?: boolean; 能恢复?: boolean };
async function 开(w: number, o: 参): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const 查 = new URLSearchParams(Object.entries(o.筛 ?? {}).filter(([, v]) => v)).toString();
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto(`http://route.test/pool${查 ? `?${查}` : ""}`);
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __画: (x: object) => void }).__画(x), o);
  return { page, errors };
}
const 去们 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去 ?? []);


const 重置亮 = (page: Page) => page.locator("button.list-reset").evaluate((b) => !b.classList.contains("is-off") && b.getAttribute("aria-hidden") !== "true");

it("只带 open=1 一个筛选：进行中标在、重置亮；点重置后地址不再带 open / ss / onlyNew，标签和重置都收起", async () => {
  const { page, errors } = await 开(1280, { 筛: { open: "1" } });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await page.locator(".pool-fl .batch-filter-tag").innerText()).toMatch(/^只看：公海里进行中的项目/);
    expect(await 重置亮(page)).toBe(true);
    await page.locator("button.list-reset").click();
    const 去 = await 去们(page);
    expect(去).toHaveLength(1);
    const u = new URL(去[0], "http://route.test");
    expect(u.pathname).toBe("/pool");
    for (const k of ["open", "ss", "onlyNew", "keyword", "attr", "quick"]) expect(u.searchParams.get(k) ?? "", k).toBe("");
    expect(await 重置亮(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("open=1 加核算起始时间（ss=1）：重置同样亮、点了全清", async () => {
  const { page, errors } = await 开(1280, { 筛: { open: "1", ss: "1" } });
  try {
    await page.locator(".pool-fl .batch-filter-tag").first().waitFor();
    expect(await 重置亮(page)).toBe(true);
    await page.locator("button.list-reset").click();
    const u = new URL((await 去们(page))[0], "http://route.test");
    expect(u.searchParams.get("open") ?? "").toBe("");
    expect(u.searchParams.get("ss") ?? "").toBe("");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("什么筛选都没有：重置不亮（没有被 open 一刀切成常亮）", async () => {
  const { page, errors } = await 开(1280, {});
  try {
    await page.locator(".pool-fl").first().waitFor();
    expect(await 重置亮(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
