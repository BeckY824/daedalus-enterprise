/**
 * 名片建的新线索卡撞上自己名下客户、点「记到这位客户上」（T-1399）：不建联系人，名片原图挂到这次记下的那条沟通上
 * （凭首条附件票，和对话截图同一条路）；传没成沟通照记，卡上说一句、原处能重试。传附件用真的，只截网络请求。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ai-lead-card-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/(^|\/)RestoreInvalidKey$/, "export default function R(p){return <button data-testid='restore-stub' onClick={()=>p.恢复了(window.__恢复回,window.__恢复提示,window.__已不在)}>恢复有效</button>}");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(p){return <button data-testid='repeat-stub' onClick={()=>!window.__不建&&p.建了&&p.建了('已交给销售')}/>}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(p){window.__领附件=p.带来的附件?p.带来的附件.map(f=>f.name):null;return <span data-testid='claim-stub'>{p.卡上指定了人?'，卡上指定的人不生效':''}</span>}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async(p,o)=>{(window.__交 ??= []).push(o??{});if(!o||!o.记到客户)return{ok:false,error:'客户名撞上',我名下客户:{id:'c1',name:'甲公司'}};await new Promise(r=>setTimeout(r,100));return{ok:true,...(o.首条附件?{首条附件票:{followUpId:'f1',票:'t1'}}:{})}};export const undoProposal=async()=>({ok:true});export const 记AI有用=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard,{新线索来源,新线索企业} from '@/components/ProposalCard';
    import {记下名片原图} from '@/lib/card-scan/originals';
    const root=createRoot(document.getElementById('root'));
    const 企={成员:[{value:'u1',label:'乙'}],分配方式们:[{i:1,名:'自动分配'}],默认分配方式:1,是销售:false};
    window.__render=async(宽图)=>{
      const c=document.createElement('canvas');c.width=宽图;c.height=Math.round(宽图*3/4);const g=c.getContext('2d');g.fillStyle='#36c';g.fillRect(0,0,c.width,c.height);
      const 图=await new Promise(r=>c.toBlob(r,'image/png'));
      记下名片原图('p1',[new File([图],'名片.png',{type:'image/png'})]);
      root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
        <新线索来源.Provider value={['展会']}><新线索企业.Provider value={企}>
          <ProposalCard proposal={{id:'p1',kind:'add_lead',customerId:'',customerName:'',reason:'x',name:'甲公司',contact:'周经理',phone:'13900000000',source:'展会',status:'待跟进',remark:'',分配方式:1,业务线:'外贸',下一步:'发报价单'}}/>
        </新线索企业.Provider></新线索来源.Provider>
      </BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 请求 = { 查: string; 票: string | undefined; 字节: number };
/** 开卡、点确认撞上、停在「记到这位客户上」。回应 = 第几次传附件回什么状态 */
async function open(回应: (第几次: number) => number = () => 200, 宽 = 1024, 宽图 = 40) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const 传了: 请求[] = [];
  await page.route("http://lead.test/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname !== "/api/attachments") return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" });
    传了.push({ 查: u.search, 票: r.request().headers()["x-first-follow-ticket"], 字节: r.request().postDataBuffer()?.length ?? 0 });
    const status = 回应(传了.length);
    return r.fulfill({ status, contentType: "application/json", body: status === 200 ? "{}" : '{"error":"网断了"}' });
  });
  await page.goto("http://lead.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((w) => (window as unknown as { __render: (w: number) => Promise<void> }).__render(w), 宽图);
  await page.locator(".prop-ok").click();
  await page.getByTestId("prop-attach-mine").waitFor();
  return { page, 传了 };
}
const 交了 = (page: Page) => page.evaluate(() => (window as unknown as { __交: { 记到客户?: string }[] }).__交.filter((o) => o.记到客户).length);
const 等传 = (传了: 请求[], n: number) => expect.poll(() => 传了.length, { timeout: 5000 }).toBe(n);

it("记到这位客户上：沟通记下，名片原图挂到这条沟通上", async () => {
  const { page, 传了 } = await open();
  try {
    await page.getByTestId("prop-attach-mine").click();
    await 等传(传了, 1);
    expect(传了[0].查).toContain("followUpId=f1");
    expect(传了[0].票).toBe("t1");
    expect(await page.getByText("名片原图没传上").count()).toBe(0);
  } finally { await page.close(); }
});

it("原图传失败：沟通照记，卡上说一句，原处能重试，传上后提示收掉", async () => {
  const { page, 传了 } = await open((n) => (n === 1 ? 500 : 200));
  try {
    await page.getByTestId("prop-attach-mine").click();
    await page.getByText("名片原图没传上，请到客户页补传").waitFor();
    await page.getByRole("button", { name: /重\s*试/ }).click();
    await 等传(传了, 2);
    await page.getByText("名片原图没传上").waitFor({ state: "detached" });
    expect(await 交了(page)).toBe(1);
  } finally { await page.close(); }
});

it("连点两次：只记一条、只传一张", async () => {
  const { page, 传了 } = await open();
  try {
    await page.getByTestId("prop-attach-mine").dblclick();
    await 等传(传了, 1);
    await page.waitForTimeout(300);
    expect(await 交了(page)).toBe(1);
    expect(传了.length).toBe(1);
  } finally { await page.close(); }
});

it("手机上拍的大图：和新建客户一样先在本机压小再传", async () => {
  const { page, 传了 } = await open(() => 200, 375, 4000);
  try {
    await page.getByTestId("prop-attach-mine").click();
    await 等传(传了, 1);
    expect(传了[0].查).toContain("followUpId=f1");
    const w = Number(new URLSearchParams(传了[0].查).get("w"));
    expect(w).toBeGreaterThan(0);
    expect(w).toBeLessThan(4000);
  } finally { await page.close(); }
});
