/**
 * F-062 s3b：下一步时刻控件。布尔为真能改本行；为假不是按钮；失败显示原话且时刻不动；390 宽点得开、页面不横滚。
 * 夹具给固定墙钟，不把「今天」写死成某一天。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { beijingDay } from "@/lib/business-clock";

const 基 = new Date(1_700_000_000_000); // 注入的固定时钟
const 日 = (偏移: number) => beijingDay(new Date(基.getTime() + 偏移 * 86_400_000));
const 初值 = `${日(3)} 09:30`;
const 明天 = 日(1);

let browser: Browser;
let bundle: string;

beforeAll(async () => {
  const r = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { ConfigProvider } from 'antd';
        import zhCN from 'antd/locale/zh_CN';
        import { 下一步时刻 } from '@/components/NextStepTimeButton';
        const root = createRoot(document.getElementById('root'));
        window.__render = (o) => {
          const 存 = async (id, 墙) => { window.__调 = [id, 墙]; return window.__回 || { ok: true }; };
          root.render(
            <ConfigProvider key={o.k} locale={zhCN} button={{ autoInsertSpace: false }}>
              <div className="rec-task" style={{ display: 'flex', width: '100%', maxWidth: '100%', ...(o.靠右 ? { boxSizing: 'border-box', padding: '0 122px 0 16px', justifyContent: 'flex-end' } : {}) }}>
                {!o.靠右 && <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.长 || '短标题'}</span>}
                <下一步时刻 projectId="p1" 墙钟={o.墙钟} 能改={!!o.能改} 存={o.能改 ? 存 : undefined} className="rec-task-due" />
              </div>
            </ConfigProvider>
          );
        };
      `,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "iife",
    jsx: "automatic",
    alias: { "@": path.resolve("src") },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  bundle = r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => { await browser?.close(); });

async function 打开(宽 = 1280, 高 = 800): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } });
  await page.clock.setFixedTime(基);
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  (page as Page & { __错?: string[] }).__错 = errors;
  await page.route("http://f062.test/**", (r) => r.fulfill({
    contentType: "text/html",
    body: "<meta charset='utf-8'><div id='root'></div>",
  }));
  await page.goto("http://f062.test/");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  return page;
}

async function 摆(page: Page, o: { 能改: boolean; 墙钟: string | null; 长?: string; 靠右?: boolean }) {
  await page.evaluate((x) => {
    (window as unknown as { __回: { ok: boolean; error?: string }; __调: unknown; __render: (v: unknown) => void }).__render({ ...x, k: Math.random() });
  }, o);
}

it("布尔为真：点开带现值，确定后用新墙钟调用，本行换成新时刻", async () => {
  const page = await 打开();
  await page.evaluate(() => { (window as unknown as { __回: { ok: boolean } }).__回 = { ok: true }; });
  await 摆(page, { 能改: true, 墙钟: 初值 });
  const 钮 = page.getByRole("button", { name: "改下一步时间" });
  await 钮.click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).click();
  await page.locator(".ant-picker-ok button").click();
  const 调 = await page.evaluate(() => (window as unknown as { __调: [string, string] }).__调);
  expect(调).toEqual(["p1", `${明天} 09:30`]);
  expect(await 钮.innerText()).toContain("明天 09:30");
  expect(await 钮.getAttribute("title")).toContain("09:30");
  expect((page as Page & { __错?: string[] }).__错).toEqual([]);
  await page.close();
});

it("布尔为假：不是按钮，点不开", async () => {
  const page = await 打开();
  await 摆(page, { 能改: false, 墙钟: 初值 });
  expect(await page.getByRole("button", { name: "改下一步时间" }).count()).toBe(0);
  expect(await page.locator(".rec-task-due").isVisible()).toBe(true);
  await page.locator(".rec-task-due").click({ force: true });
  expect(await page.locator(".ant-picker-dropdown").count()).toBe(0);
  await page.close();
});

it("动作返回失败：显示原话，时刻不改", async () => {
  const page = await 打开();
  await page.evaluate(() => { (window as unknown as { __回: { ok: boolean; error: string } }).__回 = { ok: false, error: "只有项目负责人能改" }; });
  await 摆(page, { 能改: true, 墙钟: 初值 });
  const 钮 = page.getByRole("button", { name: "改下一步时间" });
  const 原 = (await 钮.innerText()).trim();
  await 钮.click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).click();
  await page.locator(".ant-picker-ok button").click();
  expect((await page.getByRole("alert").innerText()).trim()).toBe("只有项目负责人能改");
  expect((await 钮.innerText()).trim()).toBe(原);
  await page.close();
});

it("宽 390：同一行点得开，页面不横滚", async () => {
  const page = await 打开(390);
  await page.evaluate(() => { (window as unknown as { __回: { ok: boolean } }).__回 = { ok: true }; });
  await 摆(page, { 能改: true, 墙钟: 初值, 长: "很长的项目标题".repeat(12) });
  const 钮 = page.getByRole("button", { name: "改下一步时间" });
  const 盒 = await 钮.boundingBox();
  expect(盒 && 盒.height).toBeGreaterThanOrEqual(44);
  await 钮.click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).waitFor();
  const 滚 = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  expect(滚.sw).toBeLessThanOrEqual(滚.cw);
  await page.close();
});

it("宽 390：日期 + 钟点弹层不超出视口（左缘 >= 0、右缘 <= 视口宽）", async () => {
  const page = await 打开(390);
  await 摆(page, { 能改: true, 墙钟: 初值 });
  await page.getByRole("button", { name: "改下一步时间" }).click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).waitFor();
  await page.waitForTimeout(400);
  const 盒 = await page.evaluate(() => {
    const r = document.querySelector(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden) .ant-picker-panel-container")!.getBoundingClientRect();
    return { left: r.left, right: r.right, vw: document.documentElement.clientWidth };
  });
  expect(盒.left).toBeGreaterThanOrEqual(0);
  expect(盒.right).toBeLessThanOrEqual(盒.vw);
  await page.close();
});

async function 量弹层(宽: number, 靠右: boolean) {
  const page = await 打开(宽);
  await 摆(page, { 能改: true, 墙钟: null, 靠右 });
  await page.getByRole("button", { name: "改下一步时间" }).click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).waitFor();
  await page.waitForTimeout(400);
  const 盒 = await page.evaluate(() => {
    const 弹 = document.querySelector(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden)")!.getBoundingClientRect();
    const 板 = document.querySelector(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden) .ant-picker-panel-container")!.getBoundingClientRect();
    return { left: Math.min(弹.left, 板.left), right: Math.max(弹.right, 板.right), vw: document.documentElement.clientWidth };
  });
  await page.close();
  return 盒;
}

it("宽 390、锚点靠右（资料卡那样）：弹层左缘 >= 0、右缘 <= 390", async () => {
  const 盒 = await 量弹层(390, true);
  expect(盒.left).toBeGreaterThanOrEqual(0);
  expect(盒.right).toBeLessThanOrEqual(390);
});

it("宽 390 x 高 667：弹层整块在视口内，确认钮够得着（nst-pop 钉左上 + 内滚）", async () => {
  const page = await 打开(390, 667);
  await 摆(page, { 能改: true, 墙钟: null, 靠右: true });
  await page.getByRole("button", { name: "改下一步时间" }).click();
  await page.locator(`.ant-picker-cell[title="${明天}"]`).waitFor();
  await page.waitForTimeout(400);
  const 盒 = await page.evaluate(() => {
    const 弹 = document.querySelector(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden)")!.getBoundingClientRect();
    const 钮 = document.querySelector(".ant-picker-dropdown:not(.ant-picker-dropdown-hidden) .ant-picker-ok")!.getBoundingClientRect();
    return { l: 弹.left, r: 弹.right, t: 弹.top, b: 弹.bottom, okR: 钮.right };
  });
  await page.close();
  expect(盒.l).toBeGreaterThanOrEqual(0);
  expect(盒.r).toBeLessThanOrEqual(390);
  expect(盒.t).toBeGreaterThanOrEqual(0);
  expect(盒.b).toBeLessThanOrEqual(667);
  expect(盒.okR).toBeLessThanOrEqual(390);
});

it("宽 1280、锚点靠右：弹层仍在视口内，且不被手机规则拉成全宽", async () => {
  const 盒 = await 量弹层(1280, true);
  expect(盒.left).toBeGreaterThanOrEqual(0);
  expect(盒.right).toBeLessThanOrEqual(1280);
  expect(盒.right - 盒.left).toBeLessThan(700);
});

it("T-1539：存完沟通页面刷新下来新时间（原来没有 → 有 → 又改），按钮跟着变，不用整页刷新", async () => {
  const page = await 打开();
  // 不换 key：同一个组件实例拿到新 props（router.refresh 就是这样）
  const 同一颗 = (墙钟: string | null) => page.evaluate((w) => (window as unknown as { __render: (v: unknown) => void }).__render({ 能改: true, 墙钟: w, k: 1 }), 墙钟);
  const 钮 = page.getByRole("button", { name: "改下一步时间" });
  await 同一颗(null);
  await 同一颗(`${明天} 08:30`);
  await expect.poll(() => 钮.innerText()).toContain("明天 08:30");
  await 同一颗(`${明天} 15:00`);
  await expect.poll(() => 钮.innerText()).toContain("明天 15:00");
  await page.close();
});
