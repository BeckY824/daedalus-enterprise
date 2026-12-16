/**
 * 换客户三处小修（独立审查建议）的界面用例：服务端调用换成页面里手动放行的承诺，数据编造、不碰时钟。
 *  ① 点确认后、重画前换人落定：写入的客户编号、草稿、卡上显示是同一位（「写中」点确认就同步报给换人状态）
 *  ② 清单行摘要里的客户名跟着换人后的名字
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 选范围 } from "./helpers/swap-scope";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "swap-together", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customers\/\[id\]\/actions$/, 补全动作桩("src/app/(app)/customers/[id]/actions.ts", "export const 沟通可选项目=(id)=>window.__项目(id);"));
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/dashboard\/candidates$/, "export const 取候选客户们=(id)=>window.__取候选(id);export const 取换人现值=(原,新)=>window.__取现值(原,新);");
  stub(/dashboard\/apply$/, "export const applyProposal=async(p)=>{(window.__交=window.__交||[]).push({kind:p.kind,customerId:p.customerId});return{ok:true,message:'ok',撤销:{kind:p.kind,customerId:p.customerId,id:'x'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/customers\/RescueKey$/, "export default function R(){return null}");
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/customers\/RestoreInvalidKey$/, "export default function R(){return null}");
  stub(/customers\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/customers\/DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalBatch from '@/components/ProposalBatch';import ProposalCard from '@/components/ProposalCard';
    const root=createRoot(document.getElementById('root'));
    window.__q={现值:[],项目:[]};
    // 候选：c1 有一位同名 c2；c9 没有重名（null）
    window.__取候选=async(id)=>id==='c1'?{本人:'甲公司 · NO.00001',候选:[{id:'c2',文:'乙公司 · NO.00002'},{id:'c3',文:'乙公司 · NO.00003'}]}:null;
    window.__取现值=(原,新)=>window.__保现值?new Promise((res)=>window.__q.现值.push({res,新})):Promise.resolve(window.__现值败?{话:新+' 在公海，先领取'}:{值:{followStatus:'初次接触'}});
    window.__项目=(id)=>window.__保项目?new Promise((res)=>window.__q.项目.push({res,id})):Promise.resolve({ok:true,项目们:[{id:'j'+id,name:'项目'+id}],能建项目:true});
    const 沟通=(id,c)=>({id,kind:'add_followup',customerId:c,customerName:'星河贸易',reason:'x',type:'PHONE',title:'',content:'电话聊了报价和交期',occurredAt:new Date(946861200000).toISOString()});
    const 计划=(id,c)=>({id,kind:'add_plan',customerId:c,customerName:'星河贸易',reason:'x',subject:'回访',plannedAt:new Date(946861200000).toISOString(),method:'电话'});
    const 状态=(id,c)=>({id,kind:'set_status',field:'followStatus',to:'意向较高',customerId:c,customerName:'星河贸易',reason:'x',现值:{followStatus:'初次接触'}});
    window.__render=(组)=>{
      const 表={ 沟通计划:[沟通('p1','c1'),计划('p2','c1')], 三张:[沟通('p1','c1'),计划('p2','c1'),计划('p3','c9')], 沟通状态:[沟通('p1','c1'),状态('p2','c1')], 三计划:[计划('p1','c1'),计划('p2','c1'),计划('p3','c1')], 单沟通:[沟通('p1','c1')], 单计划:[计划('p1','c1')], 状态计划:[状态('p1','c1'),计划('p2','c1')], 单状态:[状态('p1','c1')] }[组];
      root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="cli-col">{window.__藏?null:window.__单?<ProposalCard proposal={表[0]} 记号={'home:'+组+':'+表[0].id}/>:<ProposalBatch proposals={表} 记号前缀={'home:'+组} 自动确认卡id={window.__自动}/>}</div></BusinessProvider></App></ConfigProvider>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type Q = { __q: { 现值: { res: (v: unknown) => void }[]; 项目: { res: (v: unknown) => void; id: string }[] } };
async function open(组: string, 额外: Record<string, unknown> = {}, 宽 = 1280) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://swap.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://swap.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([组, 额外]) => { for (const [k, v] of Object.entries(额外 as object)) Reflect.set(window, k, v); (window as never as { __render: (g: string) => void }).__render(组 as string); }, [组, 额外] as const);
  await page.locator(额外.__单 ? ".prop-ok" : ".pbat-row").first().waitFor();
  return page;
}
const 展开全 = async (page: Page) => { for (const b of await page.locator(".pbat-edit").all()) await b.click(); };
const 确认钮 = (page: Page) => page.locator(".prop-ok:not([data-testid=swap-all])");
const 交 = (page: Page) => page.evaluate(() => (Reflect.get(window, "__交") as { kind: string; customerId: string }[] | undefined) ?? []);
const 等候选 = async (page: Page, n: number) => { await page.waitForFunction((n) => document.querySelectorAll("[data-testid=prop-cand-now]").length === n, n); };
const 放行 = (page: Page, 队: "现值" | "项目", i: number, 值: unknown) => page.evaluate(([队, i, 值]) => (window as never as Q).__q[队 as "现值"][i as number].res(值), [队, i, 值] as const);


const 话 = (page: Page) => page.locator("[data-testid=pbat-swap-note]").innerText();
const 行标 = (page: Page) => page.locator("[data-testid=pbat-who]").allInnerTexts();
const 好 = { ok: true, 项目们: [{ id: "j1", name: "项目甲" }], 能建项目: true };
const 换到 = async (page: Page, 行: number, 号: string, 全 = true) => { await page.locator(".pbat-row").nth(行).locator("[data-testid=prop-cand-pick]", { hasText: 号 }).click(); await 选范围(page, 全); };
const 项目数 = (page: Page, n: number) => page.waitForFunction((n) => (window as never as Q).__q.项目.length >= n, n);

const 两名 = {};

it("① 点确认后、重画前有人点了换客户：不落定，写给原来那位，卡上仍是那位", async () => {
  const page = await open("单计划", { __单: true, ...两名 });
  await 等候选(page, 1);
  // 提交() 里同步读焦点那一步（contains）正是「点确认之后、还没重画」：在那一刻点换人
  await page.evaluate(() => {
    const 原 = Node.prototype.contains;
    Node.prototype.contains = function (this: Node, n: Node | null) {
      Node.prototype.contains = 原;
      (document.querySelector("[data-testid=prop-cand-pick]") as HTMLButtonElement | null)?.click();
      return 原.call(this, n);
    };
  });
  await page.locator(".prop-ok").first().click();
  await page.waitForFunction(() => ((window as never as { __交?: unknown[] }).__交 ?? []).length >= 1);
  expect(await 交(page)).toEqual([{ kind: "add_plan", customerId: "c1" }]);
  await page.waitForTimeout(300);
  expect(await page.locator("[data-testid=prop-cand-now]").count()).toBeLessThanOrEqual(1);
  const 文 = await page.locator("body").innerText();
  expect(文).not.toContain("换成了乙公司");
  await page.close();
});

it("② 清单换成另一位后，行摘要里的客户名是换后的名字", async () => {
  const page = await open("沟通计划", { ...两名 });
  await 展开全(page);
  await 等候选(page, 2);
  await 换到(page, 0, "NO.00002");
  await page.waitForFunction(() => document.body.innerText.includes("都换成了乙公司"));
  const 摘要们 = await page.locator(".pbat-n").allInnerTexts();
  expect(摘要们.length).toBe(2);
  for (const 摘要 of 摘要们) { expect(摘要).toContain("乙公司"); expect(摘要).not.toContain("星河贸易"); }
  await page.close();
});
