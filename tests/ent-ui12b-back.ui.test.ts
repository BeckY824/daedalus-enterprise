/**
 * UI-12b 二级子页统一的返回（1216A）：合并申请、放回公海审批、重复客户处理、冷项目四页原来没有返回，
 * 长相和公用页头自带的返回一样（.back-to-list，传给 PageHead 的「返回」，在标题之前）；左栏亮项：这四页各自挂在它的入口那一项上。
 * 环境变量 UI12B_SHOTS = 目录时顺手存截图（假数据，改前 = 把 PageBack 换成空）。不涉及日期。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 企业版亮项 } from "@/lib/enterprise/nav";

const 页们 = [
  { 键: "merge", 路径: "/customers/merge-requests", 去: "/customers", 字: "返回客户列表", id: "merge-req-back", 亮: "/customers" },
  { 键: "approval", 路径: "/pool/approvals", 去: "/pool", 字: "返回公海", id: "release-approval-back", 亮: "/pool" },
  { 键: "attach", 路径: "/projects/attach", 去: "/projects", 字: "返回项目", id: "attach-back", 亮: "/customers" },
  { 键: "cold", 路径: "/projects/cold", 去: "/projects", 字: "返回项目", id: "cold-back", 亮: "/customers" },
] as const;

let browser: Browser;
const 包: Record<string, string> = {};
const 无返回包: Record<string, string> = {};
const plugin = (去掉返回: boolean): Plugin => ({ name: "ui12b", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  if (去掉返回) stub(/components\/PageBack$/, "export default function P(){return null}");
  stub(/(^|\/)merge-actions$/, 补全动作桩("src/actions/merge-actions.ts"));
  stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts"));
  stub(/customer-detail-actions$|^\.\/actions$/, 补全动作桩("src/app/(app)/projects/attach/actions.ts"));
  stub(/^\.\/repeat-actions$/, 补全动作桩("src/app/(app)/projects/attach/repeat-actions.ts"));
  stub(/^\.\/unbuilt-actions$/, 补全动作桩("src/app/(app)/projects/attach/unbuilt-actions.ts"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} });
const 打包 = async (contents: string, 去掉返回: boolean) => (await build({
  stdin: { loader: "tsx", resolveDir: process.cwd(), contents }, bundle: true, write: false, format: "iife", jsx: "automatic",
  alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin(去掉返回)], logLevel: "silent",
})).outputFiles[0].text;

const 入口码 = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
  import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
  import MergeRequestsView from '@/app/(app)/customers/merge-requests/MergeRequestsView';
  import ReleaseApprovalView from '@/app/(app)/pool/approvals/ReleaseApprovalView';
  import AttachView from '@/app/(app)/projects/attach/AttachView';
  import ColdListView from '@/app/(app)/projects/cold/ColdListView';
  const 冷=Array.from({length:6},(_,i)=>({id:'p'+i,项目:'示例项目'+(i+1),客户id:'c'+i,客户:'示例客户'+(i+1),负责人id:'u1',负责人:'示例负责人',天:200-i*7,节点:'已标冷',已顺延:0,到三选一:i%2===0,还差:i,能选:true,能继续跟:true,已停用:false}));
  window.__go=(键)=>{
    const 页={
      merge:<MergeRequestsView 等我={[]} 我发起={[]} 我='u1'/>,
      approval:<ReleaseApprovalView 行们={[]} 上限={20}/>,
      attach:<AttachView 我的={[]}/>,
      cold:<ColdListView 行们={冷} 总数={6} 当前页={1} 每页={50}/>,
    }[键];
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>{页}</BusinessProvider></App></ConfigProvider>);
  };`;

beforeAll(async () => {
  包.x = await 打包(入口码, false);
  无返回包.x = await 打包(入口码, true);
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

async function 开(width: number, 键: string, 包文: string) {
  const page = await browser.newPage({ viewport: { width, height: width < 600 ? 800 : 720 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  /* 套上应用里的正文容器：390 宽白模块向页边外扩 8（12-26），靠的是正文自己的左右内边距（AppShell 写在行内的 --main-pad，这里照写；电脑宽白模块也外扩 1） */
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><main class='main app-content' style='padding:var(--main-pad, 22px 26px)'><div id='root'></div></main>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包文 });
  await page.evaluate((k) => (window as unknown as Record<string, (k: string) => void>).__go(k), 键);
  await page.locator("h1").first().waitFor();
  return { page, errors };
}

describe("四个没有返回的二级子页统一补上返回", () => {
  for (const 页 of 页们) for (const width of [1280, 390]) {
    it(`${页.路径} @${width}：「${页.字}」在标题之前、靠左，指向 ${页.去}，不横滚`, async () => {
      const { page, errors } = await 开(width, 页.键, 包.x);
      try {
        const 返回 = page.getByTestId(页.id);
        await 返回.waitFor();
        expect(await 返回.innerText()).toBe(页.字);
        expect(await 返回.getAttribute("href")).toBe(页.去);
        const b = await 返回.boundingBox(); const h = await page.locator("h1").first().boundingBox();
        expect(b!.y).toBeLessThan(h!.y);
        expect(b!.x).toBeLessThanOrEqual(h!.x + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        const 目录 = process.env.UI12B_SHOTS;
        if (目录) {
          await page.screenshot({ path: path.join(目录, `${页.键}-${width}-after.png`) });
          const 前 = await 开(width, 页.键, 无返回包.x);
          try { expect(await 前.page.getByTestId(页.id).count()).toBe(0); await 前.page.screenshot({ path: path.join(目录, `${页.键}-${width}-before.png`) }); } finally { await 前.page.close(); }
        }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 60_000);
  }
});

describe("左栏当前项亮对，返回和左栏指向同一条线", () => {
  it("四页的亮项（企业版项目模式）：合并申请、重复客户处理、冷项目亮「客户」，放回审批亮「公海」", () => {
    for (const 页 of 页们) expect(企业版亮项(页.路径, null), 页.路径).toBe(页.亮);
  });
  it("源码：四个视图都用 PageBack，且各自的返回地址对", () => {
    for (const [f, id, 去] of [
      ["src/app/(app)/customers/merge-requests/MergeRequestsView.tsx", "merge-req-back", "/customers"],
      ["src/app/(app)/pool/approvals/ReleaseApprovalView.tsx", "release-approval-back", "/pool"],
      ["src/app/(app)/projects/attach/AttachView.tsx", "attach-back", "/projects"],
      ["src/app/(app)/projects/cold/ColdListView.tsx", "cold-back", "/projects"],
    ]) {
      const s = fs.readFileSync(path.resolve(f), "utf8");
      expect(s).toContain(`<PageBack href="${去}"`);
      expect(s).toContain(`testid="${id}"`);
    }
    const 共用 = fs.readFileSync(path.resolve("src/components/PageBack.tsx"), "utf8");
    expect(共用).toContain('className="back-to-list"');
    expect(共用).not.toMatch(/title=|style=/);
  });
});
