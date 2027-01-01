import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* T-1683 参考底价减负：375 宽手机上完成节点框当场选产品需求、价格卡小字，不横滚、点得到。数据全是编的。 */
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
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Modal} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import PriceCard from '@/packs/finance/ui/projects/id/finance/PriceCard';
    import {ProjectFillRequired} from '@/app/(app)/projects/[id]/ProjectFillRequired';
    const p=值=>({id:'p1',name:'编造项目',amount:0,currency:'CNY',phase:'商机',customer:{id:'c1'},contact:null,渠道们:[],项目附件:{},回款们:[],线索验证:{},只能看字段:[],
      画像:{项们:[{键:'productNeeds',选项:['常规标品','硬件定制']}],值:{productNeeds:值}},成交钱:{},项目新字段:{},备货物流:{物流状态:{选项:[]}},财务板块:{卡:{建议成交价:{}}},必填:{配了:['建议成交价'],还差:['建议成交价']}});
    const 框=值=>()=><Modal open title='完成节点' footer={null} width={520}><ProjectFillRequired p={p(值)} 联系人们={[]} 能就地改 改不了话='' 现在在='商机' 能推进 完成到字='下一节点' 忙={false} on完成={()=>{}} on关={()=>{}} on去={()=>{}} 读草稿={()=>undefined} 留草稿={()=>{}}/></Modal>;
    const 卡=数据=>()=><PriceCard projectId='p1' 数据={数据}/>;
    const 景={没选:框([]),已选非标:框(['硬件定制']),
      老项目卡:卡({能看:true,能填:false,缺财务:false,价:null,话:'老项目，交付结清前由财务补上',成交:{amount:800000,currency:'CNY'},汇率:{},赢单汇率:{},办法:'附同意可继续',提示:null,记录:[]}),
      看不到价卡:卡({能看:false,已附同意:false,话:'标品不用填参考底价'})};
    window.__开=名=>{const C=景[名];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><div style={{padding:12}}><C/></div></App></ConfigProvider>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://price.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://price.test/");
  await page.addStyleTag({ content: 读全局样式() + 读样式文件("(app)/projects/[id]/contract-card.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(n => (window as unknown as { __开: (x: string) => void }).__开(n), 景);
  await page.waitForTimeout(500); // 弹框进场动画
  return { page, errors };
}
const 不横滚 = async (page: Page) => expect(await page.evaluate(() => ({
  页宽: document.documentElement.scrollWidth <= innerWidth,
  出屏: [...document.querySelectorAll("[data-testid=price-card] *, .ant-modal-body *")].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > innerWidth + 0.5 || b.left < -0.5); }).length,
}))).toEqual({ 页宽: true, 出屏: 0 });

it("没选产品需求：框里当场能选，不出「请财务填」；选上后能保存并完成", async () => {
  const { page, errors } = await 开("没选");
  await page.getByText("先选需求类型；选的是标品就不用等财务").waitFor();
  expect(await page.getByRole("button", { name: "请财务填" }).count()).toBe(0);
  const 主钮 = page.getByRole("button", { name: "保存并完成节点" });
  expect(await 主钮.isDisabled()).toBe(true);
  await page.locator('[data-required="需求类型"] .ant-select').tap();
  await page.locator(".ant-select-item-option[title='常规标品']").tap();
  await page.keyboard.press("Escape");
  expect(await 主钮.isEnabled()).toBe(true);
  await 不横滚(page);
  expect(errors).toEqual([]);
  await page.close();
});
it("选过非标：提示等财务填参考底价，「请财务填」照旧", async () => {
  const { page, errors } = await 开("已选非标");
  await page.getByText("等财务填参考底价").waitFor();
  await page.getByRole("button", { name: "请财务填" }).waitFor();
  expect(await page.locator('[data-required="需求类型"]').count()).toBe(0);
  await 不横滚(page);
  expect(errors).toEqual([]);
  await page.close();
});
it.each([["老项目卡", "老项目，交付结清前由财务补上"], ["看不到价卡", "标品不用填参考底价"]])("价格卡小字 %s：375 不横滚，没有「请财务填」", async (景, 话) => {
  const { page, errors } = await 开(景);
  await page.getByText(话).waitFor();
  expect(await page.getByText("等财务填参考底价").count()).toBe(0);
  expect(await page.getByRole("button", { name: "请财务填" }).count()).toBe(0);
  await 不横滚(page);
  expect(errors).toEqual([]);
  await page.close();
});
