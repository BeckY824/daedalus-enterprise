/**
 * T-0944：写完框、重开的「报告」说清「另有 N 处没写进去」，和「批次」页签同一个数；0 处不出；
 * 390 宽批次列表展开后原因在屏宽内折行，不用横着滚。真浏览器 + 真 antd + 全局样式，只桩掉服务端动作
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "t0944-import", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/settings';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/import-unfixed-actions$/, "export const 导入没固定名单=async()=>null;");
  stub(/enterprise-import-actions$/, 补全动作桩("src/app/(app)/settings/enterprise-import-actions.ts", `
    export const 企业版导入概况=async()=>window.__概况;export const 冲突列表=async()=>({总数:0,条目:[]});
    export const 取试跑报告=async(id)=>({状态:id==='b1'?'preview':'done',报告:window.__报告,没写格:id==='b1'?{数:0,满:false}:window.__没写格});
    export const 正式导入一段=async()=>({状态:'done',完了:true,总数:5,写到:5,新建:0,更新:0,跳过:5,冲突:0,失败:window.__失败,没写格:window.__没写格});`));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import 企业 from '@/app/(app)/settings/EnterpriseImportTab';
    import {实体顺序} from '@/lib/enterprise-import/types';
    const 时=new Date(1_700_013_600_000).toISOString();
    window.__render=(没写格,失败)=>{
      window.__没写格=没写格;window.__失败=失败;
      const 因='示例名单.xlsx 第 2 行：负责人没改：现负责人已经发起移交，还没了结，这一格先不换；移交了结后再导一次，或者请总管理直接转给新的负责人，别的格已经照写';
      const 批=(id,状态)=>({id,来源:'excel',类型:'full',状态,总数:5,写到:5,新建:0,更新:0,跳过:5,冲突:0,失败,人名:'QA',时间:时,完成时间:时,撤回时间:null,撤回账:null,没写格,失败明细:状态==='done'&&没写格.数+失败?Array(没写格.数+失败).fill(因):[]});
      window.__概况={写挡话:null,批次们:[批('b1','preview'),批('b2','done')],待定冲突:0,成员们:[],全部成员名:{},合法值们:{},同步:[],快照们:[]};
      const 类=()=>({待写:0,新建:0,更新:0,没变:0,并入:0,跳过:0,提醒:0});
      window.__报告={来源:'excel',生成于:时,文件:[{名:'示例名单.xlsx',实体:'customer',行数:5,提醒:[]}],提醒:[],合计:{记录:5,待写:5,跳过:0,提醒:0},
        按类:Object.fromEntries(实体顺序.map((e)=>[e,e==='customer'?{...类(),待写:5,更新:5}:类()])),问题:[],问题总数:0,问题分类:[],
        映射:{列:{},值:[],负责人:[],默认负责人:{id:'',名:''}},样例:{},公海:null,预演:null};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><企业/></BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 没写格: { 数: number; 满: boolean }, 失败 = 0) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(8000);
  await page.route("http://t0944.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t0944.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([a, b]) => (window as unknown as { __render: (a: unknown, b: unknown) => void }).__render(a, b), [没写格, 失败] as const);
  await page.getByRole("tab", { name: "批次" }).click();
  return page;
}

for (const [数, 失败, 满, 句] of [
  [2, 0, false, "另有 2 处没写进去，在「批次」页签展开能看原因"],
  [2, 3, false, "另有 2 处没写进去，在「批次」页签展开能看原因"],
  [200, 0, true, "另有至少 200 处没写进去，在「批次」页签展开能看原因"],
  [0, 3, false, null],
  [0, 0, false, null],
] as const) it(`没写进去 ${数} 处、失败 ${失败} 条：写完框和重开的报告${句 ? "都说这一句，批次里同一个数" : "都不出这句"}`, async () => {
  const page = await 开(1280, { 数, 满 }, 失败);
  try {
    await page.locator("button").filter({ hasText: /^看\s*报\s*告$/ }).click();
    await page.locator("button").filter({ hasText: /正式导入/ }).first().click();
    const 清单钮 = page.locator(".ant-modal button.ant-btn-primary").last();
    await 清单钮.click();
    const 框 = page.locator(".ant-modal-confirm").filter({ hasText: "导入完成" });
    const 字 = await 框.innerText();
    if (句) expect(字).toContain(句); else expect(字).not.toContain("另有");
    expect(字.includes(`${失败} 条没写进去`)).toBe(失败 > 0);
    await 框.locator("button").click();
    await 框.waitFor({ state: "detached" });
    if (句) {
      await page.locator(".ant-table-row-expand-icon-collapsed").first().click();
      await page.getByText(`没写进去的（${失败 ? `失败 ${失败} 条，另有` : "共"}${满 ? "至少" : ""} ${数} 处）：`).waitFor();
    }
    await page.locator("button").filter({ hasText: /^报\s*告$/ }).click();
    const 句们 = page.locator('[data-testid="ent-import-cells-skipped"]');
    if (句) expect(await 句们.innerText()).toContain(句); else { await page.getByText("示例名单.xlsx").first().waitFor(); expect(await 句们.count()).toBe(0); }
  } finally { await page.close(); }
});

it("390 宽：展开后原因整句在屏宽内折行", async () => {
  const page = await 开(390, { 数: 2, 满: false });
  try {
    await page.locator(".ant-table-row-expand-icon-collapsed").first().click();
    const 句 = page.getByText(/负责人没改/).first();
    await 句.waitFor();
    const 量 = await 句.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { 左: b.left, 右: b.right, 高: b.height }; });
    expect(量.左).toBeGreaterThanOrEqual(0);
    expect(量.右).toBeLessThanOrEqual(390);
    expect(量.高).toBeGreaterThan(40);
  } finally { await page.close(); }
});
