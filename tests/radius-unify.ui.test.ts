/**
 * T-0454：按键胶囊（12-25 用户选设计稿），输入框、下拉、日期、数字框大小号都是 10 圆角，标签胶囊，弹框、卡片 16（--r-pop / --r-card，用户 12-25 一轮审看）；勾选框仍是小圆角。
 * 真浏览器 + 真 antd + lib/theme + 全局样式，明暗各量一遍；另把项目页、开票页真画出来，量筛选条和页里的小号键。数据全是编造的
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";
import { 读样式文件 } from "./css-read";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "radius-unify", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,scroll,replace,...p}){return <a href={href} {...p}/>}export const useLinkStatus=()=>({pending:false});");
  stub(/^next\/navigation$/, "const r={push(){},refresh(){},replace(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);export const useParams=()=>({});");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => { // "use server" 的文件一律空跑
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=async()=>null;`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Alert,App,Button,Checkbox,ConfigProvider,DatePicker,Input,InputNumber,Modal,Select,Table,Card,Tag} from 'antd';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {看板分列} from '@/lib/project/board';
    import Projects from '@/app/(app)/projects/ProjectsView';import InvoicingView from '@/packs/finance/ui/invoicing/InvoicingView';
    const 行=Array.from({length:3},(_,i)=>({id:'p'+i,name:'编造项目'+i,customerId:'c'+i,customerName:'编造客户'+i,ownerId:'u0',ownerName:'编造甲',phase:'线索',node:'潜客培育',result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:100,currency:'CNY',updatedAt:'2000-01-02T00:00:00.000Z',下一步时间:null}));
    const 票=(i)=>({id:'i'+i,客户Id:'c'+i,客户:'编造客户'+i,订单号:'订单'+i,可开票金额:100,已手改:false,合同金额:100,居间费:0,其他费用:null,币种:'CNY',已开票:false,取消不给:null,开票态:'none',开票:{已开票金额:0,已开票币种:'CNY',开票比:0}});
    const 一套=(size)=><div data-size={size}><Button size={size}>键</Button><Button size={size} type="primary" danger>键</Button><Input size={size}/><Input size={size} allowClear/><InputNumber size={size}/><Select size={size} style={{width:120}}/><DatePicker size={size}/></div>;
    const 屏={
      控件:()=><main>{一套('small')}{一套('middle')}<Tag>签</Tag><Checkbox>勾</Checkbox><Alert title="提示"/><Card>卡</Card><div data-size="large"><Select size="large" style={{width:120}}/></div><Table rowKey="k" pagination={false} columns={[{title:'列',dataIndex:'k'}]} dataSource={[{k:'甲'}]}/><Modal open title="弹框" getContainer={false}>内容</Modal></main>,
      项目:()=><Projects 行={行} 列={看板分列(行)} 总数={3} 页={1} 每页={20} users={[{id:'u0',name:'编造甲',email:'a'}]} filters={{keyword:'',ownerId:'',pool:'',phase:''}} 企业版 能新建 待交接={null}/>,
      财务:()=><InvoicingView 行={[0,1,2].map(票)} 总数={3} 页={1} 每页={20} 能勾 有开票金额列 条件={{keyword:'',status:'',createdFrom:'',createdTo:''}}/>,
    };
    window.__画=(k)=>createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>{屏[k]()}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(屏: string, 深 = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(10_000);
  await page.route("http://radius.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${深 ? ' data-mode="dark"' : ""}><meta charset='utf-8'><div id='root'></div></html>` }));
  await page.goto(`http://radius.test/${encodeURIComponent(屏)}`);
  for (const f of ["globals.css", "dark.css", "antd-dark.css", "../packs/finance/ui/invoicing/invoicing-page.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((k) => (window as unknown as { __画: (k: string) => void }).__画(k), 屏);
  await page.locator("#root .ant-btn:visible").first().waitFor();
  return page;
}
const 圆 = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).borderTopLeftRadius))]);
const 键 = ".ant-btn:not(.ant-btn-circle):not(.ant-btn-text):not(.ant-btn-link)";
const 控件 = ":is(.ant-input-outlined:not(.ant-input-affix-wrapper *), .ant-input-number, .ant-select, .ant-picker)";

for (const 深 of [false, true]) it(`按键胶囊、框类控件 10，标签不带圆角、弹框 16、提示条 10，勾选框不跟着变圆（${深 ? "深" : "浅"}色）`, async () => {
  const page = await 开("控件", 深);
  for (const s of ["small", "middle"]) {
    expect(await page.locator(`[data-size=${s}] > ${键}`).count(), s).toBe(2);
    expect(await 圆(page, `[data-size=${s}] > ${键}`), s).toEqual(["999px"]);
    expect(await page.locator(`[data-size=${s}] > ${控件}`).count(), s).toBe(5);
    expect(await 圆(page, `[data-size=${s}] > ${控件}`), s).toEqual(["10px"]);
  }
  expect(await 圆(page, "main > .ant-tag")).toEqual(["0px"]); // 标签没底没框，圆角归零，免得裁切时切掉末字（T-1625）
  expect(await 圆(page, ".ant-modal-container")).toEqual(["16px"]);
  expect(await 圆(page, ".ant-alert")).toEqual(["10px"]);
  expect(await 圆(page, ".ant-checkbox")).toEqual(["4px"]);
  expect(await 圆(page, "main > .ant-card")).toEqual(["16px"]);
  expect(await 圆(page, "[data-size=large] > .ant-select")).toEqual(["10px"]);
  expect(await page.locator("main .ant-table-thead th, main .ant-table-tbody tr.ant-table-row td").evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().height)))])).toEqual([40]);
  await page.close();
});

for (const 屏 of ["项目", "财务"]) it(`${屏}页真画：带框的按键胶囊，输入框、下拉 10；筛选条的下拉和输入框同一条细边`, async () => {
  const page = await 开(屏);
  await page.locator(".list-bar .ant-select").first().waitFor();
  expect(await page.locator(`#root ${键}`).count()).toBeGreaterThan(0);
  // 不是胶囊的键连类名一起报出来，好定位是哪颗
  // 例外：筛选条里带字的默认钮（「更多筛选」等）和同排下拉一个样，走控件档 10（20-home-final.css「列表筛选条」；「我们的样子」：相同的要保持一致、钮和输入框 --r-ctl）
  expect(await page.locator(`#root ${键}`).evaluateAll((els) => els.filter((e) => getComputedStyle(e).borderTopLeftRadius !== (e.matches(".list-bar .ant-btn-default:not(.ant-btn-icon-only)") ? "10px" : "999px")).map((e) => `${e.className}｜${e.textContent}`))).toEqual([]);
  expect(await 圆(page, `#root ${控件}`)).toEqual(["10px"]);
  expect(await page.locator(".list-bar .ant-select").evaluateAll((els) => [...new Set(els.map((e) => getComputedStyle(e).borderTopWidth))])).toEqual(["1px"]); // 12-25 改版庚2：筛选条下拉和详情页输入框同一套（20-home-final.css「列表筛选条」），同 ent-list-filter-pill
  await page.close();
});
