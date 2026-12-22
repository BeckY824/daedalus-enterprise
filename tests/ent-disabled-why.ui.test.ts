/**
 * T-0456 灰按钮说明为什么点不了：灰按钮悬停 / 触屏点一下 / 键盘 Tab 到，都弹一句浅色说明；能点了就不弹、不占 Tab。
 * 真浏览器点真组件，数据编造。列表批量条见 ent-mobile-batch-transfer，客户详情转让框见 ent-cust-transfer-auto，推节点见 ent-project-detail。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "why-off", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/customers\/pool-actions$/, "export const 批准放回=async()=>({ok:true,批了:1,没成:[]}),驳回放回=async()=>({ok:true});");
  stub(/^\.\.\/payment-actions$/, "export const 手填回款汇率=async()=>({ok:true}),重取回款汇率=async()=>({ok:true,取到:true});");
  stub(/^\.\/pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,Button,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import {WhyOff} from '@/components/SchemeC';import Consequence from '@/components/ConsequenceDialog';
      import Transfer from '@/app/(app)/customers/TransferDialog';import Approvals from '@/app/(app)/pool/approvals/ReleaseApprovalView';
      import Linked from '@/app/(app)/customers/[id]/LinkedCustomers';import {PayFxLine} from '@/app/(app)/projects/[id]/PaymentFx';
      const 申请={id:'r1',userId:'u1',申请人:'申请人甲',kind:'customer',targetId:'t1',名称:'客户甲',reason:'客户要求',createdAt:'2000-01-02T03:04:05.000Z',day:'2000-01-02'};
      function 壳(){const [灰,set灰]=useState(true);return <div onClick={()=>{window.__行=(window.__行??0)+1}} style={{padding:80}}>
        <button id='前'>前</button><WhyOff why={灰?'先选一位，才能点':null} testid='壳'><Button disabled={灰} onClick={()=>{window.__点=1}}>动作</Button></WhyOff><button id='后' onClick={()=>set灰(!灰)}>后</button><i id='空'>空处</i></div>}
      const 景={
        壳:()=><壳/>,
        后果:()=><Consequence open 题='退回公海？' 后果={[{标:'之后',话:'谁都能领'}]} 原因={{选项:['联系不上','其他'],叫:'退回原因'}} 须知='我知道了' 是='退回公海' 做={()=>{}} onClose={()=>{}}/>,
        转让:()=><Transfer open 题='把 2 位客户转给' 人们={[{value:'u2',label:'小张'}]} 原因选项={['工作量调整','其他']} 自己='me' 做={()=>{}} onClose={()=>{}}/>,
        审批:()=><Approvals 行们={[申请]} 上限={20} 记录={[]}/>,
        关联:()=><Linked customerId='a' 关联们={[]} 只读={false} 起手/>,
        汇率:()=><PayFxLine x={{id:'p1',currency:'USD',amount:1,fxRate:null,paidAt:'2000-01-02'}} 能改/>,
      };
      window.__go=(n)=>{const C=景[n];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><C/></App></ConfigProvider>)};
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string, width = 1280, 触屏 = false) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, ...(触屏 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://why-off.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://why-off.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate((n) => (window as unknown as { __go: (n: string) => void }).__go(n), 景);
  return { page, errors, 关: () => ctx.close() };
}
const 浮层 = (page: Page, 话: string | RegExp) => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").filter({ hasText: 话 });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** 灰按钮外面那层：按钮确实灰着，三种办法里挑键盘焦点读一遍，返回浮层里的字 */
async function 灰着说(page: Page, 钮: Locator, 话: string | RegExp) {
  expect(await 钮.isDisabled()).toBe(true);
  await 钮.locator("xpath=..").focus();
  await 浮层(page, 话).first().waitFor();
}

it("悬停、键盘 Tab 都弹说明，浮层是浅色；移开 / 失焦收起", async () => {
  const { page, errors, 关 } = await 开("壳");
  try {
    await page.getByTestId("壳").hover();
    await 浮层(page, "先选一位，才能点").waitFor();
    const 底 = await page.locator(".ant-tooltip").first().evaluate((el) => [...el.querySelectorAll("*")].map((e) => getComputedStyle(e).backgroundColor).filter((c) => c !== "rgba(0, 0, 0, 0)"));
    for (const c of 底) expect(Math.min(...c.match(/[\d.]+/g)!.slice(0, 3).map(Number)), `浮层底色 ${c}`).toBeGreaterThan(200);
    await page.mouse.move(2, 2);
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    await page.locator("#前").focus();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-description"))).toBe("先选一位，才能点");
    await 浮层(page, "先选一位，才能点").waitFor();
    await page.keyboard.press("Enter");
    expect(await 浮层(page, "先选一位，才能点").count()).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __行?: number }).__行 ?? 0)).toBe(0);
    await page.keyboard.press("Tab");
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("390 触屏点一下弹出并停住、不带动外面那一行；点别处收起；能点了不弹、不占 Tab，按钮照常收点击", async () => {
  const { page, errors, 关 } = await 开("壳", 390, true);
  try {
    await page.getByTestId("壳").tap();
    await 浮层(page, "先选一位，才能点").waitFor();
    await page.waitForTimeout(500); // 手指抬起后的「移开」过了还在
    expect(await 浮层(page, "先选一位，才能点").count()).toBe(1);
    expect(await 不横滚(page)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __行?: number }).__行 ?? 0)).toBe(0);
    await page.locator("#空").tap();
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    await page.locator("#后").tap();
    expect(await page.getByTestId("壳").getAttribute("tabindex")).toBeNull();
    await page.getByRole("button", { name: /动\s*作/ }).tap();
    expect(await page.evaluate(() => (window as unknown as { __点?: number }).__点)).toBe(1);
    expect(await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

for (const 宽 of [1280, 390]) {
  it(`${宽} 后果框：没选原因、选「其他」没写、须知没勾，确认键各说各的；齐了能点`, async () => {
    const { page, errors, 关 } = await 开("后果", 宽);
    try {
      const 框 = page.getByRole("dialog"); const 钮 = 框.getByRole("button", { name: "退回公海" });
      await 灰着说(page, 钮, "退回原因要选");
      await 框.getByRole("radio", { name: "其他" }).click();
      await 灰着说(page, 钮, "退回选了「其他」，要写明原因");
      await 框.getByRole("radio", { name: "联系不上" }).click();
      await 灰着说(page, 钮, "先勾上「我知道了」");
      expect(await 不横滚(page)).toBe(true);
      await 框.getByRole("checkbox").check();
      expect(await 钮.isEnabled()).toBe(true);
      expect(await 钮.locator("xpath=..").getAttribute("tabindex")).toBeNull();
      expect(errors).toEqual([]);
    } finally { await 关(); }
  });
}

it("批量转让框：没选人说先选接手人；选了「其他」没写说要写明", async () => {
  const { page, errors, 关 } = await 开("转让");
  try {
    const 框 = page.getByRole("dialog"); const 钮 = 框.locator(".csq-foot .ant-btn-primary");
    await 灰着说(page, 钮, "先选接手人");
    await 框.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小张" }).click();
    await 框.getByRole("radio", { name: "其他" }).click();
    await 灰着说(page, 钮, "转让选了「其他」，要写明原因");
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("放回公海审批：一条没勾，批准选中 / 驳回选中说先勾选", async () => {
  const { page, 关 } = await 开("审批", 390);
  try {
    await 灰着说(page, page.getByRole("button", { name: /批准选中/ }), "先勾选要批的申请");
    await 灰着说(page, page.getByRole("button", { name: "驳回选中" }), "先勾选要批的申请");
    expect(await 不横滚(page)).toBe(true);
  } finally { await 关(); }
});

it("关联客户没挑人、改汇率没填齐：各说缺什么（汇率和服务端同一句）", async () => {
  const 甲 = await 开("关联");
  try { await 灰着说(甲.page, 甲.page.getByRole("button", { name: /^关\s*联$/ }), "先挑一位要关联的客户"); } finally { await 甲.关(); }
  const 乙 = await 开("汇率");
  try {
    await 乙.page.getByRole("button", { name: "补汇率" }).click();
    const 钮 = 乙.page.getByRole("button", { name: "保存汇率" });
    await 灰着说(乙.page, 钮, "汇率要填 1 单位外币折多少人民币");
    await 乙.page.getByRole("spinbutton").fill("7.1");
    await 灰着说(乙.page, 钮, "手填汇率要写原因");
  } finally { await 乙.关(); }
});
