/** T-1176 戊：「认领评级」开着时公海客户列头「客户·评级」在 1024 / 390 宽不许被截。1024 按最窄的内容区量（展开的侧栏 224 + 页边距，内容 752） */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
type O = { 能恢复?: boolean; 只读?: boolean; 能分配?: boolean; 回收站?: boolean; 分项?: { 客户: number; 项目: number }; 多人?: number; 总数?: number };
type W = { __调: Record<string, unknown[][]>; __挡?: boolean; __url?: string; __render: (o?: O) => void };

beforeAll(async () => {
  const plugin: Plugin = { name: "t1176-header", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 记 = (名: string, 成: string, 挡: string) => `async(...a)=>{const w=window;(w.__调[${JSON.stringify(名)}]=w.__调[${JSON.stringify(名)}]||[]).push(a);await new Promise(r=>setTimeout(r,30));return w.__挡?${挡}:${成}}`;
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__去(u)},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/pool-claim-actions$|customers\/pool-actions$/, `export const 领取=${记("领取", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'x'}")},分配公海=领取,撤销公海=async()=>({ok:true,updated:1});`);
    stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 领取项目=async()=>({ok:true,updated:0});"));
    stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$|\/pool-mark-actions$/, `export const 标无效客户=${记("标无效", "{ok:true,updated:1,unchanged:0}", "{ok:false,error:'没权限'}")},恢复有效客户=${记("恢复", "{ok:true,updated:a[0].length,unchanged:0}", "{ok:false,error:'只有系统管理员或回收站副手能恢复无效客户'}")},分配公海项目=${记("分配公海项目", "{ok:true,分到:a[0],没分到:[],给谁:{id:'u1',name:'同事'}}", "{ok:false,error:'x'}")},撤销公海项目=async()=>({ok:true,updated:1});`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 快捷数=Object.fromEntries(快捷们.map(k=>[k,2]));
    const 时=new Date(0).toISOString();
    const 客=(id,名,o={})=>({id,种:'客户',customerId:id,projectId:null,客户名:名,项目名:null,进程:'线索-潜客培育',属性:'客户池',最后跟进:null,入池时间:时,创建时间:时,类:'主动退回',累计:1,进程明细:null,入池原因:'客户说预算要再批一下',快捷:'首次退回',原负责人是我:false,有电话:true,...o});
    const 长='某某超长的入池原因说明文字用来验证整段省略而不是把前面的标签截成半个字';
    const 正常行=[客('c1','蓝湾科技',{入池原因:长,导入未沟通:true,认领评级:{级:'A',分:82,依据:[],先核对:false}}),客('c2','北辰文旅'),客('p1','云上项目',{种:'项目',customerId:'c9',projectId:'p1',项目名:null,属性:'线索池',快捷:'超时回收'})];
    const 无效行=[客('i1','无效甲',{类:'无效',快捷:'无效客户',入池原因:长}),客('i2','无效乙',{类:'无效',快捷:'无效客户'})];
    const users=[{id:'u1',name:'李想',email:'a'},{id:'u2',name:'周宁',email:'b'}];
    const 多=(n)=>Array.from({length:n},(_,i)=>({id:'m'+i,name:'同事'+String(i).padStart(2,'0'),email:'m'+i}));
    window.__调={};
    let root, 当前={};
    window.__render=(o)=>{ if(o) 当前=o; const c=当前; const 回=!!c.回收站;
      root=root||createRoot(document.getElementById('root')); root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <div style={{display:'flex'}}><nav style={{width:innerWidth<768?0:224,flex:'none'}}/><main style={{flex:1,minWidth:0,padding:innerWidth<768?16:24}}>
        <Pool 行={回?无效行:正常行} 总数={c.总数??(回?2:3)} 分项={c.分项} 当前页={1} pageSize={20} 快捷数={快捷数} 属性数={{全部:3,线索池:1,商机池:0,订单池:0,客户池:2}} 截断={false} 库里有 filters={{keyword:'',attr:'',quick:回?'无效客户':'',sort:''}} 渠道筛选项={[]} 能标无效={c.能分配!==false} 能恢复={c.能恢复??true} 能分配={c.能分配!==false} 能看小标 评级可筛={true} users={c.多人?[...users,...多(c.多人)]:users} 只读={!!c.只读} 持有={null} 三态开/>
      </main></div></BusinessProvider></App>); };
    // 地址栏变了就按新地址重画：quick 有 = 回收站的行，没有 = 正常公海的行
    window.__去=(u)=>{ window.__url=u; const q=new URL(u,location.href).searchParams; window.__render({...当前,回收站:q.get('quick')==='无效客户'}); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("1024：列头「客户·评级」整个放得下，点排序前后都不截；表不横滚", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://route.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    for (const sort of ["", "rating"]) {
      await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      await page.evaluate(() => (window as unknown as W).__render({}));
      await page.locator("tbody tr[data-row-key]").first().waitFor();
      const th = page.locator("thead th", { hasText: "客户·评级" });
      if (sort) await th.click();
      // 列头字本身（antd 的标题槽或 th 里的文字）不能比放它的盒子宽
      const 量 = await th.evaluate((el) => {
        const t = (el.querySelector(".ant-table-column-title") ?? el) as HTMLElement;
        const g = document.createRange(); g.selectNodeContents(t);
        const 字 = g.getBoundingClientRect(), s = getComputedStyle(t), r = t.getBoundingClientRect();
        const 滚 = document.querySelector(".ant-table-content, .ant-table-body") as HTMLElement;
        return { 字宽: 字.width, 盒宽: r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), 行数: g.getClientRects().length, 列宽: el.getBoundingClientRect().width, 横滚: 滚.scrollWidth > 滚.clientWidth + 1, 右余: el.getBoundingClientRect().right - 字.right, 箭头余: el.getBoundingClientRect().right - (el.querySelector(".ant-table-column-sorter")?.getBoundingClientRect().right ?? Infinity) };
      });
      console.log("列头", JSON.stringify(量));
      expect(量.右余, JSON.stringify(量)).toBeGreaterThanOrEqual(0);
      // 排序箭头也在格子里
      expect(量.箭头余, JSON.stringify(量)).toBeGreaterThanOrEqual(0);
      expect(量.字宽, JSON.stringify(量)).toBeLessThanOrEqual(量.盒宽 + 0.5);
      expect(量.行数, JSON.stringify(量)).toBe(1);
      expect(量.横滚, JSON.stringify(量)).toBe(false);
    }
  } finally { await page.close(); }
});

it("390：手机是卡片，没有这一列头；页面不横滚、小标在卡上", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://route.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
    await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.evaluate(() => (window as unknown as W).__render({}));
    await page.getByRole("button", { name: "认领评级 A" }).waitFor();
    expect(await page.locator("thead th", { hasText: "客户·评级" }).filter({ visible: true }).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await page.close(); }
});
