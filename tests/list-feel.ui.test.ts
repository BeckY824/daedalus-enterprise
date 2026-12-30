/**
 * 列表手感（T-1094）：行高两档（40 / 34，本人记住、全站一个选择，手机不出）、从详情回列表刚看过的那行闪一下、
 * 所有跳到某一条的落点用同一个闪法（lib/flash.ts）、导入 / 导出一对图标。
 */
import { beforeAll, afterAll, expect, it, describe } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 读样式文件, 源 } from "./css-read";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "list-feel", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  // 会跟着地址变的假路由：window.__go(地址) 换页
  stub(/^next\/navigation$/, `import {useSyncExternalStore} from 'react';
    const 听=new Set();const 订=(f)=>{听.add(f);return()=>听.delete(f)};
    window.__go=(u)=>{history.pushState(null,'',u);听.forEach(f=>f())};
    const R={push:(u)=>window.__go(u),replace(){},refresh(){},prefetch(){},back(){}};
    export const useRouter=()=>R;
    export const usePathname=()=>useSyncExternalStore(订,()=>location.pathname);
    export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(订,()=>location.search));`);
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,Button,Tag} from 'antd';
    import {usePathname} from 'next/navigation';
    import DataList from '@/components/DataList';
    import {ListMemory} from '@/components/ListReturn';
    const 行=Array.from({length:20},(_,i)=>({id:'c'+i,name:'某某贸易'+i}));
    const 列=[
      {title:'名称',key:'name',width:200,常驻:true,render:(_,r)=>r.name},
      {title:'阶段',key:'stage',width:160,render:()=><div style={{height:28}}><Tag>跟进中</Tag></div>},
      {title:'',key:'act',width:120,常驻:true,render:()=><Button size="small">记一条</Button>},
    ];
    const 页=()=>{const p=usePathname();
      return <><ListMemory/>{p==='/customers'
        ? <><div id="one"><DataList 页="feel-a" 列={列} 行={行} 空库={false} 空态={{title:'空'}} 分页={false} 行链接={(r)=>'/customers/'+r.id}/></div>
            {localStorage.getItem('skel')&&<div id="skel"><DataList 页="feel-c" 列={列} 行={[]} 加载中 空库={false} 空态={{title:'空'}} 分页={false}/></div>}
            <div id="two"><DataList 页="feel-b" 列={列} 行={行.slice(0,2).map(r=>({...r,id:'d'+r.id}))} 空库={false} 空态={{title:'空'}} 分页={false}/></div></>
        : <div id="detail">详情</div>}</>};
    createRoot(document.getElementById('root')).render(<App><页/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number, { 少动 = false, 紧凑 = false, 骨架 = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 宽, height: 700 }, reducedMotion: 少动 ? "reduce" : "no-preference" });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://list.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://list.test/customers");
  if (紧凑) await page.evaluate(() => localStorage.setItem("list-cols:density", '["compact"]'));
  if (骨架) await page.evaluate(() => localStorage.setItem("skel", "1"));
  await page.addStyleTag({ content: 读样式文件("globals.css") });
  await page.addScriptTag({ content: bundle });
  await page.locator("#one .ant-table-row").first().waitFor();
  return { page, errors, 关: () => context.close() };
}
const 行高 = (page: Page, sel: string) => page.locator(`${sel} tr.ant-table-row`).first().evaluate(e => Math.round(e.getBoundingClientRect().height));

describe("行高两档", () => {
  it("1366：默认标准 40；「列」里点紧凑 = 34，两张表一起变、记在本机，再点标准回 40", async () => {
    const { page, errors, 关 } = await 开(1366);
    expect(await 行高(page, "#one")).toBe(40);
    const 原钮高 = await page.locator("#one tr.ant-table-row .ant-btn").first().evaluate(e => Math.round(e.getBoundingClientRect().height));
    await page.locator("#one").getByRole("button", { name: "选择要显示的列" }).click();
    const 单 = page.locator(".ant-dropdown:visible");
    await 单.getByText("紧凑", { exact: true }).click();
    await expect.poll(() => 行高(page, "#one")).toBe(34);
    expect(await 行高(page, "#two")).toBe(34);
    expect(await page.evaluate(() => localStorage.getItem("list-cols:density"))).toBe('["compact"]');
    // 整行可点照旧：行尾按钮没被压扁，行上是手形
    expect(await page.locator("#one tr.ant-table-row .ant-btn").first().evaluate(e => Math.round(e.getBoundingClientRect().height))).toBe(原钮高);
    expect(await page.locator("#one tr.ant-table-row").first().evaluate(e => getComputedStyle(e).cursor)).toBe("pointer");
    await 单.getByText("标准", { exact: true }).click();
    await expect.poll(() => 行高(page, "#one")).toBe(40);
    expect(errors).toEqual([]);
    await 关();
  });

  it("紧凑：原来没有行的列表取数中摆的占位行也是 34，不退回 40（T-1116）", async () => {
    const { page, 关 } = await 开(1366, { 紧凑: true, 骨架: true });
    await page.locator("#skel tr.ant-table-row").first().waitFor();
    expect(await 行高(page, "#skel")).toBe(34);
    await 关();
  });

  it("390：「列」里没有行高两项，存过紧凑也不压手机的行", async () => {
    const 紧 = await 开(390, { 紧凑: true });
    const 平 = await 开(390);
    const 平高 = await 行高(平.page, "#one");
    await 平.关();
    expect(平高).toBeGreaterThanOrEqual(40);
    expect(await 行高(紧.page, "#one")).toBe(平高);
    await 紧.page.locator("#one").getByRole("button", { name: "选择要显示的列" }).click();
    await 紧.page.locator(".ant-dropdown:visible").getByText("阶段").waitFor();
    expect(await 紧.page.locator(".ant-dropdown:visible").getByText("紧凑", { exact: true }).count()).toBe(0);
    await 紧.关();
  });
});

describe("从详情回列表，刚看过的那行闪一下", () => {
  async function 去了又回(page: Page, 看过: string, 点的 = 看过) {
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.waitForTimeout(300);
    const 原 = await page.evaluate(() => window.scrollY);
    expect(原).toBeGreaterThan(0);
    await page.locator(`#one tr[data-row-key=${点的}] td`).first().click();
    await page.locator("#detail").waitFor();
    if (看过 !== 点的) await page.evaluate((id) => (window as unknown as { __go: (u: string) => void }).__go(`/customers/${id}`), 看过);
    await page.evaluate(() => (window as unknown as { __go: (u: string) => void }).__go("/customers"));
    await page.locator(`#one tr[data-row-key=${看过}][data-flash]`).waitFor();
    return 原;
  }
  const 底色 = (page: Page, id: string) => page.locator(`#one tr[data-row-key=${id}] td`).nth(1).evaluate(e => getComputedStyle(e).backgroundColor);

  it("只闪那一行、约 1.2 秒退掉，滚动位置照旧；详情里换到另一位就闪另一位", async () => {
    const { page, errors, 关 } = await 开(1366);
    const 原 = await 去了又回(page, "c9");
    expect(await page.locator("#one tr[data-flash]").count()).toBe(1);
    expect(await page.locator("#one tr[data-row-key=c9] td").nth(1).evaluate(e => getComputedStyle(e).animationName)).toBe("hit-flash");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(原);
    await page.locator("#one tr[data-flash]").waitFor({ state: "detached", timeout: 3000 });
    await 去了又回(page, "c11", "c10");
    expect(await page.locator("#one tr[data-flash]").count()).toBe(1);
    expect(errors).toEqual([]);
    await 关();
  });

  it("开了减弱动态：只留底色、不渐变，到点撤掉", async () => {
    const { page, 关 } = await 开(1366, { 少动: true });
    await 去了又回(page, "c9");
    await page.mouse.move(0, 0); // 挪开鼠标：不然量到的是悬停底色
    const 早 = await 底色(page, "c9");
    await page.waitForTimeout(800);
    expect(await 底色(page, "c9")).toBe(早);
    expect(早).not.toBe(await 底色(page, "c12"));
    await page.locator("#one tr[data-flash]").waitFor({ state: "detached", timeout: 3000 });
    expect(await 底色(page, "c9")).toBe(await 底色(page, "c12"));
    await 关();
  });
});

describe("落点同一个闪法、导入导出一对图标", () => {
  const 读 = (f: string) => fs.readFileSync(path.join(源, f), "utf8");
  it("提醒、X³ 引用、待办、看板、通知的落点都走 lib/flash，不各写一份", () => {
    for (const f of [
      "app/(app)/customers/[id]/RecordView.tsx", "app/(app)/customers/[id]/BriefBody.tsx", "app/(app)/projects/[id]/ProjectFillRequired.tsx",
      "app/(app)/projects/[id]/ProjectDetail.tsx", "app/(app)/projects/ProjectsView.tsx", "app/(app)/projects/handover/HandoverView.tsx",
      "app/(app)/projects/VerifyInbox.tsx", "app/(app)/objections/ObjectionsView.tsx", "components/ListReturn.tsx",
    ]) {
      expect(读(f), f).toContain('from "@/lib/flash"');
      expect(读(f), f).not.toMatch(/rec-tl-item-flash/);
    }
  });
  it("导入、导出按钮用 components/IoIcons 那一对（1.8 线性），不再用 antd 的上传 / 下载", () => {
    const 图 = 读("components/IoIcons.tsx");
    expect(图).toContain('import { 件 } from "@/components/icons/base"');
    expect(读("components/icons/base.tsx")).toContain("strokeWidth: 1.8");
    for (const f of ["app/(app)/customers/ImportHeadButton.tsx", "app/(app)/customers/CustomersView.tsx", "packs/finance/ui/invoicing/InvoicingView.tsx", "packs/finance/ui/invoicing/ReconImport.tsx", "app/(app)/customers/ImportDrawer.tsx"]) {
      expect(读(f), f).toContain('from "@/components/IoIcons"');
    }
    expect(读("app/(app)/customers/ImportHeadButton.tsx")).not.toContain("UploadOutlined");
    expect(读("app/(app)/customers/CustomersView.tsx")).not.toContain("DownloadOutlined");
  });
});
