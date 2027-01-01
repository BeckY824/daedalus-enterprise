/** T-0957 审后修：设了「只看某人」的人点开「未归属」联系人只能看：格子、保存、彻底删除灰着写原因，表单顶上常显那一句（未归属用的老表单走联系人页；企业版带号码种类那套直接挂表单）；没设的人照旧能改能删。 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 只看某人话 } from "@/lib/biz-core/permissions";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "unassigned-view-only", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>'/contacts';export const useSearchParams=()=>new URLSearchParams();");
  stub(/components\/DataList$/, "export default function D(p){return <button onClick={()=>p.行点击&&p.行点击(window.行)}>开这行</button>}");
  stub(/customer-detail-actions$|(^\.\/actions|\[id\]\/actions)$/, `const f=async()=>{window.次=(window.次||0)+1;return {ok:true,挂到:null}};
    export const saveContact=f,saveUnassignedContact=f,deleteContact=f,deleteUnassignedContact=f,detachContact=f,undoDetachContact=f,restoreContact=f,联系人号码先查=async()=>({ok:true,撞了:[]});`);
  stub(/^\.\/contact-link-actions$/, "export const 挂到客户=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import Contacts from '@/app/(app)/contacts/ContactsView';import Form from '@/app/(app)/customers/[id]/ContactForm';
    createRoot(document.getElementById('root')).render(<App><BusinessProvider value={DEFAULT_BUSINESS}>
      {window.种类?<Form open onClose={()=>{}} onSaved={()=>{}} record={window.行} 未归属 onDelete={()=>({ok:true})} 只看挡话={window.挡话??undefined} 号码种类={window.种类}/>:<Contacts rows={[window.行]} 总数={1} keyword="" 学员们={[]} 有客户 新建挡话={window.挡话??undefined} users={[{id:'a',name:'甲'}]}/>}</BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("未归属的行点开：设了的只能看，没设的照旧", async () => {
  for (const 种类 of [null, [{ 名: "手机", kind: "phone", active: true }]]) for (const 挡话 of [只看某人话, null]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
    await page.route("http://un.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://un.test"); await page.addStyleTag({ content: readFileSync("src/app/styles/04-common.css", "utf8") });
    await page.evaluate((x) => { Object.assign(window, x); }, { 挡话, 种类, 行: { id: "u1", name: "王经理", position: null, phone: null, email: null, wechat: null, isPrimary: false, remark: null, 未归属: true, customerId: "", ownerId: "", ownerName: "" } });
    await page.addScriptTag({ content: bundle });
    if (!种类) await page.getByRole("button", { name: "开这行" }).click();
    const 框 = page.getByRole("dialog"), 存 = 框.getByRole("button", { name: /^保\s*存$/ }), 删 = 框.getByRole("button", { name: "彻底删除" });
    await 存.waitFor();
    expect(await 框.locator("#name").inputValue()).toBe("王经理");
    const 顶句 = 框.getByTestId("contact-view-only");
    expect(await 顶句.count()).toBe(挡话 ? 1 : 0);
    if (挡话) { expect(await 顶句.isVisible()).toBe(true); expect(await 顶句.innerText()).toBe(挡话); }
    const 企业格 = 种类 ? [框.getByLabel("号码类型"), 框.locator("#号码们_0_value"), 框.locator("#birthday")] : [];
    for (const x of [存, 删, 框.locator("#name"), 框.locator("#remark"), ...企业格]) expect(await x.isDisabled()).toBe(!!挡话);
    if (挡话) {
      for (const x of [存, 删]) {
        await page.mouse.move(0, 0);
        await expect.poll(() => page.locator(".ant-tooltip:visible").count()).toBe(0);
        await x.scrollIntoViewIfNeeded(); await x.hover({ force: true });
        await expect.poll(() => page.locator(".ant-tooltip:visible").allInnerTexts(), { message: `${种类 ? "企业版" : "老"}表单 ${await x.innerText()} ${JSON.stringify(await x.boundingBox())}` }).toEqual([挡话]);
      }
    } else {
      expect(await 框.locator("[data-off]").count()).toBe(0);
      await 框.locator("#name").fill("改了名"); await 存.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { 次?: number }).次)).toBe(1);
    }
    await page.close();
  }
}, 60_000);
