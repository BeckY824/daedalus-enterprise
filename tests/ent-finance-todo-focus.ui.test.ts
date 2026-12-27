/** 从消息点进待办页（T-1237）：打开对应那条的面板；没有面板的类闪那一行；办完了只说一声。真浏览器跑 TodoFocus，行是照待办页结构摆的假行 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client'; import TodoFocus from './src/app/(app)/invoicing/board/TodoFocus';
    const 行 = (id, 有钮) => <li key={id} data-testid="ftd-row" data-id={id}>{有钮 && <button className="ftd-open" onClick={() => { window.opened = (window.opened || []).concat(id); }}>打开</button>}</li>;
    const q = window.q;
    createRoot(document.getElementById('root')).render(<><TodoFocus {...q} /><section id="ftd-退款" data-testid="ftd-退款"><ul>{行('a', true)}{行('b', true)}</ul></section><section id="ftd-取消" data-testid="ftd-取消"><ul>{行('c', false)}</ul></section></>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, plugins: [{ name: "link", setup(b) { b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({ path: a.path, namespace: "f" })); b.onLoad({ filter: /.*/, namespace: "f" }, (a) => ({ contents: a.path === "next/link" ? "export default function L(p){return <a {...p}/>}" : "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});", loader: "jsx", resolveDir: process.cwd() })); } }], format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开页(q: { 类: string; id: string; 在: boolean; 页: number; 话?: string }) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.setContent("<meta charset='utf-8'><div id='root'></div>");
  await page.addScriptTag({ content: `window.q=${JSON.stringify(q)};` });
  await page.addScriptTag({ content: bundle });
  await page.locator('[data-id="c"]').waitFor({ state: "attached" });
  await page.evaluate(() => new Promise((ok) => setTimeout(ok, 50)));
  return page;
}
const 开过 = (p: Awaited<ReturnType<typeof 开页>>) => p.evaluate(() => (window as unknown as { opened?: string[] }).opened ?? []);

it("点开打开对应那一条", async () => {
  const p = await 开页({ 类: "退款", id: "b", 在: true, 页: 1 });
  expect(await 开过(p)).toEqual(["b"]);
  expect(await p.getByText("这一条已经办完").count()).toBe(0);
  await p.close();
});
it("没有面板的类：闪那一行", async () => {
  const p = await 开页({ 类: "取消", id: "c", 在: true, 页: 1 });
  expect(await p.locator('[data-id="c"].ftd-flash').count()).toBe(1);
  await p.close();
});
it("办完了：只说一声，谁也不打开", async () => {
  const p = await 开页({ 类: "退款", id: "x", 在: false, 页: 1, 话: "这一条已经办完" });
  expect(await p.getByText("这一条已经办完").count()).toBe(1);
  expect(await 开过(p)).toEqual([]);
  await p.close();
});
