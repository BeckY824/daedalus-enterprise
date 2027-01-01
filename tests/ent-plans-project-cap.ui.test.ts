// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：组是 plans-g-组名，组头项目数写「项目下一步 N」，组说明收进 ⓘ。
/**
 * T-0615：日程页「项目下一步」一组可到上千行（管理员全部范围），整摆服务端渲染和水合都慢：一组先摆前 100 行，点「再看」加一批；组头的数仍是全部。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-plans-project-cap", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=async()=>({ok:false,error:'这条是同事名下的，你只能看，不能勾选、编辑或删除，请联系负责人处理后再试一次'}),saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import { 压项目 } from '@/lib/plans-project-light';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 现在 = new Date(1_700_000_000_000); // 注入时钟，日期都从它往前 / 往后推
    const 日 = (d) => new Date(现在.getTime() + d * 86400000).toISOString();
    const 造 = (前缀, 数, 天, ownerId) => Array.from({ length: 数 }, (_, i) => ({ key: 'project:' + 前缀 + i, id: 前缀 + i, 项目名: 前缀 + '项目' + i, 下一步: '跟进' + i, 时间: 日(天).slice(0, 10), 有效时刻: 日(天), ownerId, ownerName: '同事' }));
    const 项目们 = [...造('p', 250, -3, 'u1'), ...造('t', 130, 30, 'u1'), ...造('m', 120, -2, 'me')];
    window.__画 = (分批) => { const 轻 = 分批 ? 压项目(项目们.map((x) => ({ id: x.id, 时间: x.时间, ownerId: x.ownerId, 在公海: false }))) : undefined;
    const 头 = 分批 ? 项目们.filter((x) => Number(x.id.slice(1)) < 100) : 项目们;
    window.__取过 = [];
    const 补 = async (keys) => { window.__取过.push(keys.length); if (window.__取过.length === 1) throw new Error('断网'); return { plans: [], tasks: [], 项目下一步: 项目们.filter((x) => keys.includes(x.key)) }; };
    createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
        <PlansView meId="me" 公海事项锁={true} 我是系统管理员={true} 全员={true} 预选客户={null} 直接新建={false} plans={[]} tasks={[]} done={[]} 项目下一步={头} 项目轻={轻} 补详情={补} 项目下一步总数={900} 进不了的客户={[]} 改不了的客户={[]} />
      </BusinessProvider></App></ConfigProvider>
    ); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (分批 = false) => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.clock.setFixedTime(new Date(1_700_000_000_000)); // 分组用页面里的 dayjs()，钉在注入时钟上
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addScriptTag({ content: bundle });
  await page.evaluate((v) => { (window as unknown as { __画: (v: boolean) => void }).__画(v); }, 分批);
  await page.locator(".kit-row").first().waitFor();
  return { page, errors };
};
const 组行数 = (page: Page, 名: string) => page.getByTestId(`plans-g-${名}`).locator(".kit-row").count();

it("一组项目下一步先摆 100 行，再看 +100，组头仍写全部，页头写总数", async () => {
  const { page, errors } = await 开();
  expect(await 组行数(page, "逾期")).toBe(100);
  expect(await page.locator(".plans-sec-t", { hasText: "项目下一步" }).first().innerText()).toBe("项目下一步 370");
  expect(await page.getByTestId("plans-project-total").innerText()).toContain("共 900 个");
  await page.getByRole("button", { name: /再看 100 个项目下一步/ }).first().click();
  expect(await 组行数(page, "逾期")).toBe(200);
  await page.getByRole("button", { name: /再看 100 个项目下一步/ }).first().click();
  expect(await 组行数(page, "逾期")).toBe(300);
  await page.getByRole("button", { name: /再看 70 个项目下一步/ }).click();
  expect(await 组行数(page, "逾期")).toBe(370);
  expect(errors).toEqual([]);
  await page.close();
});

it("各组计数各自的：点「逾期」组再看，「以后」组仍是 100；切范围后回到 100", async () => {
  const { page, errors } = await 开();
  expect(await 组行数(page, "以后")).toBe(100);
  await page.getByTestId("plans-g-逾期").getByRole("button", { name: /再看 100 个项目下一步/ }).click();
  expect(await 组行数(page, "逾期")).toBe(200);
  expect(await 组行数(page, "以后")).toBe(100);
  await page.getByText("我的", { exact: true }).first().click(); // 切到「我的」：只剩 me 名下的 120 条逾期，计数复位后先摆 100
  await page.getByTestId("plans-project-total").waitFor({ state: "detached" }); // 组说明收进 ⓘ 了：「我的」下不写项目总数
  expect(await 组行数(page, "逾期")).toBe(100);
  expect(errors).toEqual([]);
  await page.close();
});

it("分批下发（T-1071）：组头条数照全部，再看才去取；没取到能重试，取回来照原顺序摆", async () => {
  const { page, errors } = await 开(true);
  expect(await page.locator(".plans-sec-t", { hasText: "项目下一步" }).first().innerText()).toBe("项目下一步 370");
  const 逾期 = page.getByTestId("plans-g-逾期");
  await 逾期.getByRole("button", { name: /再看 100 个项目下一步/ }).click();
  await 逾期.getByRole("button", { name: /重\s*试/ }).first().click();
  await 逾期.getByText("p项目199", { exact: true }).waitFor();
  expect(await 组行数(page, "逾期")).toBe(200);
  expect(await 逾期.locator(".kit-row[data-state=wait]").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});
