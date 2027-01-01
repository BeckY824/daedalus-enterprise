/**
 * T-0919 甲包：复盘（四个页签各档）、渠道（看板 / 列表 / 抽屉）、教练台、教练预览、能力矩阵、话术库按「一张纸」画（12-25 一轮审看、UI-1226）。
 *   每屏量：模块＝白玻璃（12-26 用户：全站一样），1px --glass-line 细边、圆角 --r-card、--glass 底、--glass-shadow；块与块之间 10；块里没有第二层带边的框、没有蓝框；
 *   电脑宽筛选控件和分段都是 32 高（T-0911）；390 / 1024 / 1280 / 1440、深色、左栏收窄、AI 面板开着都不横滚
 * 看样子：ROUND_SHOT=<目录> 时每屏存一张。数据全是编造的，时间写死在过去、不跟今天走
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import { 导出名 } from "./helpers/action-stubs";
import { 读全局样式, 读样式文件 } from "./css-read";

const 区 = path.resolve("src/packs");
const 页目录 = ["board/ui/overview", "channels/ui", "coach/ui/coach-desk", "coach/ui/coach-preview", "coach/ui/skill-score", "coach/ui/script-library"];
let browser: Browser, 包: string;

const 桩: Plugin = { name: "round-blocks", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,scroll,replace,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);export const notFound=()=>{throw new Error('404')};");
  stub(/CustomerWorldMap$/, "export default function M(){return null}");
  stub(/^@\/lib\/auth$/, "export const requireUser=async()=>({id:'u1',role:'ADMIN'});");
  stub(/skill-score-db$/, "export const 读能力矩阵=async()=>window.__矩阵;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  // "use server" 的文件一律空跑；要特别返回值的几个单写
  b.onLoad({ filter: /[\\/]src[\\/].*\.tsx?$/ }, (a) => {
    const 源 = fs.readFileSync(a.path, "utf8");
    if (!/^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(源)) return undefined;
    const 特: Record<string, string> = { 读待确认录音: "async()=>window.__待确认??[]", 查演示数据状态: "async()=>({可灌:false,可清:false})", listChannelInvests: "async()=>({ok:true,能录:true,rows:[{id:'v1',amount:120000,currency:'CNY',date:'2000-01-05T00:00:00.000Z',userName:'编造甲',remark:'展位费'}]})" };
    return { contents: 导出名(源).filter((n) => n !== "default").map((n) => `export const ${n}=${特[n] ?? "async()=>null"};`).join("\n"), loader: "js" };
  });
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import DataShell from '@/packs/board/ui/overview/DataShell';import BoardTodos from '@/packs/board/ui/overview/BoardTodos';import BoardTalks from '@/packs/board/ui/overview/BoardTalks';
    import BoardTopics from '@/packs/board/ui/overview/BoardTopics';import BoardEffTalk from '@/packs/board/ui/overview/BoardEffTalk';import BoardBlockers from '@/packs/board/ui/overview/BoardBlockers';
    import {ProjectNowView,ProjectPeriodView} from '@/packs/board/ui/overview/ProjectStatsView';import {项目漏斗of} from '@/packs/board/ui/overview/funnel';import {阶段们,节点们} from '@/lib/project-core/nodes';
    import ChannelsView from '@/packs/channels/ui/ChannelsView';
    import CoachDeskView from '@/packs/coach/ui/coach-desk/CoachDeskView';import CoachPreviewView from '@/packs/coach/ui/coach-preview/CoachPreviewView';import SkillScorePage from '@/app/(app)/skill-score/page';
    import ScriptLibraryView from '@/packs/coach/ui/script-library/ScriptLibraryView';import ScriptRolesCard from '@/packs/coach/ui/script-library/ScriptRolesCard';import StarTabs from '@/packs/coach/ui/script-library/StarTabs';import { PageHead } from '@/components/ui';
    import StarPending from '@/packs/coach/ui/script-library/StarPending';import NoScriptAccess from '@/packs/coach/ui/script-library/NoScriptAccess';import SlotSkeleton from '@/components/SlotSkeleton';
    const 长='编造的超长名字智能装备系统集成有限公司华东区域项目', 日='2000-01-01T01:00:00.000Z';
    const 列=(n,f)=>Array.from({length:n},(_,i)=>f(i));
    const 待办=(n)=>列(n,i=>({key:'task:'+i,kind:'task',id:''+i,时间:日,明确钟点:true,内容:'第'+i+'条：'+长+'的报价确认',customerId:'c'+i,customerName:'客户'+i,projectName:i%2?'项目'+i:长,ownerId:'u1',ownerName:'编造甲',组:i%2?'今天':'逾期',去:'/projects/p'+i}));
    const 计={overdue:2,today:1,week:1,all:6};
    const 沟通行=(i)=>({id:'f'+i,时间:'2000-01-0'+(9-i)+'T09:00:00.000Z',projectId:'p'+i,项目:i?'项目'+i:长,节点:'潜客培育',客户:'客户'+i,方式:'线下拜访',标题:'标题'+i,内容:'聊了'+长,负责人:'编造甲',发起:null,编号:null,附件:i});
    const 缺={总数:7,行:列(5,i=>({id:'q'+i,名:'没沟通的项目'+i,客户:'客户',节点:'潜客培育',负责人:'编造乙',建于:日}))};
    const 卡=(i,status)=>({id:'b'+i,code:'BLK-'+i,title:'',有标题:false,projectId:'p'+i,项目:'项目'+i+长,followUpId:'f'+i,phase:'订单',type:'重要卡点',impact:'可能丢单',status,description:'说明'+长,reason:'价格',阻碍:'价格',发布人:'编造甲',creatorName:'编造甲',认领:[],流转:[],createdAt:日,resolvedAt:null,原因们:[{id:'r1',name:'价格',status:'启用'}],resourceRequest:null,solution:null,result:null,进度:{完成:0,共:0},能:{认领:true,完成:false,最后一个:false,删:true}});
    const 栏={待接受:列(3,i=>卡(i,'待接受')),处理中:[卡(8,'处理中')],已解决:[]};
    const 现在={阶段:[{phase:'线索',count:123,amount:0},{phase:'商机',count:88,amount:9876543},{phase:'订单',count:33,amount:12345678}],节点:阶段们.flatMap(p=>节点们[p].map((node,i)=>({phase:p,node,count:i+1,amount:1000*i}))),
      结局:[{result:'线索流失',count:2},{result:'丢单',count:1},{result:'交付结清',count:5},{result:'异常状态',count:1}],公海:2,外币:0,待核:{商机:0,订单:0},漏斗:项目漏斗of([...Array(12)].map(()=>({phase:'线索',result:null}))),
      按人:列(3,i=>({id:'u'+i,name:'编造'+i,线索:4,商机:3,订单:1,商机金额:98765,订单金额:12345})),线索节点:节点们['线索'].map((node,i)=>({node,count:i+2,流失:i,判无效:0,退回公海:0})),线索转商机:5};
    const 概况={概况:{在跟:123456,逾期任务:3456,未解决卡点:9,已回款:12345678912,待回款:98765432109,外币项目:0,将回公海:12},预警:[{id:'w0',名:'要回公海的项目'+长,节点:'潜客培育',负责人:'编造甲',回收日:'2000-01-05'}],分布:{总数:9,按主体:[{主体:'客户',数:5}],按状态:[]}};
    const 客户分布={总数:30,按国家:[{名:'甲国',数:20},{名:'乙国',数:8}],全部国家:[{名:'甲国',数:20}],未填国家:2,按业务线:[{名:'内贸',数:20},{名:'外贸',数:10}]};
    const 一段={合计:{新建:6,转商机:4,转订单:2,成功交付:3,交付金额:23456789,线索流失:1,丢单:1,异常状态:2},trend:列(6,i=>({label:'1-'+(i+1),新建:i,转商机:i%2,转订单:0,成功交付:1})),按人:列(2,i=>({id:'u'+i,name:'编造'+i,新建:3,转商机:2,转订单:1,成功交付:1,交付金额:2345,没成:1})),外币:0,漏斗:现在.漏斗,线索节点:现在.线索节点,线索转商机:4};
    const 格=(a,b)=>({有效:a,无效:b,转走:1}), 周们=列(4,i=>({起:'2000-01-0'+(i+1),标:'1-'+(i+1),始:new Date(日),止:new Date(日)}));
    const 有效={周们,人们:列(3,i=>({id:'u'+i,名:'编造'+i,组:i?'一组':'',各周:周们.map((_,j)=>格(j,1)),合计:格(6,4)})),周合计:周们.map((_,j)=>格(j*3,3)),合计:格(18,12),组选项:[{value:'g1',label:'一组'},{value:'g2',label:'二组'}],当前组:''};
    const 钻={数:{总数:2,页:1,行:列(2,i=>({id:'k'+i,时间:'2000-01-02 0'+(i+1)+':05',客户id:'c1',客户:'客户'+i,方式:'电话',内容:长,无效原因:i?'字数不够':null}))},人:'u1',哪周:'',状态:''};
    const 选人={选项:[{value:'u1',label:'编造甲'}],当前:'',我:'u1'}, 批次={当前:'',选项:[{value:'',label:'全部批次'}]};
    const 复盘=(页签,里,view='现在')=><DataShell view={view} 项目 页签={页签} 选人={选人} 批次={页签==='data'?批次:undefined}>{里}</DataShell>;
    const 统=(i)=>({关联线索:1234+i,已流失:12,有效线索:199,已判定:200,关联商机:234,关联订单:123,关联项目:1567,累计成交:[{币种:'CNY',合计:12345678}],累计成交待核:0,当前投入:[{币种:'CNY',合计:2345678}],产出比:5.26,产出比说明:null,累计运营天数:365,线索转商机:{分子:1,分母:40,比例:0.1234},商机转订单:{分子:0,分母:0,比例:null}});
    const 渠行=(i)=>({id:'c'+i,name:'渠道'+i+'编造合作渠道',phone:null,remark:'备注',active:true,attr:'公域引流',platform:'平台甲',mainId:'m1',strategies:[],endDate:null,createdAt:日,updatedAt:日,createdByName:'编造甲',channelOwnerId:'u1',channelOwnerName:'编造甲',统计:统(i),客户数:0,投入数:0,项目数:0});
    const 渠道=(rows)=>{const 数=()=>Object.fromEntries(rows.map(r=>[r.id,{线索:1234,已判定:200,有效:199,商机:234,订单:123,成交:[{币种:'CNY',合计:12345678}],投入:[{币种:'CNY',合计:2345678}],起线索:1234,起有效:199,起转商机:234,起有效转商机:234}]));
      return <ChannelsView rows={rows} users={[{id:'u1',name:'编造甲',email:'a',role:'SALES',active:true}]} 属性选项={['公域引流']} 能管 能录 看板底数={{本月:数(),本季:数(),全部:数()}} 公海={null} 两层 主渠道们={rows.length?[{id:'m1',name:'平台甲',active:true,allowSub:true,attr:null,ownerId:null,owner:null}]:[]}/>};
    const 教练=(n)=>({取数时刻:日,配置:{甲:{开:true}},行们:列(n,i=>({id:'u'+i,名:'编造'+i,来源:'直属',在推数:3,命中项目数:i?0:1,卡点:i?null:{项目id:'p',项目名:'项目',标题:长,类型:'重要',影响:'',时限:''},下一步:{项目名:'项目',文字:'回访'+长,时间:日},项目们:[{id:'p'+i,名:'项目'+长,节点:'潜客培育',命中:i?[]:[{规则:'甲',理由:'超过 7 天没有沟通'}],能发主题:true,下一步:{文字:'回访',时间:日}}]}))});
    const 分={cognition:4,expertise:3,relationship:5,negotiation:2,execution:4};
    const 矩阵=(n)=>({本人无分:false,月:'2000-01',现月:'2000-01',当月:true,只看自己:false,视图中:false,参与方:{上级评:true,自评:true,上级比例:70},比例:{上级:70,自评:30},行们:列(n,i=>({id:'u'+i,名:'编造'+i,来源:'直属',套:{来源:'公司默认',版本:1,权重:{cognition:20,expertise:20,relationship:20,negotiation:20,execution:20}},套可显示:true,格子:分,本月按:'上级评 70% + 自评 30%',合计:78.5,仅:null,上级:{分,打分人:'编造主管',于:日,次:1,不计入:false},自评:null,上级分待自评:false,自评已锁:false,无人能打:false,能:{上级:true,自评:i===0}}))});
    const 场景们=[{id:'s1',name:'开场',preset:true,sortOrder:0,在用:true}];
    const 话术=(n)=>列(n,i=>({id:'t'+i,title:'编造话术'+i+(i?'':长),body:'正文'+长,sceneId:'s1',bizLine:'通用',场景名:'开场',来源:'手写',createdById:'u1',创建人:'编造甲',updatedAt:日,来源录音:null,能改:true}));
    const 库=(里)=><div className="wmod-page">{里}</div>;
    const 名单=<ScriptRolesCard 可选={[{键:'a',名:'总管理'},{键:'b',名:'销售管理'}]} 当前={['a']}/>;
    const 库视=(n)=>库(<>{名单}<StarTabs 当前="library"/><ScriptLibraryView 行们={话术(n)} 场景们={场景们} 条件={{q:'',scene:''}} 能写 默认业务线={null} 能管场景/></>);
    const 屏={
      任务看板:()=>复盘('todo',<BoardTodos 数={{计数:计,总数:6,页:1,行:[]}} 看板={{计数:计,列:{overdue:{总数:2,行:待办(2)},today:{总数:1,行:待办(1)},later:{总数:0,行:[]}}}} 布局="board" 卡="all" 只看自己={false} 看全员 回收={{开:false,条:[],总数:0}}/>),
      任务列表:()=>复盘('todo',<BoardTodos 数={{计数:计,总数:2,页:1,行:待办(2)}} 布局="list" 卡="overdue" 只看自己={false} 看全员/>),
      任务空:()=>复盘('todo',<BoardTodos 数={{计数:{overdue:0,today:0,week:0,all:0},总数:0,页:1,行:[]}} 布局="list" 卡="all" 只看自己={false} 看全员/>),
      卡点看板:()=>复盘('block',<BoardBlockers 开 全部 能管 栏={栏} 已解决共={0} 统计={{未解决:4,已解决:0,按影响:[{名:'可能丢单',数:4}],按原因:[{名:'价格',数:4,状态:'启用'}]}} 项目们={[]} 原因们={[]} 筛={{}}/>),
      卡点空:()=>复盘('block',<BoardBlockers 开 全部 能管 栏={{待接受:[],处理中:[],已解决:[]}} 已解决共={0} 统计={{未解决:0,已解决:0,按影响:[],按原因:[]}} 项目们={[]} 原因们={[]} 筛={{}}/>),
      沟通:()=>复盘('talk',<BoardTalks 数={{总数:3,页:1,行:列(3,沟通行)}} 段="all" 方式="" 只看自己={false} 有主题 缺={缺}/>),
      主题:()=>复盘('talk',<BoardTopics 数={{总数:2,页:1,行:列(2,i=>({id:'t'+i,时间:日,projectId:'p'+i,项目:'项目'+i,节点:'线索验证',状态:i?'已回复':'待回复',标题:'主题'+长,发起人:'编造教练',身份:'销售教练',回复数:i}))}} 范围="all" 状态=""/>),
      有效沟通:()=>复盘('talk',<BoardEffTalk 数={有效} 周数={4} 钻={钻}/>),
      数据现在:()=>复盘('data',<ProjectNowView 数={现在} 本位币="CNY" 单人={false} 概况={概况} 客户={客户分布}/>),
      数据本月:()=>复盘('data',<ProjectPeriodView 数={一段} 本位币="CNY" 口径="2000 年 1 月" 单人={false}/>,'本月'),
      渠道:()=>渠道(列(3,渠行)), 渠道空:()=>渠道([]),
      教练台:()=><CoachDeskView 数据={教练(3)}/>, 教练台空:()=><CoachDeskView 数据={教练(0)}/>,
      教练预览:()=><CoachPreviewView/>,
      能力矩阵:async()=>{window.__矩阵=矩阵(3);return SkillScorePage({searchParams:Promise.resolve({})})}, 能力矩阵空:async()=>{window.__矩阵=矩阵(0);return SkillScorePage({searchParams:Promise.resolve({})})},
      话术库:()=>库视(3), 话术库空:()=>库视(0),
      待确认:()=>{window.__待确认=[{id:'s1',attachmentId:'a1',录音名:'编造录音'+长,提名人:'编造甲',理由:'讲得清楚',提名于:日,客户:'客户甲',默认业务线:null,进度:{我能确认:true},能撤销:true},{id:'s2',attachmentId:'a2',录音名:'编造录音二',提名人:'编造乙',理由:null,提名于:日,客户:'客户乙',默认业务线:null,进度:{我能确认:false},能撤销:false}];return 库(<><PageHead title="话术库"/><StarTabs 当前="pending"/><StarPending 场景们={场景们} 视图中={false}/></>)},
      没权限:()=><NoScriptAccess/>, 骨架:()=><SlotSkeleton/>,
    };
    window.__画=async(名)=>{const 里=await 屏[名]();createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}><我Provider value={{id:'u1',name:'编造甲'}}>{里}</我Provider></BusinessProvider></App></ConfigProvider>)};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], loader: { ".css": "empty" }, logLevel: "error" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 180_000);
afterAll(async () => { await browser?.close(); });

const 页样式 = () => 页目录.flatMap((d) => fs.readdirSync(path.join(区, d)).filter((f) => f.endsWith(".css")).map((f) => fs.readFileSync(path.join(区, d, f), "utf8"))).join("\n");
type 样 = { 窄栏?: boolean; 面板?: boolean; 深?: boolean };
async function 开(名: string, w: number, o: 样 = {}, 查 = ""): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 1000 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(6000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  // 壳同 AppShell：.shell > .rail + .main.app-content（+ .dock）
  await page.route("http://round.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html${o.深 ? ' data-mode="dark"' : ""}><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div class="shell has-ai-fab${o.窄栏 ? " rail-mini" : ""}${o.面板 ? " shell-dock-open" : ""}"><aside class="rail 桌"></aside><main class="main app-content"><div id="root"></div></main>${o.面板 ? '<aside class="dock"></aside>' : ""}</div></html>` }));
  await page.goto(`http://round.test/page${查}`);
  await page.addStyleTag({ content: 读全局样式() });
  for (const f of ["dark.css", "antd-dark.css"]) await page.addStyleTag({ content: 读样式文件(f) });
  await page.addStyleTag({ content: 页样式() });
  await page.addStyleTag({ content: w >= 768 ? ".app-content{padding:22px 26px}" : ".rail{display:none!important}" });
  await page.addScriptTag({ content: 包 });
  await page.evaluate((x) => (window as unknown as { __画: (x: string) => Promise<void> }).__画(x), 名);
  await page.locator("#root *").first().waitFor();
  await page.waitForTimeout(350);
  return { page, errors };
}
const 存图 = async (page: Page, 名: string) => { if (process.env.ROUND_SHOT) await page.screenshot({ path: `${process.env.ROUND_SHOT}/${名}.png`, fullPage: true }); };

/** 漏斗条是数据的颜色；选中项（教练预览的钮和小块）新样子只描边，不算蓝框；选中页码的蓝边是 antd 自带的，全站在 24-focus.css（T-0901）一处去，这里都不算。
 *  一屏里不该有的东西：带边的大框（输入、按钮、下拉除外）、蓝边、不是 10 的块间距、不是 32 高的筛选控件 */
const 量 = (page: Page, 电脑: boolean) => page.evaluate((电脑) => {
  const 看得见 = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const 名 = (e: Element) => `${e.tagName.toLowerCase()}.${String((e as HTMLElement).className).trim().split(/\s+/).join(".")}`;
  const 主 = document.querySelector(".main")!;
  const 全 = [...主.querySelectorAll<HTMLElement>("*")].filter(看得见);
  const 白 = (() => { const d = document.createElement("i"); d.style.background = "var(--shell-card-bg)"; 主.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; })();
  // 按国家（地图 + 榜单）和按业务线是同一张玻璃卡（图表丙）：外层算块，里面两节不算
  const 合卡 = ".rkpi-pair:has(> .btodo-list > .cmap)";
  const 块们 = 全.filter((e) => e.matches(`.wmod, .btodo-list:not(${合卡} > *), ${合卡}, .rbk-card, .rb-mod-card, .chan-dash-cell, .chan-dash-nums, .chan-dash-k, .rkpi-i, .btodo-wrap > .btodo-notice`));
  const 控件 = "input, textarea, button, .ant-btn, .ant-input-affix-wrapper, .ant-select, .ant-picker, .ant-tag, .chan-dash-q, .ant-pagination *, .ant-checkbox *, .ant-input-number";
  // 12-26 用户：模块＝白玻璃，全站一样。套在模块里的、直接写在页上的不画边不带影（透明，或 --card-sub 浅底 + --r-inner）
  const 壳 = (!!主.querySelector(".page-head") && !!主.querySelector(".list-wmod, .wmod-page")) || !!主.querySelector(".slot-skel.wmod-page"); // 骨架屏也铺在纸上
  const 变 = (k: string, v: string) => { const d = document.createElement("i"); d.style.setProperty(k, v); 主.append(d); const r = getComputedStyle(d).getPropertyValue(k); d.remove(); return r; };
  const 浅 = 变("background-color", "var(--card-sub)"), 圆 = 变("border-top-left-radius", "var(--r-inner)");
  const 透 = "rgba(0, 0, 0, 0)";
  // 复盘「数据」的分块是玻璃卡（29-glass-card.css，定稿图）：不算多余的框，但边、圆角要对得上公用那一套
  const 玻璃 = (e: Element) => e.matches(".data-shell-body .rv-sheet :is(.btodo-list, .rv-blk, .proc-g), .data-shell-body .rv-sheet > .kit-sec");
  const 样子 = [["border-top-width", "1px", "1px"], ["border-top-style", "solid", "solid"], ["border-top-color", "var(--glass-line)"], ["border-top-left-radius", "var(--r-card)"], ["box-shadow", "var(--glass-shadow)"], ["background-image", "var(--glass)"]].map(([k, v, 定]) => [k!, 定 ?? 变(k!, v!)] as const);
  const 间隔 = parseFloat(变("width", "var(--shell-card-gap)"));
  const 模块们 = [...new Set([...块们, ...全.filter((e) => 玻璃(e) && !e.matches(`${合卡} > *`))])];
  // 最外层：.wmod、玻璃卡，以及自己画了边或影的块，都得是那一个样子；直接写在页上的平块照旧
  const 最外 = (e: Element) => { if (!模块们.includes(e as HTMLElement) || 模块们.some((o) => o !== e && o.contains(e))) return false; const c = getComputedStyle(e); return e.matches(".wmod") || 玻璃(e) || parseFloat(c.borderTopWidth) > 0 || c.boxShadow !== "none"; };
  const 坏块 = 模块们.flatMap((e) => {
    const c = getComputedStyle(e);
    if (最外(e)) {
      const 差 = 样子.filter(([k, v]) => c.getPropertyValue(k) !== v).map(([k]) => `${k}=${c.getPropertyValue(k)}`);
      if (["Right", "Bottom", "Left"].some((s) => c.getPropertyValue(`border-${s.toLowerCase()}-width`) !== "1px")) 差.push("四边不齐");
      return 差.length ? [`${名(e)} ${差.join(" ")}`] : [];
    }
    return parseFloat(c.borderTopWidth) || parseFloat(c.borderLeftWidth) || c.boxShadow !== "none" || !(c.backgroundColor === 透 || (c.backgroundColor === 浅 && c.borderTopLeftRadius === 圆)) ? [`里层 ${名(e)} ${c.borderTopWidth} ${c.borderTopLeftRadius} ${c.boxShadow} ${c.backgroundColor}`] : [];
  });
  const 带框 = 全.filter((e) => { if (最外(e) || e.matches(控件) || e.matches(".dl-card") /* 列表卡单独按卡样查 */ || e.matches(".pfun-bar") /* 漏斗的填色条是数，不是框 */ || e.closest(".ant-select, .ant-btn, .ant-segmented")) return false; const c = getComputedStyle(e), r = e.getBoundingClientRect(); return ["Top", "Right", "Bottom", "Left"].every((s) => parseFloat(c.getPropertyValue(`border-${s.toLowerCase()}-width`)) >= 1 && !/rgba\(.*, 0\)|transparent/.test(c.getPropertyValue(`border-${s.toLowerCase()}-color`))) && r.width > 100 && r.height > 30; }).map(名);
  // 手机列表卡（12-26 用户：不框套框）：在模块里的不画边和底、条间一条细线；不在模块里的照旧白底细边框
  const 卡样 = [变("border-top-color", "var(--line-soft)"), 变("background-color", "var(--panel)"), 变("border-top-left-radius", "var(--r-mod)")];
  const 坏卡 = 全.filter((e) => e.matches(".dl-card")).flatMap((e) => {
    const c = getComputedStyle(e), 宽 = ["Top", "Right", "Bottom", "Left"].map((s) => c.getPropertyValue(`border-${s.toLowerCase()}-width`)).join(" ");
    const 好 = e.closest(".wmod, .set-sec")
      ? c.backgroundColor === "rgba(0, 0, 0, 0)" && (e.previousElementSibling ? 宽 === "1px 0px 0px 0px" && c.borderTopColor === 卡样[0] : 宽 === "0px 0px 0px 0px")
      : 宽 === "1px 1px 1px 1px" && c.borderTopColor === 卡样[0] && c.backgroundColor === 卡样[1] && c.borderTopLeftRadius === 卡样[2];
    return 好 ? [] : [`${名(e)} ${宽} ${c.borderTopColor} ${c.backgroundColor}`];
  });
  const 蓝 = ["--brand-line", "--brand"].map((v) => { const d = document.createElement("i"); d.style.color = `var(${v})`; 主.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
  const 蓝框 = 全.filter((e) => { const c = getComputedStyle(e); return !e.matches(".ant-btn-primary, .cp-btn.primary, .ant-checkbox-inner, .ant-checkbox, .cp-btn.on, .cp-chip.btn.on, .pfun-bar, .ant-pagination-item-active") && ((parseFloat(c.borderTopWidth) > 0 && parseFloat(c.borderLeftWidth) > 0 && 蓝.includes(c.borderTopColor)) || 蓝.some((x) => c.boxShadow.includes(x))); }).map(名);
  // 上下相邻、左右有重叠的两个最外层块（至少一个是模块；两个都是直接写在页上的分区不算）：中间没有别的字（页头、页签、说明胶囊）时，空是 --shell-card-gap
  const 外块 = 块们.filter((e) => !块们.some((o) => o !== e && o.contains(e)));
  const 间距 = 外块.flatMap((a) => {
    const r = a.getBoundingClientRect();
    const 下 = 外块.map((b) => [b, b.getBoundingClientRect()] as const).filter(([b, q]) => b !== a && q.top >= r.bottom - 1 && q.left < r.right - 1 && q.right > r.left + 1).sort((x, y) => x[1].top - y[1].top)[0];
    if (!下) return [];
    const 空 = Math.round(下[1].top - r.bottom);
    const 夹 = 全.some((e) => !块们.some((o) => o.contains(e) || e.contains(o)) && e.getBoundingClientRect().top >= r.bottom - 1 && e.getBoundingClientRect().bottom <= 下[1].top + 1 && (e.textContent ?? "").trim());
    return 空 === 间隔 || 夹 || 空 > 60 || (!最外(a) && !最外(下[0])) ? [] : [`${名(a)} → ${名(下[0])} = ${空}`];
  });
  const 高 = 电脑 ? 全.filter((e) => e.matches(".ant-segmented, .wmod-bar .ant-select, .wmod-bar .ant-picker, .list-bar .ant-select, .list-bar .ant-btn, .data-shell-who, .btodo-head-r .ant-select") && !e.closest(".ant-select .ant-select")).filter((e) => Math.round(e.getBoundingClientRect().height) !== 32).map((e) => `${名(e)} ${e.getBoundingClientRect().height}`) : [];
  const 正文 = [...主.querySelectorAll<HTMLElement>("*")].filter((e) => 看得见(e) && !e.closest(".page-head") && !e.childElementCount).map((e) => e.textContent ?? "").join("").trim().length; // 没有块的屏：页头之外确实有字
  return { 间隔, 正文, 横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth, 底: getComputedStyle(document.querySelector(".shell")!).backgroundColor, 主底: getComputedStyle(主).backgroundColor, 应主底: 壳 ? 白 : "rgba(0, 0, 0, 0)", 白, 块数: 外块.length, 坏块, 带框: [...new Set(带框)], 坏卡: [...new Set(坏卡)], 蓝框: [...new Set(蓝框)], 间距: [...new Set(间距)], 高: [...new Set(高)] };
}, 电脑);

async function 查一屏(page: Page, w: number, 名: string) {
  const r = await 量(page, w >= 768);
  expect.soft(r, 名).toMatchObject({ 间隔: 10, 坏块: [], 带框: [], 坏卡: [], 蓝框: [], 间距: [], 高: [] });
  // 没权限这类整页只有说明文字的页：这段话自己是一个模块（样子上面量过），标题黑字，里面不再另起一块
  const 说明页 = 名.startsWith("没权限");
  expect.soft(r.主底, `${名} 正文底：有页头的页、说明页和骨架是纸色，其余透出页底`).toBe(说明页 ? r.白 : r.应主底);
  if (说明页) expect.soft(await page.locator(".main .empty-state").evaluate((e) => {
    const i = e.appendChild(document.createElement("i")); i.style.color = "var(--ink)"; const 黑 = getComputedStyle(i).color; i.remove();
    return { 是模块: e.matches(".wmod"), 里层块: e.querySelectorAll(".wmod, .ant-card").length, 标题黑: getComputedStyle(e.querySelector(".empty-state-t")!).color === 黑 };
  }), `${名} 说明是一个模块`).toEqual({ 是模块: true, 里层块: 0, 标题黑: true });
  expect.soft(r.横滚, `${名} 页面不横滚`).toBeLessThanOrEqual(0);
  expect.soft(r.底, `${名} 页底和纸色不同`).not.toBe(r.白);
  if (名.startsWith("骨架")) return; // 整页占位是三条细线
  if (/^(能力矩阵|数据本月)/.test(名)) expect.soft(r.正文, `${名} 直接写在纸上、有正文`).toBeGreaterThan(0);
  else expect.soft(r.块数, `${名} 有内容块`).toBeGreaterThan(0);
}

const 屏们 = ["任务看板", "任务列表", "任务空", "卡点看板", "卡点列表", "卡点空", "沟通", "主题", "有效沟通", "数据现在", "数据本月", "渠道", "渠道空", "教练台", "教练台空", "教练预览", "能力矩阵", "能力矩阵空", "话术库", "话术库空", "待确认", "没权限", "骨架"];
const 主屏 = ["任务看板", "卡点看板", "沟通", "数据现在", "渠道", "教练台", "教练预览", "能力矩阵", "话术库"];
for (const 名 of 屏们) it(`${名}：白玻璃模块、不框套框、间距 10、不横滚`, async () => {
  const 场: [number, 样][] = [390, 1024, 1280, 1440].map((w) => [w, {}]);
  if (主屏.includes(名)) 场.push([1440, { 深: true }], [390, { 深: true }], [1280, { 窄栏: true }], [1440, { 面板: true }]);
  for (const [w, o] of 场) {
    const { page, errors } = await 开(名 === "卡点列表" ? "卡点看板" : 名, w, o, 名 === "卡点列表" ? "?bv=list" : "");
    try {
      const 题 = `${名}-${w}${Object.keys(o).map((k) => `-${k}`).join("")}`;
      await 存图(page, 题);
      await 查一屏(page, w, 题);
      if (名 === "教练预览" && !Object.keys(o).length) for (const [i, 签] of (await page.locator(".cp-tab").allInnerTexts()).entries()) {
        if (!i) continue;
        await page.locator(".cp-tab").nth(i).click();
        await 存图(page, `${题}-${签}`);
        await 查一屏(page, w, `${题}-${签}`);
      }
      if (名 === "渠道") {
        // 手机上是卡片、全列都摆，没有「列」键；电脑是表格，要有
        expect.soft(await page.getByRole("button", { name: "选择要显示的列" }).count(), 题).toBe(w < 768 ? 0 : 1);
        if (w < 768) expect.soft(await page.locator(".dl-card").count(), 题).toBeGreaterThan(0);
        // 筛选条在表格那一块里（T-1179，用户 12-25「应该是放到下面渠道列表里面」），看板在上面
        expect.soft(await page.locator(".dl-parts > .list-wmod").count(), 题).toBe(1);
      }
      expect.soft(errors, 题).toEqual([]);
    } finally { await page.close(); }
  }
}, 120_000);

// 用户 12-25 一轮审看「抽屉设计要改善，不要这种框中框」（UI-1226-丁）：三组改成纸面分组，没有框、没有浅底
for (const w of [390, 1280]) it(`渠道抽屉 ${w}：三组是纸面分组、没有框没有底`, async () => {
  const { page } = await 开("渠道", w);
  try {
    // 依据（用户 12-25 一轮审看）：「详情」钮去掉了，点渠道名开抽屉
    await page.locator(".chan-list button.chan-name").first().click();
    await page.locator(".chan-drawer .kit-sec").nth(2).waitFor();
    await page.waitForTimeout(400);
    if (process.env.ROUND_SHOT) await page.screenshot({ path: `${process.env.ROUND_SHOT}/渠道抽屉-${w}.png` });
    for (const s of await page.locator(".chan-drawer .kit-sec").evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return [c.borderTopWidth, c.backgroundColor]; }))) expect(s).toEqual(["0px", "rgba(0, 0, 0, 0)"]);
  } finally { await page.close(); }
});

it("能力矩阵打分弹窗 390：分段 32 高、不横滚", async () => {
  const { page } = await 开("能力矩阵", 390);
  try {
    await page.getByTestId("skill-score-rate").first().click();
    await page.locator(".ss-edit-row").first().waitFor();
    await page.waitForTimeout(400);
    if (process.env.ROUND_SHOT) await page.screenshot({ path: `${process.env.ROUND_SHOT}/能力矩阵打分-390.png` });
    expect(await page.locator(".ss-edit-row .ant-segmented").first().evaluate((e) => e.getBoundingClientRect().height)).toBe(32);
    expect(await page.locator(".ss-edit-list").evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  } finally { await page.close(); }
});
