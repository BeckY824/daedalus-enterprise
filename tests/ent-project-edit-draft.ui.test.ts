/** 编辑项目的草稿和补填框：带回、清空都不许盖别人刚改的（T-1222）。名字、金额全是编的 */
import { 北京时刻 } from "./helpers/beijing-date";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "edit-draft", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新&&window.__刷新()},push(){},prefetch(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 编辑项目=async(id,改)=>{(window.__存||=[]).push(改);return window.__回??{ok:true}};"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {ProjectEditModal} from '@/app/(app)/projects/[id]/ProjectTeam';
    import {ProjectFillRequired} from '@/app/(app)/projects/[id]/ProjectFillRequired';
    const 基={id:'p1',name:'编造项目',ownerId:'u1',amount:100,currency:'CNY',remark:'甲一',contactId:null,
      成交钱:{dealDemand:null,contractAmount:100,contractCurrency:'CNY',depositAmount:null,depositCurrency:null,brokerFee:null,otherFee:null}};
    function 补填(){const [缺,set缺]=useState(['金额']);window.__刷新=()=>set缺([]);
      const p={id:'p1',name:'编造项目',amount:0,currency:'CNY',contact:null,只能看字段:[],项目附件:{},回款们:[],线索验证:{},必填:{配了:['金额'],还差:缺}};
      return <ProjectFillRequired p={p} 联系人们={[]} 能就地改 改不了话='' 现在在='线索' 能推进 完成到字='下一节点' 忙={false} on完成={()=>{}} on关={()=>{}} on去={()=>{}} 读草稿={()=>undefined} 留草稿={()=>{}}/>;}
    const root=createRoot(document.getElementById('root'));
    window.__开=(x)=>root.render(<App>{x.补填?<补填/>:<ProjectEditModal open onClose={()=>{}} 跑={async(f)=>(await f()).ok} p={{...基,...x.p}} 候选={[{id:'u1',name:'编造人'}]} 联系人们={[]} 改负责人={false}/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 稿键 = "编辑项目:p1";
const 定钟 = 北京时刻("2019-01-07 12:00").getTime();
async function 开(x: unknown, 稿?: object) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.clock.setFixedTime(定钟);
  await page.goto("http://proj.test");
  if (稿) {
    const 全名 = await import("@/lib/form-draft").then((m) => m.草稿全名(null, 稿键));
    await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [全名, JSON.stringify({ v: 稿, at: 定钟, 附件: 0 })]);
  }
  await page.addScriptTag({ content: bundle });
  await page.evaluate((a) => (window as unknown as { __开: (x: unknown) => void }).__开(a), x);
  return page;
}
const 存过 = (page: Page) => page.evaluate(() => (window as unknown as { __存?: Record<string, unknown>[] }).__存 ?? []);
const 保存 = (page: Page) => page.getByRole("button", { name: /^保\s*存$/ }).click();
const 钱 = { dealDemand: "", contractAmount: 900, contractCurrency: "CNY", depositAmount: null, depositCurrency: "CNY", brokerFee: null, otherFee: null };

describe("编辑项目草稿", () => {
  it("带回钱的草稿后点清空：钱回到打开时的值，再保存不带", async () => {
    const page = await 开({ p: {} }, { 钱, 底: { contractAmount: 100, contractCurrency: "CNY" } });
    await page.getByRole("button", { name: "清空" }).click();
    await expect.poll(() => page.getByRole("spinbutton", { name: "合同金额", exact: true }).inputValue()).toMatch(/^100(\.00)?$/);
    await 保存(page);
    await expect.poll(async () => (await 存过(page)).length).toBe(1);
    expect(Object.keys((await 存过(page))[0])).toEqual(["看到的"]);
    await page.close();
  }, 60_000);

  it("没带底的草稿：保存时带对不上的「看到的」，服务端会当撞车问", async () => {
    const page = await 开({ p: { remark: "丙改的" } }, { remark: "旧草稿的字" });
    await page.getByRole("button", { name: "清空" }).waitFor();
    await 保存(page);
    await expect.poll(async () => (await 存过(page)).length).toBe(1);
    const 交 = (await 存过(page))[0] as { remark: string; 看到的: { remark: string } };
    expect(交.remark).toBe("旧草稿的字");
    expect(交.看到的.remark).not.toBe("丙改的");
    expect(交.看到的.remark).toContain("没带底");
    await page.close();
  }, 60_000);

  it("草稿只改了金额、别人换了币种：框里带回本人看到的币种，不拼成别人的币种", async () => {
    const page = await 开({ p: { currency: "USD" } }, { amount: 900, 底: { amount: 100, currency: "CNY" } });
    await page.getByRole("button", { name: "清空" }).waitFor();
    await 保存(page);
    await expect.poll(async () => (await 存过(page)).length).toBe(1);
    expect((await 存过(page))[0]).toMatchObject({ amount: 900, currency: "CNY", 看到的: { amount: 100, currency: "CNY" } });
    await page.close();
  }, 60_000);

  /** 按给的库里现值重开三次，每次框里交出去的金额、币种都得是本人的（存不上，草稿留着） */
  async function 连刷三次(page: Page, p: object, 要: object) {
    for (let i = 0; i < 3; i++) {
      await page.reload();
      await page.addScriptTag({ content: bundle });
      await page.evaluate((a) => (window as unknown as { __开: (x: unknown) => void }).__开(a), { p });
      await page.getByRole("button", { name: "清空" }).waitFor();
      await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "编造的失败" }; });
      await 保存(page);
      await expect.poll(async () => (await 存过(page)).length).toBe(1);
      expect((await 存过(page))[0], `第 ${i + 1} 次重开`).toMatchObject(要);
    }
  }
  const 读稿 = (page: Page) => page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.endsWith("编辑项目:p1"))?.[1] ?? "{}").v);

  it.each([
    ["别人也换成同一个币种", { currency: "USD" }],
    ["别人也改成同一个金额", { amount: 900 }],
  ])("本人改成 900 USD，%s：连刷三次还是 900 USD", async (_名, p) => {
    const 底 = { amount: 100, currency: "CNY" };
    const page = await 开({ p }, { amount: 900, currency: "USD", 底 });
    await 连刷三次(page, p, { amount: 900, currency: "USD", 看到的: 底 });
    await page.close();
  }, 60_000);

  it("只改金额（带备注），别人换了币种：连刷三次还是本人看到的 900 CNY", async () => {
    const page = await 开({ p: {} });
    await page.getByRole("spinbutton", { name: "金额", exact: true }).fill("900");
    await page.locator("textarea").first().fill("编造备注");
    await expect.poll(async () => (await 读稿(page))?.预计钱).toEqual({ amount: 900, currency: "CNY" });
    await 连刷三次(page, { currency: "USD" }, { amount: 900, currency: "CNY", 看到的: { amount: 100, currency: "CNY" } });
    await page.close();
  }, 60_000);

  it.each([
    ["记了打开时的值", { amount: 100, currency: "CNY", remark: "甲一" }, "CNY"],
    ["没记打开时的值", undefined, "USD"],
    ["打开时的值记成没带底", { amount: "\u0000没带底", currency: "\u0000没带底", remark: "甲一" }, "USD"],
  ])("旧草稿只有金额（%s）：带回后立刻补存成一对", async (_名, 底, 币) => {
    const p = { currency: "USD" };
    const page = await 开({ p }, { amount: 900, remark: "编造备注", ...(底 ? { 底 } : {}) });
    await expect.poll(async () => (await 读稿(page))?.预计钱).toEqual({ amount: 900, currency: 币 });
    await 连刷三次(page, p, { amount: 900, currency: 币 });
    await page.close();
  }, 60_000);

  it("补填框带打开时的值；撞了、刷新后不算缺了，原因和填的数还在", async () => {
    const page = await 开({ 补填: true });
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "这次没保存：金额别人改过" }; });
    const 格 = page.getByRole("spinbutton", { name: "预计成交金额", exact: true });
    await 格.fill("100");
    await page.getByRole("button", { name: "保存并完成节点" }).click();
    await page.getByRole("alert").filter({ hasText: "别人改过" }).waitFor();
    expect((await 存过(page))[0]).toMatchObject({ amount: 100, 看到的: { amount: 0, currency: "CNY" } });
    expect(await 格.inputValue()).toMatch(/^100(\.00)?$/);
    await page.close();
  }, 60_000);
});
