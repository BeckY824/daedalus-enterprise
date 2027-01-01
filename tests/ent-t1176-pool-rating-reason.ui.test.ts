/** T-1176：公海列表每行一句话理由，1440 / 1024 表格、390 手机卡都量 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 插件: Plugin = { name: "pool-rating-reason", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){(window.__去||=[]).push(u)},replace(u){(window.__去||=[]).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/pool-claim-actions$|customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
    stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `export const 领取项目=${好};`));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$|\/pool-mark-actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,0]));
    const 现在=new Date(1_800_000_000_000).toISOString();
    const 行=(理由)=>({id:'c:1',种:'客户',customerId:'1',projectId:null,客户名:'本线客户甲乙丙丁科技有限公司',项目名:null,进程:'商机-方案',属性:'线索池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false,有电话:true,
      认领评级:{级:'B',分:52,理由,依据:[],先核对:false}});
    window.__render=(理由)=>createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
        <Pool 行={[行(理由)]} 总数={1} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:1,线索池:1,商机池:0,订单池:0,客户池:0}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:'',sort:''}} 能分配 本线数={1} 别线数={0} 评级可筛 users={[]} 持有={null}/>
      </main></div></BusinessProvider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

// 算分给得出的固定理由里最长的几种
const 固定长理由 = ["谈过场地预算，最近一次说不需要", "谈过场地预算，两年多没人跟进", "有跟进记录，但没有联系方式", "没有跟进记录，先核对再认领", "资料太少，先补联系人"];
const 超长 = "谈过场地预算，但最近一次说不需要，之后半年没有人跟进，先核对再认领，联系上以后把需求问清楚再写进记录里";

const 量 = async (w: number, 理由: string) => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate((s) => (window as unknown as { __render: (s: string) => void }).__render(s), 理由);
    await page.locator('[aria-label="认领评级 B"]').first().waitFor();
    const 量到 = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>(".pool-why");
      const r = el?.getBoundingClientRect(), box = el?.parentElement?.getBoundingClientRect();
      return {
        列: [...document.querySelectorAll("thead th")].map((th) => Math.round(th.getBoundingClientRect().width)),
        页溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        理由: el ? { 全文: el.textContent, 宽: Math.round(r!.width), 高: r!.height, 出格: r!.right - box!.right, 截: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 } : null,
      };
    });
    expect(errors).toEqual([]);
    return 量到;
  } finally { await page.close(); }
};

it.each([1440, 1024, 390])("%ipx：固定理由整句看得全（最多两行），再长才省略，不撑宽别的列", async (w) => {
  const 无 = await 量(w, "");
  for (const 理由 of [...固定长理由, 超长]) {
    const 有 = await 量(w, 理由);
    expect(有.列).toEqual(无.列);
    expect(有.页溢出).toBe(无.页溢出);
    expect(有.理由, 理由).toMatchObject({ 全文: 理由, 截: 理由 === 超长 });
    expect(有.理由!.宽).toBeGreaterThan(60);
    expect(有.理由!.高).toBeLessThan(48);
    expect(有.理由!.出格).toBeLessThanOrEqual(1);
  }
}, 60_000);
