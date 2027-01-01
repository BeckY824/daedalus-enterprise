/**
 * 1215A-25（UI-09 / UI-10）：新建客户表单——同一格不并排两句、服务端拒绝落到字段（对不上写按钮上方一行）、保存键的字不变、
 * 改了那一格旧错当场消失；手机宽 390 同样成立。不涉及日期，不依赖真实今天。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "form-err-1215a25", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$/, `const f=${空跑};
    export const saveCustomer=async x=>{window.__存=x;return window.__回??{ok:true,id:'new'}},checkDuplicate=async(p)=>window.__撞&&p===window.__撞?{id:'d1',name:'老客户',salesOwnerName:'小张',createdAt:null}:null,推荐人候选=async()=>[],供应商候选=async()=>[];`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomerForm from '@/app/(app)/customers/CustomerForm';
    const root=createRoot(document.getElementById('root'));
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    window.__render=({编辑})=>{root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomerForm open editing={编辑?{id:'c1',name:'老客户',phone:'13800000001',salesOwnerId:'u2',salesOwnerName:'小张',followStatus:'待跟进',decisionStatus:'了解中',updatedAt:'2000-01-01T00:00:00.000Z'}:null} users={users} channels={[]} onClose={()=>{}}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


async function 打开(宽 = 1366, 设: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test/"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: (x: { 编辑: boolean }) => void }).__render({ 编辑: false }));
  await page.getByRole("button", { name: /保\s*存/ }).first().waitFor();
  return { page, errors };
}
const 轮询 = <T,>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 });
const 键 = (page: Page) => page.getByRole("button", { name: /保\s*存|没存上/ }).first();
/** 键上的字去掉空格（antd 两个汉字的按钮会插空格） */
const 键字 = async (page: Page) => ((await 键(page).innerText()) || "").replace(/\s/g, "");
const 项 = (page: Page, 名: string) => page.locator(".ant-form-item").filter({ has: page.locator(`#${名}`) });

describe("1215A-25 客户表单：一格一句话、服务端拒绝落到字段、保存键不改字", () => {
  it("没填点保存：每格只一句红字，键上的字不变，焦点落到第一处，没有「没存上」浮签", async () => {
    const { page, errors } = await 打开();
    try {
      await 键(page).click();
      await 轮询(() => 项(page, "name").locator(".ant-form-item-explain-error").count()).toBe(1);
      expect(await 项(page, "phone").locator(".ant-form-item-explain-error").count()).toBe(1);
      expect(await 键字(page)).toBe("保存");
      expect(await page.locator(".save-why").count()).toBe(0);
      await 轮询(() => page.evaluate(() => document.activeElement?.id)).toBe("name");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("两句打架：号码撞号的黄条在，改了号码当场收掉；再改回去不留旧条", async () => {
    const { page, errors } = await 打开(1366, { __撞: "13800001111" });
    try {
      await page.locator("input#phone").fill("13800001111");
      await page.locator("input#phone").blur();
      await 轮询(() => page.getByText("已有客户用这个号码").count()).toBe(1);
      await page.locator("input#phone").fill("13800001112");
      await 轮询(() => page.getByText("已有客户用这个号码").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("服务端拒绝对得上号码格：红字写在号码下面、滚到并聚焦、键字不变、不浮签；改一格旧错当场消失", async () => {
    const 话 = "同事 小张 名下已经有这个号码，请勿重复录入；要接手请找 小张 或老板";
    const { page, errors } = await 打开(1366, { __回: { ok: false, error: 话 } });
    try {
      await page.locator("input#name").fill("测试客户甲");
      await page.locator("input#phone").fill("13800001111");
      await 键(page).click();
      await 轮询(() => 项(page, "phone").locator(".ant-form-item-explain-error").allInnerTexts()).toEqual([话]);
      await 轮询(() => page.evaluate(() => document.activeElement?.id)).toBe("phone");
      expect(await 键字(page)).toBe("保存");
      expect(await page.locator(".save-why, .fm-foot-err").count()).toBe(0);
      // 同一格不并排第二句
      expect(await 项(page, "phone").locator(".ant-form-item-explain-error").count()).toBe(1);
      await page.locator("input#phone").fill("13800001112");
      await 轮询(() => 项(page, "phone").locator(".ant-form-item-explain-error").count()).toBe(0);
      expect(await 键字(page)).toBe("保存");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  for (const 宽 of [1366, 390]) {
    it(`服务端拒绝对不上任何一格：写在按钮上方一行、键字不变、已填的不丢、改一格就收（宽 ${宽}）`, async () => {
      const 话 = "这位销售今天新建的客户已经到上限了，请明天再建或联系管理员";
      const { page, errors } = await 打开(宽, { __回: { ok: false, error: 话 } });
      try {
        await page.locator("input#name").fill("测试客户乙");
        await page.locator("input#phone").fill("13800002222");
        await 键(page).click();
        const 行 = page.locator(".fm-foot-err");
        await 轮询(() => 行.allInnerTexts()).toEqual([话]);
        expect(await 键字(page)).toBe("保存");
        expect(await page.locator(".save-why").count()).toBe(0);
        // 行在按钮上方，且整行落在窗口里
        const r = (await 行.boundingBox())!, k = (await 键(page).boundingBox())!;
        expect(r.y + r.height).toBeLessThanOrEqual(k.y);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(宽);
        expect(await page.locator("input#name").inputValue()).toBe("测试客户乙");
        expect(await page.locator("input#phone").inputValue()).toBe("13800002222");
        await page.locator("input#name").fill("测试客户乙丙");
        await 轮询(() => 行.count()).toBe(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
});
