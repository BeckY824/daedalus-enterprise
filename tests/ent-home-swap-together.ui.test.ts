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
  stub(/ai-apply$|dashboard\/apply$/, "export const applyProposal=async(p,o)=>{(window.__交=window.__交||[]).push({...(o&&o.同批多张?{多张:true}:{}),kind:p.kind,customerId:p.customerId,...(p.changes?{changes:p.changes,现值:p.现值}:{})});return{ok:true,message:'ok',撤销:{kind:p.kind,customerId:p.customerId,id:'x'}}};export const undoProposal=async()=>({ok:true,全退:true});export const 记AI有用=async()=>({ok:true});");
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
    const 备注=(id,c)=>({id,kind:'update_customer',customerId:c,customerName:'星河贸易',reason:'x',changes:[{field:'remark',value:window.__备注||'甲的老备注；偏好月结'}],现值:{remark:'甲的老备注'}});
    window.__render=(组)=>{
      const 表={ 两客各一张计划:[计划('p1','c1'),计划('p2','c9')], 同客两张计划:[计划('p1','c1'),计划('p2','c1')], 沟通计划:[沟通('p1','c1'),计划('p2','c1')], 三张:[沟通('p1','c1'),计划('p2','c1'),计划('p3','c9')], 沟通状态:[沟通('p1','c1'),状态('p2','c1')], 备注三张:[备注('p1','c1'),备注('p2','c1'),备注('p3','c1')] }[组];
      root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="cli-col"><ProposalBatch proposals={表} 记号前缀={'home:'+组}/></div></BusinessProvider></App></ConfigProvider>);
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
const 客户行 = (page: Page) => page.locator("[data-testid=prop-cand-now]");
const 确认钮 = (page: Page) => page.locator(".prop-ok:not([data-testid=swap-all])");
const 交 = (page: Page) => page.evaluate(() => (Reflect.get(window, "__交") as { kind: string; customerId: string }[] | undefined) ?? []);
const 等候选 = async (page: Page, n: number) => { await page.waitForFunction((n) => document.querySelectorAll("[data-testid=prop-cand-now]").length === n, n); };
const 放行 = (page: Page, 队: "现值" | "项目", i: number, 值: unknown) => page.evaluate(([队, i, 值]) => (window as never as Q).__q[队 as "现值"][i as number].res(值), [队, i, 值] as const);

it("记沟通 + 排下一步同指一位：换第一张，第二张跟着换并说一句；确认后两张都写到新的那位", async () => {
  const page = await open("沟通计划");
  try {
    await 展开全(page); await 等候选(page, 2);
    await page.locator("[data-testid=prop-cand-pick]").first().click(); await 选范围(page);
    await page.getByText("2 张都换成了").waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=prop-cand-now]")].every((e) => e.textContent?.includes("NO.00002")));
    // 清单每一行都看得出写给哪一位
    await page.waitForFunction(() => document.querySelectorAll(".pbat-row .pbat-tag").length >= 2 && [...document.querySelectorAll(".pbat-row .pbat-tag")].every((e) => e.textContent?.includes("NO.00002")));
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c2", "c2"]);
  } finally { await page.close(); }
});

it("限速：换过去要重取现值 / 在推项目，取到前「确认选中」灰、强点也不写；取到才放开", async () => {
  const page = await open("沟通状态", { __保现值: true, __保项目: true });
  try {
    await 展开全(page); await 等候选(page, 2);
    await page.waitForFunction(() => (window as never as Q).__q.项目.length === 2 || (window as never as Q).__q.项目.length >= 1);
    // 初次取的项目放行（c1）
    const 先 = await page.evaluate(() => (window as never as Q).__q.项目.length);
    for (let i = 0; i < 先; i++) await 放行(page, "项目", i, { ok: true, 项目们: [{ id: "j1", name: "项目甲" }], 能建项目: true });
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await page.locator("[data-testid=prop-cand-pick]").first().click(); await 选范围(page); // 沟通卡先换（沟通卡不取现值，取项目）；状态卡取现值
    await page.waitForFunction(() => (window as never as Q).__q.现值.length >= 1 || (window as never as Q).__q.项目.length > 0);
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await 确认钮(page).click({ force: true }).catch(() => {});
    await page.waitForTimeout(150);
    expect(await 交(page)).toEqual([]);
    // 现值先回，项目还没回：仍灰
    await page.waitForFunction(() => (window as never as Q).__q.现值.length === 1);
    await 放行(page, "现值", 0, { 值: { followStatus: "初次接触" } });
    await page.waitForFunction((n) => (window as never as Q).__q.项目.length > n, 先);
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await 放行(page, "项目", 先, { ok: true, 项目们: [{ id: "j2", name: "项目乙" }], 能建项目: true });
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
  } finally { await page.close(); }
});

it("一张已确认的不动：先确认第二张，再换第一张，第二张仍写原那位且不算进「一起换」", async () => {
  const page = await open("沟通计划");
  try {
    await 展开全(page); await 等候选(page, 2);
    await page.locator(".pbat-row").nth(0).locator(".ant-checkbox-input").uncheck();
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 1);
    expect((await 交(page))[0]).toMatchObject({ kind: "add_plan", customerId: "c1" });
    await page.locator(".pbat-edit").first().click(); // 确认后清单收起了，再展开那张
    await page.locator("[data-testid=prop-cand-pick]").first().click(); await 选范围(page);
    await page.waitForFunction(() => document.querySelector("[data-testid=prop-cand-now]")?.textContent?.includes("NO.00002"));
    await page.waitForTimeout(200);
    expect(await page.getByText("一起换了").count()).toBe(0);
    await page.locator(".pbat-row").nth(0).locator(".ant-checkbox-input").check(); // 刚才没勾的那张，现在勾上一起确认
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c1", "c2"]);
  } finally { await page.close(); }
});

it("3 张里 2 张指同一位、1 张指别人：只换那 2 张，别人的不动", async () => {
  const page = await open("三张");
  try {
    await 展开全(page); await 等候选(page, 2);
    await page.locator("[data-testid=prop-cand-pick]").first().click(); await 选范围(page);
    await page.getByText("2 张都换成了").waitFor();
    await 确认钮(page).waitFor();
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 3);
    expect((await 交(page)).map((x) => x.customerId).sort()).toEqual(["c2", "c2", "c9"]);
  } finally { await page.close(); }
});

it("某张在新客户上换不成：一张都不换，说清哪张，仍写原来那位，确认立刻可点", async () => {
  const page = await open("沟通状态", { __现值败: true });
  try {
    await 展开全(page); await 等候选(page, 2);
    await page.locator("[data-testid=prop-cand-pick]").first().click(); await 选范围(page);
    await page.getByText("没换，仍写原来那位").waitFor();
    expect(await page.getByTestId("pbat-swap-note").innerText()).toContain("第 2 张");
    expect(await page.getByTestId("swap-retry").count()).toBe(1);
    const 各 = await 客户行(page).allInnerTexts();
    expect(各.filter((t) => t.includes("NO.00001"))).toHaveLength(2);
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c1", "c1"]);
  } finally { await page.close(); }
});

const 选 = (page: Page, 号: string) => page.locator("[data-testid=prop-cand-pick]").filter({ hasText: 号 }).first();
const 各客户 = (page: Page) => 客户行(page).allInnerTexts();

it("连着换：两张从甲换到乙后，再点一张换丙，两张一起到丙", async () => {
  const page = await open("沟通计划");
  try {
    await 展开全(page); await 等候选(page, 2);
    await 选(page, "NO.00002").click(); await 选范围(page);
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=prop-cand-now]")].every((e) => e.textContent?.includes("NO.00002")));
    await 选(page, "NO.00003").click(); await 选范围(page);
    await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=prop-cand-now]")].every((e) => e.textContent?.includes("NO.00003")));
    await page.getByText("2 张都换成了").waitFor();
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect((await 交(page)).map((x) => x.customerId)).toEqual(["c3", "c3"]);
  } finally { await page.close(); }
});

it("只换这一张：只那张换，另一张仍原来那位；之后单独换的那张，不被联动盖掉", async () => {
  const page = await open("沟通计划");
  try {
    await 展开全(page); await 等候选(page, 2);
    await 选(page, "NO.00002").click();
    await 选范围(page, false);
    await page.waitForFunction(() => { const t = [...document.querySelectorAll("[data-testid=prop-cand-now]")].map((e) => e.textContent ?? ""); return t[0].includes("NO.00002") && t[1].includes("NO.00001"); });
    expect(await page.getByTestId("swap-one").count()).toBe(0);
    await page.locator("[data-testid=prop-cand-pick]").filter({ hasText: "NO.00003" }).last().click();
    await 选范围(page);
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=prop-cand-now]")[1]?.textContent?.includes("NO.00003"));
    await page.waitForTimeout(200);
    const 各 = await 各客户(page);
    expect(各[0]).toContain("NO.00002");
    expect(各[1]).toContain("NO.00003");
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect((await 交(page)).map((x) => x.customerId).sort()).toEqual(["c2", "c3"]);
  } finally { await page.close(); }
});

/** 宽窄两档：说明句、标签、清单行都不撑出屏、一行省略（真实长度的客户名，内容编造）；要截图时设 SWAP_SHOT_DIR */
for (const 宽 of [1280, 390]) {
  it(`${宽} 宽：长客户名下说明句和标签一行省略、不撑出屏`, async () => {
    const page = await open("沟通计划", { __长名: true }, 宽);
    try {
      await 展开全(page); await 等候选(page, 2);
      await 选(page, "NO.00002").click(); await 选范围(page);
      await page.getByText("2 张都换成了").waitFor();
      await page.waitForFunction(() => document.querySelectorAll(".pbat-row .pbat-tag").length >= 2);
      const r = await page.evaluate(() => {
        const 高 = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].map((e) => e.getBoundingClientRect().height);
        const tags = [...document.querySelectorAll<HTMLElement>(".pbat-row .pbat-tag")];
        return {
          不出屏: document.documentElement.scrollWidth <= window.innerWidth,
          标签高: 高(".pbat-row .pbat-tag"), 说明高: 高(".pbat-swap-note"), 说明字高: 高(".pbat-swap-t"),
          标签右: tags.map((e) => e.getBoundingClientRect().right), 屏宽: window.innerWidth,
          被省略: tags.map((e) => e.scrollWidth > e.clientWidth),
        };
      });
      expect(r.不出屏).toBe(true);
      expect(r.标签高.every((h) => h > 0 && h <= 20)).toBe(true);
      expect(r.说明高.every((h) => h > 0 && h <= 24)).toBe(true);
      expect(r.标签右.every((x) => x <= r.屏宽)).toBe(true);
      if (宽 === 390) expect(r.被省略.some(Boolean)).toBe(true); // 窄屏下真的在省略，不是撑开
      const 目录 = process.env.SWAP_SHOT_DIR;
      if (目录) await page.screenshot({ path: `${目录}/swap-${宽}.png`, fullPage: true });
    } finally { await page.close(); }
  });
}

it("取项目超过 8 秒没回来：确认不放行，卡上给人话和「重试」，重试取回来后才能确认", async () => {
  const page = await open("沟通计划", { __保项目: true });
  try {
    await 展开全(page);
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await page.locator("[data-testid=prop-proj-timeout]").first().waitFor({ timeout: 12_000 });
    expect(await 确认钮(page).isDisabled()).toBe(true);
    await page.locator("[data-testid=prop-proj-retry]").first().click();
    await page.waitForFunction(() => (Reflect.get(window, "__q") as { 项目: unknown[] }).项目.length >= 2);
    const n = await page.evaluate(() => (Reflect.get(window, "__q") as { 项目: unknown[] }).项目.length);
    await 放行(page, "项目", n - 1, { ok: true, 项目们: [{ id: "jc1", name: "项目c1" }], 能建项目: true });
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
  } finally { await page.close(); }
}, 30_000);

it("改备注的卡换人：写进去的是新那位的原备注 + 新内容，不带前一位的、不盖新那位的", async () => {
  const page = await open("备注三张", { __取现值: undefined });
  await page.evaluate(() => Reflect.set(window, "__取现值", () => Promise.resolve({ 值: { remark: "乙的老备注" } })));
  await 展开全(page);
  await page.locator("[data-testid=prop-cand-pick]").first().click();
  await page.locator("[data-testid=swap-all]").click();
  await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=prop-cand-now]")].every((x) => x.textContent!.includes("NO.00002")));
  expect(await page.locator("[data-testid=prop-cand-remark]").count()).toBe(0);
  await page.getByRole("button", { name: /确认选中/ }).click();
  await page.waitForFunction(() => ((window as never as { __交?: unknown[] }).__交 ?? []).length === 3);
  const 交 = await page.evaluate(() => (window as never as { __交: { customerId: string; changes: { value: string }[]; 现值: { remark: string } }[] }).__交);
  for (const x of 交) expect([x.customerId, x.changes[0].value, x.现值.remark]).toEqual(["c2", "乙的老备注\n偏好月结", "乙的老备注"]);
  await page.close();
});

it("改备注的卡换人、分不清哪段是前一位的：保留新那位原样并提示重写", async () => {
  const page = await open("备注三张", { __备注: "老备注改写过，偏好月结" });
  await page.evaluate(() => Reflect.set(window, "__取现值", () => Promise.resolve({ 值: { remark: "乙的老备注" } })));
  await 展开全(page);
  await page.locator("[data-testid=prop-cand-pick]").first().click();
  await page.locator("[data-testid=swap-all]").click();
  await page.locator("[data-testid=prop-cand-remark]").first().waitFor();
  expect(await page.locator("textarea").first().inputValue()).toBe("乙的老备注");
  await expect.poll(() => 确认钮(page).isDisabled()).toBe(true); // 还是这位原来的备注：清单不让确认
  for (const t of await page.locator("textarea:visible").all()) await t.fill("乙的老备注，偏好月结");
  await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
  await page.close();
});

it("390 宽：「N 张一起换」「只换这一张」「取消」都不竖排、不撑出屏", async () => {
  const page = await open("备注三张", { __长名: true }, 390);
  await 展开全(page);
  await page.locator("[data-testid=prop-cand-pick]").first().click();
  for (const t of ["swap-all", "swap-one", "swap-cancel"]) {
    const b = (await page.locator(`[data-testid=${t}]`).boundingBox())!;
    expect([b.height < 48, b.x + b.width <= 390], t).toEqual([true, true]);
  }
  await page.close();
});

it.each([["两客各一张计划", [undefined, undefined]], ["同客两张计划", [true, true]]])("%s：「同批多张」按现在写给的客户数（T-1364）", async (组, 期望) => {
  const page = await open(组);
  try {
    await expect.poll(() => 确认钮(page).isDisabled()).toBe(false);
    await 确认钮(page).click();
    await page.waitForFunction(() => ((Reflect.get(window, "__交") as unknown[]) ?? []).length === 2);
    expect(await page.evaluate(() => (Reflect.get(window, "__交") as { 多张?: boolean }[]).map((x) => x.多张 ?? null))).toEqual(期望.map((x) => x ?? null));
  } finally { await page.close(); }
});
