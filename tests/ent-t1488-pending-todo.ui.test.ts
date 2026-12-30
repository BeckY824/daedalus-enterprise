/** T-1488 界面：财务待办「老订单提成待定」，真浏览器、固定数据，1280 和 390。数据都是编的 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "old-orders", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷||0)+1},push(){},prefetch(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/ViewAsContext$/, "export const 看别人时收=(C,改)=>(p)=><C {...p} {...(window.__看别人?改(p):{})}/>;export const useViewAs=()=>null;");
  stub(/NavProgress$/, "export const LinkPending=()=>null;");
  stub(/(^|\/)ShipRelease$|InvoiceAskList$|TodoDrawer$/, "export default ()=>null;");
  stub(/(proof|refund|contract-change|shipment|platform)-actions$/, "const f=async()=>({ok:true});export const 记手续费Action=async()=>({ok:true}),确认回款Action=f,退回凭证Action=f,确认退款=f,退回退款Action=f,审变更Action=f,批量放行动作=f,确认退货Action=f;");
  stub(/pending-judge-actions$/, "export const 批量判项目提成待判定=async(ids,选)=>{(window.__calls||=[]).push([ids,选]);if(window.__断)throw new TypeError('Failed to fetch');return {ok:true,结果:ids.map(id=>({id,...((window.__回||{})[id]||{结果:'成了'})}))}};export const 读老订单提成待定Action=async(页)=>window.__页[页];");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Todo from '@/packs/finance/ui/invoicing/board/Todo';
    const root=createRoot(document.getElementById('root'));
    window.__render=(d)=>root.render(<ConfigProvider locale={zhCN}><App><Todo 数据={d}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 行 = (n: number) => ({
  id: `p${n}`, projectId: `p${n}`, 客户: "编造客户有限公司", 项目: `编造项目${n}号`, 链: "/x", 金额: 120000, 币种: "CNY", 提人: "测试销售甲", 天: 400, 签约日: "某日", 结清日: null,
  会固定: n % 2 === 1, 差什么: n % 2 === 1 ? [] : ["底价没填（项目负责人在「提成」卡里填）"], 能办: true,
});
const 数据 = (总数: number) => ({ 放行: [], 底价: [], 到账: [], 退款: [], 合同: [], 开票: [], 取消: [], 退货: [], 结算: [], 追款人们: [],
  老订单: { 总数, 页: 1, 每页: 50, 行: Array.from({ length: Math.min(总数, 50) }, (_, i) => 行(i + 1)) } });
type W = { __calls?: unknown[]; __回?: object; __断?: boolean; __刷?: number; __看别人?: boolean; __页?: object; __render: (d: object) => void };
async function open(width: number, 总数: number, 设: Partial<W> = {}) {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://todo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0;padding:12px'><div id='root'></div>" }));
  await page.goto("http://todo.test");
  await page.addStyleTag({ content: 读全局样式() + fs.readFileSync(path.resolve("src/packs/finance/ui/invoicing/board/todo.css"), "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([d, s]) => { Object.assign(window, s); (window as unknown as W).__render(d as object); }, [数据(总数), 设] as const);
  return page;
}
const 组 = (p: Page) => p.getByTestId("ftd-老订单");
const 栏 = (p: Page) => p.getByTestId("ftd-old-bar");
const 弹 = (p: Page) => p.getByRole("dialog");
const 全选 = (p: Page) => p.getByRole("checkbox", { name: "选本页全部" }).check();
const 图 = (p: Page, 名: string) => process.env.T1488_SHOT ? p.screenshot({ path: `${process.env.T1488_SHOT}/T-1488-${名}.png` }) : null;

for (const 宽 of [1280, 390]) {
  it(`${宽}：0 单整组不出；51 单带总数、全选只算本页、不横向撑出`, async () => {
    const 空 = await open(宽, 0);
    await 空.getByText("现在没有要办的").waitFor();
    expect(await 组(空).count()).toBe(0);
    await 空.close();
    const p = await open(宽, 51, { __页: { 2: { 总数: 51, 页: 2, 每页: 50, 行: [行(51)] } } });
    await p.getByRole("heading", { name: "老订单提成待定（51）" }).waitFor();
    expect(await 栏(p).count()).toBe(0);
    await 图(p, `${宽}-列表`);
    await 全选(p);
    await 栏(p).getByText("已选 50 单").waitFor();
    expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    for (const b of await 组(p).locator(".ftd-row").first().getByRole("button").all()) expect((await b.boundingBox())!.height).toBeLessThan(40);
    await 图(p, `${宽}-全选`);
    await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const 末 = (await 组(p).locator(".ftd-row").last().boundingBox())!, 底 = (await 栏(p).boundingBox())!;
    expect(末.y + 末.height).toBeLessThanOrEqual(底.y + 1);
    await 组(p).getByTitle("2").click();
    await 组(p).getByText("编造项目51号", { exact: false }).waitFor();
    expect(await 栏(p).count()).toBe(0);
    await p.close();
  });
  it(`${宽}：单个选先确认；部分没固定、别人先选了、失败留着还勾着`, async () => {
    const p = await open(宽, 3, { __回: { p2: { 结果: "没固定", 说明: "提成还没算出来：底价没填" }, p3: { 结果: "失败", 说明: "编造的失败原因" } } });
    await 组(p).locator('[data-id="p1"]').getByRole("button", { name: "线下已结清" }).click();
    await 弹(p).getByText("把这 1 单记为提成已线下结清？").waitFor();
    expect(await p.evaluate(() => (window as unknown as W).__calls)).toBeUndefined();
    await 弹(p).getByRole("button", { name: /再\s?想\s?想/ }).click();
    await 弹(p).waitFor({ state: "hidden" });
    await 全选(p);
    await 栏(p).getByRole("button", { name: "系统算" }).click();
    await 弹(p).getByText("选完通知负责人和直属上级").waitFor();
    await 图(p, `${宽}-确认`);
    await 弹(p).getByRole("button", { name: /系\s?统\s?算/ }).click();
    const 报 = p.getByTestId("ftd-old-result");
    await 报.getByText("成了 1 单").waitFor();
    await 报.getByText("底价没填", { exact: false }).waitFor();
    await 报.getByText("编造的失败原因", { exact: false }).waitFor();
    expect(await 组(p).locator(".ftd-row").count()).toBe(1);
    expect(await p.getByRole("checkbox", { name: "勾选 编造项目3号" }).isChecked()).toBe(true);
    await 图(p, `${宽}-结果`);
    await p.close();
  });
}
it("别人先选了：说已经选过，从列表消失；最后一单办完结果还在", async () => {
  const p = await open(1280, 1, { __回: { p1: { 结果: "已经选过" } } });
  await 组(p).getByRole("button", { name: "系统算" }).click();
  await 弹(p).getByRole("button", { name: /系\s?统\s?算/ }).click();
  await p.getByTestId("ftd-old-result").getByText("已经选过 1 单").waitFor();
  expect(await 组(p).locator(".ftd-row").count()).toBe(0);
  await p.close();
});
it("断网：不刷新、勾选还在", async () => {
  const p = await open(390, 3, { __断: true });
  await 全选(p);
  await 栏(p).getByRole("button", { name: "线下已结清" }).click();
  await 弹(p).getByRole("button", { name: /线下已结清/ }).click();
  await p.getByTestId("ftd-old-result").waitFor();
  await 栏(p).getByText("已选 3 单").waitFor();
  expect(await p.evaluate(() => (window as unknown as W).__刷 ?? 0)).toBe(0);
  await p.close();
});
it("看别人视角：整组不能办", async () => {
  const p = await open(1280, 3, { __看别人: true });
  await 组(p).locator(".ftd-row").first().waitFor();
  expect(await 组(p).getByRole("checkbox").count()).toBe(0);
  expect(await 组(p).getByRole("button").count()).toBe(0);
  await p.close();
});
