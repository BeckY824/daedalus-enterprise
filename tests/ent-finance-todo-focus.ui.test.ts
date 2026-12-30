/** 从消息点进待办页（T-1237）：打开对应那条的面板；没有面板的类闪那一行；办完了停在那一组、说一声。真浏览器跑 TodoFocus，行是照待办页结构摆的假行 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build } from "esbuild";
import { 读样式文件 } from "./css-read";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client'; import TodoFocus from './src/packs/finance/ui/invoicing/board/TodoFocus';
    const Row = ({ id, 有钮 }) => { const [on, 设] = React.useState(false); return <li className={on ? "ftd-row on" : "ftd-row"} data-testid="ftd-row" data-id={id}>{有钮 && <button className="ftd-open" onClick={() => { 设(true); window.opened = (window.opened || []).concat(id); window.开时 = scrollY; }}>打开</button>}</li>; };
    const 行 = (id, 有钮) => <Row key={id} id={id} 有钮={有钮} />;
    const 垫 = <div style={{ height: 1500 }} />;
    const q = window.q;
    createRoot(document.getElementById('root')).render(<div className="wmod-page"><TodoFocus {...q} /><div>{垫}<section id="ftd-退款" data-testid="ftd-退款"><ul>{行('a', true)}{行('b', true)}</ul></section>{垫}<section id="ftd-取消" data-testid="ftd-取消"><ul>{行('c', false)}</ul></section>{垫}</div></div>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, plugins: [{ name: "link", setup(b) { b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({ path: a.path, namespace: "f" })); b.onLoad({ filter: /.*/, namespace: "f" }, (a) => ({ contents: a.path === "next/link" ? "export default function L(p){return <a {...p}/>}" : "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});", loader: "jsx", resolveDir: process.cwd() })); } }], format: "iife", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开页(q: { 类?: string; id: string; 在: boolean; 页: number; 话?: string }) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.setContent("<meta charset='utf-8'><div id='root'></div>");
  await page.addStyleTag({ content: 读样式文件("../packs/finance/ui/invoicing/board/todo.css") });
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
  expect(await p.locator('[data-id="c"][data-ftd-flash]').count()).toBe(1);
  await p.close();
});
it("办完了：只说一声，谁也不打开", async () => {
  const p = await 开页({ 类: "退款", id: "x", 在: false, 页: 1, 话: "这一条已经办完" });
  expect(await p.getByText("这一条已经办完").count()).toBe(1);
  expect(await 开过(p)).toEqual([]);
  await p.close();
});

type 页面 = Awaited<ReturnType<typeof 开页>>;
const 顶 = (p: 页面, sel: string) => p.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().top));
it("有面板的也先滚到那一行再点开；面板打开后高亮还在", async () => {
  const p = await 开页({ 类: "退款", id: "b", 在: true, 页: 1 });
  expect(await p.evaluate(() => (window as unknown as { 开时: number }).开时)).toBeGreaterThan(800);
  const y = await 顶(p, '[data-id="b"]');
  expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(720);
  expect(await p.locator('[data-id="b"].on[data-ftd-flash]').count()).toBe(1);
  expect(await p.locator('[data-id="b"]').evaluate((e) => getComputedStyle(e).animationName)).toBe("ftd-flash");
  await p.close();
});
it("已办掉的：停在那一组，那句话看得见、不盖住组头，谁也不打开", async () => {
  const p = await 开页({ 类: "取消", id: "x", 在: false, 页: 1, 话: "这一条已经办完" });
  const 句 = await p.getByText("这一条已经办完").evaluate((e) => { const r = e.getBoundingClientRect(); return { 上: r.top, 下: r.bottom }; });
  const 组 = await 顶(p, "#ftd-取消");
  expect(句.上).toBeGreaterThanOrEqual(0);
  expect(组).toBeGreaterThanOrEqual(Math.floor(句.下)); expect(组).toBeLessThan(200);
  expect(await 开过(p)).toEqual([]);
  await p.close();
});
it("那一组也没了、或类认不出：停在顶上说一句，不报错", async () => {
  for (const 类 of ["退货", undefined]) {
    const p = await 开页({ 类, id: "x", 在: false, 页: 1, 话: "这一条已经办完" });
    expect(await p.evaluate(() => scrollY)).toBe(0);
    expect(await p.getByText("这一条已经办完").isVisible()).toBe(true);
    await p.close();
  }
});
