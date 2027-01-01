/**
 * 批量清单逐张提交：新线索卡的终止确认点「再想想」（T-0548 审后修）。
 *   - 不提交这张；卡上写「已取消终止，没写」；清单头下面汇总计入「已跳过」而不是「没写进去」
 *   - 另一张确认终止的照常提交；确认框标题带客户名
 * 服务端调用换成桩，不连库。数据全是编造的。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "batch-terminate-skip", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=(id)=>window.__项目(id);"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=(id)=>window.__取候选(id);export const 取换人现值=(原,新)=>window.__取现值(原,新);");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async(p)=>{(window.__交=window.__交||[]).push(p.name);return{ok:true,message:'ok',撤销:{kind:p.kind,customerId:'',id:'x'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/(^|\/)RestoreInvalidKey$/, "export default function R(){return null}");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalBatch from '@/components/ProposalBatch';
    import {新线索企业} from '@/components/ProposalCard';
    const root=createRoot(document.getElementById('root'));
    const 企={成员:[{value:'u1',label:'乙'}],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'},{i:3,名:'暂不分配'}],默认分配方式:null,是销售:false,市场判定:true};
    const 卡=(id,name)=>({id,kind:'add_lead',customerId:'',customerName:'',reason:'x',name,contact:'周经理',phone:'13812000000',source:'展会',status:'待跟进',remark:'',country:'摩洛哥',city:'卡萨布兰卡',分配方式:3,业务线:'外贸',区域去处:['客户'],市场判定:{去向:'终止',原因:'客户明确不需要'}});
    window.__render=()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><新线索企业.Provider value={企}><div className="cli-col"><ProposalBatch proposals={[卡('p1','星河贸易'),卡('p2','远航贸易')]} 记号前缀={'home:t'}/></div></新线索企业.Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("批量里一张终止点「再想想」：不提交、卡上写已取消终止、汇总计跳过；另一张确认终止照常写", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errs: string[] = []; page.on("pageerror", (e) => errs.push(e.message));
  try {
    await page.route("http://term.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://term.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as never as { __render: () => void }).__render());
    await page.locator(".pbat-row").first().waitFor();
    for (const b of await page.locator(".pbat-edit").all()) await b.click();
    await page.locator(".prop-ok:not([data-testid=swap-all])").click();
    // 第一张：标题带客户名，点再想想
    await page.locator(".csq .ant-modal-title", { hasText: "星河贸易" }).waitFor();
    await page.getByLabel("确认终止这条线索「星河贸易」？").getByRole("button", { name: "再想想" }).click();
    // 第二张：确认终止
    await page.locator(".csq .ant-modal-title", { hasText: "远航贸易" }).waitFor();
    await page.getByLabel("确认终止这条线索「远航贸易」？").getByRole("button", { name: "确认终止" }).click();
    await page.getByText("已取消终止，没写").first().waitFor();
    await page.getByText("1 项已跳过").waitFor();
    expect(await page.getByText("项没确认写成，原因写在卡上").count()).toBe(0);
    expect(await page.evaluate(() => Reflect.get(window, "__交"))).toEqual(["远航贸易"]);
    expect(errs).toEqual([]);
  } finally { await page.close(); }
});
