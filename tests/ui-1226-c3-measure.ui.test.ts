/** 看图修（用户 12-25 一轮审看＋总控看图）：手机胶囊字距、首页三胶囊左边、客户详情复制钮、跟进计划分组名 ⓘ。量静态结构 + 全局样式。 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

async function 打开(宽: number, body: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 宽, height: 844 } })).newPage();
  await page.setContent(`<meta charset="utf-8"><body>${body}</body>`);
  await page.addStyleTag({ content: 读全局样式() });
  return page;
}
const 左 = (page: Page, s: string) => page.locator(s).evaluate((e) => e.getBoundingClientRect().left);

it("390 筛选胶囊框里的字离左边 12（1 边框 + 11）", async () => {
  const page = await 打开(390, `<div class="list-bar"><div class="ant-select ant-select-outlined"><div class="ant-select-content">全部 8</div></div></div>`);
  expect(await page.locator(".ant-select-content").evaluate((e) => getComputedStyle(e).paddingInlineStart)).toBe("11px");
});

it("390 渠道卡片里「公域引流」「已停用」放不下就换行摆，每个标签自己都是一行字", async () => {
  const 签 = (x: string) => `<span class="ant-tag">${x}</span>`;
  const page = await 打开(390, `<div class="chan-list"><div class="dl-card" style="width:300px"><div class="dl-card-extra" style="width:118px"><i>渠道属性</i><span class="chan-tags">${签("公域引流")}${签("已停用")}</span></div></div></div>`);
  const 行数 = await page.locator(".chan-tags .ant-tag").evaluateAll((es) => es.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }));
  expect(行数).toEqual([1, 1]);
  await page.close();
});

it("390 首页三个胶囊同一左边、间距相同", async () => {
  const page = await 打开(390, `<div class="cli-ck"><div class="home-top"><a class="home-receive-status"><div class="sc-status" style="width:360px">正常接收线索</div></a><button class="home-dots">28 天跟进</button></div><div class="cli-ck-g"><div class="cli-col cli-frame" style="padding:16px"><div class="sc-status" id="auto">自动分配</div></div></div></div>`);
  expect(await 左(page, "#auto")).toBe(await 左(page, ".home-receive-status"));
  const [a, b, c] = await page.evaluate(() => [".home-receive-status", ".home-dots", "#auto"].map((s) => { const r = document.querySelector(s)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }));
  expect(c.top - b.bottom).toBeCloseTo(b.top - a.bottom, 0);
});

/* 依据：放得下复制钮和号码同一行，放不下钮挪下一行、号码不折（14-cust-detail-d）。窄档的行宽按这台机器量出的号码宽算：值那一列装得下号码、装不下号码加钮 */
for (const 同行 of [true, false]) {
  it(`电脑宽客户详情：联系人电话行${同行 ? "放得下，复制钮和号码同一行" : "放不下，复制钮换下一行"}、号码不折`, async () => {
    const page = await 打开(1440, `<div class="rec-page ui-v2"><div class="rec-contact rec-cg"><div class="rec-contact-line rec-contact-num" style="width:320px"><span class="rec-contact-k">手机</span><span class="rec-contact-nv"><span class="rec-contact-v"><span class="copy-val"><span class="copy-val-t">13800000015</span><button type="button" class="copy-val-b">⧉</button></span></span></span></div></div></div>`);
    if (!同行) await page.evaluate(() => { const q = (s: string) => document.querySelector<HTMLElement>(s)!, w = (s: string) => q(s).getBoundingClientRect().width; q(".rec-contact-line").style.width = `${w(".rec-contact-k") + parseFloat(getComputedStyle(q(".rec-contact-line")).columnGap) + Math.ceil(w(".copy-val-t")) + 4}px`; /* 两列栅格：字段名列 + 列距 + 值列 */ });
    const [t, b] = await page.evaluate(() => [".copy-val-t", ".copy-val-b"].map((s) => { const e = document.querySelector(s)!, r = e.getBoundingClientRect(); return { x: r.x, right: r.right, y: r.y + r.height / 2, h: r.height, 截: e.scrollWidth > e.clientWidth + 1 }; }));
    if (同行) { expect(Math.abs(t.y - b.y)).toBeLessThan(6); expect(b.x).toBeGreaterThanOrEqual(t.right - 1); }
    else expect(b.y).toBeGreaterThan(t.y + 6);
    expect(t.截).toBe(false);
    expect(t.h).toBeLessThan(30);
  });
}

it("跟进计划分组名和 ⓘ 隔 4", async () => {
  const page = await 打开(390, `<div class="kit-sec-h"><h2><span id="n">逾期</span><button type="button" class="sc-info">i</button></h2></div>`);
  expect(await 左(page, ".sc-info") - await page.locator("#n").evaluate((e) => e.getBoundingClientRect().right)).toBeCloseTo(4, 0);
});
