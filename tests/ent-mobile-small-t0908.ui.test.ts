// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：组头是「名字 条数 …… 项目下一步 N」，组说明收进 ⓘ。
/**
 * T-0908 手机小处（390 宽）：
 *   设置页签条右沿渐隐：还能往右滑才有，滑到头就没有，底色跟着深浅色；电脑宽没有
 *   跟进计划组头：手机上名字和数一行、说明第二行，都不截字；电脑宽照旧一行
 * 底栏「首页」那条在 ent-mobile-bottom-nav.ui.test.ts。数据全是编的。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式, 读样式文件 } from "./css-read";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 设置包: string, 计划包: string;
const 计划桩: Plugin = { name: "t0908-plans", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>'/follow-ups/plans';");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/customer-detail-actions$|follow-pick-actions$|(customers\/\[id\]\/|^\.\/)actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=toggleTask,deletePlan=toggleTask,deleteTask=toggleTask,saveFollowUp=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});");
  stub(/components\/customer\/(PlanForm|TaskForm)$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  设置包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=()=>({ok:true});
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content'><V business={DEFAULT_BUSINESS} {...p}/></main></div></App>);`);
  计划包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import PlansView from '@/app/(app)/follow-ups/plans/PlansView';
    const 老 = new Date(0).toISOString();
    const 计划 = Array.from({length:12},(_,i)=>({ id:'p'+i, subject:'回访'+i, plannedAt:老, plannedHasTime:true, method:'电话沟通', updatedAt:老, customerId:'c'+i, customerName:'编造客户'+i, ownerId:'me', ownerName:'我' }));
    const 下一步 = Array.from({length:12},(_,i)=>({ key:'x'+i, id:'x'+i, 项目名:'编造项目'+i, 下一步:'约时间', 时间:老, ownerId:'me', ownerName:'我' }));
    createRoot(document.getElementById('root')).render(
      <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS} timeZone={null}>
        <PlansView meId="me" 预选客户={null} 直接新建={false} plans={计划} tasks={[]} done={[]} 项目下一步={下一步} 进不了的客户={[]} 改不了的客户={[]} />
      </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [计划桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = { id: "u1", name: "成员甲", email: "u1", title: "" };
const 设置参 = {
  users: [{ ...人, role: "ADMIN", active: true, customerCount: 0, oppCount: 0, followCount: 0, 业务角色: ["director"] }], me: { ...人, role: "ADMIN" },
  isAdmin: true, 只读: false, 只个人: false, 身份: "系统管理员", 企业版: true, 我的角色: ["director"], 回收站: true,
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 导出记录: [],
};
const 横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** 右沿那层渐隐：没有 = null；有 = 渐变和页签条底色 */
const 渐隐 = (page: Page) => page.locator(".set-nav").evaluate((el) => {
  const s = getComputedStyle(el, "::after");
  return s.content === "none" || s.display === "none" ? null : { 图: s.backgroundImage, 底: getComputedStyle(el).backgroundColor, 点得穿: s.pointerEvents === "none" };
});
const 滑到 = (page: Page, 头: boolean) => page.locator(".set-nav").evaluate((el, 到头) => { el.scrollLeft = 到头 ? el.scrollWidth : 0; }, 头);

it("设置页签条 390：还能往右滑时右沿渐隐，滑到头没有，滑回来又有；深色跟着底色；不横滚", async () => {
  const { page, errors } = await 开页(browser, 设置包, 设置参, 390);
  try {
    await page.addStyleTag({ content: "body{margin:0}" });
    await page.locator(".set-nav-grp").first().waitFor();
    await 滑到(page, false);
    await expect.poll(() => 渐隐(page)).not.toBeNull();
    const 浅 = (await 渐隐(page))!;
    expect(浅.图).toContain("linear-gradient");
    expect(浅.图).toContain(浅.底);
    expect(浅.点得穿).toBe(true);
    // 渐隐真的贴在看得见的右沿，不跟着内容滑走：截右沿一条，和拿掉渐隐后的不同
    const 条 = (await page.locator(".set-nav").boundingBox())!;
    const 右沿 = { x: 条.x + 条.width - 24, y: 条.y, width: 24, height: 条.height };
    const 找字 = () => page.locator(".set-nav").evaluate((el) => {
      const 右 = el.getBoundingClientRect().right;
      const 字 = [...el.querySelectorAll("b")].map((b) => ({ 左: b.getBoundingClientRect().left, 右: b.getBoundingClientRect().right })).find((r) => r.右 > 右 + 12);
      if (字) el.scrollLeft += (字.左 + 字.右) / 2 - (右 - 8);
    });
    await 找字();
    if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, "T-0908-settings-light.png") });
    const 有 = await page.screenshot({ clip: 右沿 });
    await page.addStyleTag({ content: ".set-nav::after{visibility:hidden}" });
    expect(有.equals(await page.screenshot({ clip: 右沿 }))).toBe(false);
    // 深色：渐到的是深色底，不是写死的白
    await page.addStyleTag({ content: 读样式文件("dark.css") });
    await page.evaluate(() => { document.documentElement.dataset.mode = "dark"; });
    const 深 = (await 渐隐(page))!;
    if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, "T-0908-settings-dark.png") });
    expect(深.底).not.toBe(浅.底);
    expect(深.图).toContain(深.底);
    await 滑到(page, true);
    await expect.poll(() => 渐隐(page)).toBeNull();
    await 滑到(page, false);
    await expect.poll(() => 渐隐(page)).not.toBeNull();
    // 搜到没几项、一屏放得下：没有可滑的就没有渐隐
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("编造的没有这一项");
    await expect.poll(() => page.locator(".set-nav").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => 渐隐(page)).toBeNull();
    expect(await 横滚(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 30_000);

it("设置 1440：目录照旧竖排，没有渐隐", async () => {
  const { page } = await 开页(browser, 设置包, 设置参, 1440);
  try {
    await page.locator(".set-nav-grp").first().waitFor();
    expect(await page.locator(".set-nav").evaluate((el) => getComputedStyle(el).flexDirection)).toBe("column");
    expect(await 渐隐(page)).toBeNull();
  } finally { await page.close(); }
});

async function 开计划(宽: number) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 844 } });
  page.setDefaultTimeout(5000);
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}#root{padding:12px;box-sizing:border-box}</style><div id='root'></div>" }));
  await page.goto("http://ent.test/follow-ups/plans");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 计划包 });
  await page.locator(".plans-sec-t").first().waitFor();
  return page;
}
const 量组头 = (page: Page) => page.locator(".plans-sec .kit-sec-h", { hasText: "项目下一步" }).first().evaluate((h) => {
  const 量 = (k: string) => { const e = h.querySelector<HTMLElement>(k)!; const r = e.getBoundingClientRect(); return { 上: r.top, 下: r.bottom, 左: r.left, 右: r.right, 截: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible", 字: e.textContent ?? "" }; };
  const r = h.getBoundingClientRect();
  return { 名: 量("h2"), 数: 量(".kit-sec-n"), 项: 量(".plans-sec-t"), 左: r.left, 右: r.right };
});

it("跟进计划组头 390：名字、条数、项目数一行，不截字、不横滚；空组也是一行", async () => {
  const page = await 开计划(390);
  try {
    const m = await 量组头(page);
    if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, "T-0908-plans.png") });
    expect(m.数.字).toBe("12");
    expect(m.项.字).toBe("项目下一步 12");
    expect(m.数.上).toBeLessThan(m.名.下);
    expect(m.项.上).toBeLessThan(m.名.下);
    expect(m.项.左).toBeGreaterThanOrEqual(m.数.右);
    expect(m.数.截).toBe(false);
    expect(m.项.截).toBe(false);
    expect(m.项.右).toBeLessThanOrEqual(m.右 + 0.5);
    const 空 = await page.locator(".plans-sec .kit-sec-h", { hasNot: page.locator(".kit-sec-n") }).first().evaluate((h) => { const a = h.querySelector("h2")!.getBoundingClientRect(), s = h.querySelector(".plans-sec-t")!.getBoundingClientRect(); return s.top < a.bottom && s.left > a.right; });
    expect(空).toBe(true);
    expect(await 横滚(page)).toBeLessThanOrEqual(0);
  } finally { await page.close(); }
});

it("跟进计划组头 1440：照旧一行，项目数靠右", async () => {
  const page = await 开计划(1440);
  try {
    const m = await 量组头(page);
    expect(m.项.上).toBeLessThan(m.名.下);
    expect(m.项.左).toBeGreaterThan(m.数.右);
    expect(Math.abs(m.项.右 - m.右)).toBeLessThan(1);
  } finally { await page.close(); }
});
