/**
 * 复盘细处（T-1098）：筛选控件一样高 32；沟通时间写法同项目详情（相对写法 + 悬停看全）；漏斗 0 不画、有数的柱看得见；
 * 次要文字色压在页底、灰块上都 ≥4.6。时间全部按「现在往前几天」造，不写日历日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

/** 固定时钟：从纪元起算的某一天，北京中午（页面里的 Date 也定在这一刻） */
const 此刻 = 12_000 * 86_400_000 + 4 * 3_600_000;
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "review-details", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记,prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/blocker-actions$/, "const f=async()=>({ok:true});export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,删卡点Action=f;");
  stub(/customers\/\[id\]\/actions$/, 补全动作桩("src/app/(app)/customers/[id]/actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import BoardTalks from '@/app/(app)/overview/BoardTalks';
    import BoardTopics from '@/app/(app)/overview/BoardTopics';
    import BoardTodos from '@/app/(app)/overview/BoardTodos';
    import ProjectFunnel from '@/app/(app)/overview/ProjectFunnel';
    const 天前=(n)=>new Date(${此刻}-n*86400000).toISOString();
    const 沟通=[{id:'f1',时间:天前(3),projectId:'p1',项目:'项目一',节点:'潜客培育',客户:'某某',方式:'线下拜访',标题:'回访',内容:'回访',负责人:'记录人',发起:null,编号:null,附件:0}];
    const 主题=[{id:'t1',时间:天前(3),projectId:'p1',项目:'项目一',节点:'潜客培育',状态:'待回复',标题:'想请教',发起人:'小王',身份:'销售',回复数:0}];
    const 空看板={计数:{overdue:0,today:0,week:0,all:1},列:{overdue:{总数:0,行:[]},today:{总数:0,行:[]},later:{总数:0,行:[]}}};
    const 页={
      talk:<BoardTalks 数={{总数:1,页:1,行:沟通}} 段="all" 方式="" 只看自己={false}/>,
      topic:<BoardTopics 数={{总数:1,页:1,行:主题}} 范围="all" 状态=""/>,
      todo:<BoardTodos 数={{计数:空看板.计数,总数:1,页:1,行:[]}} 看板={空看板} 布局="board" 卡="all" 回收={{开:false,条:[],总数:0}} 回收项目={[]} 只看自己={false} 看全员={true}/>,
      funnel:<ProjectFunnel 说明="说明" 空={{title:'空',hint:'空'}} 漏斗={[{段:'线索',count:10000,转化率:null},{段:'商机',count:1,转化率:0},{段:'订单',count:0,转化率:0},{段:'交付',count:0,转化率:null}]}/>,
    };
    window.__画=(k)=>createRoot(document.getElementById('root')).render(<ConfigProvider theme={themeConfig}><App><BusinessProvider value={DEFAULT_BUSINESS}>{页[k]}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(k: string, width = 1366): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); await page.clock.setFixedTime(此刻); page.setDefaultTimeout(5000);
  await page.route("http://rv.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root' style='padding:0 24px'></div>" }));
  await page.goto("http://rv.test/overview");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (v: string) => void }).__画(x), k);
  await page.locator("#root > *").first().waitFor();
  return page;
}

for (const [k, 选] of [["talk", ".rtalk-bar .ant-segmented, .rtalk-m"], ["topic", ".rtalk-bar .ant-segmented, .rtalk-m"], ["todo", ".btodo-lay"]] as const) {
  it(`${k}：筛选控件都是 32 高`, async () => {
    const page = await 开(k);
    try {
      await page.locator(选).first().waitFor();
      const 高 = await page.locator(选).evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
      console.log("T-1098 控件高", k, JSON.stringify(高));
      expect(高.length).toBeGreaterThan(0);
      expect(高.filter((h) => h !== 32)).toEqual([]);
    } finally { await page.close(); }
  });
}

it("主题卡时间写相对写法、悬停看全；沟通时间线按天下只写时分、悬停看全", async () => {
  const 主 = await 开("topic");
  try {
    const t = 主.locator(".rtopic-k time");
    expect(await t.innerText()).toBe("3 天前");
    expect(await t.getAttribute("title")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  } finally { await 主.close(); }
  const 沟 = await 开("talk");
  try {
    const t = 沟.locator(".rtalk-k time");
    expect(await t.innerText()).toMatch(/^\d{2}:\d{2}$/);
    expect(await t.getAttribute("title")).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  } finally { await 沟.close(); }
  expect(readFileSync("src/app/(app)/overview/BoardEffTalk.tsx", "utf8")).toContain("title={fmtDateTime(x.时间)}>{smartTime(x.时间)}");
});

it("漏斗：万分之一也有 ≥4px 圆角柱，0 不画；各进程、瀑布柱子有最小长度和圆角", async () => {
  const page = await 开("funnel");
  try {
    const 柱 = await page.locator(".pfun-row").evaluateAll((rs) => rs.map((r) => { const b = r.querySelector<HTMLElement>(".pfun-bar"); return b ? [Math.round(b.getBoundingClientRect().width), parseFloat(getComputedStyle(b).borderTopLeftRadius)] : null; }));
    console.log("T-1098 漏斗柱 [宽,圆角]", JSON.stringify(柱));
    expect(柱[1]![0]).toBeGreaterThanOrEqual(4);
    expect(柱[1]![1]).toBe(4);
    expect(柱.slice(2)).toEqual([null, null]);
  } finally { await page.close(); }
  const 统 = readFileSync("src/app/(app)/overview/ProjectStatsView.tsx", "utf8");
  expect(统).toMatch(/barMinHeight:\s*瀑布最小柱/);
  expect(readFileSync("src/app/(app)/overview/LeadWaterfall.tsx", "utf8")).toMatch(/itemStyle: \{ color: 色, borderRadius: themeConfig\.token\?\.borderRadiusSM \}/);
  expect(readFileSync("src/lib/theme.ts", "utf8")).toMatch(/\bborderRadiusSM: 4,/);
});

it("次要文字色压在白底、页底、悬停灰、分隔灰上都 ≥4.6", async () => {
  const page = await 开("talk");
  try {
    const 比 = await page.evaluate(() => {
      const 根 = getComputedStyle(document.documentElement);
      const 亮 = (v: string) => {
        const h = 根.getPropertyValue(v).trim();
        const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const 字 = 亮("--text-muted");
      return ["--panel", "--workbench", "--hover", "--line-soft", "--line"].map((v) => [v, Math.round(((亮(v) + 0.05) / (字 + 0.05)) * 100) / 100] as const);
    });
    console.log("T-1098 对比度", JSON.stringify(比));
    expect(比.filter(([, r]) => !(r >= 4.6))).toEqual([]);
  } finally { await page.close(); }
});
