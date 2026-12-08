/**
 * 懒加载的块拉不下来（断网 / 发版后旧块 404）：补画像 Host、回执撤销说明、首页超上限一行都渲染空，不抛、不白屏
 */
import { expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const 文件们 = ["src/components/ProfileSuggestLazy.tsx", "src/components/ProfileSuggestHost.tsx", "src/components/ProposalCard.tsx", "src/app/(app)/dashboard/HomeChat.tsx", "src/app/(app)/dashboard/NoAiHome.tsx"];

it("每处 dynamic(import(...)) 都带 .catch 兜底", () => {
  for (const f of 文件们) {
    const 源 = readFileSync(path.resolve(f), "utf8");
    const 处 = 源.match(/dynamic\(\(\) => import\([^)]*\)[^\n]*/g) ?? [];
    expect(处.length, f).toBeGreaterThan(0);
    for (const x of 处) expect(x, f).toContain(".catch(");
  }
});

it("Host 的块加载失败：渲染空、页面不抛", async () => {
  const plugin: Plugin = { name: "fail", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
    stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
    stub(/components\/ProfileSuggestHost$/, "throw new Error('chunk load failed');");
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  const bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import L from '@/components/ProfileSuggestLazy';
    createRoot(document.getElementById('root')).render(<div id="wrap"><L/></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(5000);
    const 错: string[] = []; page.on("pageerror", (e) => 错.push(String(e)));
    await page.route("http://d2.test/", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://d2.test");
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => new Promise<void>((ok) => setTimeout(ok, 400)));
    expect(await page.locator("#wrap").count()).toBe(1);
    expect(await page.locator("#wrap").innerHTML()).toBe("");
    expect(错).toEqual([]);
  } finally { await browser.close(); }
}, 60_000);
