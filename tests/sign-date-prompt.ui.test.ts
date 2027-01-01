/**
 * 1218-t1：推进到订单缺签约日期弹窗，不选日期点「填好并推进」时：
 * 提示「先选签约日期」照出、弹窗不关、控制台没有未接住的错误（unhandledrejection / pageerror / console.error），之后仍可正常取消或选日期推进。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 进订单要签约日期话, 取消推进话 } from "@/lib/project/sign-date";
import { 读全局样式 } from "./css-read";
import { 北京日 } from "./helpers/beijing-date";

let browser: Browser;
let bundle = "";

const plugin: Plugin = {
  name: "sign-date-prompt-ui",
  setup(b) {
    b.onResolve({ filter: /customer-detail-actions$|^\.\/actions$/ }, () => ({ path: "actions-stub", namespace: "fixture" }));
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

/* T-0755 审后：日期框手敲不按回车，直接点「填好并推进」 */
const 钟 = 1_900_000_000_000; // 固定时钟，不跟真实日子走
const 日 = (偏: number) => 北京日(new Date(钟 + 偏 * 86_400_000));
async function 开框(宽 = 1024, 高 = 768) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(钟);
  await page.route("http://sign-date.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://sign-date.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => { void (Reflect.get(window, "__推") as () => Promise<unknown>)(); });
  const 框 = page.locator(".ant-modal-confirm");
  await expect.poll(() => 框.getAttribute("class")).not.toContain("ant-zoom"); // 等开场动画完，按钮位置才量得准
  const 格 = 框.getByLabel("签约日期");
  await 格.click();
  // 面板开着也不盖按钮：直接点正中
  const 推 = () => 框.getByRole("button", { name: "填好并推进" }).click();
  const 调 = () => page.evaluate(() => Reflect.get(window, "__调") as number);
  const 末日 = () => page.evaluate(() => (Reflect.get(window, "__末参") as unknown[])[5]);
  const 没推 = async () => {
    await page.locator(".ant-message-notice", { hasText: "先选签约日期" }).first().waitFor();
    expect(await 框.isVisible()).toBe(true);
    expect(await 调()).toBe(1);
    expect(await 格.inputValue()).toBe(""); // 没收下的字不留在框里装作填好了
  };
  return { page, 框, 格, 推, 调, 末日, 没推 };
}

it.each([["今天", 0], ["三天前", -3]])("手敲有效日期（%s）不按回车直接点：带这个日期推进", async (_名, 偏) => {
  const { page, 框, 格, 推, 调, 末日 } = await 开框();
  try {
    await 格.pressSequentially(日(偏));
    expect(await 格.inputValue()).toBe(日(偏));
    // 删一个字再敲回来，还是这个日期
    await 格.press("Backspace");
    await 格.pressSequentially(日(偏).slice(-1));
    await 推();
    await 框.waitFor({ state: "hidden" });
    expect(await 调()).toBe(2);
    expect(await 末日()).toBe(日(偏));
  } finally { await page.close(); }
});

it("进订单退不回这句写在签约日期框里（T-1215 G-6：两个框合一）", async () => {
  const { page } = await 开框();
  try {
    await page.getByRole("dialog").getByText("进了订单就不能再退回").waitFor();
    expect(await page.getByRole("dialog").count()).toBe(1);
  } finally { await page.close(); }
});

it.each([["没敲完", 日(-3).slice(0, 8)], ["乱写", "abc"], ["明天", 日(1)]])("手敲无效或未来日期（%s）直接点：不推、有提示", async (_名, 字) => {
  const { page, 格, 推, 没推 } = await 开框();
  try {
    await 格.pressSequentially(字);
    await 推();
    await 没推();
  } finally { await page.close(); }
});

it.each([["清空", ""], ["改成没敲完", 日(-3).slice(0, 8)], ["改成明天", 日(1)]])("先敲好有效日期再%s：不拿原来那个日期推", async (_名, 字) => {
  const { page, 格, 推, 没推 } = await 开框();
  try {
    await 格.pressSequentially(日(-3));
    await 格.fill(字);
    await 推();
    await 没推();
  } finally { await page.close(); }
});

/* 1222-4 实操：日期面板盖住「填好并推进」、面板是英文 */
const 面板 = ".ant-picker-dropdown:not(.ant-picker-dropdown-hidden)";
for (const [宽, 高] of [[1440, 900], [1440, 720], [390, 844], [390, 667]]) {
  it(`${宽}×${高}：面板是中文、开着也不盖按钮；手敲收得下的日期自动收起，点框、改字再打开`, async () => {
    const { page, 框, 格, 调, 末日 } = await 开框(宽, 高);
    const 钮 = 框.getByRole("button", { name: "填好并推进" });
    const 图 = async (名: string) => { if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sign-date-${宽}x${高}-${名}.png`, animations: "disabled" }); };
    try {
      await page.locator(面板).waitFor();
      await expect.poll(() => page.locator(面板).getAttribute("class")).not.toMatch(/ant-slide/); // 等面板动画完，不然盖没盖量不准
      const 字 = await page.locator(面板).innerText();
      expect(字).toContain("今天");
      expect(字).toMatch(/\d+年/);
      expect(字).toMatch(/\d+月/);
      expect(字).not.toMatch(/[A-Za-z]/);
      // 面板开着时两颗按钮四边和正中都点得到（全站按钮是胶囊，方角上那一点本来就在按钮外），面板整块在屏内
      const 被盖 = () => 框.locator(".ant-modal-confirm-btns .ant-btn").evaluateAll((钮们) => 钮们.flatMap((b) => {
        const r = b.getBoundingClientRect();
        return [[r.left + 4, r.top + r.height / 2], [r.right - 4, r.top + r.height / 2], [r.left + r.height / 2, r.top + 4], [r.right - r.height / 2, r.top + 4], [r.left + r.height / 2, r.bottom - 4], [r.right - r.height / 2, r.bottom - 4], [r.left + r.width / 2, r.top + r.height / 2]]
          .filter(([x, y]) => !b.contains(document.elementFromPoint(x, y))).map(([x, y]) => `${b.textContent} ${x},${y}`);
      }));
      await expect.poll(被盖).toEqual([]);
      await 图("面板开着");
      const 板 = (await page.locator(面板).boundingBox())!;
      expect(板.x).toBeGreaterThanOrEqual(0);
      expect(板.x + 板.width).toBeLessThanOrEqual(宽);
      expect(板.y + 板.height).toBeLessThanOrEqual(高);

      await 格.pressSequentially(日(1)); // 明天：不收起、不收值
      await page.waitForTimeout(400);
      expect(await page.locator(面板).count()).toBe(1);
      await 格.fill("");
      await 格.pressSequentially(日(-3));
      await expect.poll(() => page.locator(面板).count()).toBe(0);
      expect(await 格.inputValue()).toBe(日(-3));
      await 图("手敲后");
      await 格.click(); // 点框重新打开
      await page.locator(面板).waitFor();
      await 格.press("Backspace"); // 没敲完：留着
      await page.waitForTimeout(400);
      expect(await page.locator(面板).count()).toBe(1);
      await 格.pressSequentially(日(-3).slice(-1)); // 敲回原来的日期也收起
      await expect.poll(() => page.locator(面板).count()).toBe(0);
      await 格.press("Enter"); // 键盘重新打开
      await page.locator(面板).waitFor();
      await 钮.click(); // 面板开着也一次点中正中
      await 框.waitFor({ state: "hidden" });
      expect(await 调()).toBe(2);
      expect(await 末日()).toBe(日(-3));
    } finally { await page.close(); }
  });
}

it("面板里点选一天：收起，带那天推进", async () => {
  const { page, 框, 调, 末日 } = await 开框(390, 844);
  try {
    await page.locator(`${面板} td[title="${日(0)}"]`).click();
    await expect.poll(() => page.locator(面板).count()).toBe(0);
    await 框.getByRole("button", { name: "填好并推进" }).click();
    await 框.waitFor({ state: "hidden" });
    expect(await 调()).toBe(2);
    expect(await 末日()).toBe(日(0));
  } finally { await page.close(); }
});
