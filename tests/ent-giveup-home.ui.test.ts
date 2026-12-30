/**
 * 首页置顶「新分到你的线索，可以放弃（豁免）」（11-21，dashboard/GiveUpHomeTodo.tsx）：
 *   - 每条一行：线索名 + 离超时还剩多久 +「去跟进」「放弃（豁免）」，按钮 ≥ 40 高；没有的不画
 *   - 手机 390：放在首页最上面（驾驶舱对话框里、问候语前面），首屏看得到两颗按钮，不横滚；1366 两颗按钮和名字一行
 *   - 「放弃（豁免）」原地弹同一个放弃框（projects/[id]/GiveUpDialog），交了这一行消失、顶上说「「X」已豁免，转给了 某某」；没成错误写在框里、这行还在
 *   - 「去跟进」去项目页
 * 外面的结构照 HomeChat 驾驶舱那一支摆（同 ent-home-frame.ui.test.ts）
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-giveup-home", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,replace:记,refresh(){window.__刷=(window.__刷||0)+1}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts",
    "export const 放弃线索Action=async(...a)=>{(window.__放弃||(window.__放弃=[])).push(a);return window.__放弃回||{ok:true,接手人:'乙'}};"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React, { useState } from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Welcome from '@/app/(app)/dashboard/Welcome';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    import GiveUpHomeTodo from '@/app/(app)/dashboard/GiveUpHomeTodo';
    const 卡数 = { "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 };
    // 同一个根反复画（模拟 router.refresh 递进来新列表：同一位置、组件不卸载）
    let 根; window.__画 = (们) => (根 ||= createRoot(document.getElementById('root'))).render(<App>
      <div className="cli cli-empty"><div className="cli-ck"><div className="cli-ck-g">
        <div className="cli-col cli-frame">
          <GiveUpHomeTodo 们={们} />
          <Welcome userName="测试员" context="" 欢迎="欢迎使用 测试产品" />
          <div className="cli-composer"><div className="cli-input cli-input-rich"><textarea /></div></div>
        </div>
        <HomeCards 数={卡数} />
      </div></div></div>
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长名 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心二期扩建";
const 两条 = [
  { projectId: "p1", name: 长名, 接手于: "2026-11-21T07:00:00.000Z", 时限话: "还剩 50 分钟 超时" },
  { projectId: "p 2", name: "华东二期", 接手于: "2026-11-21T06:00:00.000Z", 时限话: "已超时，还剩 25 分钟 自动转走" },
];

async function 打开(们: unknown[], width: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 812 : 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  // 手机顶栏约 56 高：首页内容从它下面起（AppShell 手机顶栏）
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><main style='padding:${width < 768 ? "72px 16px 16px" : "24px"}'><div id='root'></div></main>` }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), 们);
  await page.locator(".cli-frame .cli-input").waitFor();
  return { page, errors };
}
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 窗 = <T,>(page: Page, k: string) => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], k) as Promise<T>;

for (const width of [1366, 390]) {
  it(`${width}：置顶在问候语前面，多条汇总一行、展开后每条名字 + 时限 + 两颗浅雾灰按钮同一行；首屏看得到、不横滚`, async () => {
    const { page, errors } = await 打开(两条, width);
    try {
      // 方案 C：同类多条汇总成一行，点「查看并处理 (N) ▾」才逐条列；电脑单行（≤42 高）。
      // 12-26 起手机首页顶部条字放不下就折行、不省略，钮挤不下换到下一行（≤72 高 = 最多两行）
      const 行们 = page.getByTestId("home-giveup-row");
      expect(await 行们.count()).toBe(0);
      const 汇 = (await page.getByTestId("home-giveup-sum").boundingBox())!;
      expect(汇.height).toBeLessThanOrEqual(width < 768 ? 72 : 42);
      expect(await page.locator("[data-testid=home-giveup-sum] .sc-bar-text").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.getByTestId("home-giveup-sum").innerText()).toContain("2 条新分到你");
      await page.getByTestId("home-giveup-toggle").click();
      expect(await 行们.count()).toBe(2);
      expect(await 行们.first().innerText()).toContain(长名);
      expect(await page.getByTestId("home-giveup-left").first().innerText()).toContain("还剩 50 分钟 超时");
      const 条 = (await page.getByTestId("home-giveup").boundingBox())!;
      const 问候 = (await page.locator(".cli-frame .cli-welcome").first().boundingBox())!;
      expect(条.y + 条.height).toBeLessThanOrEqual(问候.y + 1);
      for (const id of ["home-giveup-go", "home-giveup-open"]) {
        const 键 = (await page.getByTestId(id).first().boundingBox())!;
        expect(键.height).toBeGreaterThanOrEqual(width < 768 ? 32 : 28);
        expect(键.x).toBeGreaterThanOrEqual(0);
        expect(键.x + 键.width).toBeLessThanOrEqual(width);
        expect(键.y + 键.height).toBeLessThanOrEqual(width < 768 ? 812 : 800);
      }
      // 电脑每条单行（名字和按钮同一行）；手机每条两颗钮同排、名字写全
      const 名 = (await page.locator(".home-giveup-t").first().boundingBox())!;
      const 放 = (await page.getByTestId("home-giveup-open").first().boundingBox())!;
      const 去 = (await page.getByTestId("home-giveup-go").first().boundingBox())!;
      expect(Math.abs(去.y - 放.y)).toBeLessThanOrEqual(0.5);
      if (width >= 768) expect(放.y).toBeLessThan(名.y + 名.height);
      // 手机写全；电脑单行放不下时用省略号，不许硬切
      expect(await page.locator(".home-giveup-t").first().evaluate((e, 手机) => { const c = getComputedStyle(e); return c.overflow === "visible" || e.scrollWidth <= e.clientWidth || (!手机 && c.textOverflow === "ellipsis"); }, width < 768)).toBe(true);
      expect(await 不溢出(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("390：「豁免」原地弹放弃框（能完整操作、不横滚），交了这一行消失、顶上说转给谁，首页重拉一遍", async () => {
  const { page, errors } = await 打开(两条, 390);
  try {
    await page.getByTestId("home-giveup-toggle").click();
    await page.getByTestId("home-giveup-open").nth(1).click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.waitFor();
    await 框.getByText("其他", { exact: true }).click();
    await 框.getByTestId("proj-giveup-note").fill("下午去医院");
    const 盒 = (await 框.boundingBox())!;
    expect(盒.x).toBeGreaterThanOrEqual(0);
    expect(盒.x + 盒.width).toBeLessThanOrEqual(390);
    expect(await 不溢出(page)).toBe(true);
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await page.getByTestId("home-giveup-done").waitFor();
    expect(await page.getByTestId("home-giveup-done").innerText()).toContain("「华东二期」已豁免，转给了 乙");
    expect(await page.getByTestId("home-giveup-row").count()).toBe(1);
    expect(await page.getByTestId("home-giveup-row").innerText()).toContain(长名);
    expect(await 窗<unknown[][]>(page, "__放弃")).toEqual([["p 2", "其他", "下午去医院"]]);
    expect(await 窗<number>(page, "__刷")).toBe(1);
    expect(await 窗<string[] | undefined>(page, "__去")).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没成：错误写在框里、这一行还在；「去判无效」去项目页；「去跟进」去项目页", async () => {
  const { page } = await 打开(两条.slice(0, 1), 1366);
  try {
    await page.evaluate(() => { (window as unknown as { __放弃回: unknown }).__放弃回 = { ok: false, error: "每人每月最多豁免 1 次，本月已经用完了，下月 1 日起可再用" }; });
    await page.getByTestId("home-giveup-open").click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.getByText("外出", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await 框.getByTestId("proj-giveup-error").waitFor();
    expect(await page.getByTestId("home-giveup-row").count()).toBe(1);
    await 框.getByTestId("proj-giveup-to-invalid").click();
    expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p1"]);
    await page.getByTestId("home-giveup-go").click();
    expect(await 窗<string[]>(page, "__去")).toEqual(["/projects/p1", "/projects/p1"]);
  } finally { await page.close(); }
});

it("一条都没有：不画", async () => {
  const { page } = await 打开([], 390);
  try {
    expect(await page.getByTestId("home-giveup").count()).toBe(0);
  } finally { await page.close(); }
});

it("[3703 实操 11-21] 放弃成了、首页重拉后列表变空（本月次数用完）：「「X」已豁免，转给了 某某」还留着，不多出空行；点关才没", async () => {
  const { page, errors } = await 打开(两条.slice(1), 390);
  try {
    await page.getByTestId("home-giveup-open").click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.getByText("外出", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await page.getByTestId("home-giveup-done").waitFor();
    expect(await 窗<number>(page, "__刷")).toBe(1);
    // router.refresh 回来：本月用过了，能放弃的一条都没有（页面照样挂着组件，递空列表）
    await page.evaluate(() => (window as unknown as { __画: (o: unknown) => void }).__画([]));
    await page.waitForTimeout(600);
    expect(await page.getByTestId("home-giveup-done").innerText()).toContain("「华东二期」已豁免，转给了 乙");
    expect(await page.getByTestId("home-giveup-row").count()).toBe(0);
    expect(await 不溢出(page)).toBe(true);
    await page.getByTestId("home-giveup-done").locator(".ant-alert-close-icon").click();
    await expect.poll(() => page.getByTestId("home-giveup").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("[3703 实操 11-21] 首页（dashboard/page.tsx）企业版一直挂置顶条、不按条数挂：不然放弃成了重拉后组件被卸掉、提示一闪就没", () => {
  const 首页 = readFileSync(path.resolve("src/app/(app)/dashboard/page.tsx"), "utf8");
  expect(首页).toMatch(/放弃条 = 有规矩\("[^"]+"\) \? <><LineFixHomeTodo 数=\{错线数\} \/><DeleteRequestHomeTodo 们=\{删除们\} \/><LegacyTransferHomeTodo 们=\{划转们\} \/><ShareConfirmHomeTodo 们=\{共享待确认们\} \/><GiveUpHomeTodo 们=\{能放弃们\} \/><\/> : undefined/);
  // 「名称待补」那行单独递（T-1690：抽屉里它归要办的），同样不按条数挂
  expect(首页).toMatch(/待补条 = 放弃条 \? <NameTodoHomeTodo 数=\{待补\} 去=\{待补名列表\} \/> : undefined/);
  expect(首页).not.toMatch(/(能放弃们|共享待确认们|划转们)\.length \?|待补 (\?|&&)/);
});

it("390：只有 1 条时名字折行写全、不省略，两颗按钮换到下一行同排靠右、在视口内且点击区 ≥32", async () => {
  const { page, errors } = await 打开([两条[0]], 390);
  try {
    expect(await page.getByTestId("home-giveup-sum").count()).toBe(0);
    const 行 = page.getByTestId("home-giveup-row");
    expect(await 行.count()).toBe(1);
    const 盒 = (await 行.boundingBox())!;
    expect(盒.height).toBeLessThanOrEqual(148); // 名字三行＋行距 24（ⓘ 和下行钮的 44 热区不叠）＋一排钮
    const 名 = await page.locator(".home-giveup-t").evaluate((e) => ({ 藏: e.scrollWidth - e.clientWidth, 折: getComputedStyle(e).whiteSpace }));
    expect(名, JSON.stringify(名)).toEqual({ 藏: 0, 折: "normal" });
    expect(await 行.innerText()).toContain(长名);
    const 字 = (await page.locator(".home-giveup-t").boundingBox())!;
    const 去 = (await page.getByTestId("home-giveup-go").boundingBox())!, 放 = (await page.getByTestId("home-giveup-open").boundingBox())!;
    expect(去.y).toBeGreaterThanOrEqual(字.y + 字.height);
    expect(Math.abs(去.y - 放.y)).toBeLessThanOrEqual(0.5);
    expect(盒.x + 盒.width - (放.x + 放.width)).toBeLessThanOrEqual(16);
    for (const id of ["home-giveup-go", "home-giveup-open"]) {
      const 键 = (await page.getByTestId(id).boundingBox())!;
      expect(键.height).toBeGreaterThanOrEqual(32);
      expect(键.x).toBeGreaterThanOrEqual(0);
      expect(键.x + 键.width).toBeLessThanOrEqual(390);
      expect(键.y + 键.height).toBeLessThanOrEqual(812);
    }
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
