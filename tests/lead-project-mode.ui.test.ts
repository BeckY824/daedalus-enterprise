/**
 * 企业版项目模式下的线索页（10-25 企业版实测 F1、F6）。
 *
 *   F1 项目模式开着点「新建线索」跳建档向导，市场、渠道建不了单条线索。企业版改成照常弹线索表单；
 *      不是企业版：就地弹建档向导框、项目开关锁开（/projects/new 整页 11-15 删了）
 *   F6 线索只能转客户。企业版行上按钮叫「转项目」，转好去项目页
 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 电话夹字母话, 电话带字话 } from "@/lib/phone";
let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "leads-ui", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__去.push(u)},refresh(){},replace(){}});export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/components\/DataList$/, "export default function D(p){const 动=p.列.find(c=>c.key==='act');return <div data-testid='rows'>{p.行.map(r=><div key={r.id}>{动.render(null,r)}</div>)}</div>}");
  stub(/lead-actions$|^\.\/actions$/, "export const saveLead=async(x)=>{(window.__存||=[]).push(x);return {ok:true}};export const deleteLeads=async()=>({ok:true});export const mergeLeadInto=async()=>{window.__并=(window.__并||0)+1;return {ok:true}};export const convertLead=async(...a)=>{(window.__转参||=[]).push(a);return window.__转};");
  stub(/lead-assign-actions$|^\.\/assign-actions$/, "export const 分配带走的项目=async()=>({项目数:0,项目:[]});export const 自动分配线索=async()=>({});export const 撤销自动分配=async()=>({ok:true});export const 批量自动分配=async()=>({});export const 分配线索=async()=>({});export const 分配候选人=async()=>[];export const 我分出去的线索=async()=>[];export const 项目分配线=async()=>({线:null});");
  // 建档向导那条路（projects/NewProjectFlow.tsx）：记下开了什么标题、什么项目开关（向导本身另有测试）
  stub(/projects\/NewProjectFlow$/, "export function useNewProjectFlow(){return {开选客户(){},取档中:false,弹框:null,开建档:async(t,k)=>{(window.__建档||=[]).push([t,k])}}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Leads from '@/app/(app)/leads/LeadsView';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__去=[];
    const row={id:'l1',name:'甲线索',contact:null,phone:null,email:null,industry:null,source:'其他',status:'待跟进',remark:null,ownerId:'me',ownerName:'我',customerId:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    window.__画=(企业版项目)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <Leads rows={[row]} 总数={1} users={[{id:'me',name:'我',email:'me'}]} filters={{keyword:'',status:'',ownerId:'',source:''}} 来源们={['其他']} me="me" 企业版项目={企业版项目}/>
    </BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(企业版项目: boolean) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://leads.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://leads.test"); await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => (window as unknown as { __画: (v: boolean) => void }).__画(v), 企业版项目);
  await expect.poll(() => page.locator("#root").innerText()).not.toBe("");
  const 去了 = () => page.evaluate(() => (window as unknown as { __去: string[] }).__去);
  return { page, errors, 去了 };
}

it("企业版项目模式：点「新建线索」弹线索表单，不跳建档向导（F1）", async () => {
  const { page, errors, 去了 } = await 打开(true);
  await page.getByRole("button", { name: /新建线索/ }).click();
  await expect.poll(() => page.locator(".ant-modal-title").filter({ hasText: "新建线索" }).count()).toBe(1);
  expect(await 去了()).toEqual([]);
  expect(errors).toEqual([]); await page.close();
});

it("不是企业版的项目模式：点「新建线索」就地弹建档向导、项目开关锁开，不跳页（F1；/projects/new 整页 11-15 删了）", async () => {
  const { page, errors, 去了 } = await 打开(false);
  await page.getByRole("button", { name: /新建线索/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __建档?: unknown[] }).__建档)).toEqual([["新增项目", "锁开"]]);
  expect(await 去了()).toEqual([]);
  expect(await page.locator(".ant-modal-title").filter({ hasText: "新建线索" }).count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("企业版项目模式：行上是「转项目」，转好去项目页（F6）", async () => {
  const { page, errors, 去了 } = await 打开(true);
  await page.evaluate(() => { (window as unknown as { __转: unknown }).__转 = { ok: true, customerId: "c1", projectId: "p1" }; });
  await page.getByTestId("rows").getByRole("button", { name: /转项目/ }).click();
  // 10-26 #13：转项目先记首条跟进，内容没填按钮是灰的
  await expect.poll(() => page.locator(".ant-modal-title").innerText()).toBe("将「甲线索」转为项目");
  const 转 = page.getByTestId("lead-convert-follow").getByRole("button", { name: "转为项目" });
  expect(await 转.isDisabled()).toBe(true);
  await page.getByLabel("沟通内容").fill("电话聊了需求");
  await 转.click();
  await expect.poll(去了).toEqual(["/projects/p1"]);
  expect(errors).toEqual([]); await page.close();
});

it("转项目的首条跟进：沟通方式按个人习惯默认（11-18），交上去带着它", async () => {
  const { page, errors, 去了 } = await 打开(true);
  await page.evaluate(() => { const w = window as unknown as { __转: unknown; __习惯: unknown }; w.__转 = { ok: true, customerId: "c1", projectId: "p1" }; w.__习惯 = { type: "WECHAT", method: "微信沟通" }; });
  await page.getByTestId("rows").getByRole("button", { name: /转项目/ }).click();
  const 框 = page.getByTestId("lead-convert-follow");
  await expect.poll(() => 框.locator(".ant-select").first().innerText()).toContain("微信沟通");
  await page.getByLabel("沟通内容").fill("微信上聊了需求");
  await 框.getByRole("button", { name: "转为项目" }).click();
  await expect.poll(去了).toEqual(["/projects/p1"]);
  const 参 = await page.evaluate(() => (window as unknown as { __转参: unknown[][] }).__转参);
  expect(参[0][1]).toMatchObject({ type: "WECHAT", method: "微信沟通", content: "微信上聊了需求" });
  expect(errors).toEqual([]); await page.close();
});

it("不是企业版：行上还是「转客户」，转好去客户页", async () => {
  const { page, errors, 去了 } = await 打开(false);
  await page.evaluate(() => { (window as unknown as { __转: unknown }).__转 = { ok: true, customerId: "c1" }; });
  expect(await page.getByTestId("rows").getByRole("button", { name: /转项目/ }).count()).toBe(0);
  await page.getByTestId("rows").getByRole("button", { name: /转客户/ }).click();
  await page.getByRole("button", { name: "转为客户" }).click();
  await expect.poll(去了).toEqual(["/customers/c1"]);
  expect(errors).toEqual([]); await page.close();
});

it("页头：企业版项目叫「新线索」，开关关照旧叫「线索」（10-26 用户定线索改名）", async () => {
  for (const [企业版项目, 名] of [[true, "新线索"], [false, "线索"]] as const) {
    const { page, errors } = await 打开(企业版项目);
    expect((await page.locator("h1").first().innerText()).trim()).toBe(名);
    expect(errors).toEqual([]); await page.close();
  }
});

it("撞上的客户在客户公海里（P-公海-08）：只说先领取，不给「并到」按钮；1024 / 1280 / 1366 不溢出", async () => {
  const 长名 = "超长公司名".repeat(12);
  for (const 宽 of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(true);
    await page.setViewportSize({ width: 宽, height: 768 });
    await page.evaluate((名) => { (window as unknown as { __转: unknown }).__转 = { ok: false, error: "电话已经是客户的号码", 撞号: { 客户名: 名, 负责人: "公海", customerId: "c1", 能并: true, 在公海: true, 先领取: true } }; }, 长名);
    await page.getByTestId("rows").getByRole("button", { name: /转项目/ }).click();
    await page.getByLabel("沟通内容").fill("电话聊了需求");
    await page.getByTestId("lead-convert-follow").getByRole("button", { name: "转为项目" }).click();
    const 框 = page.locator(".ant-modal-confirm");
    await expect.poll(() => 框.count()).toBe(1);
    expect(await 框.innerText()).toContain("这位客户在公海里，先领取再并入线索");
    expect(await 框.getByRole("button", { name: /并到/ }).count()).toBe(0);
    expect(await 框.getByRole("button").count()).toBe(1);
    const 量 = await 框.evaluate((el) => {
      const 身 = (el.querySelector(".ant-modal-content, .ant-modal-container") ?? el) as HTMLElement;
      const r = 身.getBoundingClientRect();
      const 题 = el.querySelector(".ant-modal-confirm-title") as HTMLElement;
      // 标题最右一个字还在框里（长客户名要折行，不能顶出去）
      return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 右: r.right - window.innerWidth, 左: r.left, 内: Math.max(身.scrollWidth - 身.clientWidth, 题.getBoundingClientRect().right - r.right) };
    });
    expect([宽, 量.页 <= 0, 量.右 <= 0, 量.左 >= 0, 量.内 <= 0]).toEqual([宽, true, true, true, true]);
    await 框.getByRole("button").click();
    expect(await page.evaluate(() => (window as unknown as { __并?: number }).__并 ?? 0)).toBe(0);
    expect(errors).toEqual([]); await page.close();
  }
});

it("新建线索的电话格：号码以外的字不悄悄截掉——夹字母、带说明的就在格子下面说为什么存不了、不交；纯号码照交（11-17 复盘第 4 类）", async () => {
  const { page, errors } = await 打开(true);
  await page.getByRole("button", { name: /新建线索/ }).click();
  const 框 = page.locator(".ant-modal").filter({ hasText: "新建线索" });
  await 框.locator("#name").fill("甲公司");
  const 电话格 = 框.locator(".ant-form-item").filter({ has: page.locator("#phone") });
  const 存了 = () => page.evaluate(() => ((window as unknown as { __存?: unknown[] }).__存 ?? []).length);
  for (const [填, 话] of [["sqin13800000011", 电话夹字母话], ["13800001111（微信同号）", 电话带字话]] as const) {
    await 框.locator("#phone").fill(填);
    await 框.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => 电话格.locator(".ant-form-item-explain-error").innerText()).toBe(话);
    expect(await 存了()).toBe(0);
  }
  await 框.locator("#phone").fill("138 0000 1111");
  await 框.getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(存了).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __存: { phone: string }[] }).__存[0].phone)).toBe("138 0000 1111");
  expect(errors).toEqual([]); await page.close();
});
