/** T-1370：提问次数用完时认图直接摆的卡也带卡号（改字再点靠它只落一条，服务端那半见 ent-ai-card-once-lead） */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 导出名 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "exhausted", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/x';export const useSearchParams=()=>new URLSearchParams(window.location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,scroll,replace,href,...p}){return <a href={href} {...p}/>}");
  // 「+」菜单换成一颗钮：直接交出认好的两张卡
  stub(/^\.\/ComposerPlus$/, "export default function P({on出卡}){const 卡=(id)=>({id,kind:'add_lead',customerId:'',customerName:'',reason:'',name:'公司'+id,contact:'',phone:'',source:'展会',status:'待跟进',remark:''});return <button type='button' onClick={()=>on出卡([卡('a'),卡('b')],'两张名片')}>认图</button>}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  b.onLoad({ filter: /\/src\/.*\.ts$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return null;
    return { loader: "js", contents: 导出名(源).map((n) => `export ${n === "default" ? "default " : `const ${n}=`}async()=>({ok:true});`).join("\n") };
  });
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Composer from '@/app/(app)/dashboard/Composer';
    import {getJob} from '@/lib/ai-jobs';
    createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}} timeZone={null}><div className='cli'>
      <Composer 屏={{turns:[],running:null,runningKey:null,start:()=>{window.__问过=true},AI已用完:true}} scope='t' models={[{id:'m',name:'模型'}]} model='m' 模式='宽' suggestions={[]} 空库={false} 渠道名们={['展会']} on发出={(id)=>{window.__卡=getJob('home:'+id).value.answer.proposals}} 企业版/>
    </div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("次数用完直接摆的卡：每张带自己的卡号", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.addInitScript("window.process={env:{}}");
  await page.goto("http://ent.test/x");
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: "认图" }).click();
  await page.waitForFunction(() => (window as unknown as { __卡?: unknown }).__卡).catch((e) => { throw new Error(errors.join(" | ") || e.message); });
  const 号们 = await page.evaluate(() => (window as unknown as { __卡: { 卡号?: string }[] }).__卡.map((p) => p.卡号 ?? ""));
  expect(号们).toHaveLength(2);
  expect(号们.every((号) => 号.length > 8)).toBe(true);
  expect(new Set(号们).size).toBe(2);
  expect(errors).toEqual([]); await page.close();
});
