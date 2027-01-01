/**
 * UI-12 二级子页（2-二-4a / 4b / 4c、1-四-5）。
 *   - 离职交接页：左上「返回项目」、搜索 / 成员筛选、按人卡片 20 张一页；1440 / 1024 长名称不横滚
 *   - 疑似重复页：返回在左上（标题之前、左边）
 *   - 跟进计划：类型码 PHONE 等翻成中文
 *   - 404：已登录不给「去登录」；登录页样式只改外观
 * 纯函数和源码守卫在文件后半，浏览器用例用真组件 + 真样式表，不依赖今天的日期
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 筛人们, 分页, 每页张数 } from "@/app/(app)/projects/handover/people-filter";
import type { 离职待交接 } from "@/lib/enterprise/offboard-handover";

const 人 = (i: number, 客户名 = `客户${i}`): 离职待交接 => ({
  id: `u${i}`, name: `离职成员${i}`, 上级: null, 交接中: false, 单条等确认: 0,
  客户: [{ id: `c${i}`, name: 客户名, 项目数: 0 }], 项目: [], 其余: { 线索: 0, 渠道: 0, 主渠道: 0, 待办: 0 },
});

describe("离职交接筛选与分页（纯函数）", () => {
  const 们 = Array.from({ length: 45 }, (_, i) => 人(i + 1, i === 29 ? "Needle 长长长公司" : `客户${i + 1}`));
  it("搜索词对成员名、客户名、项目名；不分大小写、去首尾空格；空词全留", () => {
    expect(筛人们(们, "", undefined)).toHaveLength(45);
    expect(筛人们(们, " needle ", undefined).map((p) => p.id)).toEqual(["u30"]);
    expect(筛人们(们, "离职成员7", undefined).map((p) => p.id)).toEqual(["u7"]);
    const 有项目 = { ...人(1), 项目: [{ id: "p1", name: "某项目", 客户: "某客户X" }] };
    expect(筛人们([有项目], "某客户x", undefined)).toHaveLength(1);
    expect(筛人们(们, "不存在的词", undefined)).toEqual([]);
  });
  it("成员筛选只留那一位，和搜索词同时生效", () => {
    expect(筛人们(们, "", "u3").map((p) => p.id)).toEqual(["u3"]);
    expect(筛人们(们, "needle", "u3")).toEqual([]);
  });
  it("按 20 张一页，页码越界夹到有的页，空名单也有第 1 页", () => {
    expect(每页张数).toBe(20);
    expect(分页(们, 1).本页).toHaveLength(20);
    expect(分页(们, 3).本页.map((p) => p.id)).toEqual(["u41", "u42", "u43", "u44", "u45"]);
    expect(分页(们, 99)).toMatchObject({ 页: 3, 共: 3 });
    expect(分页(们, 0).页).toBe(1);
    expect(分页([], 5)).toMatchObject({ 本页: [], 页: 1, 共: 1 });
  });
});

describe("跟进计划沟通方式显示", () => {
  it("类型码翻成中文，本来是中文的原样", async () => {
    const { 方式话 } = await import("@/app/(app)/follow-ups/plans/PlansView");
    expect(方式话("PHONE")).toBe("手机通话");
    expect(方式话("MEETING")).toBe("线上会议");
    expect(方式话("电话沟通")).toBe("电话沟通");
    expect(方式话("Telegram")).toBe("Telegram");
  });
});

describe("404 去登录", () => {
  it("已登录不给「去登录」，没登录或认人出错照给", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ getSessionUser: async () => ({ id: "u1" }) }));
    const 已 = await import("@/app/not-found");
    expect(await 已.已登录吗()).toBe(true);
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ getSessionUser: async () => null }));
    expect(await (await import("@/app/not-found")).已登录吗()).toBe(false);
    vi.resetModules();
    vi.doMock("@/lib/auth", () => ({ getSessionUser: async () => { throw new Error("boom"); } }));
    expect(await (await import("@/app/not-found")).已登录吗()).toBe(false);
    vi.doUnmock("@/lib/auth");
  });
  it("源码：次动作按登录与否给；登录页只多一份样式、登录逻辑文件里没有别的改动点", () => {
    const nf = fs.readFileSync(path.resolve("src/app/not-found.tsx"), "utf8");
    expect(nf).toMatch(/次动作=\{登录了 \? undefined : \{ label: "去登录", href: "\/login" \}\}/);
    const css = fs.readFileSync(path.resolve("src/app/login/login.css"), "utf8");
    expect(css).toContain("var(--r-ctl)"); // 输入框走控件档圆角（T-1101a1 卡片档升到 20、控件仍 10）
    expect(css).not.toContain("!important");
    expect(fs.readFileSync(path.resolve("src/app/login/page.tsx"), "utf8")).toContain('import "./login.css";');
  });
});

let browser: Browser, 交接包: string, 重复包: string;
const plugin: Plugin = { name: "ui12", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{return{ok:true,message:'好了'}};`;
  stub(/customer-detail-actions$|^\.\/actions$/, `${记}export const 交接分线=async()=>({ok:true}),交接客户=记('a'),交接项目=记('b'),交接全部=记('c'),交接平均=记('d'),交接人工指定=记('e');`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('a'),撤回交接=记('b'),拒收交接=记('c'),改接手人=记('d');`);
  stub(/(^|\/)merge-actions$/, 补全动作桩("src/actions/merge-actions.ts", "export const 搜合并候选=async()=>[];"));
  stub(/(^|\/)dupe-actions$/, 补全动作桩("src/app/(app)/customers/dupe-actions.ts", "export const 标为不是同一个人=async()=>({ok:true,对们:[]});"));
  stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts", "export const 领取=async()=>({ok:true,updated:1,unchanged:0,没权限:0});"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 打包 = async (contents: string) => (await build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
})).outputFiles[0].text;

beforeAll(async () => {
  交接包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    let 根=null;
    window.__go=(n)=>{
      const 人们=Array.from({length:n},(_,i)=>({id:'u'+(i+1),name:(i===0?'离职成员超长名字'.repeat(6):'离职成员')+(i+1),上级:null,交接中:false,单条等确认:0,
        客户:[{id:'c'+(i+1),name:(i===24?'独特客户':'某某超长公司名'.repeat(6))+(i+1),项目数:0}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}));
      根=根||createRoot(document.getElementById('root'));
      根.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
        <HandoverView 人们={人们} 候选={[{id:'x',name:'接手甲'}]} 项目模式={n===4} 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
    };`);
  重复包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import DupesView from '@/app/(app)/customers/dupes/DupesView';
    window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><切换视图Provider value={false}>
      <DupesView 清单={{组们:[],共:0,页:1,每页:20,管:true,公海共:0}} 已标={null} 栏="普通"/></切换视图Provider></App></ConfigProvider>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, bundle: string, 参 = 1, css: string[] = []): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() });
  for (const f of css) await page.addStyleTag({ path: path.resolve(f) });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((n) => (window as unknown as Record<string, (n: number) => void>).__go(n), 参);
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const width of [1440, 1024]) {
  it(`${width} 宽离职交接：返回在左上、搜索与成员筛选、25 位分两页、长名称不横滚`, async () => {
    const { page, errors } = await 开(width, 交接包, 25, ["src/app/(app)/projects/handover/handover.css"]);
    try {
      await page.getByTestId("handover-bar").waitFor();
      const 返回 = await page.getByTestId("handover-back").boundingBox();
      const 标题 = await page.locator("h1").boundingBox();
      expect(返回!.y).toBeLessThan(标题!.y);
      expect(返回!.x).toBeLessThanOrEqual(标题!.x + 1);
      expect(await page.locator(".ant-card .ls-ho-name, .ant-card").count()).toBeGreaterThan(0);
      expect(await page.locator(".ho-pager .ant-pagination").count()).toBe(1);
      expect(await 不横滚(page)).toBe(true);
      // 搜索「独特客户」：只剩 1 位，分页消失
      await page.getByLabel("搜索待交接").fill("独特客户");
      await expect.poll(() => page.locator(".ho-count").innerText()).toBe("1 / 25 位");
      expect(await page.locator(".ho-pager").count()).toBe(0);
      expect(await 不横滚(page)).toBe(true);
      // 搜不到
      await page.getByLabel("搜索待交接").fill("zzz不存在");
      await page.getByText("没有符合条件的离职成员").waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}

it("返回链接：项目模式开着回项目，没开回客户列表（/projects 没开时是 404，T-0883）", async () => {
  for (const [n, 去, 字] of [[4, "/projects", "返回项目"], [5, "/customers", "返回客户列表"]] as const) {
    const { page } = await 开(1440, 交接包, n);
    try {
      const 回 = page.getByTestId("handover-back");
      expect(await 回.getAttribute("href")).toBe(去);
      expect((await 回.innerText()).trim()).toBe(字);
    } finally { await page.close(); }
  }
}, 60_000);

it("离职成员不多（5 位以内）：不摆搜索条，页面其余照旧", async () => {
  const { page, errors } = await 开(1440, 交接包, 5, ["src/app/(app)/projects/handover/handover.css"]);
  try {
    await page.getByTestId("handover-back").waitFor();
    expect(await page.getByTestId("handover-bar").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("离职成员从 >5 位降到 ≤5 位（交接后刷新）：旧搜索词清掉，全部成员可见、无空态", async () => {
  const { page, errors } = await 开(1440, 交接包, 8, ["src/app/(app)/projects/handover/handover.css"]);
  try {
    await page.getByTestId("handover-bar").waitFor();
    await page.getByLabel("搜索待交接").fill("zzz不存在");
    await page.getByText("没有符合条件的离职成员").waitFor();
    await page.evaluate(() => (window as unknown as Record<string, (n: number) => void>).__go(4));
    await page.getByTestId("handover-bar").waitFor({ state: "detached" });
    expect(await page.getByText("没有符合条件的离职成员").count()).toBe(0);
    expect(await page.getByText("离职成员4", { exact: false }).count()).toBeGreaterThan(0);
    expect(await page.getByText("离职成员3", { exact: false }).count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

for (const width of [1440, 1024]) {
  it(`${width} 宽疑似重复：返回在页头左上、不再在右边`, async () => {
    const { page, errors } = await 开(width, 重复包, 0, ["src/app/(app)/customers/dupes/dupes.css"]);
    try {
      const 返回 = page.getByTestId("dupe-back");
      await 返回.waitFor();
      const r = await 返回.boundingBox(); const h = await page.locator("h1").boundingBox();
      expect(r!.y).toBeLessThan(h!.y);
      expect(r!.x).toBeLessThanOrEqual(h!.x + 1);
      expect(await 返回.innerText()).toContain("返回客户列表");
      expect(await page.getByText("回到客户列表").count()).toBe(0);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}
