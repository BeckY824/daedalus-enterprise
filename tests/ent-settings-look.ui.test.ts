/**
 * T-1100 设置页外观和小件（U373 / U374 / U364 / U370 / U341 / U342 / U344）：真组件 + 全局样式 + settings.css。
 * 测试数据全是编的；时刻用固定毫秒数。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 页包: string, 件包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__act=window.__act??((n)=>n==='读公司自定日'?{ok:true,能改:false,列表:[],最近:[],缺表年:[]}:(()=>{throw new Error('不测')})());
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content'><V business={DEFAULT_BUSINESS} {...p}/></main></div></App>);`);
  件包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {段头位, SwitchLastProvider} from '@/app/(app)/settings/SegExtras';
    import Asr from '@/app/(app)/settings/AsrCard';import Sync from '@/app/(app)/settings/OrgSyncCard';
    import F from '@/app/(app)/settings/seg/FeatureSwitches';
    import {记进设置前, 进设置前} from '@/lib/list-return';
    window.__记=记进设置前; window.__进前=进设置前;
    const ctx={value:{功能开关:{market_judge:true,scan_detect:false},规则开着:{},授权未含们:[],成员:[],部门:[]},能改:true,忙:()=>false,占(){},刷新(){},问后果:async()=>false,就地:{success(){},error(){}},只看:null};
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><SwitchLastProvider 开={p.看得到}>
      <段头位 段="ai"/><段头位 段="feishu"/>
      {p.件==='asr'&&<Asr/>}{p.件==='sync'&&<Sync/>}{p.件==='开关'&&<F ctx={ctx} 只={['market_judge','scan_detect']}/>}
    </SwitchLastProvider></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = { id: "u1", name: "周宁", email: "u1", title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, 业务角色: ["director"] };
const props = (身份: "系统管理员" | "成员", extra: Record<string, unknown> = {}) => ({
  users: 身份 === "系统管理员" ? [人] : [], me: { id: "u1", name: "周宁", email: "u1", role: "ADMIN", title: "" },
  isAdmin: 身份 === "系统管理员", 只读: false, 只个人: 身份 !== "系统管理员", 身份, 企业版: true,
  我的角色: 身份 === "系统管理员" ? ["director"] : ["sales_mgr"], logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null, ...extra,
});
const 段们 = (page: import("playwright").Page) => page.locator(".set-body > section.set-sec:visible").evaluateAll((es) => es.map((e) => e.id));

it("U373：第二栏、顶栏是浅灰底圆角面板（宽屏）；390 宽不横滚", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员"), 1366);
  try {
    const s = await page.locator(".set-nav").evaluate((el) => { const c = getComputedStyle(el); const 尺 = document.body.appendChild(document.createElement("i")); 尺.style.background = "var(--workbench)"; const 灰 = getComputedStyle(尺).backgroundColor; 尺.remove(); return { 灰, 顶: getComputedStyle(document.querySelector(".set-top")!).backgroundColor, 底: c.backgroundColor, 圆: parseFloat(c.borderTopLeftRadius), 内: parseFloat(c.paddingLeft) }; });
    expect(s.灰).not.toBe("rgba(0, 0, 0, 0)");
    expect(s.底).toBe(s.灰);
    expect(s.顶).toBe(s.灰);
    expect(s.圆).toBeGreaterThanOrEqual(10);
    expect(s.内).toBeGreaterThanOrEqual(8);
  } finally { await page.close(); }
  const 窄 = await 开页(browser, 页包, props("系统管理员"), 390);
  try {
    await 窄.page.addStyleTag({ content: "body{margin:0}" });
    expect(await 窄.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  } finally { await 窄.page.close(); }
}, 60_000);

it("U374：「只看开关」右侧只出有开关的段；搜不到时写一句话；关掉恢复本组", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员"), 1366);
  try {
    const 前 = await 段们(page);
    expect(前).toContain("members"); // T-1106：有后台权限的默认落「成员与部门」
    await page.getByTestId("set-only-switch").click();
    const 后 = await 段们(page);
    expect(后).toContain("appearance");
    expect(后).not.toContain("password");
    expect(后).toContain("ai"); // 别组有开关的段也出
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("查无此项甲乙");
    expect(await 段们(page)).toEqual([]);
    await page.getByTestId("set-only-empty").waitFor();
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("");
    await page.getByTestId("set-only-switch").click();
    expect(await 段们(page)).toEqual(前);
  } finally { await page.close(); }
}, 60_000);

it("U370：顶部返回回到进设置前那一页，没有来处回首页", async () => {
  const 无 = await 开页(browser, 页包, props("成员"), 1366);
  try {
    expect(await 无.page.getByTestId("set-back").getAttribute("href")).toBe("/dashboard");
  } finally { await 无.page.close(); }
  const 有 = await 开页(browser, 页包, props("成员"), 390, "", async (p) => { await p.addInitScript(() => sessionStorage.setItem("crm:list-return-before:v1", "/customers?page=3")); });
  try {
    const a = 有.page.getByTestId("set-back");
    await a.waitFor();
    await 有.page.waitForFunction(() => document.querySelector("[data-testid=set-back]")?.getAttribute("href") === "/customers?page=3", null, { timeout: 3000 });
    expect((await a.boundingBox())!.y).toBeLessThan((await 有.page.getByRole("heading", { name: "设置", exact: true }).boundingBox())!.y);
  } finally { await 有.page.close(); }
  const 记 = await 开页(browser, 件包, { 件: "" }, 1366);
  try {
    expect(await 记.page.evaluate(() => { const w = window as unknown as { __记: (h: string) => void; __进前: () => string }; w.__记("/pool"); w.__记("/settings?tab=ai"); return w.__进前(); })).toBe("/pool");
  } finally { await 记.page.close(); }
}, 60_000);

it("U364：凭据自检在段头右侧，不在卡里", async () => {
  const asr = await 开页(browser, 件包, { 件: "asr" }, 1366, "", async (p) => {
    await p.addInitScript(() => { (window as unknown as { __act: unknown }).__act = (n: string) => n === "读转写设置" ? { 密钥: "没配", ffmpeg: { ok: true }, 开: false, 能改: true, 配了地址: true, 交法: "自动", 上次测试: null, 存储: { 用了: 0, 剩: 1000000000, 满了: false, 沟通用了: 0, 沟通上限: 1000000000, 沟通不能录: false }, 沟通: { 开: false, 保留天: 30 }, 转写失败: 0 } : { ok: false, error: "x" }; });
  });
  try {
    await asr.page.locator('[data-seg-head="ai"]').getByText("录音没就绪").waitFor();
  } finally { await asr.page.close(); }
  const sync = await 开页(browser, 件包, { 件: "sync" }, 1366, "", async (p) => {
    await p.addInitScript(() => {
      (window as unknown as { __act: unknown }).__act = (n: string) => n === "通讯录概况"
        ? { ok: true, 角色们: [], 来源们: [{ 源: "feishu", 名: "飞书", 开: false, 间隔分钟: 60, 凭据: { 齐了: false, 字段: [] }, 上次: null, 职务们: [], 角色对照: {} }] }
        : { ok: false, error: "x" };
    });
  });
  try {
    await sync.page.locator('[data-seg-head="feishu"]').getByText("飞书凭据没填").waitFor();
    expect(await sync.page.getByTestId("org-sync").getByText(/凭据(已填|没填)/).count()).toBe(0);
  } finally { await sync.page.close(); }
}, 60_000);

it("U341 / U342：放假日卡和上面规则行隔 16–20；整页只有 1 条权限说明", async () => {
  const { page } = await 开页(browser, 页包, props("成员"), 1366, "?tab=rules");
  try {
    const 卡 = page.getByTestId("company-days");
    await 卡.waitFor();
    const 隔 = await page.evaluate(() => document.querySelector("[data-testid=company-days]")!.getBoundingClientRect().top - document.querySelector(".set-lock")!.getBoundingClientRect().bottom);
    expect(隔).toBeGreaterThanOrEqual(16);
    expect(隔).toBeLessThanOrEqual(20);
    const 文 = await page.locator("#perm").innerText();
    expect(文.match(/只有(总管理|系统管理员)能改/g)).toHaveLength(1);
    expect(await page.locator(".set-lock").getByText("只能看").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("U344：开关下写「上次：谁 · 几点」，没记录不写；看不到操作记录的人不读", async () => {
  const 假 = async (p: import("playwright").Page) => {
    await p.addInitScript(() => { (window as unknown as { __act: unknown }).__act = (n: string) => n === "读开关改动" ? { ok: true, 上次: { market_judge: { 谁: "编造甲", at: new Date(3_600_000 * 24 * 40).toISOString(), 动作: "打开" } } } : { ok: false }; });
  };
  const 能 = await 开页(browser, 件包, { 件: "开关", 看得到: true }, 1366, "", 假);
  try {
    await 能.page.getByText(/^编造甲 · \d{1,2} 月 \d{1,2} 日$/).waitFor();
    expect(await 能.page.getByTestId("set-last").count()).toBe(1);
  } finally { await 能.page.close(); }
  const 不能 = await 开页(browser, 件包, { 件: "开关", 看得到: false }, 1366, "", 假);
  try {
    await 不能.page.getByTestId("feat-switch-market-judge").waitFor();
    expect(await 不能.page.getByTestId("set-last").count()).toBe(0);
    expect((await 调用们(不能.page)).map((x) => x[0])).not.toContain("读开关改动");
  } finally { await 不能.page.close(); }
}, 60_000);
