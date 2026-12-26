/**
 * 无效原因「销售自述客户终止、无沟通佐证」的上传凭证控件（E-637 阶段 2，后果框 凭证 参数）：
 * 选这个原因才出控件；上传走 POST /api/invalid-proof?{查询}，传完显示文件名；删走 DELETE /api/attachments/{attachmentId}；
 * 确认时把凭证 id 作为 做 的第二个参数；选别的原因不带；390 宽不横向滚。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react'; import { createRoot } from 'react-dom/client'; import { flushSync } from 'react-dom';
    import { ConfigProvider } from 'antd'; import zhCN from 'antd/locale/zh_CN';
    import MotionTheme from '@/components/MotionTheme';
    import ConsequenceDialog from '@/components/ConsequenceDialog';
    const W = window;
    W.__框 = () => {
      W.__做 = [];
      const root = createRoot(document.getElementById('root'));
      flushSync(() => root.render(<ConfigProvider locale={zhCN}><MotionTheme><ConsequenceDialog open onClose={() => {}} 题="把「华东展具」标成无效客户" 后果={[{ 标: '会发生', 话: '进公海回收站' }]} 是="标成无效"
        原因={{ 选项: ['销售自述客户终止、无沟通佐证', '号码错误', '其他'], 叫: '无效原因' }}
        凭证={{ 当原因是: '销售自述客户终止、无沟通佐证', 查询: 'customerId=c1' }}
        做={async (...a) => { W.__做.push(a); }} /></MotionTheme></ConfigProvider>));
    };
    function 可重开() {
      const [开, set开] = React.useState(true);
      return <ConfigProvider locale={zhCN}><MotionTheme><button onClick={() => set开(true)}>再开</button><ConsequenceDialog open={开} onClose={() => set开(false)} 题="把「华东展具」标成无效客户" 后果={[{ 标: '会发生', 话: '进公海回收站' }]} 是="标成无效"
        原因={{ 选项: ['销售自述客户终止、无沟通佐证'], 叫: '无效原因', 默认选: '销售自述客户终止、无沟通佐证' }}
        凭证={{ 当原因是: '销售自述客户终止、无沟通佐证', 查询: 'customerId=c1' }}
        做={async () => {}} /></MotionTheme></ConfigProvider>;
    }
    W.__可重开框 = () => createRoot(document.getElementById('root')).render(<可重开 />);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

describe("后果框 · 客户终止凭证", () => {
  it("选该原因才出控件；传、显示文件名、删、确认带凭证 id；换原因不带；390 宽不溢出", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(5000);
    const 请求: string[] = [];
    await page.route("http://kit.test/**", async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === "/api/invalid-proof" && r.request().method() === "POST") {
        请求.push(`POST ${u.search}`);
        return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 凭证: { id: "pf1", name: "聊天截图.png", mime: "image/png", size: 4, attachmentId: "att1" } }) });
      }
      if (u.pathname === "/api/attachments/att1" && r.request().method() === "DELETE") {
        请求.push("DELETE att1");
        return r.fulfill({ contentType: "application/json", body: "{}" });
      }
      return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" });
    });
    await page.goto("http://kit.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __框: () => void }).__框());
    const 框 = page.getByRole("dialog", { name: "把「华东展具」标成无效客户" });
    await 框.waitFor();
    expect(await 框.getByTestId("invalid-proof").count()).toBe(0);
    await 框.getByRole("radio", { name: "销售自述客户终止、无沟通佐证" }).click();
    const 控件 = 框.getByTestId("invalid-proof");
    await 控件.waitFor();
    expect(await 控件.innerText()).toContain("客户最近一条沟通带附件可不传");
    await 控件.locator("input[type=file]").setInputFiles({ name: "聊天截图.png", mimeType: "image/png", buffer: Buffer.from("abcd") });
    await 控件.getByText("聊天截图.png").waitFor();
    expect(请求).toEqual(["POST ?customerId=c1&name=%E8%81%8A%E5%A4%A9%E6%88%AA%E5%9B%BE.png"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 删掉：控件回到上传按钮
    await 控件.getByRole("button", { name: "删掉 聊天截图.png" }).click();
    await 控件.getByRole("button", { name: "上传客户终止凭证" }).waitFor();
    expect(请求[1]).toBe("DELETE att1");
    // 重新传，确认带上凭证 id
    await 控件.locator("input[type=file]").setInputFiles({ name: "聊天截图.png", mimeType: "image/png", buffer: Buffer.from("abcd") });
    await 控件.getByText("聊天截图.png").waitFor();
    await 框.getByRole("button", { name: "标成无效" }).click();
    await page.waitForFunction(() => (window as unknown as { __做: unknown[] }).__做.length === 1);
    expect(await page.evaluate(() => (window as unknown as { __做: unknown[] }).__做)).toEqual([["销售自述客户终止、无沟通佐证", "pf1"]]);
    await page.close();
  });

  it("选别的原因：控件不出，确认不带凭证", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://kit.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __框: () => void }).__框());
    const 框 = page.getByRole("dialog", { name: "把「华东展具」标成无效客户" });
    await 框.waitFor();
    await 框.getByRole("radio", { name: "号码错误" }).click();
    expect(await 框.getByTestId("invalid-proof").count()).toBe(0);
    await 框.getByRole("button", { name: "标成无效" }).click();
    await page.waitForFunction(() => (window as unknown as { __做: unknown[] }).__做.length === 1);
    expect(await page.evaluate(() => (window as unknown as { __做: unknown[] }).__做)).toEqual([["号码错误"]]);
    await page.close();
  });

  it("选「其他」手打同一个意思：也出上传控件；写别的不出（T-0878）", async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(5000);
    await page.route("http://kit.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://kit.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __框: () => void }).__框());
    const 框 = page.getByRole("dialog", { name: "把「华东展具」标成无效客户" });
    await 框.waitFor();
    await 框.getByRole("radio", { name: "其他" }).click();
    const 写 = 框.getByPlaceholder("具体是什么（必填）");
    await 写.fill("号码打不通");
    expect(await 框.getByTestId("invalid-proof").count()).toBe(0);
    await 写.fill("销售自述 客户终止，没有沟通佐证");
    await 框.getByTestId("invalid-proof").waitFor();
    await page.close();
  });

  it("传着的时候关框又打开：上一次的结果丢掉（删掉那份附件），不落进这一次（T-1155）", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    const 删了: string[] = [];
    let 放行 = () => {};
    const 闸 = new Promise<void>((r) => { 放行 = r; });
    await page.route("http://kit.test/**", async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === "/api/invalid-proof") {
        await 闸;
        return r.fulfill({ contentType: "application/json", body: JSON.stringify({ 凭证: { id: "pf9", name: "旧的截图.png", attachmentId: "att9" } }) });
      }
      if (r.request().method() === "DELETE") {
        删了.push(u.pathname);
        return r.fulfill({ contentType: "application/json", body: "{}" });
      }
      return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" });
    });
    await page.goto("http://kit.test");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as { __可重开框: () => void }).__可重开框());
    const 框 = page.getByRole("dialog", { name: "把「华东展具」标成无效客户" });
    const 控件 = 框.getByTestId("invalid-proof");
    const 发出 = page.waitForRequest((q) => q.url().includes("/api/invalid-proof"));
    await 控件.locator("input[type=file]").setInputFiles({ name: "旧的截图.png", mimeType: "image/png", buffer: Buffer.from("abcd") });
    await 发出;
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await 框.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "再开" }).click();
    await 控件.getByRole("button", { name: "上传客户终止凭证" }).waitFor();
    const 回来 = page.waitForResponse((q) => q.url().includes("/api/invalid-proof"));
    放行();
    await 回来;
    await page.waitForTimeout(200);
    expect(await 框.getByText("旧的截图.png").count()).toBe(0);
    expect(删了).toEqual(["/api/attachments/att9"]);
    await page.close();
  });
});
