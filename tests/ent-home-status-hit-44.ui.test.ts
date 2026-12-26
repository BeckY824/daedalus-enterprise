/** 手机首页指标卡上面的状态行：说明小钮和接收状态链接的可点区域到 44，不抢邻居、不撑出横滚；电脑上不变。按 elementFromPoint 量 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

const 状态 = (名: string) => `<div class="sc-status" role="status"><span class="sc-status-text">${名}状态一句话说明文字</span><button type="button" class="sc-info" aria-label="${名}"><span class="anticon">i</span></button></div>`;
const 页面 = `<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width'><body><div class="cli-ck" style="padding:16px"><div class="cli-col cli-frame">
<button type="button" aria-label="上邻">上面的钮</button><div style="height:12px"></div>
${状态("分配")}<a href="#" class="home-receive-status" aria-label="链接">${状态("接收")}</a><button type="button" aria-label="下邻">下面的钮</button></div></div></body></html>`;

async function 量(width: number, 触屏: boolean) {
  const page = await browser.newPage({ viewport: { width, height: 700 }, isMobile: 触屏, hasTouch: 触屏 });
  page.setDefaultTimeout(5000);
  await page.route("http://hit.test/**", (r) => r.fulfill({ contentType: "text/html", body: 页面 }));
  await page.goto("http://hit.test");
  await page.addStyleTag({ content: 读全局样式() + "*,*::before,*::after{animation:none!important;transition:none!important}" });
  const m = await page.evaluate(() => {
    const 名 = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("button, a")?.getAttribute("aria-label") ?? "空";
    /** 从盒子中心往四边逐像素探 */
    const 可点 = (label: string) => {
      const e = document.querySelector(`[aria-label="${label}"]`)!, r = e.getBoundingClientRect();
      // 链接中线上可能正好是文字或说明钮：在左侧 1/4 处量
      const x = e.tagName === "A" ? r.left + r.width / 4 : r.left + r.width / 2, y = r.top + r.height / 2;
      let 上 = y, 下 = y, 左 = x, 右 = x;
      while (y - 上 < 60 && 名(x, 上 - 1) === label) 上--;
      while (下 - y < 60 && 名(x, 下 + 1) === label) 下++;
      while (x - 左 < 60 && 名(左 - 1, y) === label) 左--;
      while (右 - x < 60 && 名(右 + 1, y) === label) 右++;
      return { 盒高: r.height, 宽: 右 - 左 + 1, 高: 下 - 上 + 1 };
    };
    const 邻 = ["上邻", "下邻"].map((l) => { const r = document.querySelector(`[aria-label="${l}"]`)!.getBoundingClientRect(), x = r.left + r.width / 2; return [名(x, r.top + 1), 名(x, r.bottom - 1)]; });
    return { 分配: 可点("分配"), 接收: 可点("接收"), 链接: 可点("链接"), 邻, 横滚: document.documentElement.scrollWidth > innerWidth };
  });
  await page.close();
  return m;
}

it.each([360, 390])("%i 宽触屏：说明小钮和接收状态链接可点 ≥44，上下邻居整颗还点得到，不横滚", async (w) => {
  const m = await 量(w, true);
  for (const k of [m.分配, m.接收]) { expect(k.宽).toBeGreaterThanOrEqual(43); expect(k.高).toBeGreaterThanOrEqual(43); }
  expect(m.链接.高).toBeGreaterThanOrEqual(43);
  expect(m.邻).toEqual([["上邻", "上邻"], ["下邻", "下邻"]]);
  expect(m.横滚).toBe(false);
});

it("电脑上不撑：说明小钮还是原来的小盒子", async () => {
  const m = await 量(1366, false);
  expect(m.分配.高).toBeLessThan(24);
  expect(m.接收.高).toBeLessThan(24);
  expect(m.链接.高).toBeLessThan(40);
});
