import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 落点保住脚本 } from "@/lib/link-focus-head";
/* 财务提醒直开落点与版面：锚点丢了还能落到卡；卡顶让开手机顶栏；签好件那行不出卡；两个日期框有字样；发货卡第一行看得全。数据全是编的 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "landing-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/projects';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>};export const useLinkStatus=()=>({pending:false});");
  stub(/^\.\/shipment-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,批量开通前已发货动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,改完再提动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,客户退回动作=f,放行摆数动作=f,放行发货动作=f;");
  stub(/^\.\/contract-change-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/contract-change-actions$/, "const f=async()=>({ok:true});export const 发起变更Action=f,撤回变更Action=f,审变更Action=f;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    import ContractChangeCard from '@/packs/finance/ui/projects/id/finance/ContractChangeCard';
    import PreShippedList from '@/packs/finance/ui/projects/pre-shipped/PreShippedList';
    const 单={id:'s1',seq:1,status:'待放行',method:'叫车',expectedDay:'2000-01-01',content:'设备一套',receiverName:'收货甲',receiverPhone:'13800000009',address:'编造地址',已请代办:true};
    const 批=()=><PreShippedList 单们={[{id:'p1',项目:'编造项目',客户:'编造客户',节点:'生产备货',代:null}]}/>;
    const 数={单们:[单],当前:'s1',能:{请代办:true,标开通前:true},开通前:null,摆数:null,先取消才能标:false};
    const 变={可发起:false,币:'CNY',合同们:[],提示:[],变更们:[{id:'c1',kind:'改金额',status:'已同意',合同名:'编造合同',旧:'¥10,000',新:'¥12,000',差:'增加 ¥2,000',原因:'编造原因',发起人:'测试甲',发起时间:0,签件们:[],提示:[],能审:false,能撤:true,能传:true,新数:12000,新币:'CNY'}]};
    const 景={批,发货:()=><ShipmentCard projectId='p1' 数据={数}/>,变更:()=><ContractChangeCard projectId='p1' 数据={变}/>};
    window.__开=名=>{const C=景[名];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><C/></App></ConfigProvider>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 样 = () => 读全局样式() + 读样式文件("(app)/projects/[id]/contract-card.css") + 读样式文件("../packs/finance/ui/projects/id/finance/finance.css") + 读样式文件("../packs/finance/ui/projects/id/finance/shipment.css");
async function 开(width: number, 尾 = "/", 宽 = 0, 垫 = false) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  await page.route("http://land.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width'><head><script>${落点保住脚本}</script></head><body style='margin:0'>${垫 ? "<div style='height:1500px'></div>" : ""}<div id='root' style='${宽 ? `width:${宽}px` : "padding:12px"}'></div>${垫 ? "<div style='height:2000px'></div>" : ""}` }));
  await page.goto(`http://land.test${尾}`);
  return page;
}
async function 画(page: Page, 景: string) {
  await page.addStyleTag({ content: 样() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
}
const 亮 = (page: Page) => page.evaluate(() => !!document.getElementById("project-shipment")?.hasAttribute("data-flash"));

it.each([
  ["服务端转去客户页时丢了锚点", "/projects/p1#project-shipment", "/customers/c1?project=p1"],
  ["没登录：登录页带着锚点，登录后整页跳回时没了", "/login?next=%2Fprojects%2Fp1#project-shipment", "/customers/c1?project=p1"],
])("%s：照样落到发货卡并亮", async (_名, 先, 后) => {
  const page = await 开(1440, 先, 0, true);
  await page.goto(`http://land.test${后}`);
  await 画(page, "发货");
  await expect.poll(() => 亮(page)).toBe(true);
  expect(await page.evaluate(() => new URLSearchParams(location.search).get("card"))).toBe("project-shipment");
  await page.close();
}, 30_000);

it("留下的落点只认同一个项目、只用一次", async () => {
  const page = await 开(1440, "/projects/p2#project-shipment", 0, true);
  await page.goto("http://land.test/customers/c1?project=p1");
  await 画(page, "发货");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => location.search)).toBe("?project=p1");
  expect(await 亮(page)).toBe(false);
  await page.close();
}, 30_000);

it("手机：卡顶让开固定顶栏", async () => {
  const page = await 开(390, "/?card=project-shipment", 0, true);
  await page.evaluate(() => document.documentElement.style.setProperty("--m-top-h", "48px"));
  await 画(page, "发货");
  await expect.poll(() => 亮(page)).toBe(true);
  // 最后一次对齐在 1.6 秒：等它滚完、位置停稳了再量，滚动途中路过 48 不算
  await page.waitForTimeout(1700);
  const 顶 = () => page.evaluate(() => Math.round(document.getElementById("project-shipment")?.getBoundingClientRect().top ?? -1));
  let 上 = NaN;
  await expect.poll(async () => { const 现 = await 顶(), 稳 = 现 === 上; 上 = 现; return 稳; }, { interval: 200, timeout: 4000 }).toBe(true);
  expect(上).toBe(48);
  await page.close();
}, 30_000);

const 出卡 = (page: Page, 卡: string) => page.evaluate(id => {
  const 框 = document.querySelector(`[data-testid=${id}]`)!.getBoundingClientRect();
  return [...document.querySelectorAll(`[data-testid=${id}] *`)].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > 框.right + 0.5; }).map(e => `${e.className || e.tagName} +${Math.round(e.getBoundingClientRect().right - 框.right)}`);
}, 卡);

it.each([[1440, 320], [1440, 280], [1440, 260], [1440, 240], [1280, 320], [1280, 280], [1024, 280], [390, 0]])("签好件那一行不出卡（视口 %i，卡宽 %i）", async (width, 宽) => {
  const page = await 开(width, "/", 宽);
  await 画(page, "变更");
  await page.getByLabel("签好件上的金额").waitFor();
  await page.waitForTimeout(300);
  expect(await 出卡(page, "contract-change-card")).toEqual([]);
  await page.close();
}, 30_000);

it.each([[1440, 280], [390, 0]])("发货卡第一行看得全、两个日期框有字样（视口 %i）", async (width, 宽) => {
  const page = await 开(width, "/", 宽);
  await 画(page, "发货");
  const 首行 = page.getByTestId("shipment-current").locator(".ship-line").first();
  await 首行.waitFor();
  expect(await 首行.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "开通前已发货" }).click();
  await page.getByText("发货日期（可不填）", { exact: true }).waitFor();
  expect(await 出卡(page, "shipment-card")).toEqual([]);
  await page.close();
}, 30_000);

it("批量页的日期框有字样", async () => {
  const page = await 开(390);
  await 画(page, "批");
  await page.getByLabel("发货日期（可不填）").waitFor();
  await page.close();
}, 30_000);
