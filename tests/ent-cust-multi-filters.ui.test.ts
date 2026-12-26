/**
 * 客户列表五个多选筛选的下拉（T-0795，components/multi-select.ts）：连着选不收起、再点一下去掉；
 * 外面收成一枚「名 · 甲 等 N 项 ×」标签，点 × 清空；老的单值链接照样显示；国家能打字搜；选到 100 个其余点不动；390 宽不横向溢出。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "cust-multi-filters", setup(b) {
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
    import {多选属性} from '@/components/multi-select';
    const 国 = ['中国','美国','德国',...Array.from({length:120},(_,i)=>'示例国家'+i)];
    function 页(){
      const [f,setF]=useState({cs:'',country:location.hash?decodeURIComponent(location.hash.slice(1)):''});window.__f=f;
      const 状=(style)=><FilterSelect style={style} allowClear placeholder="全部客户状态" aria-label="客户状态" {...多选属性(f.cs,(v)=>setF(x=>({...x,cs:v})))} options={['潜在客户','跟进中','已成交'].map(x=>({value:x,label:x}))}/>;
      const 家=(style)=><FilterSelect style={style} allowClear placeholder="全部国家" aria-label="国家" {...多选属性(f.country,(v)=>setF(x=>({...x,country:v})),国.length)} options={国.map(x=>({value:x,label:x}))}/>;
      const {外露,更多按钮}=useCustomFilters('multi-test',[
        {键:'cs',名:'客户状态',宽:140,默认外露:true,有值:!!f.cs,渲染:状},
        {键:'country',名:'国家',宽:140,默认外露:true,有值:!!f.country,渲染:家},
      ]);
      return <div style={{padding:16}}><div className="list-bar"><Space size={8} wrap>{外露}{更多按钮}</Space></div></div>;
    }
    createRoot(document.getElementById('root')).render(<MotionTheme><App><页/></App></MotionTheme>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number, 锚 = ""): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 宽, height: 800 } })).newPage(); page.setDefaultTimeout(5000);
  await page.route("http://pill.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://pill.test/x${锚 && `#${encodeURIComponent(锚)}`}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.getByRole("combobox", { name: "客户状态" }).waitFor();
  return page;
}
const 值 = (page: Page) => page.evaluate(() => (window as unknown as { __f: { cs: string; country: string } }).__f);
const 选 = (page: Page, 名: string) => page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: new RegExp(`^${名}$`) }).click();

for (const w of [1280, 390]) {
  it(`连着选两个、去掉一个、清空（${w} 宽）`, async () => {
    const page = await 打开(w);
    for (const 框 of await page.locator(".list-bar .ant-select").all()) {
      const [外, 字] = [await 框.boundingBox(), await 框.locator(".ant-select-placeholder").boundingBox()];
      expect(Math.abs(外!.y + 外!.height / 2 - 字!.y - 字!.height / 2), "占位字上下居中").toBeLessThanOrEqual(1.5);
    }
    await page.getByRole("combobox", { name: "客户状态" }).click();
    await 选(page, "跟进中");
    await expect.poll(async () => (await 值(page)).cs).toBe("跟进中");
    await 选(page, "已成交");
    await expect.poll(async () => (await 值(page)).cs).toBe("~跟进中,已成交");
    const 签 = page.locator(".cf-chip");
    await expect.poll(() => 签.innerText().then((x) => x.replace(/\s+/g, " ").trim())).toBe("客户状态 · 跟进中 等 2 项");
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/multi-${w}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "不横向溢出").toBe(true);
    expect(await 签.locator(".ant-select-selection-item-content").evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "标签字不截").toBe(true);
    expect(Math.round((await 签.boundingBox())!.height)).toBe(w < 768 ? 44 : 32); // 手机筛选框 44（d24d2c8a88；「我们的样子」手机可点 ≥44）
    await 选(page, "跟进中");
    await expect.poll(async () => (await 值(page)).cs).toBe("已成交");
    await page.keyboard.press("Escape");
    await 签.locator(".ant-select-clear").click();
    await expect.poll(async () => (await 值(page)).cs).toBe("");
    await page.context().close();
  });
}

it("国家：老的单值链接照样显示；能打字搜，搜着接着加", async () => {
  const page = await 打开(1280, "Korea, South");
  await expect.poll(() => page.locator(".cf-chip").innerText().then((x) => x.replace(/\s+/g, " ").trim())).toBe("国家 · Korea, South");
  await page.getByRole("combobox", { name: "国家" }).click();
  await page.getByRole("combobox", { name: "国家" }).fill("德");
  await 选(page, "德国");
  await expect.poll(async () => (await 值(page)).country).toBe("~Korea%2C South,德国");
  await page.context().close();
});

it("选到 100 个：没选的点不动，不会悄悄丢掉前面选的", async () => {
  const 满 = "~" + Array.from({ length: 100 }, (_, i) => `示例国家${i}`).join(",");
  const page = await 打开(1280, 满);
  await page.getByRole("combobox", { name: "国家" }).click();
  await page.getByRole("combobox", { name: "国家" }).fill("美国");
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option-disabled").filter({ hasText: "美国" }).waitFor();
  expect((await 值(page)).country).toBe(满);
  await page.context().close();
});
