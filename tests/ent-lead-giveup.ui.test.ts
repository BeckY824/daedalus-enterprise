/**
 * 项目页「放弃（豁免）」提示条和框（32H，projects/[id]/GiveUpBanner.tsx）+ 设置页组织规则里的开关：
 *   - 原因三选一（外出 / 忙不过来 / 其他），没有「线索无效 / 质量不达标」；框里写明线索无效走判无效，能跳到「线索验证」
 *   - 没选原因、选了其他没写一句：确认钮灰着；点确认调 放弃线索Action(项目, 原因, 补充)，失败把原因写在框里
 *   - 点不了（验证中、本月用过）：按钮灰着，提示条里写为什么
 *   - 电脑 1366、手机 390：不横向撑出
 *   - 设置 → 组织规则里有「豁免（付费）」，默认关；手机 390 宽设置浮层里规则说明正常换行、不横滚（11-21 用户截图）
 *   - 从通知带 ?giveup=1 打开（11-21）：能放弃 = 自动弹放弃框；点不了 / 不给 / 不是这一条 = 弹一句为什么；弹过去掉参数
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { 补全动作桩 } from "./helpers/action-stubs";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string, orgBundle: string, 换位包: string;
const 空跑 = "async()=>({ok:true})";
const 简导航 = "export const useRouter=()=>({refresh(){window.__refresh=(window.__refresh||0)+1},push(u){(window.__push||(window.__push=[])).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);";
/**
 * 照 Next 16 app-router.js 的 history 补丁仿的导航（审查 1）：路由自己记一份地址（useSearchParams 读它）；
 * 挂上时往 history.state 写带 __NA 的内部 state；replaceState 见到 __NA 就只改地址栏、不同步路由，没有才同步并补回 __NA；
 * window.__刷() = router.refresh 之后 HistoryUpdater 把路由记的地址（canonicalUrl）写回地址栏
 */
const 仿Next导航 = `
  import {useSyncExternalStore} from 'react';
  let 路 = location.pathname + location.search; const 订 = new Set();
  const 原 = history.replaceState.bind(history);
  原({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ['', {}] }, '', location.href);
  history.replaceState = function (data, u, url) {
    if (data && (data.__NA || data._N)) return 原(data, u, url);
    const d = Object.assign({}, data || {}, { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: history.state && history.state.__PRIVATE_NEXTJS_INTERNALS_TREE });
    if (url) { const x = new URL(url, location.href); 路 = x.pathname + x.search; 订.forEach(f => f()); }
    return 原(d, u, url);
  };
  window.__刷 = () => 原(history.state, '', 路);
  const 看 = () => useSyncExternalStore(f => (订.add(f), () => 订.delete(f)), () => 路);
  export const useRouter = () => ({ refresh() {}, push(u) { (window.__push || (window.__push = [])).push(u); } });
  export const usePathname = () => 看().split('?')[0];
  export const useSearchParams = () => new URLSearchParams(看().split('?')[1] || '');
`;
const plugin = (导航 = 简导航): Plugin => ({ name: "giveup", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, 导航);
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts",
    "export const 放弃线索Action=async(...a)=>{(window.__调用||(window.__调用=[])).push(a);return window.__回||{ok:true,接手人:'乙'}};" +
    "export const 放弃说明Action=async(id)=>{(window.__问||(window.__问=[])).push(id);return window.__说明||{可:false,话:'你已经在这条线索（这位客户）上记过有效沟通，不能放弃了'}};"));
  stub(/^\.\.?\/LeadAssignCard$/, "export default function C(){return null}");
  stub(/^\.\.?\/FeishuConnectCard$|^@\/app\/\(app\)\/settings\/FeishuConnectCard$/, "export default function F(){return null}");
  stub(/^\.\.?\/FeishuPushSwitch$|^@\/app\/\(app\)\/settings\/FeishuPushSwitch$/, "export default function P(){return null}export const useFeishuPush=()=>({});")
  stub(/^\.\.?\/OrgSyncCard$/, "export default function S(){return null}export const useSyncSwitches=()=>({});")
  stub(/^\.\.?\/org-actions$|^@\/app\/\(app\)\/settings\/org-actions$/, 补全动作桩("src/app/(app)/settings/org-actions.ts", `const f=${空跑};export const 建部门=f,改部门=f,删部门=f,设字段权限=f,设改权限=f,设市场部门=f,设只看某人=f,设回收站副手=f,设成员=f,设规则=f;`));
  stub(/^\.\.\/paste-switch-actions$/, `export const 设粘贴开关=${空跑};`);
  stub(/^\.\.\/pool-rating-switch-actions$/, `export const 设认领评级=${空跑};`);
  stub(/lead-assign-actions$|^(\.\.\/)+leads\/assign-actions$/, `export const 设不设配额=${空跑};export const 设扫库检测=${空跑};export const 设重复咨询自动落定=${空跑};export const 读线部门设置=async()=>({设的:{内贸:[],外贸:[]},还没勾:[],能改:true});export const 设线部门=${空跑};export const 设重复咨询沉睡自动分配=${空跑};export const 设待认领提醒=${空跑};export const 设市场判定=${空跑};export const 设公海按业务线=${空跑};`);
  // 组织架构拆段后（T-1089、T-1090）引进的其余 "use server" 文件一律换空跑桩，上面手写的照旧优先
  b.onLoad({ filter: /\/src\/.*\.tsx?$/ }, a => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use server["']/.test(readFileSync(a.path, "utf8"))
    ? { contents: 补全动作桩(path.relative(process.cwd(), a.path)), loader: "js" } : undefined);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} });
const 打包 = async (contents: string, 导航?: string) => (await build({
  stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, banner: { js: "var process=globalThis.process??{env:{}};" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin(导航)], logLevel: "silent",
})).outputFiles[0].text;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import GiveUpBanner from '@/app/(app)/projects/[id]/GiveUpBanner';
    const root=createRoot(document.getElementById('root'));
    window.__render=({入口,有验证})=>root.render(<App><div style={{padding:16}}>
      <GiveUpBanner projectId="p1" 入口={入口} 打开判无效={有验证 ? () => { window.__验证开=(window.__验证开||0)+1; } : undefined}/>
    </div></App>);
  `);
  orgBundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const root=createRoot(document.getElementById('root'));
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=(x)=>{const t=<OrgTab value={{
      部门:[],成员:[人('a','老板','director'),人('b','小王','sales')],能改:true,是老板:true,线索不设配额:false,
      规则开着:{按组织看客户:false,线索分配:true,字段权限:false,市场复核:true,超时自动转:true,主动放弃:false},字段权限:{},字段权限挡:null,改权限:{},线索分配:null}}/>;
      // 浮层 = 设置浮层（SettingsModal）+ 设置栏（SettingsView）的同一套 class
      root.render(<App>{x&&x.浮层?<div className='setm'><div className='setm-box'><div className='setm-scroll'><div className='set'><div className='set-nav'/><div className='set-body'>{t}</div></div></div></div></div>:t}</App>);};
  `);
  // 同项目详情（ProjectDetail.tsx）的两个挂载点：没入口挂在页头，有入口挂在下面；p.放弃 有↔无 = 卸了重挂
  换位包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import GiveUpBanner from '@/app/(app)/projects/[id]/GiveUpBanner';
    const root=createRoot(document.getElementById('root'));
    window.__render=({入口})=>root.render(<App><div style={{padding:16}}>
      {!入口 && <GiveUpBanner projectId="p1"/>}
      <div>正文</div>
      {入口 && <GiveUpBanner projectId="p1" 入口={入口}/>}
    </div></App>);
  `, 仿Next导航);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 入口 = { 可: boolean; 为什么?: string; 本月已用: boolean };
async function open(入口: 入口 | undefined, o: { width?: number; 有验证?: boolean; 包?: string; 地址?: string; 浮层?: boolean } = {}) {
  const width = o.width ?? 1366;
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://giveup.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://giveup.test${o.地址 ?? "/"}`); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: o.包 ?? bundle });
  await page.evaluate(x => (window as unknown as { __render: (x: unknown) => void }).__render(x), { 入口, 有验证: !!o.有验证, 浮层: !!o.浮层 });
  return { page, errors };
}
const 调用们 = (page: Page) => page.evaluate(() => (window as unknown as { __调用?: unknown[][] }).__调用 ?? []);
const 能 = { 可: true, 本月已用: false, 次: { 上限: 3, 已用: 1 } };

it("原因三选一、没有线索无效 / 质量不达标；没选、选其他没写时确认钮灰着；确认调动作，提示条换成已放弃、不刷新本页（转走了就看不到了），点「知道了」回项目列表", async () => {
  const { page, errors } = await open(能);
  try {
    expect(await page.getByTestId("proj-giveup").innerText()).toContain("每人每月 3 次，本月还剩 2 次");
    await page.getByTestId("proj-giveup-open").click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.waitFor();
    const 选项 = await 框.getByRole("radio").evaluateAll((els) => els.map((e) => (e.closest("label")?.textContent ?? "").trim()));
    expect(选项).toEqual(["外出", "忙不过来", "其他"]);
    expect(await 框.innerText()).not.toMatch(/质量不达标/);
    expect(await 框.getByTestId("proj-giveup-invalid-hint").innerText()).toContain("线索无效请走判无效");
    const 确认 = 框.getByRole("button", { name: "确认豁免" });
    expect(await 确认.isDisabled()).toBe(true);
    await 框.getByText("其他", { exact: true }).click();
    expect(await 确认.isDisabled()).toBe(true);
    await 框.getByTestId("proj-giveup-note").fill("下午去医院");
    expect(await 确认.isDisabled()).toBe(false);
    await page.evaluate(() => { const w = window as unknown as { __事: unknown[] }; w.__事 = []; window.addEventListener("crm:data-stale", (e) => w.__事.push((e as CustomEvent).detail)); });
    await 确认.click();
    await page.getByTestId("proj-giveup-done").waitFor();
    expect(await 调用们(page)).toEqual([["p1", "其他", "下午去医院"]]);
    // 铃铛据此先不整页刷新
    expect(await page.evaluate(() => (window as unknown as { __事: unknown[] }).__事)).toEqual([{ 页已新: true, 留住本页: true }]);
    // [审查 3] 不刷新本页：线索已经转走，刷新会落到看不到的页
    expect(await page.evaluate(() => (window as unknown as { __refresh?: number }).__refresh ?? 0)).toBe(0);
    expect(await page.getByTestId("proj-giveup-done").innerText()).toContain("转给了 乙");
    await page.getByTestId("proj-giveup-done").getByRole("button", { name: "知道了" }).click();
    expect(await page.evaluate(() => (window as unknown as { __push?: string[] }).__push)).toEqual(["/projects"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[实操 2] 选「其他」写了补充又换成外出：补充框收起、内容清空，提交不带补充；再换回其他是空的", async () => {
  const { page, errors } = await open(能);
  try {
    await page.getByTestId("proj-giveup-open").click();
    const 框 = page.getByRole("dialog");
    await 框.getByText("其他", { exact: true }).click();
    await 框.getByTestId("proj-giveup-note").fill("号码有误");
    await 框.getByText("外出", { exact: true }).click();
    expect(await 框.getByTestId("proj-giveup-note").count()).toBe(0);
    await 框.getByText("其他", { exact: true }).click();
    expect(await 框.getByTestId("proj-giveup-note").inputValue()).toBe("");
    await 框.getByText("忙不过来", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await page.getByTestId("proj-giveup-done").waitFor();
    expect(await 调用们(page)).toEqual([["p1", "忙不过来", ""]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("转不出去：原因写在框里，框不关、不刷新", async () => {
  const { page, errors } = await open(能);
  try {
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "这条转不出去：没有能接的人。没扣本月豁免次数，线索还在你手上" }; });
    await page.getByTestId("proj-giveup-open").click();
    const 框 = page.getByRole("dialog");
    await 框.getByText("外出", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await 框.getByTestId("proj-giveup-error").waitFor();
    expect(await 框.getByTestId("proj-giveup-error").innerText()).toContain("没扣本月豁免次数");
    expect(await page.evaluate(() => (window as unknown as { __refresh?: number }).__refresh ?? 0)).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[实操 3] 去判无效：项目有「线索验证」就关放弃框、直接打开「线索验证」弹框（面板在弹框里，页上找不到）；没有就在框里说先推进程", async () => {
  const 有 = await open(能, { 有验证: true });
  try {
    await 有.page.getByTestId("proj-giveup-open").click();
    await 有.page.getByTestId("proj-giveup-to-invalid").click();
    await 有.page.getByRole("dialog").waitFor({ state: "hidden" });
    expect(await 有.page.evaluate(() => (window as unknown as { __验证开?: number }).__验证开 ?? 0)).toBe(1);
    expect(await 有.page.getByTestId("proj-giveup-error").count()).toBe(0);
  } finally { await 有.page.close(); }
  const 没 = await open(能);
  try {
    await 没.page.getByTestId("proj-giveup-open").click();
    await 没.page.getByTestId("proj-giveup-to-invalid").click();
    expect(await 没.page.getByTestId("proj-giveup-error").innerText()).toContain("线索验证");
  } finally { await 没.page.close(); }
});

it("点不了（本月用过 / 验证中）：按钮灰着，写为什么", async () => {
  const { page, errors } = await open({ 可: false, 本月已用: true, 为什么: "每人每月最多豁免 1 次，本月已经用完了，下月 1 日起可再用" });
  try {
    expect(await page.getByTestId("proj-giveup-open").isDisabled()).toBe(true);
    expect(await page.getByTestId("proj-giveup-why").innerText()).toContain("本月已经用完了");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("%ipx：提示条和框不横向撑出", async (w) => {
  const { page } = await open(能, { width: w });
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const 条 = (await page.getByTestId("proj-giveup").boundingBox())!;
    expect(条.x + 条.width).toBeLessThanOrEqual(w);
    await page.getByTestId("proj-giveup-open").click();
    await page.getByRole("dialog").getByText("其他", { exact: true }).click();
    const 框 = (await page.getByRole("dialog").boundingBox())!;
    expect(框.x).toBeGreaterThanOrEqual(0);
    expect(框.x + 框.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});

it("设置 → 组织规则：有「豁免（付费）」，默认关", async () => {
  const { page, errors } = await open(能, { 包: orgBundle });
  try {
    await page.getByTestId("org-rules").waitFor();
    const 开关 = page.getByTestId("org-rule-lead-giveup");
    expect(await 开关.getAttribute("aria-label")).toBe("豁免（付费）");
    expect(await 开关.isChecked()).toBe(false);
    expect(await page.getByTestId("org-rule-lead-giveup-monthly").count()).toBe(0); // 次数那格开了才出（T-0737）
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[11-21] 手机 390：设置浮层里组织规则说明正常换行（不挤成一窄列）、浮层不横向滚动；按钮行折行", async () => {
  const { page, errors } = await open(能, { 包: orgBundle, width: 390, 浮层: true });
  try {
    await page.getByTestId("org-rules").waitFor();
    const 量 = await page.evaluate(() => {
      const 滚 = document.querySelector(".setm-scroll") as HTMLElement;
      const 说明们 = [...document.querySelectorAll(".org-rule-say")].map((e) => Math.round(e.getBoundingClientRect().width));
      return { 横滚: 滚.scrollWidth - 滚.clientWidth, 说明们, 页: document.documentElement.scrollWidth };
    });
    expect(量.横滚).toBeLessThanOrEqual(0);
    expect(量.页).toBeLessThanOrEqual(390);
    expect(量.说明们.length).toBeGreaterThanOrEqual(6);
    // 原来 156 宽一窄列；现在说明从开关底下起占满卡片内宽
    for (const w of 量.说明们) expect(w).toBeGreaterThanOrEqual(260);
    // 同页别的卡（字段权限、后台设置谁能改、部门、市场部门、回收站副手、无主线索复核人、每个人的部门）：卡里的东西不伸出卡外
    // （表格在自己的横滚框里滚，不算；框本身不伸出）
    const 伸出 = await page.evaluate(() => {
      const 出: string[] = [];
      for (const 卡 of document.querySelectorAll(".set-body .ant-card")) {
        const 右 = 卡.getBoundingClientRect().right + 1;
        const 名 = 卡.querySelector(".ant-card-head-title")?.textContent ?? "";
        for (const e of 卡.querySelectorAll("*")) {
          if (e.closest("table") || (e.parentElement && getComputedStyle(e.parentElement).overflowX !== "visible" && e.parentElement !== 卡 && e.parentElement.closest(".ant-card") === 卡 && e.parentElement.scrollWidth > e.parentElement.clientWidth)) continue;
          const r = e.getBoundingClientRect();
          if (r.width && r.right > 右) 出.push(`${名}：${(e.className || e.tagName).toString().slice(0, 60)} ${Math.round(r.right)}>${Math.round(右)}`);
        }
      }
      return 出;
    });
    expect(伸出).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[11-21] 1366：规则一条 = 开关 + 名字一行，说明缩进对齐名字", async () => {
  const { page } = await open(能, { 包: orgBundle, width: 1366, 浮层: true });
  try {
    const 条 = page.getByTestId("org-rules").locator(".org-rule").first();
    const [开关, 名, 说明] = await Promise.all([条.locator(".ant-switch").boundingBox(), 条.locator(".org-rule-name").boundingBox(), 条.locator(".org-rule-say").boundingBox()]);
    expect(Math.abs(名!.x - 说明!.x)).toBeLessThanOrEqual(1);
    expect(说明!.x).toBeGreaterThan(开关!.x + 开关!.width);
    expect(说明!.y).toBeGreaterThanOrEqual(名!.y + 名!.height - 1);
  } finally { await page.close(); }
});

describe("[11-21] 从通知带 ?giveup=1 打开", () => {
  const 地址 = () => (page: Page) => page.evaluate(() => location.pathname + location.search);
  it.each([1366, 390])("%ipx 能放弃：进页面自动弹放弃框（能完整操作、不横滚），参数从地址里去掉", async (w) => {
    const { page, errors } = await open(能, { width: w, 地址: "/projects/p1?giveup=1" });
    try {
      const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
      await 框.waitFor();
      await expect.poll(() => 地址()(page)).toBe("/projects/p1");
      await 框.getByText("其他", { exact: true }).click();
      await 框.getByTestId("proj-giveup-note").fill("下午去医院");
      const 盒 = (await 框.boundingBox())!;
      expect(盒.x).toBeGreaterThanOrEqual(0);
      expect(盒.x + 盒.width).toBeLessThanOrEqual(w);
      const 确认 = 框.getByRole("button", { name: "确认豁免" });
      const 键 = (await 确认.boundingBox())!;
      expect(键.x + 键.width).toBeLessThanOrEqual(w);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await 确认.click();
      await page.getByTestId("proj-giveup-done").waitFor();
      expect(await 调用们(page)).toEqual([["p1", "其他", "下午去医院"]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("客户详情 ?project=<这条>&giveup=1 同样弹框、去掉 giveup、留着 project", async () => {
    const { page } = await open(能, { 地址: "/customers/c1?project=p1&giveup=1" });
    try {
      await page.getByRole("dialog", { name: "豁免这条线索" }).waitFor();
      await expect.poll(() => 地址()(page)).toBe("/customers/c1?project=p1");
    } finally { await page.close(); }
  });

  it("入口在但点不了（本月用过）：不弹放弃框，弹一句为什么", async () => {
    const { page } = await open({ 可: false, 本月已用: true, 为什么: "每人每月最多豁免 1 次，本月已经用完了，下月 1 日起可再用" }, { 地址: "/projects/p1?giveup=1" });
    try {
      await page.getByTestId("proj-giveup-cant").waitFor();
      expect(await page.getByTestId("proj-giveup-cant").innerText()).toContain("本月已经用完了");
      expect(await page.getByRole("dialog", { name: "豁免这条线索" }).count()).toBe(0);
      await expect.poll(() => 地址()(page)).toBe("/projects/p1");
      await page.getByTestId("proj-giveup-cant-ok").click();
      await page.getByTestId("proj-giveup-cant").waitFor({ state: "hidden" });
    } finally { await page.close(); }
  });

  it("页上没有入口（不给放弃）：问服务器为什么，弹那一句；不带参数打开的什么都不问", async () => {
    const { page, errors } = await open(undefined, { width: 390, 地址: "/projects/p1?giveup=1" });
    try {
      await page.getByTestId("proj-giveup-cant").waitFor();
      expect(await page.getByTestId("proj-giveup-cant").innerText()).toContain("记过有效沟通");
      expect(await page.evaluate(() => (window as unknown as { __问?: string[] }).__问)).toEqual(["p1"]);
      expect(await page.getByTestId("proj-giveup").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
    const 平 = await open(undefined, { 地址: "/projects/p1" });
    try {
      await 平.page.waitForTimeout(100);
      expect(await 平.page.getByTestId("proj-giveup-cant").count()).toBe(0);
      expect(await 平.page.evaluate(() => (window as unknown as { __问?: string[] }).__问 ?? [])).toEqual([]);
    } finally { await 平.page.close(); }
  });

  it("[审查 1] 带参数落地、取消放弃框、之后 p.放弃 有→无（记了有效沟通 refresh，换挂载点）：不再问服务器、不再弹，地址栏也不被写回 giveup", async () => {
    const { page, errors } = await open(能, { 地址: "/projects/p1?giveup=1", 包: 换位包 });
    try {
      const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
      await 框.waitFor();
      await expect.poll(() => 地址()(page)).toBe("/projects/p1");
      await 框.getByRole("button", { name: "再想想" }).click();
      await 框.waitFor({ state: "hidden" });
      // 记了有效沟通 → router.refresh → p.放弃 变无：页头那个挂载点新挂上；HistoryUpdater 把路由记的地址写回地址栏
      await page.evaluate(() => { const w = window as unknown as { __render: (x: unknown) => void; __刷: () => void }; w.__render({ 入口: undefined }); w.__刷(); });
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => (window as unknown as { __问?: string[] }).__问 ?? [])).toEqual([]);
      expect(await page.getByTestId("proj-giveup-cant").count()).toBe(0);
      expect(await 框.count()).toBe(0);
      expect(await 地址()(page)).toBe("/projects/p1");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("客户详情里选中的不是那一条（那条看不到了）：说已不在你名下，不弹放弃框", async () => {
    const { page } = await open(能, { 地址: "/customers/c1?project=p2&giveup=1" });
    try {
      await page.getByTestId("proj-giveup-cant").waitFor();
      expect(await page.getByTestId("proj-giveup-cant").innerText()).toContain("已经不在你名下");
      expect(await page.getByRole("dialog", { name: "豁免这条线索" }).count()).toBe(0);
    } finally { await page.close(); }
  });
});

it("登录失效时点确认豁免：写明重新登录；框里写了字的叫先复制、给复制钮（T-1076）", async () => {
  const { page, errors } = await open(能);
  try {
    await page.route("**/api/page-version", (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
    await page.getByTestId("proj-giveup-open").click();
    const 抛 = () => page.evaluate(() => { const p = Promise.reject(new Error("unexpected response")); p.catch(() => {}); (window as unknown as { __回: unknown }).__回 = p; });
    await 抛();
    await page.getByRole("radio", { name: "外出" }).check();
    await page.getByTestId("proj-giveup-ok").click();
    const 错 = page.getByTestId("proj-giveup-error");
    await expect.poll(() => 错.innerText()).toContain("登录已失效，重新登录后再点一次");
    expect(await page.getByTestId("login-expired-copy").count()).toBe(0);
    await page.getByRole("radio", { name: "其他" }).check();
    await page.getByTestId("proj-giveup-note").fill("下周出差");
    await page.getByTestId("proj-giveup-ok").click();
    await expect.poll(() => 错.innerText()).toContain("登录已失效，先复制写好的字，再重新登录");
    await page.getByTestId("login-expired-copy").click();
    await expect.poll(() => page.getByTestId("login-expired-copy").innerText()).toMatch(/已复制|复制不了/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
