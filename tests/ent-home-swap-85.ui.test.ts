/**
 * 首页 AI 一次出几张卡：同一位客户的卡换一张就一起换（T-0411）。
 *   - 记沟通 + 排下一步两张指同一位：换一张，另一张跟着换，并说「同一位客户的 2 张卡一起换了」；确认后两张都写到新的那位
 *   - 换过去要重取的现值 / 在推项目各卡自己取：取到前「确认选中 N 项」变灰（强点也不写）
 *   - 一张已确认的不动；原本指不同客户的卡不动；某张在新客户上换不成，只那张说明，别的照换
 * 服务端调用换成页面里手动放行的承诺，不连库。数据全是编造的，时间用固定值。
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
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=(id)=>window.__项目(id);"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=(id)=>window.__取候选(id);export const 取换人现值=(原,新)=>window.__取现值(原,新);");
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async(p)=>{(window.__交=window.__交||[]).push({kind:p.kind,customerId:p.customerId});return{ok:true,message:'ok',撤销:{kind:p.kind,customerId:p.customerId,id:'x'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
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
    const root=createRoot(document.getElementById('root'));
    window.__q={现值:[],项目:[]};
    // 候选：c1 有一位同名 c2；c9 没有重名（null）
    window.__取候选=async(id)=>{const 名=window.__长名?'某某某某某某某某某某国际贸易（深圳）有限责任公司':'星河贸易';return id==='c1'?{本人:名+' · NO.00001',候选:[{id:'c2',文:名+' · NO.00002'},{id:'c3',文:名+' · NO.00003'}]}:null;};
    window.__取现值=(原,新)=>window.__保现值?new Promise((res)=>window.__q.现值.push({res,新})):Promise.resolve(window.__现值败?{话:新+' 在公海，先领取'}:{值:{followStatus:'初次接触'}});
    window.__项目=(id)=>window.__保项目?new Promise((res)=>window.__q.项目.push({res,id})):Promise.resolve({ok:true,项目们:[{id:'j'+id,name:'项目'+id}],能建项目:true});
    const 沟通=(id,c)=>({id,kind:'add_followup',customerId:c,customerName:'星河贸易',reason:'x',type:'PHONE',title:'',content:'电话聊了报价和交期',occurredAt:new Date(946861200000).toISOString()});
    const 计划=(id,c)=>({id,kind:'add_plan',customerId:c,customerName:'星河贸易',reason:'x',subject:'回访',plannedAt:new Date(946861200000).toISOString(),method:'电话'});
    const 状态=(id,c)=>({id,kind:'set_status',field:'followStatus',to:'意向较高',customerId:c,customerName:'星河贸易',reason:'x',现值:{followStatus:'初次接触'}});
    window.__render=(组)=>{
      const 表={ 沟通计划:[沟通('p1','c1'),计划('p2','c1')], 三张:[沟通('p1','c1'),计划('p2','c1'),计划('p3','c9')], 沟通状态:[沟通('p1','c1'),状态('p2','c1')], 三计划:[计划('p1','c1'),计划('p2','c1'),计划('p3','c1')], 单沟通:[沟通('p1','c1')] }[组];
      root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="cli-col"><ProposalBatch proposals={表} 记号前缀={'home:'+组} 自动确认卡id={window.__自动}/></div></BusinessProvider></App></ConfigProvider>);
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
  await page.locator(".pbat-row").first().waitFor();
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

it("R1 清单里已写入一张：再换另一张时，「一起换」只数没写的，已写的不动", async () => {
  const page = await open("三计划");
  try {
    await 展开全(page); await 等候选(page, 3);
    for (const i of [1, 2]) await page.locator(".pbat-row").nth(i).locator(".pbat-li .ant-checkbox-input").uncheck();
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 1);
    await 展开全(page); await 等候选(page, 2);
    await page.locator("[data-testid=prop-cand-pick]", { hasText: "NO.00002" }).first().click();
    expect(await page.getByTestId("swap-all").innerText()).toContain("2 张一起换");
    await page.getByTestId("swap-all").click();
    await page.getByText("2 张都换成了").waitFor();
    for (const b of await page.locator(".pbat-row .pbat-li .ant-checkbox-input").all()) await b.check(); // 刚才没勾的两张现在勾上
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 3);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c1", "c2", "c2"]);
  } finally { await page.close(); }
});
it("R2 改状态那张在新那位取不到现值：一张都不换、说「没换」、仍写原来那位", async () => {
  const page = await open("沟通状态", { __现值败: true });
  try {
    await 展开全(page); await 等候选(page, 2);
    await 换到(page, 0, "NO.00002");
    await page.getByText("没换，仍写原来那位").waitFor();
    expect(await 话(page)).not.toContain("都换成了");
    await 确认钮(page).click(); await page.waitForTimeout(300);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c1", "c1"]);
  } finally { await page.close(); }
});
it("R3 取现值一直不回：8 秒后一张都不换并给重试，确认恢复可点（写原来那位），不许一直灰", async () => {
  const page = await open("沟通状态", { __保现值: true });
  try {
    await 展开全(page); await 等候选(page, 2);
    await 换到(page, 1, "NO.00002");
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await page.getByTestId("swap-retry").waitFor({ timeout: 12_000 });
    expect(await 话(page)).toContain("没换");
    expect(await 确认钮(page).isDisabled()).toBe(false);
  } finally { await page.close(); }
}, 40_000);
it("R4 取项目超时 8 秒：只出提示不作废，同一位客户晚到照收并清掉提示；点重试后同样", async () => {
  const page = await open("单沟通", { __保项目: true });
  try {
    await 展开全(page);
    await 项目数(page, 1);
    await page.locator("[data-testid=prop-proj-timeout]").waitFor({ timeout: 12_000 });
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await 放行(page, "项目", 0, 好); await page.waitForTimeout(300);
    expect(await 确认钮(page).isDisabled()).toBe(false);
    expect(await page.locator("[data-testid=prop-proj-timeout]").count()).toBe(0);
  } finally { await page.close(); }
}, 40_000);
it("R4b 点重试再超时：晚到的结果照收", async () => {
  const page = await open("单沟通", { __保项目: true });
  try {
    await 展开全(page);
    await page.locator("[data-testid=prop-proj-timeout]").waitFor({ timeout: 12_000 });
    await page.locator("[data-testid=prop-proj-retry]").click();
    await 项目数(page, 2);
    await page.locator("[data-testid=prop-proj-timeout]").waitFor({ timeout: 12_000 });
    await 放行(page, "项目", 1, 好); await page.waitForTimeout(300);
    expect(await 确认钮(page).isDisabled()).toBe(false);
  } finally { await page.close(); }
}, 60_000);
it("R5 甲的项目超时 → 换乙 → 换回甲且取到了：不许还说没取到", async () => {
  const page = await open("单沟通", { __保项目: true });
  try {
    await 展开全(page); await 等候选(page, 1); await 项目数(page, 1);
    await page.locator("[data-testid=prop-proj-timeout]").waitFor({ timeout: 12_000 });
    await 换到(page, 0, "NO.00002"); await 项目数(page, 2); await 放行(page, "项目", 1, 好);
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 换到(page, 0, "NO.00001"); await 项目数(page, 3); await 放行(page, "项目", 2, 好); await page.waitForTimeout(400);
    console.log("R5 灰", await 确认钮(page).isDisabled(), "超时话", await page.locator("[data-testid=prop-proj-timeout]").count());
    expect(await 确认钮(page).isDisabled()).toBe(false);
  } finally { await page.close(); }
}, 30_000);
it("R6 改状态那张换人、现值在途时，自动确认的沟通卡项目到了：不许自己写给原来那位", async () => {
  const page = await open("沟通状态", { __保现值: true, __保项目: true, __自动: "p1" });
  try {
    await 展开全(page); await 等候选(page, 2); await 项目数(page, 1);
    await 换到(page, 1, "NO.00002"); await page.waitForTimeout(150);
    await 放行(page, "项目", 0, 好); await page.waitForTimeout(400);
    console.log("R6", await 交(page));
    expect(await 交(page)).toEqual([]);
  } finally { await page.close(); }
});
it("R7 取项目直接失败（不是超时）：现在放不放行", async () => {
  const page = await open("单沟通", { __保项目: true });
  try {
    await 展开全(page); await 项目数(page, 1); await 放行(page, "项目", 0, { ok: false }); await page.waitForTimeout(300);
    expect(await 确认钮(page).isDisabled()).toBe(true);
  } finally { await page.close(); }
});
