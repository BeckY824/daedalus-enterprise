/**
 * T-0615：日程页「项目下一步」一组可到上千行（管理员全部范围），整摆服务端渲染和水合都慢：一组先摆前 100 行，点「再看」加一批；组头的数仍是全部。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-plans-project-cap", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(customers\/\[id\]\/|^\.\/)actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=async()=>({ok:false,error:'这条是同事名下的，你只能看，不能勾选、编辑或删除，请联系负责人处理后再试一次'}),saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/customers\/\[id\]\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 项目们 = Array.from({ length: 250 }, (_, i) => ({ key: 'project:p' + i, id: 'p' + i, 项目名: '项目' + i, 下一步: '跟进' + i, 时间: '2020-01-01', 有效时刻: '2020-01-01T00:30:00.000Z', ownerId: 'u1', ownerName: '同事' }));
    window.__画 = () => createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
        <PlansView meId="me" 公海事项锁={true} 我是系统管理员={true} 全员={true} 预选客户={null} 直接新建={false} plans={[]} tasks={[]} done={[]} 项目下一步={项目们} 项目下一步总数={900} 进不了的客户={[]} 改不了的客户={[]} />
      </BusinessProvider></App></ConfigProvider>
    );
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("一组项目下一步先摆 100 行，再看 +100，组头仍写全部 250，页头写总数", async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => { (window as unknown as { __画: () => void }).__画(); });
  await page.locator(".plan-row").first().waitFor();
  expect(await page.locator(".plan-row").count()).toBe(100);
  expect(await page.locator(".plan-g-p").first().innerText()).toBe("250");
  expect(await page.getByTestId("plans-project-total").innerText()).toContain("共 900 个");
  await page.getByRole("button", { name: /再看 100 个项目下一步/ }).click();
  expect(await page.locator(".plan-row").count()).toBe(200);
  await page.getByRole("button", { name: /再看 50 个项目下一步/ }).click();
  expect(await page.locator(".plan-row").count()).toBe(250);
  expect(errors).toEqual([]);
  await page.close();
});
