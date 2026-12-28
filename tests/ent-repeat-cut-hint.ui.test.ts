// T-1274：带给负责人的原文超过上限，确认卡上先说；存的仍是前 2000 字
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 规整材料 } from "@/lib/enterprise/repeat-inquiry-v1-run";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "repeat-cut", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:false,error:''});");
  stub(/(^|\/)NavProgress$/, "export function LinkPending(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import A from '@/app/(app)/projects/new/AttachEntry';
    const root=createRoot(document.getElementById('root'));
    window.__render=(原文)=>root.render(<A key={原文.length} 露出={{撞号id:'x',客户id:'a',负责人:{姓名:'甲'},客户状态:'活跃',键类型:'手机号'}} 取材料={()=>({原文})}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 提示(原文: string) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  try {
    await page.setContent("<div id='root'></div>"); await page.addScriptTag({ content: bundle });
    await page.evaluate((x) => (window as unknown as { __render: (s: string) => void }).__render(x), 原文);
    await page.getByTestId("repeat-confirm-card").waitFor();
    return await page.getByTestId("repeat-cut").allTextContents();
  } finally { await page.close(); }
}
it("原文正好 2000 字：不提示，整段存下", async () => {
  expect(await 提示("字".repeat(2000))).toEqual([]);
  expect(规整材料({ 原文: "字".repeat(2000) }).原文).toHaveLength(2000);
});
it("超过 2000 字：提示，存的是前 2000 字", async () => {
  const 原文 = "字".repeat(2000) + "尾";
  expect((await 提示(原文)).join("")).toContain("只带前 2000 字");
  expect(规整材料({ 原文 }).原文).toBe("字".repeat(2000));
});
it("沟通内容和两种备注合起来才超：提示", async () => {
  const 原文 = ["沟".repeat(900), "项".repeat(900), "客".repeat(900)].join("\n");
  expect((await 提示(原文)).join("")).toContain("只带前 2000 字");
  expect(规整材料({ 原文 }).原文).toBe(原文.slice(0, 2000));
});
