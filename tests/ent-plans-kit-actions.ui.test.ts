// 依据：用户 12-25 一轮审看（跟进计划、跟进计划抽屉换公用清单件）：圆圈完成和撤销、数字条筛选、行尾「⋯」里改期和删除（12-26 审看：删除不弹确认、给撤销）、抽屉三个胶囊
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

const 排版 = 读全局样式();
void fs;

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-plans-kit-actions", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "const 记=(名,参)=>{if(window.__断网)throw new TypeError('Failed to fetch');if(window.__挡)return {ok:false,error:window.__挡};(window.__calls??=[]).push([名,...参]);return {ok:true}};export const toggleTask=async(...a)=>记('toggleTask',a),completePlan=async(id,完成=true)=>记('completePlan',[id,完成]),deletePlan=async(...a)=>记('deletePlan',a),deleteTask=async(...a)=>记('deleteTask',a),saveFollowUp=async()=>({ok:true}),撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(p){return p.open&&p.record?<div data-testid='edit-form'>{p.record.id}</div>:null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 天 = 86400000;
    const 计划 = (id, 偏) => { const t = new Date(Date.now() + 偏).toISOString(); return { id, subject: '回访' + id, plannedAt: t, plannedHasTime: true, method: '电话沟通', updatedAt: t, customerId: 'c-' + id, customerName: '客户' + id, ownerId: 'me', ownerName: '我' }; };
    function 壳({ 嵌入, 直达 }) {
      const [页签, set页签] = useState('逾期');
      return <PlansView 直达={直达} meId="me" 预选客户={null} 直接新建={false} {...(嵌入 ? { 嵌入: true, 页签, set页签 } : {})}
        plans={[计划('late', -3 * 天), 计划('now', 3600000), 计划('far', 30 * 天)]} tasks={[]} done={[]} 项目下一步={[]} 进不了的客户={[]} 改不了的客户={[]} />;
    }
    window.__画 = (嵌入, 直达) => createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}><壳 嵌入={嵌入} 直达={直达} /></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽 = 1280, 嵌入 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 }, timezoneId: "Asia/Shanghai" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(1_700_000_000_000)); // 注入时钟：分组按它算
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><style>${排版}</style><div id='root'></div>` }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => { (window as unknown as { __画: (v: boolean) => void }).__画(v); }, 嵌入);
  await page.locator(".kit-row").first().waitFor();
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as { __calls?: unknown[][] }).__calls ?? []);
const 行 = (page: Page, 名: string) => page.locator(".kit-row", { hasText: 名 });

it("圆圈完成后撤销：先完成、再改回未完成，行回来", async () => {
  const { page, errors } = await 打开();
  await page.getByRole("button", { name: "标完成：回访late" }).click();
  await page.getByText("已完成「回访late」").waitFor();
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(() => 调用(page)).toEqual([["completePlan", "late", true], ["completePlan", "late", false]]);
  await expect.poll(() => 行(page, "回访late").getAttribute("data-state")).toBeNull();
  expect(errors).toEqual([]); await page.close();
});

it("数字条筛选：点「逾期」只剩逾期那条，再点一次回到全部", async () => {
  const { page, errors } = await 打开();
  expect(await page.locator(".kit-row").count()).toBe(3);
  await page.getByTestId("plans-m-逾期").click();
  await expect.poll(() => page.locator(".kit-row").count()).toBe(1);
  expect(await 行(page, "回访late").count()).toBe(1);
  await page.getByTestId("plans-m-逾期").click();
  await expect.poll(() => page.locator(".kit-row").count()).toBe(3);
  expect(errors).toEqual([]); await page.close();
});

const 菜单项 = (page: Page, 名: string) => page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").getByRole("menuitem", { name: 名 });
const 开菜单 = async (page: Page, 名: string) => { await 行(page, 名).getByRole("button", { name: `更多操作：${名}` }).click(); await 菜单项(page, "改期").waitFor(); };

it("行尾「⋯」→ 改期：开编辑框（就是这一条）；行高不变", async () => {
  const { page, errors } = await 打开();
  const 高 = () => 行(page, "回访now").evaluate((e) => e.getBoundingClientRect().height);
  const 原 = await 高();
  await 开菜单(page, "回访now");
  expect(await 高()).toBe(原);
  await 菜单项(page, "改期").click();
  expect(await page.getByTestId("edit-form").innerText()).toBe("now");
  expect(errors).toEqual([]); await page.close();
});

for (const 嵌入 of [false, true]) {
  it(`${嵌入 ? "抽屉" : "计划页"}：删除不弹确认，行先拿掉、底下出撤销；撤销 = 没删；到点才真删，只删一次`, async () => {
    const { page, errors } = await 打开(1280, 嵌入);
    await 开菜单(page, "回访late");
    await 菜单项(page, "删除").click();
    await page.getByText("已删除「回访late」").waitFor();
    expect(await page.getByText("删除这条？").count()).toBe(0);
    await expect.poll(() => 行(page, "回访late").count()).toBe(0);
    await page.getByRole("button", { name: "撤销", exact: true }).click();
    await 行(page, "回访late").waitFor();
    expect(await 调用(page)).toEqual([]);
    await 开菜单(page, "回访late");
    await 菜单项(page, "删除").click();
    await expect.poll(() => 行(page, "回访late").count()).toBe(0);
    expect(await 调用(page)).toEqual([]);
    await page.evaluate(() => { window.dispatchEvent(new Event("pagehide")); }); // 倒计时到点 / 离页：这时才发删除
    await expect.poll(() => 调用(page)).toEqual([["deletePlan", "late"]]);
    expect(errors).toEqual([]); await page.close();
  });
}

// T-1281：断网时写库请求直接抛错，整页和抽屉都要把行放回来、原因写在这一行上
for (const 嵌入 of [false, true]) {
  const 断网 = (page: Page) => page.evaluate(() => { (window as unknown as { __断网: boolean }).__断网 = true; });
  const 行错话 = (page: Page) => 行(page, "回访late").getByRole("alert").innerText();
  it(`${嵌入 ? "抽屉" : "计划页"}：断网删除，行放回并写「没删掉，请重试」`, async () => {
    const { page, errors } = await 打开(1280, 嵌入);
    await 断网(page);
    await 开菜单(page, "回访late");
    await 菜单项(page, "删除").click();
    await page.getByText("已删除「回访late」").waitFor();
    await page.evaluate(() => { window.dispatchEvent(new Event("pagehide")); });
    await expect.poll(() => 行错话(page)).toBe("没删掉，请重试");
    expect(errors).toEqual([]); await page.close();
  });
  it(`${嵌入 ? "抽屉" : "计划页"}：服务端回了原因，行上照写原因`, async () => {
    const { page, errors } = await 打开(1280, 嵌入);
    await page.evaluate(() => { (window as unknown as { __挡: string }).__挡 = "只有负责人能完成"; });
    await page.getByRole("button", { name: "标完成：回访late" }).click();
    await expect.poll(() => 行错话(page)).toBe("只有负责人能完成");
    expect(errors).toEqual([]); await page.close();
  });
  it(`${嵌入 ? "抽屉" : "计划页"}：断网点完成，勾退回、行上写是网络`, async () => {
    const { page, errors } = await 打开(1280, 嵌入);
    await 断网(page);
    await page.getByRole("button", { name: "标完成：回访late" }).click();
    await expect.poll(() => 行错话(page)).toBe("网络断了一下，没连上服务器，请检查网络后再试");
    expect(await 行(page, "回访late").getAttribute("data-state")).toBeNull();
    expect(errors).toEqual([]); await page.close();
  });
}

it("手机：行尾只有「⋯」，热区 44，点开是改期和删除", async () => {
  const { page, errors } = await 打开(390);
  const 更多 = 行(page, "回访late").getByRole("button", { name: "更多操作：回访late" });
  expect((await 更多.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await 更多.click();
  await 菜单项(page, "改期").waitFor();
  await 菜单项(page, "删除").waitFor(); // 菜单有进场，等它露出来
  expect(errors).toEqual([]); await page.close();
});

it("抽屉三个胶囊：逾期 / 今天 / 之后，各带条数、各摆各的", async () => {
  const { page, errors } = await 打开(1280, true);
  for (const [签, 名] of [["逾期", "回访late"], ["今天", "回访now"], ["之后", "回访far"]]) {
    await page.locator(".plans-embed-bar .ant-segmented-item", { hasText: `${签} 1` }).click();
    await 行(page, 名).waitFor();
    expect(await page.locator(".kit-row").count(), 签).toBe(1);
  }
  expect(errors).toEqual([]); await page.close();
});

it("记着「已完成」时带直达进来：这一次先看「待办」的那一段；自己切「已完成」照旧切得过去", async () => {
  const { page, errors } = await 打开();
  await page.evaluate(() => sessionStorage.setItem("list-keep:plans:view", JSON.stringify("已完成")));
  await page.reload(); // 刷新进来才还原记着的
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => { (window as unknown as { __画: (v: boolean, d: string) => void }).__画(false, "逾期"); });
  await expect.poll(() => page.locator(".kit-row").count()).toBe(1);
  expect(await 行(page, "回访late").count()).toBe(1);
  await page.locator(".ant-segmented-item", { hasText: "已完成" }).click();
  await expect.poll(() => page.locator(".kit-row").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});
