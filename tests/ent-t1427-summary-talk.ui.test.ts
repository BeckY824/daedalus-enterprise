/** T-1427：客户页沟通那一行，平常那条和本人售后回访那条都要去问有没有可挂的录音 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
type W = typeof globalThis & { __n: number; __画: (售: boolean, 可: boolean) => void };
const 桩: Plugin = { name: "stub", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$|actions$/ }, (a) => ({ path: a.path, namespace: "桩" }));
  b.onLoad({ filter: /.*/, namespace: "桩" }, () => ({ contents: "module.exports=new Proxy({__esModule:true,default:()=>null,useRouter:()=>({refresh(){},push(){}}),usePathname:()=>'/',useSearchParams:()=>new URLSearchParams()},{get:(t,k)=>k in t?t[k]:()=>null})", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {SummaryTalk} from '@/app/(app)/customers/[id]/SummaryTalk';
    window.__n=0;window.fetch=async()=>{window.__n++;return new Response(JSON.stringify({ok:true,们:{}}))};
    const root=createRoot(document.getElementById('root'));const 时=new Date(1e12).toISOString();
    window.__画=(售,可)=>root.render(<SummaryTalk index={0} onEdit={()=>{}} 项目地址={()=>'/x'} f={{id:'s1',type:'PHONE',content:'编造',occurredAt:时,createdAt:时,status:'已完成',ownerName:'甲',node:'x',可挂录音:可,...(售?{本人售后:true,afterSale:true,附件:[]}:{})}}/>);
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, plugins: [桩], format: "iife", jsx: "automatic", loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 问了几次 = async (售: boolean, 可: boolean) => {
  const p = await browser.newPage();
  await p.setContent('<div id="root"></div>'); await p.addScriptTag({ content: bundle });
  await p.evaluate(([a, b]) => (window as unknown as W).__画(a, b), [售, 可] as const);
  await p.waitForTimeout(500);
  const n = await p.evaluate(() => (window as unknown as W).__n);
  await p.close();
  return n;
};
it.each([["平常那条", false], ["本人售后回访", true]] as const)("%s：能挂就问一次，不能挂不问", async (_, 售) => {
  expect(await 问了几次(售, true)).toBe(1);
  expect(await 问了几次(售, false)).toBe(0);
});
