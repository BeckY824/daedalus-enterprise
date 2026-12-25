/**
 * 登录失效提示只认人动过的框（T-1116）：弹窗里预填着、没动过的值不叫人先复制；tel / number / email 框里写的也算。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 失效话, 失效带字话 } from "@/lib/login-expired";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: "import { 写着的字, 登录失效话 } from '@/lib/login-expired'; Object.assign(window, { 写着的字, 登录失效话 });", loader: "ts", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", alias: { "@": path.resolve("src") } })).outputFiles[0].text;
  browser = await chromium.launch();
}, 60_000);
afterAll(async () => { await browser?.close(); });

const 页面 = `<meta charset="utf-8"><div role="dialog">
  <input aria-label="名称" type="text" value="原有名称"><input aria-label="电话" type="tel" value="000">
  <input aria-label="数量" type="number" value="5"><input aria-label="邮箱" type="email" value="a@x.test">
  <textarea aria-label="说明">原有说明</textarea></div>`;

async function 开() {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route("http://login.test/**", (r) => r.request().url().includes("/api/page-version")
    ? r.fulfill({ status: 401, contentType: "application/json", body: "{}" })
    : r.fulfill({ contentType: "text/html", body: 页面 }));
  await page.goto("http://login.test/");
  await page.addScriptTag({ content: 包 });
  const 话 = () => page.evaluate(() => (window as unknown as { 登录失效话: () => Promise<string> }).登录失效话());
  const 字 = () => page.evaluate(() => (window as unknown as { 写着的字: () => string }).写着的字());
  return { page, 话, 字 };
}

describe("预填的框", () => {
  it("预填未动只提示重新登录后再点一次；点进去没改、改了又改回来也一样", async () => {
    const { page, 话, 字 } = await 开();
    try {
      expect(await 话()).toBe(失效话);
      await page.getByRole("textbox", { name: "名称" }).focus();
      await page.getByRole("textbox", { name: "说明" }).fill("改一下");
      await page.getByRole("textbox", { name: "说明" }).fill("原有说明");
      expect(await 话()).toBe(失效话);
      expect(await 字()).toBe("");
    } finally { await page.close(); }
  });

  it.each([["电话", "111"], ["数量", "8"], ["邮箱", "b@x.test"], ["说明", "新写的一句"]])("改过「%s」= 叫人先复制，复制的只有改过的", async (名, 值) => {
    const { page, 话, 字 } = await 开();
    try {
      await page.getByLabel(名, { exact: true }).fill(值);
      expect(await 话()).toBe(失效带字话);
      expect(await 字()).toBe(值);
    } finally { await page.close(); }
  });
});
