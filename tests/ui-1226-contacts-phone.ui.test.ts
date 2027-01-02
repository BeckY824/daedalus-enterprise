/**
 * UI-1226 看图修：390 联系人页。卡片和公海、客户同一种（白底细边框、圆角 16、内距 12）；
 * 三个筛选框一行一个、高 44、占位字露全；没在用的「重置」不占行，筛选到第一张卡不超过组间距 24。
 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";
let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "contacts-phone", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/\/ContactForm$/, "export default function F(){return null}");
  stub(/customer-detail-actions$/, "export const deleteUnassignedContact=async()=>({ok:true}),restoreContact=async()=>({ok:true}),deleteContact=restoreContact,detachContact=restoreContact,undoDetachContact=restoreContact;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Contacts from '@/app/(app)/contacts/ContactsView';
    const base={position:'总经理',phone:'13800001111',email:null,wechat:null,isPrimary:false,remark:null,updatedAt:new Date(0).toISOString(),未归属:false,原来:null,customerId:'c',school:null,ownerName:'甲',ownerId:'a',ownerEmail:'a'};
    const rows=[{...base,id:'1',name:'王采购',customerName:'蓝湾科技'},{...base,id:'2',name:'李财务',customerName:'星河乐园'}];
    createRoot(document.getElementById('root')).render(<App><Contacts rows={rows} 总数={2} keyword="" 学员们={[]} users={[{id:'a',name:'甲',email:'a'},{id:'b',name:'乙',email:'b'}]}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("390：卡片样子、筛选框高和占位、筛选到首卡的空", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); page.setDefaultTimeout(5000);
  try {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://ct.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div class='shell'><main class='main' id='root' style='padding:0 12px'></main></div>" }));
    await page.goto("http://ct.test/contacts");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.locator(".dl-card").first().waitFor();
    const r = await page.evaluate(() => {
      const 框 = (e: Element) => e.getBoundingClientRect();
      const 解 = (v: string) => { const i = document.createElement("i"); i.style.color = `var(${v})`; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
      const s = getComputedStyle(document.querySelector(".dl-card")!), 模 = getComputedStyle(document.querySelector(".dl-card")!.closest(".wmod")!);
      const 控 = [...document.querySelectorAll<HTMLElement>(".list-bar .ant-input-affix-wrapper, .list-bar .ant-select")];
      const 尺 = document.createElement("i"); 尺.style.background = "var(--glass)"; document.body.append(尺); const 玻 = { ...{ backgroundColor: getComputedStyle(尺).backgroundColor, backgroundImage: getComputedStyle(尺).backgroundImage } }; 尺.remove();
      return {
        卡: [s.backgroundColor, s.borderTopWidth, s.borderTopLeftRadius, s.paddingTop],
        模: [模.backgroundColor === 玻.backgroundColor && 模.backgroundImage === 玻.backgroundImage, 模.borderTopWidth, 模.borderTopLeftRadius],
        高: 控.map((e) => 框(e).height),
        截断: [...document.querySelectorAll<HTMLElement>(".list-bar .ant-select-placeholder")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent),
        到首卡: 框(document.querySelector(".dl-card")!).top - Math.max(...控.map((e) => 框(e).bottom)),
        横滚: document.documentElement.scrollWidth > innerWidth,
      };
    });
    // 12-26：白模块里的列表卡是行，不再自己画底和框；白底、1px 边、16 圆角归外面的模块
    expect(r.卡).toEqual(["rgba(0, 0, 0, 0)", "0px", "0px", "12px"]);
    expect(r.模).toEqual([true, "1px", "16px"]);
    expect(r.高).toEqual([44, 44, 44]);
    expect(r.截断).toEqual([]);
    expect(r.到首卡, JSON.stringify(r)).toBeLessThanOrEqual(24);
    expect(r.横滚).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
