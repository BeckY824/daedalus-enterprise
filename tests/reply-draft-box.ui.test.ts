/** T-0660 建议回复框：要核的超过 5 处也全列出来，挨着给价话的排最前（样本全部编造） */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "reply-box", setup(b) {
  b.onResolve({ filter: /^\.\/reply-actions$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ loader: "js", contents: "export const 取回复建议状态=async()=>({可用:true,开着:true}),设回复建议=async()=>({ok:true}),记复制回复=async()=>{};" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import Box from'@/app/(app)/dashboard/ReplyDraftBox';import{切换视图Provider as V}from'@/components/ViewAsContext';
    createRoot(document.getElementById('root')).render(<V value={!!window.看别人}><Box 聊天='甲方小样：100台多少钱'/></V>);`,
    loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("7 处要核全看得到，给价的那处排最前", async () => {
  const page = await browser.newPage();
  await page.setContent("<div id='root'></div>");
  const 果 = { ok: true, 稿: "这款是220V、50Hz、5G、4K屏，重30公斤，现货50台，给您3600", 要核: ["220V", "50Hz", "5G", "4K", "30公斤", "50台", "3600"] };
  await page.evaluate((j) => { window.fetch = async () => new Response(JSON.stringify(j)); }, 果);
  await page.addScriptTag({ content: bundle });
  const 行 = page.getByText("发之前核一下");
  await 行.waitFor();
  expect(await 行.textContent()).toBe("这几处资料里没有，发之前核一下：3600、220V、50Hz、5G、4K、30公斤、50台");
  await page.close();
});

it("看别人视角：整块不摆，也不去拟", async () => {
  const page = await browser.newPage();
  await page.setContent("<div id='root'></div>");
  await page.evaluate(() => { Object.assign(window, { 看别人: true, 拟过几次: 0 }); window.fetch = async () => { (window as never as { 拟过几次: number }).拟过几次++; return new Response("{}"); }; });
  await page.addScriptTag({ content: bundle });
  await page.waitForTimeout(1200);
  expect(await page.getByTestId("reply-draft").count()).toBe(0);
  expect(await page.evaluate(() => (window as never as { 拟过几次: number }).拟过几次)).toBe(0);
  await page.close();
});
