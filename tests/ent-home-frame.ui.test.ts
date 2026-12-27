/**
 * 企业版首页驾驶舱左边的外框（10-31 首页改版，用户原话：「左侧整体加一个外框，右侧四个指标框保持不动」）：
 *   还没问：框在左、四张卡在右；框里左上「下午好，XXX。」→「欢迎使用 {产品名}」（12-25 起换成今天要处理的那一句）→ 三颗示例横排（窄了折行）→ 框底是输入框，宽≈框宽减左右留白；
 *   问过之后：卡收起，框铺满这一格（主内容区），框里上面是对话、底下是输入框；
 *   手机宽：框在上、卡在下，框里顺序不变。
 * 按 Windows 常见宽度 1024 / 1280 / 1366 量，页面不横向溢出。
 *
 * 12-25 用户定首页甲：问候 → 今天那一句 → 输入框 → 快捷问淡字 → 最下面一行小字数字。
 * 用真的 Welcome、ComposerFoot（快捷问在框下）、HomeCards，外面的结构照 HomeChat 驾驶舱那一支摆
 * （HomeChat / Composer 连着对话流、路由、背调，单拎出来画不了）。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-home-frame", setup(b) {
  b.onResolve({ filter: /^next\/link$/ }, a => ({ path: a.path, namespace: "stub", pluginData: "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React, { useState } from 'react';import {createRoot} from 'react-dom/client';
    import Welcome from '@/app/(app)/dashboard/Welcome';
    import { ComposerFoot } from '@/app/(app)/dashboard/ComposerParts';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    const 示例们 = [
      { label: "今天该跟谁", question: "今天该跟谁", kind: "fill" },
      { label: "帮我记一条：…", question: "帮我记一条：", kind: "fill" },
      { label: "哪些项目 3 天内回公海", question: "我手上哪些项目 3 天内回公海", kind: "fill" },
    ];
    const 卡数 = { "month-new": 1, key: 2, "no-follow": 3, "due-soon": 4 };
    function 首页({ 问过 }) {
      const [q, setQ] = useState("");
      return (
        <div className={"cli" + (问过 ? "" : " cli-empty")}><div className="cli-ck"><div className="cli-ck-g">
          <div className="cli-col cli-frame">
            {问过
              ? <div className="cli-log"><div className="cli-turn"><div className="cli-user"><div className="cli-bubble">本月新增几个项目</div></div><div className="cli-a">回答</div></div></div>
              : <Welcome userName="测试员" context="" 欢迎={<span>没有没做完的待办和计划</span>} />}
            <div className={"cli-composer" + (问过 ? " cli-composer-sticky" : "")}>
              <div className="cli-input cli-input-rich"><textarea value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <ComposerFoot 摆建议={!问过} suggestions={示例们} suggIdx={-1} 空={!问过} 在跑={false} 背调模式={false} 背调价={null} AI已用完={false} on问={(x) => setQ(x.question)} />
            </div>
            {!问过 && <HomeCards 数={卡数} />}
          </div>
        </div></div></div>
      );
    }
    window.__画 = (问过) => createRoot(document.getElementById('root')).render(<首页 问过={问过} />);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  // 有几个模块读 process.env 的别的键（不是 NODE_ENV）：浏览器里给一个空的
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(问过: boolean, width: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><main style='padding:24px'><div id='root'></div></main>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  if (errors.length) throw new Error(errors.join("\n"));
  await page.evaluate((x) => (window as unknown as { __画: (o: boolean) => void }).__画(x), 问过);
  await page.locator(".cli-frame .cli-input").waitFor();
  if (!问过) await page.locator(".cli-frame .cli-welcome-q .cli-q").first().waitFor();
  return { page, errors };
}
type 盒 = { l: number; r: number; t: number; b: number; w: number };
const 框 = (page: Page, sel: string): Promise<盒> => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; });
/** 字本身的位置（看 text-align，不看块的宽） */
const 字 = (page: Page, sel: string): Promise<盒> => page.locator(sel).first().evaluate((e) => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; });
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

for (const width of [1024, 1280, 1366]) {
  it(`还没问（${width}）：一列居中（≤760）；问候、今天那一句、输入框、三颗示例、四个数小字依次往下`, async () => {
    const { page, errors } = await 打开(false, width);
    const 外 = await 框(page, ".cli-frame"), 卡 = await 框(page, ".home-cards"), 格 = await 框(page, ".cli-ck-g");
    expect(await page.locator(".cli-frame").evaluate((e) => parseFloat(getComputedStyle(e).borderTopWidth))).toBe(0); // 12-07 飞书：对话区就是那张白卡，不再套带描边的内层框
    expect(await page.locator(".home-cards").isVisible()).toBe(true);
    // 12-25 用户定首页甲：四个数是框里最下面一行小字
    expect(外.w).toBeLessThanOrEqual(760);
    expect(Math.abs((外.l - 格.l) - (格.r - 外.r))).toBeLessThan(2);
    expect(卡.l).toBeGreaterThanOrEqual(外.l);
    expect(卡.r).toBeLessThanOrEqual(外.r);
    const 顶们 = await page.locator(".home-kpi-card").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(顶们).toHaveLength(4);
    expect(new Set(顶们).size).toBe(1);
    expect(await page.locator(".cli-frame").evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    // 11-01「首页这两个要居中」、11-11「整体居中」：框这一组在首页（.cli）里上下居中
    await page.waitForTimeout(700);
    const 页 = await 框(page, ".cli"), 组 = await 框(page, ".cli-ck-g");
    expect(页.b - 页.t - (组.b - 组.t)).toBeGreaterThan(40);
    expect(Math.abs((组.t - 页.t) - (页.b - 组.b))).toBeLessThan(2);

    // 问候居中；下面是今天要处理的那一句（12-25 改版替下「欢迎使用 {产品名}」）
    const 问候 = await 字(page, ".cli-frame .cli-welcome-t");
    expect(await page.locator(".cli-frame .cli-welcome-t").innerText()).toMatch(/^.+，测试员。$/);
    const 中 = (x: 盒) => (x.l + x.r) / 2;
    expect(Math.abs(中(问候) - 中(外))).toBeLessThan(2);
    const 欢迎 = await 字(page, ".cli-frame .home-today");
    expect(await page.locator(".cli-frame .home-today").innerText()).toBe("没有没做完的待办和计划");
    expect(欢迎.t).toBeGreaterThanOrEqual(问候.b - 1);
    expect(Math.abs(中(欢迎) - 中(外))).toBeLessThan(2);
    // 输入框在那一句下面，快捷问淡字横排在框下，四个数在最下面
    const 示例 = page.locator(".cli-frame .cli-welcome-q .cli-q");
    await expect.poll(() => 示例.count()).toBe(3);
    const 行 = await 示例.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
    const 入0 = await 框(page, ".cli-frame .cli-input");
    expect(入0.t).toBeGreaterThanOrEqual(欢迎.b);
    expect(行[0].t).toBeGreaterThanOrEqual(入0.b);
    expect(卡.t).toBeGreaterThanOrEqual(Math.max(...行.map((x) => x.b)) - 1);
    // 12-08 对稿：三颗横排（稿），放不下才折到下一行——同一行的左边挨着排、折行的回到最左
    for (let i = 1; i < 3; i++) {
      const 同行 = Math.abs(行[i].t - 行[i - 1].t) < 2;
      if (同行) expect(行[i].l).toBeGreaterThan(行[i - 1].l);
      else { expect(行[i].t).toBeGreaterThanOrEqual(行[i - 1].b); expect(Math.abs(行[i].l - 行[0].l)).toBeLessThan(1); }
    }
    if (width >= 1280) expect(Math.abs(行[1].t - 行[0].t)).toBeLessThan(2); // 宽屏前两颗快捷问同一行
    expect(Math.abs((行[0].l + 行[行.length - 1].r) / 2 - 中(外))).toBeLessThan(2);
    // 输入框在框里，宽 = 框宽减左右留白
    const 入 = await 框(page, ".cli-frame .cli-input");
    expect(入.l).toBeGreaterThan(外.l);
    expect(入.r).toBeLessThan(外.r);
    expect(外.w - 入.w).toBeLessThanOrEqual(64);
    expect(Math.abs((入.l - 外.l) - (外.r - 入.r))).toBeLessThan(1);
    expect(外.b - 入.b).toBeGreaterThan(0);
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  it(`问过之后（${width}）：卡收起，框铺满主内容区，对话在上、输入框在框底`, async () => {
    const { page, errors } = await 打开(true, width);
    expect(await page.locator(".home-cards").count()).toBe(0); // 问过之后整行不画
    expect(await page.locator(".cli-frame .cli-welcome").count()).toBe(0);
    const 主 = await page.locator("main").evaluate((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); });
    await expect.poll(async () => Math.abs((await 框(page, ".cli-frame")).w - 主), { timeout: 3000 }).toBeLessThan(1);
    const 外 = await 框(page, ".cli-frame"), 话 = await 框(page, ".cli-frame .cli-log"), 入 = await 框(page, ".cli-frame .cli-input");
    expect(await page.locator(".cli-frame").evaluate((e) => parseFloat(getComputedStyle(e).borderTopWidth))).toBe(0); // 12-07 飞书：对话区就是那张白卡，不再套带描边的内层框
    expect(话.b).toBeLessThanOrEqual(入.t);
    expect(入.l).toBeGreaterThan(外.l);
    expect(入.r).toBeLessThan(外.r);
    expect(外.w - 入.w).toBeLessThanOrEqual(64);
    expect(外.b - 入.b).toBeLessThan(90);
    // 你的话贴着框里右边
    expect(Math.abs((await 框(page, ".cli-bubble")).r - 话.r)).toBeLessThan(1);
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("点示例只填进输入框，不发", async () => {
  const { page, errors } = await 打开(false, 1280);
  await page.locator(".cli-frame .cli-welcome-q .cli-q").nth(2).click();
  expect(await page.locator(".cli-input textarea").inputValue()).toBe("我手上哪些项目 3 天内回公海");
  // 还在欢迎屏（没发出去，卡也还在）
  expect(await page.locator(".cli-frame .cli-welcome").count()).toBe(1);
  expect(await page.locator(".home-cards").isVisible()).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it("手机宽：框里问候 → 今天那一句 → 输入框 → 示例 → 四个数（至多两行）；问过之后不摆卡", async () => {
  const { page, errors } = await 打开(false, 375);
  const 外 = await 框(page, ".cli-frame"), 卡 = await 框(page, ".home-cards");
  expect(await page.locator(".home-cards").isVisible()).toBe(true);
  expect(卡.l).toBeGreaterThanOrEqual(外.l);
  expect(卡.r).toBeLessThanOrEqual(外.r);
  const 顶们 = await page.locator(".home-kpi-card").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(顶们).size).toBeLessThanOrEqual(2);
  const 问候 = await 框(page, ".cli-welcome-t"), 欢迎 = await 框(page, ".home-today"), 示例 = await 框(page, ".cli-frame .cli-welcome-q"), 入 = await 框(page, ".cli-frame .cli-input");
  expect(问候.b).toBeLessThanOrEqual(欢迎.t + 1);
  expect(欢迎.b).toBeLessThanOrEqual(入.t + 1);
  expect(入.b).toBeLessThanOrEqual(示例.t + 1);
  expect(示例.b).toBeLessThanOrEqual(卡.t + 1);
  expect(入.r).toBeLessThan(外.r);
  expect(await 不溢出(page)).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
  const 问过 = await 打开(true, 375);
  expect(await 问过.page.locator(".home-cards").count()).toBe(0);
  expect(await 不溢出(问过.page)).toBe(true);
  expect(问过.errors).toEqual([]);
  await 问过.page.close();
});

it("指标的读屏名写明数的是项目还是客户；手机上问候下那两颗可点高度 ≥44", async () => {
  const { page, errors } = await 打开(false, 390);
  const 说明 = await page.locator(".home-kpi-head").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  expect(说明.filter((s) => s.includes("（按项目数），"))).toHaveLength(3);
  expect(说明.filter((s) => s.includes("（按客户数），"))).toHaveLength(1);
  const 高 = await page.evaluate(() => {
    const p = document.querySelector(".cli-frame .home-today")!;
    p.innerHTML = '<button type="button" class="home-today-go">今天有 <b>2</b> 条待办要处理</button><button type="button" class="home-today-go"><b>1</b> 位客户 3 天内回公海</button>';
    return [...p.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height);
  });
  expect(Math.min(...高)).toBeGreaterThanOrEqual(44);
  expect(errors).toEqual([]);
  await page.close();
});

it("首页定稿（12-07）欢迎态：问候语距页面顶 ≤ 可视高 40%；快捷问是没底没框的淡字；指标是不铺底的一行小字（12-25 首页甲）；输入框无硬边；键帽雾灰小胶囊；390 不溢出", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await 打开(false, w);
    const 视高 = await page.evaluate(() => window.innerHeight);
    const 问候 = await 框(page, ".cli-frame .cli-welcome-t");
    expect(问候.t).toBeLessThanOrEqual(视高 * 0.4);
    // 快捷问（12-25 用户定首页甲）：框下淡字——没图标、没底、没框、没影
    const 问 = page.locator(".cli-frame .cli-welcome-q .cli-q");
    expect(await 问.count()).toBe(3);
    const 淡 = await page.evaluate(() => { const d = document.createElement("div"); d.style.color = "var(--text-muted)"; document.querySelector(".cli-frame")!.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    for (let i = 0; i < 3; i++) {
      expect(await 问.nth(i).locator(".cli-q-ic").count()).toBe(0);
      const 样 = await 问.nth(i).evaluate((e) => { const s = getComputedStyle(e); return { b: s.borderTopWidth, sh: s.boxShadow, bg: s.backgroundColor, c: s.color }; });
      expect(样).toEqual({ b: "0px", sh: "none", bg: "rgba(0, 0, 0, 0)", c: 淡 });
    }
    // 指标（12-25）：整条和四格都不铺底、不描边、无影
    const 皮 = (els: Element[]) => els.map((e) => { const s = getComputedStyle(e); return `${s.borderTopWidth} ${s.boxShadow} ${s.backgroundColor}`; });
    const 卡样 = [...(await page.locator(".home-cards").evaluateAll(皮)), ...(await page.locator(".home-kpi-head").evaluateAll(皮))];
    expect(卡样.length).toBe(5);
    for (const x of 卡样) expect(x).toBe("0px none rgba(0, 0, 0, 0)");
    // 输入框：无硬边、有柔影、大圆角；「+」圆钮；空输入发送钮也是品牌蓝但半透明
    const 框样 = await page.locator(".cli-frame .cli-input").evaluate((e) => { const s = getComputedStyle(e); return { b: s.borderTopWidth, sh: s.boxShadow, r: parseFloat(s.borderTopLeftRadius) }; });
    expect(框样.b).toBe("0px"); expect(框样.sh).not.toBe("none"); expect(框样.r).toBeGreaterThanOrEqual(12);
    // 「+」圆钮 / 发送钮（空输入蓝 + 半透明、有内容蓝 + 不透明）的真组件断言在 ent-design-ha-layout.ui（本套只挂 ComposerFoot）
    // 按键提示不再常摆（12-25 用户）
    expect(await page.locator(".cli-frame .cli-hints kbd").count()).toBe(0);
    expect(await 不溢出(page)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
});
