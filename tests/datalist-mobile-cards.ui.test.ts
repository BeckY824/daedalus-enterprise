/**
 * P3-4：手机宽（≤767）客户列表 / 公海列表不再是横滚表格，改一行一张轻卡片（DataList 的 手机卡）：
 * 客户名一行省略号 + 节点胶囊 + 负责人 + 最近跟进，空值「—」，点卡进详情；≥768 宽表格照旧、不画卡片。
 * 真 DataList + globals.css，390 宽钉：页面不横滚、卡片不撑出视口、名字一行省略、空值写「—」、表格藏起来但分页条还在。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "datalist-mobile-cards", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__pushed=u},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App, Tag} from 'antd';
    import DataList from '@/components/DataList';
    const 行=[
      {id:'a',name:'某某国际贸易集团有限公司华东区域分公司'.repeat(3),node:'方案报价',owner:'张三',follow:'3 天前'},
      {id:'b',name:'乙',node:null,owner:null,follow:null},
    ];
    const 列们=[
      {title:'客户',key:'name',dataIndex:'name',width:200,常驻:true,render:(v)=><a className="link-strong" href="/customers/x">{v}</a>},
      {title:'电话',key:'phone',width:150,render:()=>'13800000001'},
      {title:'节点',key:'node',dataIndex:'node',width:160,render:(v)=>v?<Tag>{v}</Tag>:null},
      {title:'负责人',key:'owner',dataIndex:'owner',width:140,render:(v)=>v},
      {title:'最近跟进',key:'follow',dataIndex:'follow',width:180,render:(v)=>v},
      {title:'',key:'act',width:56,常驻:true,fixed:'right',render:()=><button type="button" className="ant-btn row-act">更多</button>},
    ];
    createRoot(document.getElementById('root')).render(<App>
      <DataList 页="m-cards" 列={列们} 行={行} 空库={false} 空态={{title:'空'}} 行链接={(r)=>'/customers/'+r.id}
        手机卡={{名:'name',节点:'node',负责人:'owner',跟进:'follow',操作:'act'}}/>
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://cards.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root' style='padding:0 12px'></div>" }));
  await page.goto("http://cards.test/");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.locator(".ant-table, .dl-cards").first().waitFor();
  return { page, errors };
}

it("390 宽：不画横滚表格，一行一张卡；页面不横滚、卡片不出视口；名字一行省略号；空值写「—」；点卡进详情", async () => {
  const { page, errors } = await 开(390);
  try {
    await page.locator(".dl-card").first().waitFor();
    const r = await page.evaluate(() => {
      const 卡 = [...document.querySelectorAll<HTMLElement>(".dl-card")];
      const 名 = document.querySelector<HTMLElement>(".dl-card-name")!;
      const 表 = document.querySelector<HTMLElement>(".ant-table");
      const 行高 = parseFloat(getComputedStyle(名.querySelector("a") ?? 名).lineHeight) || 名.offsetHeight; // 名字是链接时那一行有意高 44（点得着，UI-1226），按链接自己的行高算是不是一行
      return {
        卡数: 卡.length,
        页横滚: document.documentElement.scrollWidth > window.innerWidth,
        卡出视口: 卡.some((c) => c.getBoundingClientRect().right > window.innerWidth + 0.5),
        名一行: 名.offsetHeight <= 行高 * 1.5,
        名截了: 名.scrollWidth > 名.clientWidth || !!名.querySelector("a") && 名.querySelector("a")!.scrollWidth > 名.clientWidth,
        表藏了: !表 || getComputedStyle(表).display === "none",
        分页在: !!document.querySelector(".ant-pagination"),
        乙卡: 卡[1].innerText.replace(/\s+/g, " "),
        甲卡: 卡[0].innerText.replace(/\s+/g, " "),
        胶囊: [...document.querySelectorAll<HTMLElement>(".dl-card-node")].map((n) => n.innerText.trim()),
        顶行高: 卡[0].querySelector<HTMLElement>(".dl-card-top")!.offsetHeight,
        元信息一行: [...document.querySelectorAll<HTMLElement>(".dl-card-meta")].every((m) => m.offsetHeight <= 24),
      };
    });
    expect(r, JSON.stringify(r)).toMatchObject({ 卡数: 2, 页横滚: false, 卡出视口: false, 名一行: true, 名截了: true, 表藏了: true, 分页在: true, 元信息一行: true });
    // 客户卡胶囊 = 电脑表格「当前节点」那一列的内容（CustomersView 配 节点: "projectNode"），不是客户状态列
    expect(r.胶囊[0]).toBe("方案报价");
    // 行尾按钮 44px 点击区不把第一行撑高（名字上方留白同公海卡）
    expect(r.顶行高, JSON.stringify(r)).toBeLessThanOrEqual(28);
    expect(r.乙卡).toContain("负责人 —");
    expect(r.乙卡).toContain("最近跟进 —");
    expect(r.甲卡).toContain("方案报价");
    expect(r.甲卡).toContain("张三");
    // 点卡的空白处（不是链接、按钮）进详情
    await page.locator(".dl-card").nth(1).locator(".dl-card-meta").click({ position: { x: 4, y: 4 } });
    expect(await page.evaluate(() => (window as unknown as { __pushed?: string }).__pushed)).toBe("/customers/b");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1280 宽：不画卡片，表格照旧", async () => {
  const { page, errors } = await 开(1280);
  try {
    await page.locator(".ant-table-row").first().waitFor();
    expect(await page.locator(".dl-card").count()).toBe(0);
    expect(await page.locator(".ant-table").first().isVisible()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户卡胶囊指向「当前节点」列（projectNode），且该列真存在；没这列才退回客户状态 / 跟进状态", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(path.resolve("src/app/(app)/customers/CustomersView.tsx"), "utf8");
  expect(src).toMatch(/手机卡=\{到期手机卡\(只到期, 列表, \{[^}]*节点: 项目概况 \? "projectNode" : 企业 \? "custStatus" : "followStatus"/);
  expect(src).toMatch(/title: "当前节点", key: "projectNode"/);
});
