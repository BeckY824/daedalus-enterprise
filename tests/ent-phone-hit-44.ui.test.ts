/**
 * 手机首页「+」和 AI 面板那排小钮的点击区真到 44（1216A-75 第 2 条）：
 * 原来 `.cli-bar2-l { overflow: hidden }` 把 ::after 撑出去的热区裁掉了——盒子量得到 44、手指点上去落在外面的却是别的东西。
 * 这里不量伪元素算出来的矩形，按 elementFromPoint：在每颗钮自己 44×44 热区的四角（内收 2px）、四边中点落一指，
 * 落到的必须是这颗钮（或它里面的图标）；相邻两颗不互相抢。用例走会进 CI 的 vitest 界面档，不靠 e2e-layout 手机外壳.spec.ts（那个不进分片）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

const 页面 = (带点 = false) => `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width'><body><div id='root' style="padding:16px">
<div class="cli-input cli-input-rich"><textarea rows="1" aria-label="问"></textarea>
<div class="cli-bar2"><div class="cli-bar2-l">
<button type="button" class="cli-tool cli-plus" aria-label="更多入口"><span class="anticon">+</span></button>
<button type="button" class="cli-tool" aria-label="工具二"><span class="anticon">=</span></button>
${带点 ? '<button type="button" class="cli-tool" aria-label="工具三"><span class="anticon">~</span></button>' : ""}
</div><div class="cli-bar2-r"><button type="button" class="cli-tool cli-tool-t" aria-label="模型">模型</button><button type="button" class="cli-send" aria-label="问">↑</button></div></div></div></div></body></html>`;

async function 量(width: number, 带点: boolean) {
  const page = await browser.newPage({ viewport: { width, height: 700 }, isMobile: true, hasTouch: true }); page.setDefaultTimeout(5000);
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: 页面(带点) }));
  await page.goto("http://hit.test");
  await page.addStyleTag({ content: 读全局样式() + "*,*::before,*::after{animation:none!important;transition:none!important}" });
  const 报 = await page.evaluate(() => {
    const 问: string[] = [];
    const 钮们 = [...document.querySelectorAll<HTMLElement>(".cli-bar2 button")];
    for (const b of 钮们) {
      const r = b.getBoundingClientRect(), a = getComputedStyle(b, "::after");
      // 热区 = 盒子 ∪ ::after（按 inset 算出的矩形）
      let L = r.left, T = r.top, R = r.right, B = r.bottom;
      if (a.content !== "none" && a.position === "absolute") { L = Math.min(L, r.left + parseFloat(a.left)); T = Math.min(T, r.top + parseFloat(a.top)); R = Math.max(R, r.left + parseFloat(a.left) + parseFloat(a.width)); B = Math.max(B, r.top + parseFloat(a.top) + parseFloat(a.height)); }
      const 名 = b.getAttribute("aria-label")!;
      if (R - L < 43.5 || B - T < 43.5) 问.push(`${名} 热区 ${Math.round(R - L)}×${Math.round(B - T)}（要 ≥44）`);
      const cx = (L + R) / 2, cy = (T + B) / 2, 半x = Math.min(22, (R - L) / 2) - 2, 半y = 22 - 2;
      const 点: [number, number][] = [[cx - 半x, cy - 半y], [cx + 半x, cy - 半y], [cx - 半x, cy + 半y], [cx + 半x, cy + 半y], [cx, cy - 半y], [cx, cy + 半y], [cx - 半x, cy], [cx + 半x, cy]];
      for (const [x, y] of 点) {
        const 落 = document.elementFromPoint(x, y)?.closest("button");
        if (落 !== b) 问.push(`${名}：(${Math.round(x)},${Math.round(y)}) 落在 ${落?.getAttribute("aria-label") ?? document.elementFromPoint(x, y)?.className ?? "空"}`);
      }
    }
    return 问;
  });
  await page.close();
  return 报;
}

it.each([360, 390])("%i 宽：首页输入框那排小钮 elementFromPoint 落在自己 44×44 热区内（四角四边），不被裁、不抢邻居", async (w) => {
  expect(await 量(w, false)).toEqual([]);
  expect(await 量(w, true)).toEqual([]);
});

it.each([360, 390])("%i 宽：首页输入框按钮离卡片下沿、左右 ≥ 12，卡片总高 ≤ 100（四边内距一致、不贴边；从 e2e-layout 手机外壳.spec.ts 搬来，那份不进 CI）", async (w) => {
  const page = await browser.newPage({ viewport: { width: w, height: 700 }, isMobile: true, hasTouch: true });
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: 页面() }));
  await page.goto("http://hit.test");
  await page.addStyleTag({ content: 读全局样式() + "*,*::before,*::after{animation:none!important;transition:none!important}" });
  const m = await page.evaluate(() => {
    const c = document.querySelector(".cli-input")!.getBoundingClientRect();
    const 钮 = [...document.querySelectorAll(".cli-input .cli-tool, .cli-input .cli-send")].map((e) => e.getBoundingClientRect());
    return { 下: Math.min(...钮.map((r) => c.bottom - r.bottom)), 左: Math.min(...钮.map((r) => r.left - c.left)), 右: Math.min(...钮.map((r) => c.right - r.right)), 高: c.height };
  });
  await page.close();
  expect(m.下).toBeGreaterThanOrEqual(11.5);
  expect(m.左).toBeGreaterThanOrEqual(11.5);
  expect(m.右).toBeGreaterThanOrEqual(11.5);
  expect(m.高).toBeLessThanOrEqual(100);
});
