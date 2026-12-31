import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

/* 创建人成交表（T-1477）：1280 和 390 宽不横向溢出；离职前那行点开看每笔；看不到金额的那行是「—」 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "creator-deals", setup(b) {
  b.onResolve({ filter: /^next\/link$/ }, (a) => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export default function L({prefetch,...p}){return <a {...p}/>}", loader: "jsx", resolveDir: process.cwd() }));
  b.onResolve({ filter: /components\/NavProgress$/ }, () => ({ path: "nav", namespace: "nav" }));
  b.onLoad({ filter: /.*/, namespace: "nav" }, () => ({ contents: "export const LinkPending=()=>null", loader: "js" }));
  b.onLoad({ filter: /creator-deals\.css$/ }, () => ({ contents: "", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import CreatorDeals from '@/packs/channels/ui/CreatorDeals';
    const 合=(个人,单数,遮)=>({channelId:'c',creatorId:'其他同事',个人,单数,遮});
    const 单=(id,个人,钱)=>({id,channelId:'c',creatorId:'u',个人,名:'很长的项目名'.repeat(8),成交时刻:'2000-01-01T04:00:00.000Z',...(钱?{钱:{amount:钱,currency:'CNY'}}:{})});
    const 底={人:{u:{name:'名字很长的同事'.repeat(3),停用:true},v:{name:'小王',停用:false}},单:{a:单('a',false,123456789),b:{...单('b',true),creatorId:'v'}},
      档:{全部:{线索:{c:{u:[0,3,2],v:[5,0,0]}},单:['a','b'],合单:[合(true,2,1),合(false,3,0)],暗钱:[{channelId:'c',钱:[{币种:'CNY',合计:15}]}]}}};
    createRoot(document.getElementById('root')).render(<CreatorDeals 底={location.hash==='#empty'?{人:{v:{name:'小王',停用:false}},单:{},档:{全部:{线索:{c:{v:[5,0,0]}},单:[],合单:[],暗钱:[]}}}:底} 期="全部" 渠道们={[{id:'c'}]}/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it.each([1280, 390])("%ipx：各行、点开明细、不撑宽", async (width) => {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  try {
    await page.route("http://deals.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root' style='padding:0 16px'></div>" }));
    await page.goto("http://deals.test");
    await page.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/channels/ui/creator-deals.css", "utf8") });
    await page.addScriptTag({ content: bundle });
    const 卡 = page.getByTestId("creator-deals");
    await 卡.waitFor();
    const 王 = 卡.locator("tbody tr").first();
    expect((await 王.innerText()).split(/\s+/)).toEqual(["小王", "5", "1", "金额看不到"]);
    const 离 = page.getByTestId("creator-deals-before");
    expect(await 离.innerText()).toContain("离职前建的线索（不计个人）");
    await 离.getByRole("button").click();
    const 明细 = page.getByTestId("creator-deals-list");
    expect(await 明细.locator("li").count()).toBe(3);
    expect(await 明细.innerText()).toContain("另有 3 单您看不到");
    expect(await 卡.locator("tbody tr").nth(1).innerText()).toMatch(/\t金额看不到$/);
    expect(await 卡.locator("thead").innerText()).toContain("不含异常状态");
    expect(await 明细.innerText()).toContain("（已停用） · 2000-01-01 成交 · ");
    expect(await 明细.innerText()).toContain("没成交的线索 2 条");
    expect(await 明细.locator("a").getAttribute("href")).toBe("/projects/a");
    expect((await page.getByTestId("creator-deals-total").innerText()).split(/\s+/).slice(0, 3)).toEqual(["合计", "8", "7"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally {
    await page.close();
  }
});

/* 空值的横线柔灰（T-1800）：只有线索、没有成交的人，成交金额是「—」 */
it("没有成交金额的格子是柔灰，数字不套", async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.route("http://deals.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://deals.test/#empty");
    await page.addScriptTag({ content: bundle });
    const 行 = page.getByTestId("creator-deals").locator("tbody tr").first();
    await 行.waitFor();
    expect(await 行.locator("td").evaluateAll((els) => els.map((e) => `${e.className}:${e.textContent}`))).toEqual([":5", ":0", "muted:—"]);
  } finally {
    await page.close();
  }
});
