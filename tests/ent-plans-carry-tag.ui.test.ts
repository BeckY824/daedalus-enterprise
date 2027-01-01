// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：行是 .kit-row，样式注入整份全局样式。
/**
 * 搬过来的待办、跟进计划标「从 某某 接手带来」（11-30 客户 E-597 四.3）：计划页（电脑、手机同一页）每行小标一个，
 * 新负责人自己建的没有；名字很长时一行省略、悬停看全，窄屏不撑出横向滚动、不折行。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

const 长人名 = "AbdulRahmanIbnMohammedAlSaudiArabianTradingCompanyRepresentative";
const 排版 = 读全局样式();

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-plans-carry-tag", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=toggleTask,saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 老 = '2020-01-01T00:00:00.000Z';
    const 计划 = (id, 名, 接) => ({ id, subject: '回访' + id, plannedAt: 老, plannedHasTime: true, method: '电话沟通', updatedAt: 老, customerId: 'c-' + id, customerName: 名, ownerId: 'me', ownerName: '我', ...(接 ? { 接手自: 接 } : {}) });
    const 待办 = (id, 接) => ({ id, title: '打电话' + id, dueAt: 老, dueHasTime: true, updatedAt: 老, customerId: 'c-' + id, customerName: '某客户', ownerId: 'me', ownerName: '我', ...(接 ? { 接手自: 接 } : {}) });
    window.__画 = () => createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
        <PlansView meId="me" 预选客户={null} 直接新建={false}
          plans={[计划('p1', '搬来的计划客户', '乙'), 计划('p2', '自己建的计划客户', undefined)]}
          tasks={[待办('t1', '乙'), { ...待办('t2', undefined), title: '打电话t2' + '很长的标题要跟客户确认方案和报价'.repeat(6) }, 待办('t3', ${JSON.stringify(长人名)})]}
          done={[]} 项目下一步={[]} 进不了的客户={[]} 改不了的客户={[]} />
      </BusinessProvider></App></ConfigProvider>
    );
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><style>html,body{margin:0}#root{padding:16px;box-sizing:border-box}${排版}</style><div id='root'></div>` }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => { (window as unknown as { __画: () => void }).__画(); });
  await page.locator(".kit-row").first().waitFor();
  return { page, errors };
}

it("搬来的待办、计划各带一个「从 乙 接手带来」小标，自己建的没有", async () => {
  const { page, errors } = await 打开(1280);
  const 标 = page.locator(".plan-row-carry");
  expect(await 标.count()).toBe(3);
  const 行 = (标题: string) => page.locator(".kit-row", { hasText: 标题 });
  expect(await 行("回访p1").locator(".plan-row-carry").innerText()).toBe("从 乙 接手带来");
  expect(await 行("打电话t1").locator(".plan-row-carry").innerText()).toBe("从 乙 接手带来");
  expect(await 行("回访p2").locator(".plan-row-carry").count()).toBe(0);
  expect(await 行("打电话t2").locator(".plan-row-carry").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

for (const 宽 of [1280, 375]) {
  it(`宽 ${宽}：很长的原负责人名一行省略、悬停看全，不折行、不撑出横向滚动`, async () => {
    const { page } = await 打开(宽);
    const 长 = page.locator(".kit-row", { hasText: "打电话t3" }).locator(".plan-row-carry");
    if (宽 >= 768) { await 长.hover(); await page.getByRole("tooltip").filter({ hasText: `从 ${长人名} 接手带来` }).waitFor(); }
    const m = await 长.evaluate((e) => ({ 高: e.getBoundingClientRect().height, 省略: e.scrollWidth > e.clientWidth, 页: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    expect(m.高).toBeLessThan(30);
    expect(m.省略).toBe(true);
    expect(m.页).toBeLessThanOrEqual(0);
    await page.close();
  });
}

it("长标题：悬停看全；手机最多两行、电脑一行", async () => {
  for (const [宽, 行数] of [[375, 2], [1280, 1]] as const) {
    const { page } = await 打开(宽);
    const 题 = page.locator(".kit-row", { hasText: "打电话t2" }).locator(".kit-row-title");
    if (宽 >= 768) { await 题.hover(); await page.getByRole("tooltip").filter({ hasText: "打电话t2" + "很长的标题要跟客户确认方案和报价".repeat(6) }).waitFor(); }
    const m = await 题.evaluate((e) => ({ 行数: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), 页: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    expect(m.行数, String(宽)).toBe(行数);
    expect(m.页).toBeLessThanOrEqual(0);
    await page.close();
  }
});
