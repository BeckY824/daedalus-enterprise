/**
 * T-0605（E-1412 第 08 条）界面：建档向导、首页新线索卡、客户表单选负责人时只列所选业务线的人；没选业务线列全部；
 * 选了人再改业务线、人对不上就清空并提示一句。录入人是内贸市场成员，选外贸照列外贸的人（E-1535）。数据全是编的，不涉及日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "t0605-assign-line", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/customers';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/form-data-action$/, `${补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取我的线锁=async()=>window.__锁??null;export const 取业务线成员=async()=>({内贸:['me','n1'],外贸:['w1']});", "async()=>null")}`);
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "", "async()=>null"));
  stub(/dashboard\/apply$/, 补全动作桩("src/app/(app)/dashboard/apply.ts"));
  stub(/card-scan\/originals$/, "export const 取走名片原图=()=>[],记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}export const 负责人说法=()=>'',我名下入口=()=>null;");
  stub(/customers\/(RescueKey|RestoreInvalidKey|RepeatInquiryKey|DedupeClaimKey)$/, "export default function R(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import CustomerForm from '@/app/(app)/customers/CustomerForm';
    import ProposalCard,{新线索来源,新线索企业} from '@/components/ProposalCard';
    const users=[{id:'me',name:'录入人',email:'a'},{id:'n1',name:'内贸甲',email:'b'},{id:'w1',name:'外贸乙',email:'c'}];
    const 分配方式们=[{i:0,名:'指定分配'},{i:1,名:'自动分配'},{i:3,名:'暂不分配'}],可指定=['n1','w1'],指定候选表=window.__市场?{内贸:['n1'],外贸:['w1']}:null;
    const 数据={users,要下一步:false,企业:{渠道们:[],节点们:['潜客培育','线索验证'],分配方式们,默认分配方式:0,是销售:false,是市场:!!window.__市场,按区域:!!window.__市场,本人线:null,可指定,指定候选表}};
    const 企={成员:users.map(u=>({value:u.id,label:u.name})),分配方式们,默认分配方式:0,是销售:false,可指定:[...可指定,'me'],指定候选表,我id:'me'};
    const 看=window.__看==='向导'?<建档弹窗 open 标题='新建' 项目={window.__项目??'锁开'} 数据={数据} onClose={()=>{}}/>
      :window.__看==='表单'?<CustomerForm open editing={null} users={users} channels={[]} 企业版 onClose={()=>{}}/>
      :<新线索来源.Provider value={['展会']}><新线索企业.Provider value={企}><ProposalCard proposal={{id:'p1',kind:'add_lead',customerId:'',customerName:'',reason:'x',name:'编造公司',contact:'周经理',phone:'13812000000',source:'展会',status:'待跟进',remark:''}}/></新线索企业.Provider></新线索来源.Provider>;
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'录入人'}}>{看}</我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(设: Record<string, unknown>): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://t0605.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t0605.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: bundle });
  return page;
}
type 找 = (page: Page) => ReturnType<Page["locator"]>;
const 收起 = (page: Page) => expect.poll(() => page.locator(".ant-select-dropdown:visible").count()).toBe(0);
const 列 = async (page: Page, 格: 找) => {
  await 收起(page);
  await 格(page).click();
  const 项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option");
  await 项.first().waitFor();
  const 名 = await 项.evaluateAll((els) => els.map((e) => e.getAttribute("title")));
  await page.keyboard.press("Escape");
  await 收起(page);
  return 名;
};
const 选 = async (page: Page, 格: 找, 名: string) => {
  await 收起(page);
  await 格(page).click();
  await page.locator(".ant-select-dropdown:visible").getByTitle(名, { exact: true }).click();
  await 收起(page);
};
const 走一遍 = async (page: Page, 线格: 找, 人格: 找, 提示: string) => {
  await 人格(page).waitFor();
  // 没选业务线：两条线都列
  await expect.poll(() => 列(page, 人格)).toEqual(expect.arrayContaining(["内贸甲", "外贸乙"]));
  await 选(page, 人格, "内贸甲");
  await 选(page, 线格, "内贸");
  await expect.poll(() => 列(page, 人格)).toEqual(["录入人", "内贸甲"]);
  expect(await page.getByTestId(提示).count()).toBe(0);
  // 改成外贸：内贸甲对不上，清空 + 一句话；只列外贸的人（录入人是内贸也照列）
  await 选(page, 线格, "外贸");
  await expect.poll(() => page.getByTestId(提示).innerText()).toBe("原来的负责人不是外贸的，已清空，请重新选");
  await expect.poll(() => 列(page, 人格)).toEqual(["外贸乙"]);
  await 选(page, 人格, "外贸乙");
  expect(await page.getByTestId(提示).count()).toBe(0);
  // 暂不分配：不清、照旧列全部
  await 选(page, 线格, "暂不分配");
  await expect.poll(() => 列(page, 人格)).toEqual(expect.arrayContaining(["内贸甲", "外贸乙"]));
};
const 市场锁 = { __锁: { 线: "内贸", 市场: true } };
const 标 = (名: string): 找 => (p) => p.getByRole("dialog").getByLabel(名, { exact: true });
const 卡格 = (名: string): 找 => (p) => p.locator(".prop-f").filter({ has: p.locator(`.prop-f-l:text-is("${名}")`) }).locator(".ant-select").first();

for (const 市场 of [true, false]) {
  it(`建档向导 · 项目负责人（${市场 ? "市场成员，有方向名单" : "没有方向名单的人"}）`, async () => {
    const page = await 开({ __看: "向导", ...市场锁, __市场: 市场 });
    try { await 走一遍(page, 标("业务线"), 标("项目负责人"), "wizard-owner-cleared"); } finally { await page.close(); }
  });
}
it("建档向导 · 只建客户的客户负责人：清空后不悄悄记回自己名下，点保存要求重选", async () => {
  const page = await 开({ __看: "向导", __项目: "关", ...市场锁, __市场: false });
  try {
    await 选(page, 标("业务线"), "外贸");
    await expect.poll(() => page.getByTestId("wizard-owner-cleared").innerText()).toContain("已清空");
    await expect.poll(() => 列(page, 标("客户负责人"))).toEqual(["外贸乙"]);
    await page.getByRole("dialog").getByRole("button", { name: /^保\s*存$/ }).click();
    await page.getByText("请重新选客户负责人").waitFor();
  } finally { await page.close(); }
});
it("首页新线索卡 · 项目负责人", async () => {
  const page = await 开({ __看: "卡", ...市场锁, __市场: true });
  try { await 走一遍(page, 卡格("业务线"), 卡格("项目负责人"), "lead-card-owner-cleared"); } finally { await page.close(); }
});
it("客户表单 · 销售负责人：市场成员负责人还是自己时也能选另一条线，自己被清掉、只列那条线的人", async () => {
  const page = await 开({ __看: "表单", ...市场锁, __市场: true });
  const 线: 找 = (p) => p.getByTestId("customer-bizline"), 人: 找 = (p) => p.locator(".ant-form-item").filter({ has: p.locator("#salesOwnerId") }).locator(".ant-select");
  try {
    await 选(page, 线, "外贸");
    await expect.poll(() => page.getByTestId("customer-owner-cleared").innerText()).toContain("已清空");
    await expect.poll(() => 列(page, 人)).toEqual(["外贸乙"]);
  } finally { await page.close(); }
});
