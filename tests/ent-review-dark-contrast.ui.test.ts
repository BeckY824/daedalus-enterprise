/**
 * D-49：复盘页（overview 四页签：任务 / 卡点 / 沟通 / 数据）暗色下每张卡的可见文字对比度 >= 4.5:1，1024 / 1280 / 1366 三档。
 * 真组件 + 真 globals / antd-dark / dark.css（顺序同 layout.tsx），服务端动作桩掉、数据编造（带超长名字、各种状态都摆出来）。
 * 量法：遍历可见文字节点，字色 = getComputedStyle(父).color 叠上各层 opacity，底色 = 向上第一个不透明背景（半透明的逐层叠）；
 * 比值 < 4.5 的列出 选择器 + 实测比值 + 文字，一条不许有。
 * echarts 图表文字画在 canvas 上，量不到像素：单独核它读的主题 token（轴字 --text-muted、提示 / 地图字 --ink-soft、地图弱字 --text-muted）对面板底。
 */
import { 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "review-dark-contrast", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记,prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/blocker-actions$/, "const f=async()=>({ok:true});export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
    import BoardBlockers from '@/packs/board/ui/overview/BoardBlockers';
    import BoardTalks from '@/packs/board/ui/overview/BoardTalks';
    import BoardTopics, {TalkKindSwitch} from '@/packs/board/ui/overview/BoardTopics';
    import {ProjectNowView, ProjectPeriodView} from '@/packs/board/ui/overview/ProjectStatsView';
    import AntdConfig from '@/components/AntdConfig';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售总监';
    const 天前=(n)=>new Date(Date.now()-n*86400000).toISOString();
    const 后天=天前(-2), 前天=天前(2);
    const 行=(前,n,组)=>Array.from({length:n},(_,i)=>({
      key:前+':'+i, kind:'task', id:前+i, 时间:天前(3+i), 明确钟点:true,
      内容:'第'+i+'条：'+长+'的方案回访和报价确认', customerId:'c'+i, customerName:长+i, projectName:'华东二期产线改造项目'+长,
      ownerId:'u1', ownerName:'很长很长的负责人名字', 组, 去:'/projects/p'+i,
    }));
    const 卡点卡=(i,status)=>({id:'b'+i,code:'BLK-20261101-0'+i,title:'报价卡住'+长,projectId:'p'+i,项目:'华东二期产线改造项目'+长,followUpId:'f'+i,phase:'订单',type:'重要卡点',impact:'可能丢单',
      原因们:[{id:'r1',name:'价格'+长,status:'启用'}],description:'第'+i+'个卡点：'+长,status,发布人:'很长很长的发布人名字',resourceRequest:null,solution:null,result:null,
      resolvedAt:status==='已解决'?后天:null,createdAt:前天,流转:[],认领:status==='待接受'?[]:[{名字:'认领人'+长,done:status==='已解决',note:null,doneAt:null,是我:false}],
      进度:{完成:status==='已解决'?1:0,共:status==='待接受'?0:1},能:{认领:status==='待接受',完成:false,最后一个:false,删:false}});
    const 栏={待接受:[卡点卡(0,'待接受'),卡点卡(1,'待接受')],处理中:[卡点卡(2,'处理中')],已解决:[卡点卡(3,'已解决')]};
    const 统计={未解决:3,已解决:1,按影响:[{名:'可能丢单',数:3}],按原因:[{id:'r1',名:'价格'+长,状态:'启用',数:3},{id:'r2',名:'前台新加的',状态:'待审核',数:1}]};
    const 沟通行=(n)=>Array.from({length:n},(_,i)=>({
      id:'f'+i, 时间:天前(i+1), projectId:'p'+i, 项目:'华东二期产线改造项目'+长, 节点:'潜客培育', 客户:长+i, 方式:'线下拜访',
      标题:'第'+i+'次回访', 内容:i===0?'第0次回访':'聊了'+长+'的方案和报价', 负责人:'记录人'+i, 发起:i===1?'客户主动':null, 编号:i===1?'FUL0001':null, 附件:i===1?3:0,
    }));
    const 缺行=Array.from({length:3},(_,i)=>({id:'q'+i,名:'没沟通的项目'+i+长,客户:长,节点:'潜客培育',负责人:'小'+i,建于:天前(5)}));
    const 主题行=['待回复','已回复','已关闭'].map((s,i)=>({id:'t'+i,时间:天前(i+1),projectId:'p'+i,项目:'华东二期产线改造项目'+长,节点:'潜客培育',状态:s,标题:'想请教'+长,发起人:'小王',身份:'销售',回复数:i}));
    const 概={在跟:12,待认领:2,逾期任务:3,未解决卡点:3,已回款:123456,待回款:7890,外币项目:1,将回公海:2};
    const 预警=[0,1].map(i=>({id:'w'+i,名:'要回公海的项目'+i+长,节点:'潜客培育',负责人:'小'+i,回收日:'11-0'+(i+2)}));
    const 分布={总数:5,按主体:[{主体:'客户',数:3},{主体:'内部',数:2}],按状态:[{状态:'待接受',数:2},{状态:'处理中',数:3}]};
    const 客户={总数:30,按国家:[{名:'中国',数:12},{名:'美国',数:8},{名:'德国',数:5}],全部国家:[{名:'中国',数:12},{名:'美国',数:8},{名:'德国',数:5},{名:'日本',数:2}],未填国家:3,按业务线:[{名:'设备'+长,数:20},{名:'服务',数:10}]};
    const 人=[0,1,2].map(i=>({id:'u'+i,name:'销售'+i+长,线索:i+1,商机:i+2,订单:i,待认领:i,商机金额:1234567*i,订单金额:7654321*i,新建:i+3,转商机:i+1,转订单:i,成功交付:i,交付金额:7654321*i,没成:i}));
    const 漏斗=[{段:'线索',count:100,转化率:null},{段:'商机',count:60,转化率:0.6},{段:'订单',count:30,转化率:0.5},{段:'交付',count:10,转化率:1/3}];
    const 线索节点=['潜客培育','线索验证','需求确认'].map((n,i)=>({node:n,count:10-i,流失:i+1,判无效:1,项目合并:0,重复线索:1,退回公海:i}));
    const 节点=[['线索','潜客培育'],['线索','线索验证'],['商机','方案报价'],['商机','商务谈判'],['订单','合同签订'],['订单','交付实施']].map(([phase,node],i)=>({phase,node,count:9-i,amount:i*100000}));
    const 现在={阶段:[{phase:'线索',count:20,amount:0},{phase:'商机',count:15,amount:3000000},{phase:'订单',count:8,amount:9000000}],节点,
      结局:[{result:'线索流失',count:5},{result:'商机丢单',count:3},{result:'成功交付',count:4},{result:'异常状态',count:1}],流失拆出:{项目合并:1,重复线索:1},公海:4,按人:人,外币:1,待核:{商机:1,订单:0},漏斗,线索节点,线索转商机:23};
    const 一段={...现在,合计:{新建:20,转商机:10,转订单:5,成功交付:4,交付金额:5000000,交付金额待核:1,线索流失:2,丢单:1,异常状态:1},
      trend:['第1周','第2周','第3周','第4周'].map((l,i)=>({label:l,新建:i+2,转商机:i+1,转订单:i,成功交付:i}))};
    const 空看板={计数:{overdue:0,today:0,week:0,all:0},列:{overdue:{总数:0,行:[]},today:{总数:0,行:[]},later:{总数:0,行:[]}}};
    const 空现在={...现在,阶段:现在.阶段.map(x=>({...x,count:0,amount:0})),节点:现在.节点.map(x=>({...x,count:0})),结局:[],公海:0,按人:[],外币:0,待核:{商机:0,订单:0},漏斗:漏斗.map(g=>({...g,count:0,转化率:null})),线索节点:线索节点.map(n=>({...n,count:0,流失:0,判无效:0,重复线索:0,退回公海:0})),线索转商机:0};
    const root=()=>window.__root||(window.__root=createRoot(document.getElementById('root')));
    window.__画=(o)=>{
      const 计数={overdue:3,today:1,week:0,all:6};
      const 看板={计数,列:{overdue:{总数:3,行:行('overdue',3,'逾期')},today:{总数:1,行:行('today',1,'今天')},later:{总数:2,行:行('later',2,'以后')}}};
      const 回收={开:true,条:[{阶段:'线索',节点:'潜客培育',天数:7,数:2},{阶段:'商机',节点:'方案报价',天数:15,数:1}],总数:3};
      if(o.页==='empty-todo'||o.页==='empty-block'||o.页==='empty-talk'||o.页==='empty-topic'||o.页==='empty-data'){
        const 页2={
          'empty-todo':<BoardTodos 数={{计数:空看板.计数,总数:0,页:1,行:[]}} 看板={空看板} 布局="board" 卡="all" 回收={{开:true,条:[{阶段:'线索',节点:'潜客培育',天数:7,数:0}],总数:0}} 回收项目={[]} 只看自己={false} 看全员={true}/>,
          'empty-block':<BoardBlockers 开 全部={true} 栏={{待接受:[],处理中:[],已解决:[]}} 已解决共={0} 统计={{未解决:0,已解决:0,按影响:[],按原因:[]}} 项目们={[]} 原因们={[]} 筛={{}}/>,
          'empty-talk':<><TalkKindSwitch 当前="talk"/><BoardTalks 数={{总数:0,页:1,行:[]}} 段="all" 方式="" 只看自己={false} 缺={{总数:0,行:[]}}/></>,
          'empty-topic':<><TalkKindSwitch 当前="topic"/><BoardTopics 数={{总数:0,页:1,行:[]}} 范围="wait" 状态="已关闭"/></>,
          'empty-data':<ProjectNowView 数={空现在} 本位币="CNY" 单人={false} 概况={{概况:{...概,在跟:0,待认领:0,逾期任务:0,未解决卡点:0,已回款:0,待回款:0,外币项目:0,将回公海:null},预警:[],分布:{总数:0,按主体:[],按状态:[]}}} 客户={{总数:0,按国家:[],全部国家:[],未填国家:0,按业务线:[]}}/>,
        }[o.页];
        root().render(<AntdConfig><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
          <DataShell view="现在" 项目 页签={({'empty-todo':'todo','empty-block':'block','empty-talk':'talk','empty-topic':'talk','empty-data':'data'})[o.页]} 选人={{选项:[{value:'u1',label:'小王'}],当前:''}}>{页2}</DataShell>
        </BusinessProvider></App></AntdConfig>);
        return;
      }
      const 页={
        todo:<BoardTodos 数={{计数,总数:6,页:1,行:[]}} 看板={看板} 布局="board" 卡="all" 回收={回收} 回收项目={预警.map(p=>({...p,阶段:'线索'}))} 只看自己={false} 看全员={true}/>,
        block:<BoardBlockers 开 全部={true} 栏={栏} 已解决共={1} 统计={统计} 项目们={[{id:'p0',name:'华东二期产线改造项目'+长}]} 原因们={[{id:'r1',name:'价格',status:'启用'}]} 筛={{}}/>,
        talk:<><TalkKindSwitch 当前="talk"/><BoardTalks 数={{总数:4,页:1,行:沟通行(4)}} 段="all" 方式="" 只看自己={false} 缺={{总数:3,行:缺行}}/></>,
        topic:<><TalkKindSwitch 当前="topic"/><BoardTopics 数={{总数:3,页:1,行:主题行}} 范围="all" 状态=""/></>,
        data:<ProjectNowView 数={现在} 本位币="CNY" 单人={false} 概况={{概况:概,预警,分布}} 客户={客户}/>,
        period:<ProjectPeriodView 数={一段} 本位币="CNY" 口径="本月" 单人={false}/>,
      }[o.页];
      root().render(<AntdConfig><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <DataShell view={o.页==='period'?'本月':'现在'} 项目 页签={o.页==='topic'?'talk':o.页==='period'?'data':o.页} 选人={{选项:[{value:'u1',label:'小王'}],当前:''}}>{页}</DataShell>
      </BusinessProvider></App></AntdConfig>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

type 坏 = { 选择器: string; 比值: number; 字: string };

async function 开暗(width: number, 页: string) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://dark.test/**", async r => {
    if (r.request().url().endsWith("/geo/world-chn.json")) return r.fulfill({ contentType: "application/json", body: fs.readFileSync(path.resolve("public/geo/world-chn.json")) });
    return r.fulfill({ contentType: "text/html", body: `<!doctype html><html data-mode="dark"><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0;background:var(--workbench)}</style><div class='has-ai-fab'><main class='main app-content'><div id='root'></div></main></div></html>` });
  });
  await page.goto("http://dark.test/overview");
  // 同 layout.tsx：globals → antd-dark → dark
  for (const f of ["globals.css", "antd-dark.css", "dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  await page.addStyleTag({ content: ".app-content{display:block;margin-left:220px;padding:22px 26px}" });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(o => (window as unknown as { __画: (o: object) => void }).__画(o), { 页 });
  await page.locator(".app-content > *").first().waitFor();
  await page.waitForTimeout(页 === "data" ? 1500 : 500); // 地图 / 图表拉好
  return { page, errors, close: () => ctx.close() };
}

/** 页内量：返回对比度不到 4.5 的文字节点。装饰性白名单：无（目前没有需要豁免的节点） */
async function 量(page: Page): Promise<坏[]> {
  return page.evaluate(() => {
    // 计算值只会是 rgb()/rgba()（含 / 写法）或 color(srgb r g b / a)（color-mix 的结果，分量 0..1）
    const 取 = (css: string): [number, number, number, number] => {
      const 数 = (css.match(/-?\d*\.?\d+(?:e-?\d+)?%?/g) ?? []);
      if (/^transparent$/.test(css)) return [0, 0, 0, 0];
      const 值 = (x: string) => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x));
      if (css.startsWith("color(")) {
        const [r = "0", g = "0", b = "0", a] = 数; return [值(r) * 255, 值(g) * 255, 值(b) * 255, a === undefined ? 1 : 值(a)];
      }
      const [r = "0", g = "0", b = "0", a] = 数; return [parseFloat(r), parseFloat(g), parseFloat(b), a === undefined ? 1 : 值(a)];
    };
    const 叠 = (前: number[], 后: number[]) => { const a = 前[3]; return [前[0] * a + 后[0] * (1 - a), 前[1] * a + 后[1] * (1 - a), 前[2] * a + 后[2] * (1 - a), 1]; };
    const 亮 = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const 比 = (a: number[], b: number[]) => { const x = 亮(a), y = 亮(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const 名 = (e: Element) => {
      const 段: string[] = [];
      for (let n: Element | null = e; n && n !== document.body && 段.length < 4; n = n.parentElement) {
        const c = [...n.classList].filter(x => !/^css-|^ant-.*-css-var/.test(x)).slice(0, 2).map(x => "." + x).join("");
        段.unshift(n.tagName.toLowerCase() + c);
      }
      return 段.join(" > ");
    };
    const 底色 = (e: Element): number[] => {
      const 层: number[][] = [];
      for (let n: Element | null = e; n; n = n.parentElement) {
        const bg = getComputedStyle(n).backgroundColor; const c = 取(bg);
        if (c[3] > 0) { 层.push(c); if (c[3] >= 1) break; }
      }
      let 底 = [15, 17, 21, 1]; // 兜底：--workbench
      const wb = 取(getComputedStyle(document.documentElement).getPropertyValue("--workbench").trim() || "#0f1115"); if (wb[3] > 0) 底 = wb;
      if (层.length && 层[层.length - 1][3] >= 1) 底 = 层.pop()!;
      while (层.length) 底 = 叠(层.pop()!, 底);
      return 底;
    };
    const 出: { 选择器: string; 比值: number; 字: string }[] = [];
    const seen = new Set<string>();
    const w = document.createTreeWalker(document.getElementById("root")!, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) {
      const 字 = (t.textContent ?? "").trim(); if (!字) continue;
      const e = t.parentElement!; if (e.closest("svg, script, style, canvas")) { /* svg 文字仍量 */ if (!e.closest("svg")) continue; }
      const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none") continue;
      const r = document.createRange(); r.selectNodeContents(t); const b = r.getBoundingClientRect(); if (b.width < 1 || b.height < 1) continue;
      let op = 1; for (let n: Element | null = e; n; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
      const 底 = 底色(e);
      const fg0 = 取(s.color); const fg = 叠([fg0[0], fg0[1], fg0[2], fg0[3] * op], 底);
      const v = 比(fg, 底);
      if (v < 4.5) {
        const k = 名(e) + "|" + v.toFixed(2); if (seen.has(k)) continue; seen.add(k);
        出.push({ 选择器: 名(e), 比值: Math.round(v * 100) / 100, 字: 字.slice(0, 14) });
      }
    }
    return 出;
  });
}

/** 占位字（placeholder）不在文字节点里：单独量 ::placeholder 的色 */
async function 量占位(page: Page): Promise<坏[]> {
  return page.evaluate(() => {
    const 数 = (css: string) => (css.match(/-?\d*\.?\d+(?:e-?\d+)?%?/g) ?? []).map(x => (x.endsWith("%") ? parseFloat(x) / 100 : parseFloat(x)));
    const 取 = (css: string) => { const n = 数(css); return css.startsWith("color(") ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1]; };
    const 亮 = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const 出: { 选择器: string; 比值: number; 字: string }[] = [];
    for (const e of document.querySelectorAll<HTMLElement>("input[placeholder], textarea[placeholder]")) {
      if (!e.offsetParent || (e as HTMLInputElement).value) continue;
      const fg = 取(getComputedStyle(e, "::placeholder").color);
      let 底 = [23, 26, 31, 1];
      for (let n: Element | null = e; n; n = n.parentElement) { const c = 取(getComputedStyle(n).backgroundColor); if (c[3] >= 1) { 底 = c; break; } }
      const a = fg[3]; const m = [0, 1, 2].map(i => fg[i] * a + 底[i] * (1 - a));
      const x = 亮(m), y = 亮(底); const v = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      if (v < 4.5) 出.push({ 选择器: `${e.tagName.toLowerCase()}[placeholder] ::placeholder`, 比值: Math.round(v * 100) / 100, 字: e.getAttribute("placeholder")!.slice(0, 14) });
    }
    return 出;
  });
}

const 页们 = [["todo", "任务"], ["block", "卡点"], ["talk", "沟通"], ["topic", "沟通·主题"], ["data", "数据·现在"], ["period", "数据·本月"], ["empty-todo", "空·任务"], ["empty-block", "空·卡点"], ["empty-talk", "空·沟通"], ["empty-topic", "空·主题"], ["empty-data", "空·数据"]] as const;
for (const w of [1024, 1280, 1366]) for (const [页, 叫] of 页们) {
  it(`暗色 ${w} · ${叫}：可见文字对比度都 >= 4.5`, async () => {
    const { page, errors, close } = await 开暗(w, 页);
    try {
      if (页 === "todo") { // 回收提醒点开第一个节点，点「记一条沟通」长出小表单（占位字、下拉、日期框都出来）
        await page.locator(".ov-rc-head").first().click(); await page.locator(".ov-rc-log").first().click(); await page.locator(".ov-rc-form").first().waitFor(); await page.waitForTimeout(1200);
      }
      const 坏们 = [...await 量(page), ...await 量占位(page)];
      if (坏们.length) console.log(`[D-49 ${w} ${叫}]\n` + 坏们.map(x => `  ${x.比值}  ${x.选择器}  「${x.字}」`).join("\n"));
      expect(errors).toEqual([]);
      expect(坏们).toEqual([]);
    } finally { await close(); }
  }, 60_000);
}

it.each([["talk", 1440], ["talk", 390], ["data", 1440], ["data", 390]] as const)("纸上不套灰框（UI-1226 看图修）：%s %i 暗色，整块底透明；图表里没有白网格线", async (页名, 宽) => {
  const { page, errors, close } = await 开暗(宽, 页名);
  try {
    await page.evaluate(() => document.querySelector(".has-ai-fab")!.classList.add("shell"));
    await page.addStyleTag({ content: fs.readFileSync(path.resolve("src/packs/board/ui/overview/review-cards.css"), "utf8") });
    const r = await page.evaluate(() => {
      const 有底 = [...document.querySelectorAll(".data-shell-body :is(.rtalk-bar, .fdots, .btodo-list, .rv-sheet, .rkpi-i)")]
        .filter((e) => !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(getComputedStyle(e).backgroundColor)).map((e) => e.className);
      // 画布上连着 60 像素以上的近白竖线 = 网格线带了浅色原色
      let 白线 = 0;
      for (const c of document.querySelectorAll("canvas")) {
        const { width: w, height: h } = c; if (!w || !h) continue;
        const d = c.getContext("2d")!.getImageData(0, 0, w, h).data;
        for (let x = 0; x < w; x++) for (let y = 0, 连 = 0; y < h; y++) {
          const i = (y * w + x) * 4;
          连 = d[i + 3]! > 200 && d[i]! > 200 && d[i + 1]! > 200 && d[i + 2]! > 200 ? 连 + 1 : 0;
          if (连 === 60) 白线++;
        }
      }
      return { 块: document.querySelectorAll(".data-shell-body :is(.rtalk-bar, .rv-sheet)").length, 画布: document.querySelectorAll("canvas").length, 有底, 白线 };
    });
    expect(r.块, JSON.stringify(r)).toBeGreaterThan(0);
    expect(r.有底).toEqual([]);
    expect(r.白线).toBe(0);
    if (页名 === "data") expect(r.画布).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await close(); }
});

it("图表文字（canvas 里量不到像素）：它读的主题 token 对面板底 >= 4.5（暗色）", async () => {
  const { page, close } = await 开暗(1280, "todo");
  try {
    const r = await page.evaluate(() => {
      const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const 读 = (k: string) => { const css = getComputedStyle(document.documentElement).getPropertyValue(k).trim(); cv.fillStyle = css; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
      const 亮 = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const 比 = (a: number[], b: number[]) => { const x = 亮(a), y = 亮(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const 底 = 读("--panel");
      // 轴字 / 柱端数字 / 地图图例字 = --text-muted；提示框、地图提示字 = --ink-soft（提示框底 --panel）
      return Object.fromEntries(["--text-muted", "--ink-soft", "--ink"].map(k => [k, Math.round(比(读(k), 底) * 100) / 100]));
    });
    for (const [k, v] of Object.entries(r)) expect(v, k).toBeGreaterThanOrEqual(4.5);
  } finally { await close(); }
});
