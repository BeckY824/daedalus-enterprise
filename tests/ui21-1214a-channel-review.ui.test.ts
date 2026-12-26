/**
 * 界面小包 21（1214A）：渠道页白卡 / 漏斗右端对齐（T-0236、T-0240）、复盘「全部批次」再点收起（T-0238）、
 * 弹窗和日期范围 10px 圆角 / 32px（T-0239）。真浏览器 + 真 antd + lib/theme + globals.css + 页面级 css，
 * 度量类断言以 PR CI 为准（mini 与 CI 字体度量不同），这里量的是边宽、圆角、右沿，不量文字宽。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ui21", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(window.__sp||'');");
  stub(/^next\/link$/, "export default function L({prefetch,children,...p}){return <a {...p}>{children}</a>}");
  stub(/project\/home-cards$/, "export const 即将逾期天数=3;");
  stub(/overview\/CustomerWorldMap$/, "export default function M(){return null}");
  stub(/components\/EmptyState$/, "export default function E({title}){return <div>{title}</div>}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';import {App,ConfigProvider,Modal,Form,Select,Input,Button} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ChannelDash from '@/app/(app)/channels/ChannelDash';
    import DataShell from '@/app/(app)/overview/DataShell';
    import CreatedRangeFilter from '@/components/CreatedRangeFilter';
    import {批次下拉项} from '@/lib/project/import-batch';
    const root=createRoot(document.getElementById('root'));
    const 包=(x)=><ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={DEFAULT_BUSINESS}>{x}</BusinessProvider></App></ConfigProvider>;
    const 空={线索:0,已判定:0,有效:0,商机:0,订单:0,成交:[],投入:[],起线索:0,起有效:0,起转商机:0};
    const 实={...空,线索:1234567,已判定:500,有效:300,商机:40,订单:3,起线索:10};
    const 渠道们=['c0','c1','c2'].map((id,i)=>({id,name:'渠道'+id,attr:'公域引流',channelOwnerName:'—',投入数:1,mainId:'m1',platform:null}));
    const 份=Object.fromEntries(渠道们.map((c)=>[c.id,实]));
    const 主们=[{id:'m1',name:'主一',allowSub:true,selfDev:false,category:null,active:true,sort:0}];
    window.__dash=()=>flushSync(()=>root.render(包(<div style={{padding:'0 24px'}}><ChannelDash 渠道们={渠道们} 底数={{本月:份,本季:份,全部:份}} 主渠道们={主们} 按主看={false} 筛了负责人={false} 能录={false} 看详情={()=>{}}/></div>)));
    const 选项=批次下拉项(['xbm-incr-20261119-pool','xbm-incr-20261119','fill-nurture-20261117']);
    window.__shell=(多)=>{window.__sp='tab=data';const 项=多?批次下拉项(Array.from({length:15},(_,i)=>'fill-nurture-202611'+String(10+i))):选项;flushSync(()=>root.render(包(<DataShell view="现在" 项目 页签="data" 选人={{选项:[{value:'u1',label:'甲'}],当前:'',我:'u1'}} 批次={{选项:项,当前:''}}><div>正文</div></DataShell>)))};
    window.__inv=()=>flushSync(()=>root.render(包(<div style={{padding:24}}><span className="inv-range"><CreatedRangeFilter from="" to="" 改={()=>{}}/></span>
      <Modal open rootClassName="inv-modal" title="改可开票金额" okText="保存" cancelText="取消"><Input.TextArea className="inv-adjust-ta" rows={2}/></Modal></div>)));
    window.__chm=()=>flushSync(()=>root.render(包(<Modal open rootClassName="ch-form-modal" title="新建渠道" okText="保存" cancelText="取消" width={680}><Form layout="vertical"><Form.Item label="渠道属性"><Select placeholder="请选择" options={[{value:'a',label:'a'}]}/></Form.Item><Form.Item label="名称"><Input/></Form.Item></Form></Modal>)));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], loader: { ".css": "empty" } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

const 页面样式 = ["src/app/(app)/channels/chan-kpi-cards.css", "src/app/(app)/channels/chan-cell-cards.css", "src/app/(app)/invoicing/invoicing-page.css"];
async function open(width: number, 钩: string, 参?: unknown) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route("http://u21.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://u21.test");
  await page.addStyleTag({ content: 读全局样式() });
  for (const f of 页面样式) if (fs.existsSync(f)) await page.addStyleTag({ content: fs.readFileSync(f, "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, a]) => (window as unknown as Record<string, (x?: unknown) => void>)[k as string](a), [钩, 参]);
  return page;
}
const 量 = (page: Page, sel: string) => page.$$eval(sel, (els) => els.map((e) => {
  const s = getComputedStyle(e), r = e.getBoundingClientRect();
  return { 边: parseFloat(s.borderTopWidth) + parseFloat(s.borderLeftWidth), 影: s.boxShadow, 圆: parseFloat(s.borderTopLeftRadius), 高: (e as HTMLElement).offsetHeight, 左: r.left, 右: r.right };
}));

for (const w of [1440, 1280, 1024, 390]) {
  it(`T-0236 渠道页下面两块不套框：无边、无影、无底、无圆角（准则第 1 条「一张纸」）（${w}）`, async () => {
    const page = await open(w, "__dash");
    const 卡 = await 量(page, ".chan-dash-cell");
    expect(卡.length).toBe(2);
    for (const c of 卡) { expect(c.边).toBe(0); expect(c.影).toBe("none"); expect(c.圆).toBe(0); }
    expect(await page.$$eval(".chan-dash-cell", (es) => es.map((e) => getComputedStyle(e).backgroundColor))).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)"]);
    await page.close();
  });
  it(`T-0240 漏斗各行进度条左右端对齐（${w}）`, async () => {
    const page = await open(w, "__dash");
    const 条 = await 量(page, ".chan-dash-fun-track");
    expect(条.length).toBeGreaterThanOrEqual(3);
    for (const c of 条) { expect(Math.abs(c.左 - 条[0].左)).toBeLessThan(0.6); expect(Math.abs(c.右 - 条[0].右)).toBeLessThan(0.6); }
    await page.close();
  });
}

for (const 多 of [false, true]) it(`T-0238 复盘「导入批次」下拉（${多 ? "15" : "3"} 个批次）：打开后再点一次收起；选已选的「全部批次」也收起`, async () => {
  const page = await open(1280, "__shell", 多);
  const 框 = page.locator(".data-shell-batch");
  const 开着 = () => 框.getAttribute("class").then((c) => /ant-select-open/.test(c ?? ""));
  await 框.click(); await expect.poll(开着).toBe(true);
  await 框.click(); await expect.poll(开着).toBe(false);
  await 框.click(); await expect.poll(开着).toBe(true);
  await page.locator(".fp-pop [role=option][aria-selected=true], .ant-select-item-option-selected").first().click();
  await expect.poll(开着).toBe(false);
  await page.close();
});

it("T-0239 开票日期范围、开票弹窗输入 / 按钮：10px 圆角、32px 高", async () => {
  const page = await open(1280, "__inv");
  const 选 = await 量(page, ".inv-range .ant-picker");
  expect(选[0].圆).toBe(10); expect(选[0].高).toBe(32);
  // 和同一排的搜索框、下拉一样带 1px --input-line 边
  const 边 = await page.locator(".inv-range .ant-picker").evaluate((el) => { const d = document.createElement("i"); d.style.color = "var(--input-line)"; document.body.append(d); const 线 = getComputedStyle(d).color; d.remove(); const c = getComputedStyle(el); return [c.borderTopWidth, c.borderTopColor === 线]; });
  expect(边).toEqual(["1px", true]);
  const 钮 = await 量(page, ".inv-modal .ant-modal-footer .ant-btn");
  for (const c of 钮) { expect(c.圆).toBe(10); expect(c.高).toBe(32); }
  const 文 = await 量(page, ".inv-modal .inv-adjust-ta");
  expect(文[0].圆).toBe(10);
  await page.close();
});

it("T-0239 新建渠道弹窗：输入 / 下拉 / 按钮 10px 圆角、32px 高", async () => {
  const page = await open(1280, "__chm");
  for (const sel of [".ch-form-modal .ant-select", ".ch-form-modal input.ant-input", ".ch-form-modal .ant-modal-footer .ant-btn"]) {
    const r = await 量(page, sel);
    expect(r.length, sel).toBeGreaterThan(0);
    for (const c of r) { expect(c.圆, sel).toBe(10); expect(c.高, sel).toBe(32); }
  }
  await page.close();
});
