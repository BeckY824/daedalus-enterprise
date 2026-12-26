/** T-1107：沟通和附件里取不到的图换成灰底占位＋一行文件名；「还差 N 项」改成全站提醒细条（白底、琥珀小点、缺项是胶囊）。带真的 globals.css。 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const 长名 = "超长的现场照片文件名".repeat(5) + ".png";
const 件 = { id: "x1", name: 长名, mime: "image/png", size: 1024, createdAt: "2000-01-01T00:00:00.000Z", 有文件: true };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Follow from '@/components/FollowAttachments';import Panel from '@/components/AttachmentsPanel';
    createRoot(document.getElementById('root')).render(<App>
      <Follow followUpId="f1" 能传={false} 附件={[${JSON.stringify(件)}]} />
      <Panel 归属={{ 种类: "opportunity", id: "o1" }} 只读 />
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(html: string) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://t1107.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'>${html}` }));
  await page.route("http://t1107.test/api/attachments?**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ 附件: [件] }) }));
  await page.route("http://t1107.test/api/attachments/x1**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("http://t1107.test/"); await page.addStyleTag({ content: 读全局样式() });
  return page;
}

it("图取不到：沟通和附件都换灰底占位，不留破图，文件名一行省略", async () => {
  const page = await 开("<div id='root'></div>");
  try {
    await page.addScriptTag({ content: bundle });
    await expect.poll(() => page.getByTestId("attachment-broken").count()).toBe(2);
    expect(await page.locator("img").count()).toBe(0);
    const 底 = await page.locator(".att-broken-box").first().evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(底).not.toBe("rgba(0, 0, 0, 0)");
    for (const 名 of [".follow-att-pic .att-broken-name", ".att-pic-name"]) {
      expect(await page.locator(名).evaluate((e) => { const s = getComputedStyle(e); return [s.whiteSpace, s.textOverflow, e.textContent]; })).toEqual(["nowrap", "ellipsis", 长名]);
    }
  } finally { await page.close(); }
}, 60_000);

it("「还差 N 项」：白底细条、左边琥珀小点、没有黄边黄底，缺项是胶囊", async () => {
  const page = await 开("<div class='proj-miss'><div class='proj-miss-t'>完成这个节点还差 1 项</div><div class='proj-miss-chips'><button class='proj-miss-chip'>项目级别</button></div></div>");
  try {
    const 量 = await page.locator(".proj-miss").evaluate((e) => {
      const s = getComputedStyle(e); const 点 = getComputedStyle(e, "::before"); const 片 = getComputedStyle(e.querySelector(".proj-miss-chip")!);
      const 根 = document.createElement("i"); 根.style.background = "var(--panel)"; document.body.append(根);
      return { 边: s.borderTopWidth, 白: s.backgroundColor === getComputedStyle(根).backgroundColor, 点宽: 点.width, 胶囊: parseFloat(片.borderTopLeftRadius) >= 14 };
    });
    expect(量).toEqual({ 边: "0px", 白: true, 点宽: "6px", 胶囊: true });
  } finally { await page.close(); }
}, 60_000);
