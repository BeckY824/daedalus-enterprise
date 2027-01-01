/**
 * 企业版只用项目时「数据」页的界面（10-26 用户：「「数据」页改成按项目统计」）。
 *
 *   现在：副标题「项目现状与复盘」，卡片 新线索 / 商机 / 订单 / 异常状态，节点图，按负责人表；只有一个人时不摆表
 *   本月：新建 / 转商机 / 成功交付 / 没成，走势图，按负责人表；外币另外说一句
 *   开关关：副标题照旧「业务现状与签约复盘」
 *   复盘页带页签（P15）：「待办 | 数据」两个页签，数据页签里才有三视图切换
 *   自定义（V3.5.1 P-界面-10）：视图分段后面摆日期段、回显两头；别的视图不摆
 *   Windows 1024 / 1280 / 1366 宽度 + 超长名字：页面不横向溢出；选了自定义视图条还是一行
 *   后售培育（P-界面-65）：各进程的项目、线索瀑布在潜客培育后面多一行后售培育，悬停写「客户已有订单阶段或交付结清的项目」；390 宽不横滚
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { 读全局样式 } from "./css-read";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-data-by-project", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(u){(window.__预取||(window.__预取=[])).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import {ProjectNowView, ProjectPeriodView} from '@/packs/board/ui/overview/ProjectStatsView';
    import {阶段们, 节点们} from '@/lib/project-core/nodes';
    import {BusinessProvider} from '@/lib/business-client';
    import {项目漏斗of} from '@/packs/board/ui/overview/funnel';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售总监';
    // 同 project-stats.ts 统计节点们：线索阶段潜客培育后面插后售培育
    const 统计节点们=(p)=>p==='线索'?[节点们[p][0],'后售培育',...节点们[p].slice(1)]:节点们[p];
    const 现在={
      阶段:[{phase:'线索',count:12,amount:0},{phase:'商机',count:8,amount:98765432},{phase:'订单',count:3,amount:12345678}],
      节点:阶段们.flatMap(p=>统计节点们(p).map((node,i)=>({phase:p,node,count:i+1,amount:1000000*i}))),
      流失拆出:{项目合并:1,重复线索:0},结局:[{result:'线索流失',count:2},{result:'丢单',count:1},{result:'交付结清',count:5},{result:'异常状态',count:1}],
      公海:2,外币:1,待核:{商机:0,订单:0},
      漏斗:项目漏斗of([...Array(12)].map(()=>({phase:'线索',result:null})).concat([...Array(8)].map(()=>({phase:'商机',result:null})),[...Array(5)].map(()=>({phase:'订单',result:'成功交付'})))),
      按人:[1,2,3].map(i=>({id:'u'+i,name:长+i,线索:4,商机:3,订单:1,商机金额:98765432,订单金额:12345678})),
      线索节点:统计节点们('线索').map((node,i)=>({node,count:i+2,流失:i,判无效:i===1?1:0,项目合并:i===1?1:0,重复线索:i===2?1:0,退回公海:i===0?2:0})),
      线索转商机:5,
    };
    const 一段={
      合计:{新建:6,转商机:4,转订单:2,成功交付:3,交付金额:23456789,线索流失:1,丢单:1,异常状态:0},
      trend:Array.from({length:26},(_,i)=>({label:'10-'+String(i+1).padStart(2,'0'),新建:i%3,转商机:i%2,转订单:i%4===0?1:0,成功交付:i%5===0?1:0})),
      按人:[1,2].map(i=>({id:'u'+i,name:长+i,新建:3,转商机:2,转订单:1,成功交付:1,交付金额:23456789,没成:1,三率:{首通:{分子:4,分母:5},有效:{分子:1,分母:4},转化:{分子:0,分母:5}}})),
      外币:0,
      漏斗:项目漏斗of([...Array(6)].map((_,i)=>({phase:i<4?'商机':'线索',result:i<3?'成功交付':null}))),
      线索节点:统计节点们('线索').map((node,i)=>({node,count:i,流失:i===2?1:0,判无效:0,项目合并:0,重复线索:0,退回公海:0})),
      线索转商机:4,
    };
    window.__画=(view,项目,单人,页签)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:项目}}>
      <DataShell view={view} 项目={项目} 页签={页签||undefined} 段={view==='自定义'?{from:'2026-10-01',to:'2026-11-04'}:undefined}>
        {!项目?<div>老的</div>:view==='现在'?<ProjectNowView 已排除历史导入={window.__排除} 数={现在} 本位币="CNY" 单人={单人}/>:<ProjectPeriodView 已排除历史导入={window.__排除} 数={一段} 本位币="CNY" 口径="2026 年 10 月" 单人={单人}/>}
      </DataShell>
    </BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 页头说明收进标题旁的 ⓘ（12-25 页头一行）：悬停读浮层里那句 */
async function 页头说明(page: Page) {
  await page.locator(".page-head .sc-info").hover();
  return page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText();
}

async function 打开(view: string, 项目 = true, width = 1280, 单人 = false, 页签 = "", 已排除?: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/overview"); await page.addStyleTag({ content: 读全局样式() }); await page.evaluate((n) => { (window as unknown as { __排除?: number }).__排除 = n; }, 已排除); await page.addScriptTag({ content: bundle });
  await page.evaluate(([v, p, s, t]) => (window as unknown as { __画: (v: string, p: boolean, s: boolean, t: string) => void }).__画(v, p, s, t), [view, 项目, 单人, 页签] as const);
  await page.getByRole("heading").first().waitFor();
  return { page, errors };
}

it("现在：项目的卡片、节点图、按负责人表，外币另说一句", async () => {
  const { page, errors } = await 打开("现在");
  const t = await page.locator("body").innerText();
  expect(await 页头说明(page)).toBe("项目现状与复盘");
  for (const s of ["新线索", "商机", "订单", "异常状态", "各进程的项目", "按负责人", "公海里还有 2 个", "全周期漏斗", "含 1 单外币未换汇"]) expect(t).toContain(s);
  expect(t).toContain("交付结清 5");
  // T-1034：混币种的单本位币那份已算进来，整句只说外币部分没算
  await page.getByTestId("excluded-history-note").hover();
  await page.getByText("有 1 个进行中的项目带 CNY 以外的外币，外币部分没算进来（不换汇）").waitFor();
  // 结局分布线索流失拆出项目合并、重复线索（P-界面-66）：线索流失写减掉两样剩下的
  expect(t).toContain("线索流失 1 · 项目合并 1 · 重复线索 0 · ");
  // 图是 HTML / SVG：漏斗四段、各进程三块 15 行、瀑布 6 行
  expect(await page.locator("canvas").count()).toBe(0);
  expect(await page.locator(".pfun-row").count()).toBe(4);
  expect(await page.locator(".proc-g .wf-row").count()).toBe(15);
  expect(await page.locator(".wf .wf-row").count()).toBe(6);
  // 12-11 数据页数字与名单同一口径：在跟类链接带 open=1（46d08d101）；数据页链接统一带 dz=1（教练收窄后从汇总点开的名单照汇总范围列）
  expect(await page.locator('a[href="/leads?ownerId=u1&stat=2&open=1&dz=1"]').count()).toBe(1);
  expect(await page.locator('a[href="/projects?ownerId=u1&open=1&dz=1"]').count()).toBe(1);
  expect(errors).toEqual([]); await page.close();
});

it("本月：新建 / 转商机 / 成功交付 / 没成，走势图，按负责人表", async () => {
  const { page, errors } = await 打开("本月");
  const t = await page.locator("body").innerText();
  // 企业版 10-31 成功交付改叫交付结清
  expect(t).not.toContain("成功交付");
  for (const s of ["新建项目", "转商机", "交付结清", "没成", "项目走势", "全周期漏斗", "按负责人", "线索流失 1 · 商机丢单 1"]) expect(t).toContain(s);
  expect(t).not.toContain("外币");
  // 走势四小块（各 26 根，键盘走得到）+ 线索瀑布（P15）
  expect(await page.locator("canvas").count()).toBe(0);
  expect(await page.locator(".trend-g").count()).toBe(4);
  expect(await page.locator(".trend-col[tabindex='0']").count()).toBe(104);
  expect(await page.locator(".trend-n").allInnerTexts()).toEqual(["6", "4", "2", "3"]);
  await page.locator(".trend-col").nth(1).focus();
  await expect.poll(() => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText()).toMatch(/10-02\s*新建 1\s*转商机阶段 1\s*转订单 0\s*交付结清 0/);
  expect(errors).toEqual([]); await page.close();
});

it("E-822：丢单 / 流失所在的现在、本月视图带「已排除历史导入 N 个项目」，N = 0 / 没传不显示", async () => {
  for (const view of ["现在", "本月"]) {
    const 有 = await 打开(view, true, 1280, false, "", 61628);
    expect(await 有.page.locator("body").innerText()).toContain("已排除历史导入 61,628 个");
    expect(有.errors).toEqual([]); await 有.page.close();
    for (const n of [0, undefined]) {
      const 无 = await 打开(view, true, 1280, false, "", n);
      expect(await 无.page.locator("body").innerText()).not.toContain("已排除历史导入");
      await 无.page.close();
    }
  }
});
it("按人三个率（T-0865）：宽屏三列、分母不到 5 写数太少；390 并进名字下面小字、页面不横滚", async () => {
  for (const 宽 of [1280, 390]) {
    const { page, errors } = await 打开("本月", true, 宽);
    const 行 = page.locator("tr", { has: page.locator('a[href*="ownerId=u1"]') });
    const t = await 行.innerText();
    for (const s of ["80%", "数太少", "0%"]) expect(t).toContain(s);
    expect(await page.locator("th", { hasText: "首通响应率" }).count()).toBe(宽 > 768 ? 1 : 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  }
});
it("只有一个人：不摆按负责人表", async () => {
  for (const v of ["现在", "本月"]) {
    const { page } = await 打开(v, true, 1280, true);
    expect(await page.locator("body").innerText()).not.toContain("按负责人");
    await page.close();
  }
});

it("开关关：副标题照旧", async () => {
  const { page, errors } = await 打开("现在", false);
  expect(await 页头说明(page)).toBe("业务现状与签约复盘");
  expect(errors).toEqual([]); await page.close();
});

it.each([1024, 1280, 1366])("Windows %ipx + 超长名字：两个视图都不横向溢出", async (w) => {
  for (const v of ["现在", "本月"]) {
    const { page } = await 打开(v, true, w);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // 卡片的数字都在可视区里、没被盖住
    const 卡 = page.locator(".ant-col").first();
    const box = await 卡.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(w);
    await page.close();
  }
});

it("后售培育那行（P-界面-65）：各进程的项目、线索瀑布悬停都写「客户已有订单阶段或交付结清的项目」；潜客培育那行不写；390 宽不横滚", async () => {
  const { page, errors } = await 打开("现在");
  /** 某块里第几行（从上往下数，0 起）读屏的字 = 提示框的字 */
  const 行字 = (块: string, 第几条: number) => page.locator(`${块} .wf-row`).nth(第几条).getAttribute("aria-label");
  expect(await 行字(".proc", 1)).toMatch(/^线索 · 后售培育，客户已有订单阶段或交付结清的项目，/);
  expect(await 行字(".proc", 0)).not.toContain("客户已有订单阶段或交付结清的项目");
  expect(await 行字(".wf", 1)).toMatch(/^后售培育 · 共 \d+ 个，客户已有订单阶段或交付结清的项目，/);
  expect(await 行字(".wf", 0)).not.toContain("客户已有订单阶段或交付结清的项目");
  await page.locator(".wf .wf-row").nth(1).hover();
  await expect.poll(() => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText()).toContain("客户已有订单阶段或交付结清的项目");
  expect(errors).toEqual([]); await page.close();
  for (const v of ["现在", "本月"]) {
    const { page: 窄 } = await 打开(v, true, 390);
    await 窄.waitForTimeout(300);
    expect(await 窄.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${v} 390`).toBe(true);
    await 窄.close();
  }
});

it("复盘页带页签：「任务 | 卡点 | 沟通 | 数据」（10-31 会议四页签），数据页签里有三视图切换和漏斗 + 线索瀑布", async () => {
  const { page, errors } = await 打开("现在", true, 1280, false, "data");
  const tabs = page.getByRole("tab");
  expect(await tabs.allInnerTexts()).toEqual(["任务", "卡点", "沟通", "数据"]);
  expect(await page.getByRole("tab", { name: "数据" }).getAttribute("aria-selected")).toBe("true");
  const t = await page.locator("body").innerText();
  for (const s of ["线索瀑布", "全周期漏斗", "现在"]) expect(t).toContain(s);
  // 时间胶囊在页头右边（用户 12-25 一轮审看：页头一行）
  expect(await page.locator(".page-head .data-shell-bar .ant-segmented").count()).toBe(1);
  expect(errors).toEqual([]); await page.close();
});

it.each([1024, 1280, 1366])("自定义 %ipx：分段后面摆日期段、回显两头、不给清空；和分段同一行、不溢出；别的视图不摆", async (w) => {
  const { page, errors } = await 打开("自定义", true, w, false, "data");
  const 条 = page.locator(".page-head .data-shell-bar");
  expect(await 条.locator(".ant-segmented-item").allInnerTexts()).toEqual(["现在", "本月", "本年", "自定义"]);
  expect(await 条.locator(".ant-segmented-item-selected").innerText()).toBe("自定义");
  expect(await 条.locator(".custom-range input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(["2026-10-01", "2026-11-04"]);
  expect(await 条.locator(".custom-range .ant-picker-clear").count()).toBe(0);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const ys = await 条.evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)));
  expect(new Set(ys).size).toBe(1);
  expect(errors).toEqual([]); await page.close();
  const 别 = await 打开("本月", true, w, false, "data");
  expect(await 别.page.locator(".custom-range").count()).toBe(0);
  await 别.page.close();
});
