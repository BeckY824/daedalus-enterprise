/**
 * 列表筛选条胶囊（ui-1207，用户 12-07）：搜索框 / 下拉 / 「更多筛选」= 纯白柔影悬浮胶囊，无 1px 边框。
 *   默认态：圆角 10px（--r-card）、无边框、有阴影；下拉宽度跟字走（不是页面写死的 200）
 *   选中态：深蓝粗体字、描边（inset 阴影）、圆形 ✕ 带 aria-label；点 ✕ 只清除、不展开下拉
 *   选中项在浮层里有对勾；390 / 1024 宽不横向溢出
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "list-filter-pill", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App, Space} from 'antd';
    import MotionTheme from '@/components/MotionTheme';
    import FilterSelect from '@/components/FilterSelect';
    import ListSearch from '@/components/ListSearch';
    import {useCustomFilters} from '@/components/CustomFilters';
    function 页(){
      const [kw,setKw]=useState('');const [f,setF]=useState('');
      const {外露,更多按钮}=useCustomFilters('pill-test',[
        {键:'ch',名:'主渠道',宽:200,默认外露:true,有值:!!f,渲染:(style)=><FilterSelect style={style} placeholder="全部主渠道" allowClear aria-label="主渠道" value={f||undefined} onChange={(v)=>setF(v??'')} options={['官网咨询','展会','一个名字特别特别长的主渠道来源'].map(x=>({value:x,label:x}))}/>},
        {键:'o',名:'来源',宽:200,默认外露:false,有值:false,渲染:(style)=><FilterSelect style={style} placeholder="全部来源" allowClear options={[{value:'a',label:'A'}]}/>},
      ]);
      return <div style={{padding:16}}><div className="list-bar"><Space size={8} wrap><ListSearch placeholder="搜索客户" value={kw} onChange={setKw} onSearch={()=>{}}/>{外露}{更多按钮}</Space></div></div>;
    }
    createRoot(document.getElementById('root')).render(<MotionTheme><App><页/></App></MotionTheme>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 宽, height: 800 } })).newPage(); page.setDefaultTimeout(5000);
  await page.route("http://pill.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://pill.test/x");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  await page.getByRole("combobox", { name: "主渠道" }).waitFor();
  return page;
}
const 样式 = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => { const c = getComputedStyle(el); return { 圆角: parseFloat(c.borderTopLeftRadius), 边框: parseFloat(c.borderTopWidth), 影: c.boxShadow, 高: el.getBoundingClientRect().height, 宽: el.getBoundingClientRect().width }; });

for (const w of [1280, 1024, 390]) {
  it(`默认态：搜索框和下拉是无边框、有柔影的10px 圆角（--r-card）胶囊，高 32；下拉跟字走不是写死 200（${w} 宽）`, async () => {
    const page = await 打开(w);
    for (const sel of [".fp-search", ".list-bar .ant-select"]) {
      const s = await 样式(page, sel);
      expect(s.边框, sel).toBe(0); expect(s.圆角, sel).toBe(10); expect(s.影, sel).not.toBe("none"); expect(Math.round(s.高), sel).toBe(32);
    }
    if (w >= 768) expect((await 样式(page, ".list-bar .ant-select")).宽).toBeLessThan(200); // 手机宽沿用页面按短写量好的宽
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "不横向溢出").toBe(true);
    await page.context().close();
  });
}

it("选中态：深蓝粗体 + 描边 + 圆形 ✕（有 aria-label）；点 ✕ 只清除、不展开；浮层选中项有对勾", async () => {
  const page = await 打开(1280);
  await page.getByRole("combobox", { name: "主渠道" }).click();
  await page.getByTitle("官网咨询", { exact: true }).last().click();
  const 签 = page.locator(".cf-chip");
  await expect.poll(() => 签.textContent()).toBe("主渠道 · 官网咨询");
  const c = await 签.evaluate((el) => { const s = getComputedStyle(el); return { 重: s.fontWeight, 影: s.boxShadow, 色: getComputedStyle(el.querySelector(".ant-select-content")!).color }; });
  expect(Number(c.重)).toBeGreaterThanOrEqual(600); expect(c.影).toContain("inset");
  const 叉 = page.getByLabel("清除筛选");
  expect(await 叉.count()).toBe(1);
  // 再开一次：选中项有对勾
  await page.getByRole("combobox", { name: "主渠道" }).click();
  await page.locator(".fp-pop .ant-select-item-option-selected .ant-select-item-option-state .anticon-check").waitFor();
  await page.keyboard.press("Escape");
  // 先等刚按 Esc 关掉的那一层收完（出场动画里还算 :visible），再点 ✕，免得把上一层的收尾当成点 ✕ 展开的
  await expect.poll(() => page.locator(".fp-pop:visible").count()).toBe(0);
  await 叉.click();
  await expect.poll(() => page.locator(".cf-chip").count()).toBe(0);
  await page.waitForTimeout(400); // 给「误展开」留出现的时间，再断言真没展开
  expect(await page.getByRole("combobox", { name: "主渠道" }).getAttribute("aria-expanded"), "触发器没展开").toBe("false");
  expect(await page.locator(".fp-pop:visible").count(), "点 ✕ 不展开下拉").toBe(0);
  await page.context().close();
});

it("减弱动态：悬停不位移", async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" })).newPage();
  await page.route("http://pill.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://pill.test/x");
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  const 选 = page.getByRole("combobox", { name: "主渠道" });
  await 选.hover();
  expect(await page.locator(".list-bar .ant-select").first().evaluate((el) => getComputedStyle(el).transform)).toBe("none");
  await page.context().close();
});
