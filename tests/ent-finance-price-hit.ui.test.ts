import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* T-1056 参考底价：390 宽手机上价卡、就地小条、完成节点缺项框不横滚，「请财务填」和存的按钮够 44 高；1366 看不横滚。数据全是编的。
   要留截图给 SHOT_DIR=<目录> */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "price-hit-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/projects';export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default function d(f){const L=React.lazy(f);return p=><React.Suspense fallback={null}><L {...p}/></React.Suspense>}");
  stub(/^\.\/price-actions$|^@\/packs\/finance\/ui\/projects\/id\/finance\/price-actions$/, "export const 读请财务填Action=async()=>'可请',请财务填Action=async()=>'已提醒',存建议价Action=async()=>({ok:true}),存比价汇率Action=async()=>({ok:true});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `
    export const 编辑项目=async()=>({ok:true}),改项目画像Action=async()=>({ok:true}),勾项目交付=async()=>({ok:true}),补填项目底价=async()=>({ok:false,error:window.__缺汇率话});`));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useEffect} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Modal} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import PriceCard from '@/packs/finance/ui/projects/id/finance/PriceCard';
    import {useDetailNote} from '@/components/project/detail-note';
    import {ProjectFillRequired} from '@/app/(app)/projects/[id]/ProjectFillRequired';
    import {缺汇率话} from '@/lib/project/finance-board/price-words';
    window.__缺汇率话=缺汇率话(['CNY'],['USD']);
    const 数=能填=>({能看:true,能填,缺财务:false,价:{price:123456789.12,currency:'USD',quotedBy:'编造定价人'},成交:{amount:800000,currency:'CNY'},汇率:{EUR:7.812345},赢单汇率:{},办法:'附同意可继续',提示:null,记录:[]});
    function 条(){const [就地,节]=useDetailNote('p1');useEffect(()=>就地.error(window.__缺汇率话),[]);return <div>{节}</div>}
    const p={id:'p1',name:'编造项目',amount:0,currency:'USD',phase:'订单',结算:{订单:true,币种:'USD'},customer:{id:'c1'},contact:null,渠道们:[],项目附件:{},回款们:[],线索验证:{},只能看字段:[],
      画像:{项们:[],值:{}},成交钱:{},项目新字段:{},备货物流:{物流状态:{选项:[]}},必填:{配了:['底价','合同金额'],还差:['底价','合同金额'],底价:{能填:true,话:''}}};
    const 框=()=><Modal open title='完成节点' footer={null} width={520}><ProjectFillRequired p={p} 联系人们={[]} 能就地改 改不了话='' 现在在='订单' 能推进 完成到字='下一节点' 忙={false} on完成={()=>{}} on关={()=>{}} on去={()=>{}} 读草稿={()=>undefined} 留草稿={()=>{}}/></Modal>;
    const 赢=能填=>({...数(能填),汇率:{USD:7.25},赢单汇率:{USD:6.5}});
    const 景={赢单财务:()=><PriceCard projectId='p1' 数据={赢(true)}/>,赢单负责人:()=><PriceCard projectId='p1' 数据={赢(false)}/>,财务:()=><PriceCard projectId='p1' 数据={数(true)}/>,负责人:()=><PriceCard projectId='p1' 数据={数(false)}/>,小条:条,缺项框:框};
    window.__开=名=>{const C=景[名];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}><C/></div></App></ConfigProvider>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string, width: number) {
  const 手机 = width < 768;
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: 手机, isMobile: 手机 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://price.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  // ?bj= 是通知链带来的缺汇率币种：负责人那份据此出「请财务填」
  await page.goto("http://price.test/?bj=USD");
  await page.addStyleTag({ content: 读全局样式() + 读样式文件("(app)/projects/[id]/contract-card.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
  return { page, errors };
}
/** 页面和弹框不横滚、卡 / 小条 / 框里没有元素出屏；返回各按钮高 */
async function 量(page: Page, 名: string, width: number) {
  await page.waitForTimeout(500); // 弹框进场动画
  if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, `T-1056-${名}-${width}.png`), fullPage: true });
  const r = await page.evaluate(() => ({
    页宽: document.documentElement.scrollWidth,
    出屏: [...document.querySelectorAll("[data-testid=price-card] *, .pd-note, .pd-note *, .ant-modal-body *")].filter(e => {
      const b = e.getBoundingClientRect();
      return b.width > 0 && (b.right > innerWidth + 0.5 || b.left < -0.5);
    }).length,
    钮: Object.fromEntries([...document.querySelectorAll("button.ant-btn")].map(b => [b.textContent!.replace(/\s/g, ""), Math.round(b.getBoundingClientRect().height)])) as Record<string, number>,
    汇率行: [...document.querySelectorAll(".pc-rate-row")].map(e => {
      const s = [...e.children].map(c => c.getBoundingClientRect()), 中 = s.map(b => b.y + b.height / 2);
      return { 中线差: Math.round(Math.max(...中) - Math.min(...中)), 溢出: e.scrollWidth - e.clientWidth, 框宽: Math.round(s[1].width) };
    }),
  }));
  console.log("T-1056量", 名, width, JSON.stringify(r));
  expect(r.页宽).toBeLessThanOrEqual(width);
  expect(r.出屏).toBe(0);
  return r;
}

it("带 #project-price 进来：价卡是后下载的，画出来再滚过去", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://price.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='project-price'></div><div id='root'></div>" }));
  await page.goto("http://price.test/#project-price");
  await page.evaluate(() => { Element.prototype.scrollIntoView = function () { (window as unknown as { __滚: string }).__滚 = this.id; }; });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __开: (x: string) => void }).__开("财务"));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __滚?: string }).__滚)).toBe("project-price");
  await page.close();
});

it("只带 ?card=project-price 进来也滚到价卡", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://price.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='project-price'></div><div id='root'></div>" }));
  await page.goto("http://price.test/?card=project-price");
  await page.evaluate(() => { Element.prototype.scrollIntoView = function () { (window as unknown as { __滚: string }).__滚 = this.id; }; });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __开: (x: string) => void }).__开("财务"));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __滚?: string }).__滚)).toBe("project-price");
  await page.close();
});

it.each([1440, 390])("%i 宽：链接落到价卡并亮一下；上面内容晚到也对得齐；同一页再点还滚", async (width) => {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  await page.route("http://price.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><body style='margin:0;overflow-anchor:none'><div id='top' style='height:1500px'></div><div id='project-price'><div id='root'></div></div><div style='height:2000px'></div>" }));
  // 服务端跳转丢了锚点的样子：只剩 ?bj=
  await page.goto("http://price.test/?bj=USD");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __开: (x: string) => void }).__开("财务"));
  const 顶 = () => page.evaluate(() => Math.round(document.getElementById("project-price")!.getBoundingClientRect().top));
  const 亮 = () => page.evaluate(() => document.getElementById("project-price")!.hasAttribute("data-flash"));
  await expect.poll(亮).toBe(true);
  await page.evaluate(() => { document.getElementById("top")!.style.height = "2100px"; });
  await expect.poll(顶, { timeout: 4000 }).toBe(0);
  await page.waitForTimeout(1700); // 对齐拍子走完、亮过
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await 亮()).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("dl:link-focus", { detail: "/?bj=USD#project-price" })));
  await expect.poll(亮).toBe(true);
  await expect.poll(顶, { timeout: 4000 }).toBe(0);
  await page.close();
}, 30_000);

describe.each([390, 1366])("参考底价 %i 宽", (w) => {
  const 够高 = (钮: Record<string, number>, 名: string) => { expect(钮[名], 名).toBeGreaterThanOrEqual(w < 768 ? 44 : 20); };

  it("价卡（财务）：比价汇率一行，保存、保存汇率够高", async () => {
    const { page, errors } = await 开("财务", w);
    await page.getByRole("button", { name: /改\s*价/ }).click();
    await page.getByTestId("price-form").waitFor();
    const r = await 量(page, "价卡财务", w);
    expect(r.汇率行.length).toBeGreaterThan(0);
    for (const 行 of r.汇率行) { expect(行.中线差).toBeLessThanOrEqual(2); expect(行.溢出).toBeLessThanOrEqual(0); expect(行.框宽).toBeGreaterThanOrEqual(80); }
    够高(r.钮, "保存"); 够高(r.钮, "保存汇率");
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it.each([["价卡负责人", "负责人"], ["就地小条", "小条"]])("%s：请财务填够高", async (名, 景) => {
    const { page, errors } = await 开(景, w);
    await page.getByRole("button", { name: "请财务填" }).waitFor();
    够高((await 量(page, 名, w)).钮, "请财务填");
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("价卡（负责人）：附同意够高", async () => {
    const { page, errors } = await 开("负责人", w);
    await page.getByRole("button", { name: "低于参考底价，附同意" }).waitFor();
    够高((await 量(page, "价卡附同意", w)).钮, "低于参考底价，附同意");
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("完成节点缺项框：存底价被缺汇率拦下后，请财务填够高", async () => {
    const { page, errors } = await 开("缺项框", w);
    await page.getByRole("spinbutton", { name: "底价", exact: true }).fill("5000");
    await page.getByRole("button", { name: "先保存已填的" }).click();
    await page.getByRole("button", { name: "请财务填" }).waitFor();
    const r = await 量(page, "缺项框", w);
    够高(r.钮, "请财务填");
    const 框底 = await page.locator(".proj-fill-foot button.ant-btn").evaluateAll(bs => bs.map(b => Math.round(b.getBoundingClientRect().height)));
    expect(框底.length).toBeGreaterThanOrEqual(2);
    for (const h of 框底) expect(h, "框底按钮").toBe(w < 768 ? 44 : 32); // 1366 不变
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});

it.each(["赢单财务", "赢单负责人"])("%s：赢单登记过的币种，卡上写赢单那个数并注明，不写财务填的（T-1357）", async (景) => {
  const { page, errors } = await 开(景, 1440);
  const 卡 = page.getByTestId("price-card");
  await 卡.getByText("赢单登记的汇率").waitFor();
  const 字 = await 卡.innerText();
  expect(字).toContain("1 USD = 6.5 人民币");
  expect(字).not.toContain("7.25");
  expect(await 卡.getByLabel("USD 比价用汇率").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);
