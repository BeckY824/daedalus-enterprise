/**
 * 1218-t1：推进到订单缺签约日期弹窗，不选日期点「填好并推进」时：
 * 提示「先选签约日期」照出、弹窗不关、控制台没有未接住的错误（unhandledrejection / pageerror / console.error），之后仍可正常取消或选日期推进。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 进订单要签约日期话, 取消推进话 } from "@/lib/project/sign-date";

let browser: Browser;
let bundle = "";

const plugin: Plugin = {
  name: "sign-date-prompt-ui",
  setup(b) {
    b.onResolve({ filter: /^\.\/actions$/ }, () => ({ path: "actions-stub", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
      contents: `
        export const 改项目节点 = async (...a) => {
          window.__调 = (window.__调 || 0) + 1;
          window.__末参 = a;
          if (!a[5]) return { ok: false, error: ${JSON.stringify(进订单要签约日期话)} };
          return { ok: true };
        };
      `,
      loader: "ts",
      resolveDir: process.cwd(),
    }));
  },
};

beforeAll(async () => {
  bundle = (
    await build({
      stdin: {
        contents: `
          import { 改项目节点 } from "@/app/(app)/projects/sign-date-prompt";
          window.__推 = () => 改项目节点("proj-1", { phase: "订单", node: "生产备货" });
        `,
        loader: "ts",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "iife",
      jsx: "automatic",
      alias: { "@": path.resolve("src") },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [plugin],
      logLevel: "silent",
    })
  ).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

it("不选日期点「填好并推进」：提示照出、弹窗不关、控制台没有未接住的错误，且按钮恢复可点", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  page.setDefaultTimeout(5000);
  const 页面错: string[] = [];
  const 控制台错: string[] = [];
  page.on("pageerror", (e) => 页面错.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") 控制台错.push(m.text());
  });
  await page.addInitScript(() => {
    const 记: string[] = [];
    Reflect.set(window, "__未接住", 记);
    window.addEventListener("unhandledrejection", (e) => {
      记.push(e.reason instanceof Error ? e.reason.message : String(e.reason));
    });
  });

  try {
    await page.route("http://sign-date.test/**", (r) =>
      r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }),
    );
    await page.goto("http://sign-date.test");
    await page.addScriptTag({ content: bundle });

    await page.evaluate(() => {
      const w = window as unknown as { __推: () => Promise<unknown>; __果?: unknown };
      void w.__推().then((r) => {
        w.__果 = r;
      });
    });

    const 弹窗 = page.locator(".ant-modal-confirm");
    await 弹窗.waitFor({ state: "visible" });
    expect(await 弹窗.innerText()).toContain("推进到订单，先填签约日期");

    const 确定 = 弹窗.getByRole("button", { name: "填好并推进" });
    await 确定.click();

    await page.locator(".ant-message-notice", { hasText: "先选签约日期" }).waitFor({ state: "visible" });
    // 等微任务与 unhandledrejection 事件结算
    await page.evaluate(() => new Promise((r) => setTimeout(r, 80)));

    expect(await 弹窗.isVisible()).toBe(true);
    await expect.poll(() => 确定.isEnabled()).toBe(true);
    expect(await page.evaluate(() => Reflect.get(window, "__调"))).toBe(1);

    const 未接住 = await page.evaluate(() => Reflect.get(window, "__未接住") as string[]);
    expect({ 未接住, 页面错, 控制台错 }).toEqual({ 未接住: [], 页面错: [], 控制台错: [] });

    // 弹窗仍可点「先不推」正常关闭并返回取消提示
    await 弹窗.getByRole("button", { name: "先不推" }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "__果"))).toEqual({
      ok: false,
      error: 取消推进话,
    });
  } finally {
    await page.close();
  }
});
