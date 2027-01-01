/**
 * T-0884 三选一卡点「结束项目」后的提示：用服务端回的 成了话（送复核 / 已结束），不一律报「已处理」；没回话的照旧。
 * 列表：验证没走完的那行写「复核中」，不写「还差 0 天」。不涉及日期。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";

let browser: Browser;
let 包 = "";
const plugin: Plugin = { name: "cold-card", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/components\/NavProgress$/, "export const LinkPending=()=>null;export const useNavProgress=()=>({start(){},done(){}});");
  stub(/components\/DictSelect$/, "export default function D({onChange,options,'aria-label':l}){return <button aria-label={l} onClick={()=>onChange(options[0])}>选原因</button>}");
  stub(/^\.\/cold-choice-actions$/, 补全动作桩("src/app/(app)/projects/cold-choice-actions.ts", "export const 冷项目三选一=async(...a)=>{(window.__调||=[]).push(a);return window.__回};"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目放回额度预告=async()=>({录音:1});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
      import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
      import ColdChoiceCard from '@/app/(app)/projects/ColdChoiceCard';
      import ColdListView from '@/app/(app)/projects/cold/ColdListView';
      import {原因手写Provider} from '@/components/ReasonWriteGate';
      const 卡={天:43,已顺延:0,轮日:'',能继续跟:true,还剩:3,抄总管理:false,能选:true,不能点原因:null,结束后成交天:null};
      const 行={id:'p1',项目:'示例项目',客户id:'c1',客户:'示例客户',负责人id:'u1',负责人:'示例负责人',天:43,节点:'已送复核，等复核结果',已顺延:0,到三选一:false,还差:0,能继续跟:true,抄总管理:false,能选:true,验证中:true};
      const 画=(x)=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}>{x}</BusinessProvider></App></ConfigProvider>);
      window.__卡=()=>画(<ColdChoiceCard projectId="p1" 卡={卡} 原因选项={{回收:['甲'],无效:['乙']}}/>);
      window.__手写卡=(开,阶段)=>画(<原因手写Provider 门槛={开?{字:10,词:5}:null}><ColdChoiceCard projectId="p1" 阶段={阶段} 卡={卡} 原因选项={{回收:['甲'],无效:['乙']}}/></原因手写Provider>);
      window.__列=()=>画(<ColdListView 行们={[行]} 总数={1} 当前页={1} 每页={50}/>);` },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(画: "__卡" | "__列", width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test");
  await page.addScriptTag({ content: 包 });
  await page.evaluate((k) => (window as unknown as Record<string, () => void>)[k](), 画);
  return page;
}

describe("三选一卡的提示", () => {
  it.each([
    [{ ok: true, 成了话: "已送市场复核（复核也判无效才结束）" }, "已送市场复核（复核也判无效才结束）"],
    [{ ok: true }, "已处理"],
  ])("回 %j → 提示「%s」", async (回, 话) => {
    const page = await 开("__卡");
    await page.evaluate((x) => { (window as unknown as { __回: unknown }).__回 = x; }, 回);
    await page.getByRole("button", { name: "结束项目" }).click();
    await page.getByLabel("无效原因").click();
    await page.getByRole("button", { name: "确认结束项目" }).click();
    const 条 = page.locator(".ant-message-notice").first();
    await 条.waitFor();
    expect((await 条.textContent())?.trim()).toBe(话);
    await page.close();
  });

  it.each([1280, 390])("列表 %i 宽：验证没走完的行写「复核中」", async (宽) => {
    const page = await 开("__列", 宽);
    await page.getByText("复核中", { exact: true }).first().waitFor();
    expect(await page.locator("body").innerText()).not.toContain("还差 0 天");
    await page.close();
  });
});

describe("T-1086 三选一卡手写原因", () => {
  const 句 = "对方今年没有预算了，明年再说"; // 编造
  const 开卡 = async (开着: boolean, 阶段: string) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://src.test");
    await page.addScriptTag({ content: 包 });
    await page.evaluate(([k, s]) => (window as unknown as { __手写卡: (k: boolean, s: string) => void }).__手写卡(k as boolean, s as string), [开着, 阶段] as const);
    return page;
  };
  const 调 = (page: Awaited<ReturnType<typeof 开卡>>) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);

  it.each([["线索", "结束项目", "无效原因", "无效原因"], ["商机", "结束项目", "丢单原因", "无效原因"], ["商机", "退回公海", "退回原因", "原因"]])("开着 %s %s：写一次就交，字够了才能点", async (阶段, 钮, 格名, 键名) => {
    const page = await 开卡(true, 阶段);
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "刚有人改过" }; });
    await page.getByRole("button", { name: 钮, exact: true }).click();
    expect(await page.getByRole("textbox").count()).toBe(1);
    const 确认 = page.getByRole("button", { name: `确认${钮}` });
    expect(await 确认.isDisabled()).toBe(true);
    await page.getByRole("textbox", { name: 格名 }).fill(句);
    await 确认.click();
    await expect.poll(async () => (await 调(page)).length).toBe(1);
    expect((await 调(page))[0].slice(1)).toEqual([钮 === "结束项目" ? "结束项目" : "放回公海", { [键名]: 句 }]);
    // 没成：字还在；再点同一个钮也不清
    // 按字找钮：加载图标淡出那一下还挂着 aria-label="loading"，按可访问名找会扑空（钮本身已不是加载态）
    await page.locator("button:not(.ant-btn-loading)", { hasText: new RegExp(`^${钮}$`) }).click();
    expect(await page.getByRole("textbox", { name: 格名 }).inputValue()).toBe(句);
    await page.close();
  });

  it("关着照旧选字典", async () => {
    const page = await 开卡(false, "商机");
    await page.getByRole("button", { name: "结束项目", exact: true }).click();
    expect(await page.getByRole("textbox").count()).toBe(0);
    expect(await page.getByLabel("无效原因").count()).toBe(1);
    await page.close();
  });
});

describe("T-1086 三选一卡手写原因 · 390 触屏与键盘弹起", () => {
  it("写原因的格子和确认钮点击区 ≥40，视口缩到键盘弹起的高度滚得到、点得到，页面不横滚", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
    await page.goto("http://src.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ path: path.resolve("src/components/customer/detail-1210.css") }); // 卡的样式跟着客户页、项目页走，不在全局里
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as { __手写卡: (k: boolean, s: string) => void }).__手写卡(true, "线索"));
    await page.getByRole("button", { name: "结束项目", exact: true }).click();
    const 格 = page.getByRole("textbox", { name: "无效原因" }), 确认 = page.getByRole("button", { name: "确认结束项目" });
    await page.setViewportSize({ width: 390, height: 420 });
    await 格.fill("对方今年没有预算了，明年再说。\n第二行\n第三行");
    for (const [名, x] of [["输入框", 格], ["确认", 确认]] as const) {
      await x.scrollIntoViewIfNeeded();
      expect(Math.round((await x.boundingBox())!.height), 名).toBeGreaterThanOrEqual(40);
      expect(await x.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && [r.top + 2, r.top + r.height / 2, r.bottom - 2].every((y) => e.contains(document.elementFromPoint(r.left + r.width / 2, y)));
      }), 名).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await context.close();
  });
});

describe("退回公海时多出录音提示，原因下拉不被挤没（12-25 实操：1440 宽只剩 24px）", () => {
  it.each([[1440, 420, 180], [1440, 260, 180], [390, 340, 300]])("窗宽 %i、卡宽 %i：下拉至少 %ipx，字都在卡里", async (width, 卡宽, 至少) => {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root' style='width:${卡宽}px'></div>` }));
    await page.goto("http://src.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ path: path.resolve("src/components/customer/detail-1210.css") });
    await page.addScriptTag({ content: 包 });
    await page.evaluate(() => (window as unknown as Record<string, () => void>).__卡());
    await page.getByRole("button", { name: "退回公海", exact: true }).click();
    await page.getByRole("note").waitFor();
    const 量 = await page.locator(".cd-cold-choice-reason").evaluate((e) => ({ 首: e.firstElementChild!.getBoundingClientRect(), 高: e.firstElementChild!.clientHeight, 出: [...e.children].some((x) => x.getBoundingClientRect().right > e.getBoundingClientRect().right + 0.5) }));
    expect(量.首.width).toBeGreaterThanOrEqual(至少);
    expect(量.高).toBeLessThan(80); // 竖排时别被撑成一大块
    expect(量.出).toBe(false);
    await page.close();
  });
});
