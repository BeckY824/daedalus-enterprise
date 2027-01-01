/**
 * 1214A-p2：只读管理员 / 纯销售教练（permissions.ts 只读角色，服务端写全拦）进联系人页、计划页，不摆点了必被拒的
 * 「添加联系人」「新建计划」「添加第一位联系人」「排第一条计划」；能写的角色照旧摆。判断由服务端页面传 只能看，页面不按角色名写死。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-readonly-no-write-btn", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=async()=>({ok:false,error:'这条是同事名下的，你只能看，不能勾选、编辑或删除，请联系负责人处理后再试一次'}),saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});export const deleteUnassignedContact=async()=>({ok:true}),restoreContact=async()=>({ok:true}),deleteContact=async()=>({ok:true}),detachContact=async()=>({ok:true}),undoDetachContact=async()=>({ok:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  stub(/components\/DataList$/, "export default function D(p){return <><div data-testid='rows'>{p.行.map(x=><div key={x.id}>{x.name}</div>)}</div>{p.筛选}{p.行.length===0&&p.空态.primary&&<button>{p.空态.primary.label}</button>}</>}");
  stub(/\/ContactForm$/, "export default function F(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    import ContactsView from '@/app/(app)/contacts/ContactsView';
    import {切换视图Provider, ViewOnlyArea} from '@/components/ViewAsContext';
    const 壳 = (x) => <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>{x}</BusinessProvider></App></ConfigProvider>;
    window.__plans = (只能看, 嵌入, 新建挡话) => createRoot(document.getElementById('root')).render(壳(
      <PlansView 新建挡话={新建挡话} meId="me" 公海事项锁={true} 只能看={只能看} 嵌入={嵌入} 全员={true} 预选客户={null} 直接新建={false} plans={[]} tasks={[]} done={[]} 项目下一步={[]} 进不了的客户={[]} 改不了的客户={[]} />));
    window.__看别人 = () => createRoot(document.getElementById('root')).render(壳(
      <切换视图Provider value={true}><PlansView meId="me" 公海事项锁={true} 全员={true} 预选客户={null} 直接新建={false} plans={[]} tasks={[]} done={[]} 项目下一步={[]} 进不了的客户={[]} 改不了的客户={[]} /><ContactsView rows={[]} 总数={0} keyword="" 学员们={[]} 有客户={true} users={[]} /></切换视图Provider>));
    window.__区 = (看别人) => createRoot(document.getElementById('root')).render(壳(
      <切换视图Provider value={看别人}><h1>设置</h1><ViewOnlyArea><button type="button">保存</button><input aria-label="名字" /></ViewOnlyArea></切换视图Provider>));
    window.__contacts = (只能看) => createRoot(document.getElementById('root')).render(壳(
      <ContactsView rows={[]} 总数={0} keyword="" 学员们={[]} 有客户={true} 只能看={只能看} users={[{id:'a',name:'甲'}]} />));
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(画: "__plans" | "__contacts" | "__看别人" | "__区", ...参: unknown[]): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.addInitScript("window.process={env:{}}");
  await page.goto("http://ent.test/x"); await page.addScriptTag({ content: bundle });
  if (errors.length) throw new Error("页面脚本报错：" + errors.join(" | "));
  await page.evaluate(([n, a]) => { (window as unknown as Record<string, (...x: unknown[]) => void>)[n as string](...(a as unknown[])); }, [画, 参] as const);
  await page.getByRole("heading").first().waitFor().catch(() => page.waitForTimeout(500));
  return { page, errors };
}
const 有字钮 = (page: Page, 字: string) => page.getByRole("button", { name: 字 }).count();

it("计划页：只读不摆「新建计划」「排第一条计划」（整页）；能写的照旧都摆（手机宽 390）", async () => {
  const 读 = await 开("__plans", true, false);
  expect(await 有字钮(读.page, "新建计划")).toBe(0);
  expect(await 有字钮(读.page, "排第一条计划")).toBe(0);
  expect(读.errors).toEqual([]); await 读.page.close();
  const 写 = await 开("__plans", false, false);
  expect(await 有字钮(写.page, "新建计划")).toBe(1);
  expect(await 有字钮(写.page, "排第一条计划")).toBe(1);
  expect(写.errors).toEqual([]); await 写.page.close();
});

it("计划页嵌入抽屉：只读不摆「新建计划」；能写的摆", async () => {
  const 读 = await 开("__plans", true, true);
  expect(await 有字钮(读.page, "新建计划")).toBe(0);
  await 读.page.close();
  const 写 = await 开("__plans", false, true);
  expect(await 有字钮(写.page, "新建计划")).toBe(1);
  await 写.page.close();
});

it("计划页：设了「只看某人」（T-0920），「新建计划」灰着，空态不摆「排第一条计划」；整页、抽屉都一样", async () => {
  for (const 嵌入 of [false, true]) {
    const 看 = await 开("__plans", false, 嵌入, "你设了「只看某人」，只能看，不能改，要改请找管理员");
    expect(await 看.page.getByRole("button", { name: "新建计划" }).isDisabled()).toBe(true);
    expect(await 有字钮(看.page, "排第一条计划")).toBe(0);
    expect(看.errors).toEqual([]); await 看.page.close();
  }
});

it("联系人页：只读不摆「添加联系人」「添加第一位联系人」；能写的摆", async () => {
  const 读 = await 开("__contacts", true);
  expect(await 有字钮(读.page, "添加联系人")).toBe(0);
  expect(await 有字钮(读.page, "添加第一位联系人")).toBe(0);
  expect(await 读.page.locator("button", { hasText: "去建第一位" }).count()).toBe(0);
  expect(读.errors).toEqual([]); await 读.page.close();
  const 写 = await 开("__contacts", false);
  expect(await 有字钮(写.page, "添加联系人")).toBe(1);
  expect(await 有字钮(写.page, "添加第一位联系人")).toBe(1);
  expect(写.errors).toEqual([]); await 写.page.close();
});

it("看别人视角（T-1059）：页面没传只能看，计划页、联系人页也不摆新建和添加；本人视角照旧摆（上面两条）", async () => {
  const 看 = await 开("__看别人");
  for (const 字 of ["新建计划", "排第一条计划", "添加联系人", "添加第一位联系人"]) expect(await 有字钮(看.page, 字), 字).toBe(0);
  expect(看.errors).toEqual([]); await 看.page.close();
});

it("看别人视角（T-1059）：设置段那层壳里的钮和输入框整块禁用；本人视角照常能点", async () => {
  for (const 看别人 of [true, false]) {
    const r = await 开("__区", 看别人);
    expect(await r.page.getByRole("button", { name: "保存" }).isDisabled()).toBe(看别人);
    expect(await r.page.getByLabel("名字").isDisabled()).toBe(看别人);
    expect(r.errors).toEqual([]); await r.page.close();
  }
});
