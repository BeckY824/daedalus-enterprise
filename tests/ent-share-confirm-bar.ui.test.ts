/**
 * 共享确认条的显示（1214A sharefix，ShareConfirmBar / ShareConfirmHomeTodo）：
 *   - 390：看得出是谁、哪个项目、还剩几小时，按钮不挤、不横滚；1440：长项目名不裁
 *   - 首页多条之间留间距；公共 SchemeBar 的别的条不变样（普通 .sc-bar 仍是单行省略）
 *   - 点同意 / 拒绝后，是最后一条（刷新后列表空了）也看得到「已同意 / 已拒绝」
 * 截断 / 换行 / 度量类断言以 PR CI 为准（mini 与 CI 字体度量不同）
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-share-confirm-bar", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,replace:记,refresh(){window.__刷=(window.__刷||0)+1}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/\/share-confirm-actions$/, 补全动作桩("src/app/(app)/projects/share-confirm-actions.ts",
    "export const 共享确认同意Action=async()=>({ok:true});export const 共享确认拒绝Action=async()=>({ok:true});"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShareConfirmHomeTodo from '@/app/(app)/dashboard/ShareConfirmHomeTodo';
    import ShareConfirmBar from '@/app/(app)/projects/ShareConfirmBar';
    import { SchemeBar } from '@/components/SchemeC';
    let 根; const 取 = () => (根 ||= createRoot(document.getElementById('root')));
    window.__首页 = (们) => 取().render(<App><ShareConfirmHomeTodo 们={们} /></App>);
    window.__项目页 = (行) => 取().render(<App><div className="share-confirm-page"><ShareConfirmBar 行={行} 能处理={true} /></div></App>);
    window.__别的条 = (字) => 取().render(<App><SchemeBar kind="info" label="提示" testid="别的条">{字}</SchemeBar></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 长项目 = "某某超长名字的智能制造装备与工业自动化系统集成二期扩建项目";
const 行 = (id: string, 项目名: string) => ({
  projectId: id, 项目名, 客户id: "c" + id, 客户名: "华东示例客户", 建的人id: "u1", 建的人名: "小张", 确认人名: "老王",
  申请于: "x", 剩余: "还剩 23 小时", 状态: "待确认", 拒绝理由: null, 联系人名: null,
});
const 三条 = [行("p1", 长项目), 行("p2", "二期"), 行("p3", "三期")];

async function 打开(width: number, 调用: string, 参数: unknown): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 812 : 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><main style='padding:${width < 768 ? "16px" : "24px"}'><div id='root'></div></main>` }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([k, x]) => (window as unknown as Record<string, (o: unknown) => void>)[k as string](x), [调用, 参数]);
  return { page, errors };
}
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const 没裁 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1);

for (const width of [1440, 390]) {
  it(`${width}：首页待确认条，项目名、谁、还剩几小时全看得到，按钮在条内不挤出去，条与条之间有间距`, async () => {
    const { page, errors } = await 打开(width, "__首页", 三条);
    try {
      await page.getByTestId("share-confirm-bar").first().waitFor();
      const 文 = await page.locator(".sc-bar-text").first().innerText();
      expect(文).toContain("小张");
      expect(文).toContain(长项目);
      expect(文).toContain("还剩 23 小时");
      expect(await 没裁(page, ".home-share-confirm .sc-bar-text")).toBe(true);
      const 条们 = page.getByTestId("share-confirm-bar");
      const a = (await 条们.nth(0).boundingBox())!; const b = (await 条们.nth(1).boundingBox())!;
      expect(b.y - (a.y + a.height)).toBeGreaterThanOrEqual(6);
      for (const id of ["share-confirm-ok", "share-confirm-no"]) {
        const 键 = (await page.getByTestId(id).first().boundingBox())!;
        expect(键.x).toBeGreaterThanOrEqual(0);
        expect(键.x + 键.width).toBeLessThanOrEqual(a.x + a.width);
        expect(键.width).toBeGreaterThanOrEqual(40);
      }
      expect(await 不溢出(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it(`${width}：项目页顶条同样不裁`, async () => {
    const { page, errors } = await 打开(width, "__项目页", 行("p1", 长项目));
    try {
      await page.getByTestId("share-confirm-bar").waitFor();
      const 文 = await page.locator(".sc-bar-text").first().innerText();
      expect(文).toContain(长项目);
      expect(文).toContain("还剩 23 小时");
      expect(await 没裁(page, ".share-confirm-page .sc-bar-text")).toBe(true);
      expect(await 不溢出(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("别的 SchemeBar 不变样：不在共享确认容器里的条仍是单行省略", async () => {
  const { page } = await 打开(390, "__别的条", 长项目.repeat(3));
  try {
    await page.getByTestId("别的条").waitFor();
    const 样 = await page.locator(".sc-bar-text").first().evaluate((e) => { const s = getComputedStyle(e); return [s.whiteSpace, s.textOverflow]; });
    expect(样).toEqual(["nowrap", "ellipsis"]);
  } finally { await page.close(); }
});

for (const [名, 键] of [["同意", "share-confirm-ok"], ["拒绝", "share-confirm-no"]] as const) {
  it(`首页点${名}：是最后一条、服务端刷新后列表空了，也看得到「已${名}」`, async () => {
    const { page, errors } = await 打开(390, "__首页", [行("p1", "二期")]);
    try {
      await page.getByTestId(键).click();
      if (名 === "拒绝") { await page.getByTestId("share-confirm-reason").fill("联系人不对"); await page.getByRole("button", { name: "确定拒绝" }).click(); }
      await page.getByTestId("home-share-confirm-done").waitFor();
      // 模拟 revalidatePath 之后首页重拉：这一条已不在待确认里
      await page.evaluate(() => (window as unknown as { __首页: (o: unknown) => void }).__首页([]));
      await page.waitForTimeout(100);
      expect(await page.getByTestId("home-share-confirm-done").innerText()).toContain(`已${名}`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
