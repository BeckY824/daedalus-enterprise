/** T-1384 补话：客户页沟通行上「未计入」带 AI没看成 时，悬浮 / 点一下写「AI 没看成…」 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
type W = typeof globalThis & { __画: (没看成: boolean) => void };
const 桩: Plugin = { name: "stub", setup(b) {
  b.onResolve({ filter: /^next\/(navigation|link)$|actions$/ }, (a) => ({ path: a.path, namespace: "桩" }));
  b.onLoad({ filter: /.*/, namespace: "桩" }, () => ({ contents: "module.exports=new Proxy({__esModule:true,default:()=>null,useRouter:()=>({refresh(){},push(){}}),usePathname:()=>'/'},{get:(t,k)=>k in t?t[k]:()=>Promise.resolve({})})", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {SummaryTalk} from '@/app/(app)/customers/[id]/SummaryTalk';
    window.fetch=async()=>new Response(JSON.stringify({ok:true,们:{}}));
    const root=createRoot(document.getElementById('root'));const 时=new Date(1_700_020_000_000).toISOString();
    window.__画=(没看成)=>root.render(<SummaryTalk index={0} onEdit={()=>{}} 项目地址={()=>'/x'} f={{id:'s1',type:'PHONE',content:'编造',occurredAt:时,createdAt:时,status:'已完成',ownerName:'乙',title:'电话',未计入:'太短',...(没看成?{AI没看成:true}:{})}}/>);
  `, resolveDir: process.cwd(), loader: "tsx" }, bundle: true, write: false, plugins: [桩], format: "iife", jsx: "automatic", loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 浮层 = async (没看成: boolean, 手机: boolean) => {
  const p = await browser.newPage(手机 ? { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } } : {});
  await p.setContent('<div id="root"></div>'); await p.addScriptTag({ content: bundle });
  await p.evaluate((a) => (window as unknown as W).__画(a), 没看成);
  const 标 = p.getByTestId("follow-not-counted");
  expect(await 标.innerText()).toBe("未计入");
  await (手机 ? 标.tap() : 标.hover());
  const 字 = await p.getByRole("tooltip").innerText({ timeout: 5000 });
  await p.close();
  return 字.trim();
};
it.each([["电脑悬浮", false], ["手机点一下", true]] as const)("%s：没看成写新那句", async (_, 手机) => {
  expect(await 浮层(true, 手机)).toBe("AI 没看成，暂不算，补够字数就行");
});
it("没带 AI没看成：照旧的太短说明", async () => {
  expect(await 浮层(false, false)).not.toContain("AI 没看成");
});
