/**
 * 企业版「新线索」页 = 项目的线索阶段（2026-10-26 用户：「线索也要去项目里面作为三阶段」）。
 *
 *   阶段="线索"：标题「新线索」、只有列表没有看板切换、按钮「新线索」就地弹建档向导，项目开关锁开（/leads/new 整页 11-15 删了）
 *   开关关（项目页本身）：照旧「项目」、有看板/列表切换、「新建项目」（团队版同样就地弹向导、锁开）
 *   ?new=1 进来（老链接 /leads/new、/projects/new 转过来的）：一进来就弹向导框
 *   Windows 1024 / 1280 / 1366 宽度 + 超长项目名、客户名：页面不横向溢出，新建按钮在可视区、点得中
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-new-leads", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__去.push(u)},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|project-profile-actions$|project-edit-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 回项目邀请=async()=>({ok:true}),批项目入组申请=async()=>({ok:true}),市场复核Action=async()=>({ok:true}),总管理终判Action=async()=>({ok:true}),看板推进预检=async()=>({ok:true,还差:[]}),改项目节点=async()=>({ok:true}),编辑项目=async(...a)=>{(window.__调||=[]).push(['编辑项目',...a]);return {ok:true}},看板补必填料=async()=>({ok:false,error:'x'});export const 补填项目底价=async()=>({ok:true});"));
  stub(/project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const 好=async()=>({ok:true});export const 编辑项目=好,改项目画像Action=好,勾项目交付=好,补填项目底价=好;export const 项目沟通须知=async()=>({ok:false});");
  // 分配那几个 server action：记下调了什么，回成功
  stub(/assign-actions$/, "const 记=(n)=>async(...a)=>{(window.__调||=[]).push([n,...a]);return n==='分配候选人'?{月:'2026-10',人:[]}:n==='我分出去的线索'?[]:n==='批量自动分配'?(window.__批量||{ok:true,结果:[]}):{ok:true,toUserId:'u1',接手人:'王1',已分:1,配额:null,为什么:'按顺序',还原:{原:'u1',待分配:null,公海:null}}};export const 分配线索=记('分配线索'),自动分配线索=记('自动分配线索'),撤销自动分配=async(...a)=>{(window.__调||=[]).push(['撤销自动分配',...a]);return window.__撤销||{ok:true}},批量自动分配=记('批量自动分配'),分配候选人=记('分配候选人'),我分出去的线索=记('我分出去的线索'),项目分配线=async()=>({线:'内贸'}),分配带走的项目=async(...a)=>{(window.__调||=[]).push(['分配带走的项目',...a]);return window.__带走||{项目数:0,项目:[]}};");
  // 卡点面板的 server action：这几条测试不点卡点，回成功就行
  stub(/blocker-actions$/, "const 好=async()=>({ok:true});export const 发布卡点Action=好,认领卡点Action=好,完成卡点Action=好,卡点登记料Action=好,删卡点Action=好,存卡点默认Action=好,存卡点角色开关Action=好,新增原因Action=好,改原因名Action=好,改原因状态Action=好,删原因Action=好,合并原因Action=好;");
  // 「给老客户开项目」挑客户、建项目那几个 server action：这几条测试不点，空着就行
  // window.__搜到：挑得到一位老客户（走「给老客户开项目」整条链看焦点回位）
  stub(/(^|\/)customer-pick$/, "const 甲={id:'c9',name:'老客户甲',附注:null};export const 搜客户=async()=>window.__搜到?[甲]:[],取客户选项=async()=>window.__搜到?甲:null,取客户近况=async()=>window.__搜到?{id:'c9',name:'老客户甲',上次跟进:null,未完成计划:null,未完成计划数:0,contacts:[]}:null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  // 「新增项目」→「新客户」：取向导数据记一笔；向导框本身换成一块写着标题的牌子（向导另有测试）
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>{(window.__调||=[]).push(['取建档数据']);if(window.__慢取档)await new Promise(r=>window.__放取档=r);return {users:[],要下一步:false,企业:null}};");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  // 看板列底「再看」（客户页 actions/customer-board-actions.ts、别处 projects/board-actions.ts）：记下调了什么，等一会儿（看得到加载中）再回 window.__再看；
  // window.__手动 时挂起，由用例按顺序 window.__挂起[i].r(结果) 放回（复现慢请求的时序）
  const 再看码 = (名: string) => `export const ${名}=async(...a)=>{(window.__调||=[]).push(['${名}',...a]);if(window.__手动)return new Promise(r=>(window.__挂起||=[]).push({a,r}));await new Promise(r=>setTimeout(r,400));return window.__再看||{ok:true,行:[],总:0}};`;
  stub(/customer-board-actions$/, 再看码("再看一列"));
  stub(/^\.\/board-actions$/, `${再看码("再看项目页一列")}export const 项目标签筛选项=async()=>({启用:[],停用:[]});`);
  // 向导框换成一个真的 antd 弹框（标题、关掉都照真的走），里面一块写着标题的牌子
  stub(/^next\/dynamic$/, "import React from 'react';import {Modal} from 'antd';export default function d(){return function D(p){return <Modal open={!!p.open} title={p.标题} footer={null} onCancel={p.onClose} afterClose={p.afterClose}>{p.open&&<div className='wizard-stub' data-project={p.项目||''} data-old={(p.老客户&&p.老客户.id)||''}>{p.标题}</div>}</Modal>}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Projects from '@/app/(app)/projects/ProjectsView';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {看板工具位} from '@/components/customer/board-slot';
    window.__去=[];
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    const row=(i,node)=>({id:'p'+i,name:长+i,customerId:'c'+i,customerName:长,ownerId:'u'+(i%2),ownerName:'王'+i,phase:'线索',node,result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1234567,currency:'CNY',updatedAt:new Date().toISOString()});
    const 行=[row(1,'潜客培育'),row(2,'线索验证'),{...row(3,'线索推进'),result:'线索流失'}];
    // 看板五列（11-01 C12 测「→ 还有 N 列」）：每列一张卡
    const 五列=['线索','商机','订单','成功交付','没成'].map((列,i)=>({列,数:1,合计:[],行:[{...row(10+i,'潜客培育'),phase:列==='没成'?'线索':列}]}));
    // 客户页看板每列各自取数（11-12）：第一列 25 个、首屏摆了 20 个，别的列各 1 个
    // 每次画都是新的一屏（新的数组，同服务端换了一屏）；o.数 = 第一列一共几个
    const 造每列列=(数=25)=>[{...五列[0],名:'线索',数,行:Array.from({length:20},(_,i)=>row(100+i,'潜客培育'))},...五列.slice(1).map(c=>({...c}))];
    window.__再看={ok:true,行:Array.from({length:5},(_,i)=>row(120+i,'潜客培育')),总:25};
    // o.工具位：照客户页那样在上面给一条筛选行、右端留一格（components/customer/board-slot.ts），看板的按钮和提示画进去
    window.__画=(阶段,能分,企,o={})=>{if(o.工具位&&!document.getElementById('slot'))document.getElementById('root').insertAdjacentHTML('beforebegin',"<div class='list-bar'><span class='list-bar-gap'></span><div class='list-bar-end' id='slot'></div></div>");return (window.__root||=createRoot(document.getElementById('root'))).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><看板工具位.Provider value={o.工具位?document.getElementById('slot'):undefined}>
      <Projects 行={o.同批?五列.map(c=>c.行[0]):o.每列?[]:o.公海?[{...row(4,'线索推进'),pooled:true,客户在公海:true},{...row(5,'线索推进'),pooled:true}]:o.已分?行.map((r,i)=>i===0?{...r,已分给销售:true,...(o.能转?{能转让:true}:{})}:r):o.下一步?行.map((r,i)=>({...r,能改下一步:i!==0,下一步墙钟:o.下一步空&&i===1?null:[(+r.updatedAt.slice(0,4)+70)+'-12-31 08:30',(+r.updatedAt.slice(0,4)-30)+'-01-01 09:30',(+r.updatedAt.slice(0,4)+70)+'-06-01 08:30'][i]})):o.空?[]:o.只看?行.map((r,i)=>i===0?{...r,只看进度:true,...(o.只看重复?{重复咨询:true}:{})}:r):行} 列={o.每列?造每列列(o.数):o.看板?五列:[]} 每列={o.每列?{}:undefined} 要的页={o.要的页} 总数={o.空?0:o.公海?2:行.length} 页={1} 每页={20} users={o.单人?[{id:'u0',name:'王0',email:'a'}]:[{id:'u0',name:'王0',email:'a'},{id:'u1',name:'王1',email:'b'}]} filters={{keyword:o.搜||'',ownerId:'',pool:'',phase:o.phase||''}} 阶段={阶段?'线索':undefined} 线索分配开着={!!能分} 能自动分配={!!能分} 能分公海客户项目={!!o.管公海} 企业版={!!企} 存下一步={async()=>({ok:true})} 要下一步={!!o.下一步} 客户页={!!o.客户页} 待交接={o.客户页?2:null} 换回客户列表={!!o.换回} 项目视图={!!o.项目视图} 市场={o.市场?{视角:'市场管理',创建人们:[]}:undefined} 待分配={o.待分配?{条数:2,最早:null}:undefined} 能新建客户={!!o.能新建客户} 能新建={o.能新建!==false} 标题={o.换回?'客户':undefined}/>
    </看板工具位.Provider></BusinessProvider></App>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 选项 = { 已分?: boolean; 能转?: boolean; 下一步?: boolean; 下一步空?: boolean; 只看?: boolean; 只看重复?: boolean; phase?: string; 看板?: boolean; 同批?: boolean; 每列?: boolean; 数?: number; 单人?: boolean; 要的页?: string; 样式?: boolean; 公海?: boolean; 管公海?: boolean; 客户页?: boolean; 查询?: string; 换回?: boolean; 市场?: boolean; 待分配?: boolean; 空?: boolean; 搜?: string; 项目视图?: boolean; 能新建客户?: boolean; 能新建?: boolean; 工具位?: boolean };
async function 打开(新线索: boolean, width = 1280, 能分 = false, 企 = false, o: 选项 = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test/${新线索 ? "leads" : o.客户页 ? "customers" : "projects"}${o.查询 ?? ""}`);
  // 排版类用例（单行、看板滑动）要真样式
  // 手机档外壳正文左右各留 --content-pad-x，列表白块才能向外扩 8；夹具里照样留，否则量出假横滚
  if (o.样式) await page.addStyleTag({ content: `${读全局样式()}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}` });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([v, f, e, x]) => (window as unknown as { __画: (v: boolean, f: boolean, e: boolean, x: 选项) => void }).__画(v, f, e, x), [新线索, 能分, 企, o] as const);
  // 客户页模式只画看板那一块，没有页头标题：等看板
  await (o.客户页 ? page.locator(".pipe") : page.getByRole("heading")).first().waitFor();
  return { page, errors };
}
const 去了 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去);

it("新线索页：标题「新线索」，只有列表，三个线索节点都列出来，新建就地弹向导框（项目开关锁开），不跳页", async () => {
  const { page, errors } = await 打开(true);
  expect(await page.getByRole("heading").first().innerText()).toBe("新线索");
  expect(await page.locator(".ant-segmented").count()).toBe(0);
  const t = await page.locator("body").innerText();
  // P11：阶段、进程分两列；新线索页全是线索阶段，不摆阶段列，进程格只写节点（不再是「线索 · 潜客培育」）
  expect(t).toContain("潜客培育");
  expect(t).toContain("线索验证");
  expect(t).not.toContain("线索 · ");
  expect(await page.getByRole("columnheader", { name: "阶段", exact: true }).count()).toBe(0);
  expect(t).toContain("线索流失");
  // UI-1226：页头说明收进标题旁的 ⓘ（新准则「说明用淡字或 ⓘ」），字照旧
  expect(await page.locator('.page-head-t .sc-info[aria-label*="转了商机到「项目」里接着走"]').count()).toBe(1);
  await page.getByRole("button", { name: /新线索$/ }).click();
  const 框 = page.locator(".wizard-stub");
  await expect.poll(() => 框.count()).toBe(1);
  expect(await 框.innerText()).toBe("新线索");
  expect(await 框.getAttribute("data-project")).toBe("锁开");
  expect(await 去了(page)).toEqual([]);
  expect(errors).toEqual([]); await page.close();
});

it("开关关（项目页本身）：标题「项目」，有看板/列表切换，「新建项目」", async () => {
  const { page, errors } = await 打开(false);
  expect(await page.getByRole("heading").first().innerText()).toBe("项目");
  expect(await page.locator(".ant-segmented").count()).toBe(1);
  expect(await page.getByRole("button", { name: /新线索$/ }).count()).toBe(0);
  await page.getByRole("button", { name: "新建项目" }).click();
  const 框 = page.locator(".wizard-stub");
  await expect.poll(() => 框.count()).toBe(1);
  expect(await 框.getAttribute("data-project")).toBe("锁开");
  expect(await 去了(page)).toEqual([]);
  expect(errors).toEqual([]); await page.close();
});

it.each([
  [true, "新线索"],
  [false, "新增项目"],
] as const)("?new=1 进来（老链接 /leads/new、/projects/new 转过来的）：不点就弹向导框（新线索页 %s）", async (新线索, 标题) => {
  const { page, errors } = await 打开(新线索, 1280, false, false, { 查询: "?new=1" });
  const 框 = page.locator(".wizard-stub");
  await expect.poll(() => 框.count()).toBe(1);
  expect(await 框.innerText()).toBe(标题);
  expect(await 框.getAttribute("data-project")).toBe("锁开");
  expect(errors).toEqual([]); await page.close();
});

it("?new=1 但不能新建（没设业务角色）：不弹", async () => {
  const { page, errors } = await 打开(true, 1280, false, false, { 查询: "?new=1", 能新建: false });
  await page.waitForTimeout(300);
  expect(await page.locator(".wizard-stub").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it.each([1024, 1280, 1366])("Windows %ipx + 超长名字：不横向溢出，新建按钮在可视区、点得中", async (w) => {
  const { page } = await 打开(true, w);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const box = await page.getByRole("button", { name: /新线索$/ }).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(w);
  const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box!.x + box!.width / 2, box!.y + box!.height / 2]);
  expect(点中).toContain("新线索");
  await page.close();
});

it("能分配的人：每条没结局的新线索有「分配」「自动分配」，线索流失的没有；自动分配按项目分；不能分的人看不到", async () => {
  const { page, errors } = await 打开(true, 1280, true);
  const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
  expect(await page.getByRole("button", { name: `分配 ${长}1`, exact: true }).count()).toBe(1);
  expect(await page.getByRole("button", { name: `自动分配 ${长}2` }).count()).toBe(1);
  expect(await page.getByRole("button", { name: `分配 ${长}3`, exact: true }).count()).toBe(0);
  await page.getByRole("button", { name: `自动分配 ${长}1` }).click();
  // 原型 pr.autoone（11-15）：分给谁原地写在这一行（悬停看为什么），底部撤销条 6 秒可撤
  const 标 = page.locator(".assign-done", { hasText: "已分给 王1" });
  await 标.first().locator(".anticon-check").waitFor();
  await 标.waitFor();
  // 悬停说明走统一浅色提示，不用原生 title
  expect(await 标.getAttribute("title")).toBeNull();
  await 标.hover();
  await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)", { hasText: "按顺序" }).waitFor();
  await page.mouse.move(0, 0);
  expect(await page.getByRole("button", { name: `自动分配 ${长}1` }).count()).toBe(0);
  const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调);
  expect(调.find((c) => c[0] === "自动分配线索")).toEqual(["自动分配线索", "p1", { 项目: true, 原负责人: "u1" }]);
  expect(await 去了(page)).toEqual([]); // 点按钮不触发行跳转
  // 撤销 = 整批还原（P-撤销-01）：把自动分配回的还原单原样交给 撤销自动分配，服务端核对留痕后负责人、待分配、连带的客户和活一起还；
  // 不再走「编辑项目改负责人」，撤销条上也不再写「只改回负责人」；撤成了行里的结果收掉、两颗键回来，不另弹顶部提示
  expect(await page.locator(".undo-bar").innerText()).not.toContain("只改回负责人");
  await page.locator(".undo-bar").getByRole("button", { name: /撤销/ }).click();
  await page.getByRole("button", { name: `自动分配 ${长}1` }).waitFor();
  const 调2 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调);
  expect(调2.find((c) => c[0] === "撤销自动分配")).toEqual(["撤销自动分配", "p1", { 原: "u1", 待分配: null, 公海: null }]);
  expect(调2.find((c) => c[0] === "编辑项目")).toBeUndefined();
  expect(await page.locator(".ant-message").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
  // 撤销被挡（分完又被改过 / 过了时限）：撤销条原地写原因，行里的结果留着
  const 挡 = await 打开(true, 1280, true);
  await 挡.page.evaluate(() => { (window as unknown as { __撤销: unknown }).__撤销 = { ok: false, error: "分完之后负责人又改过，要改回请手工改" }; });
  await 挡.page.getByRole("button", { name: `自动分配 ${长}1` }).click();
  await 挡.page.locator(".assign-done", { hasText: "已分给 王1" }).waitFor();
  await 挡.page.locator(".undo-bar").getByRole("button", { name: /撤销/ }).click();
  await 挡.page.locator(".undo-bar", { hasText: "分完之后负责人又改过" }).waitFor();
  expect(await 挡.page.locator(".assign-done", { hasText: "已分给 王1" }).count()).toBe(1);
  await 挡.page.close();
  const 不能 = await 打开(true);
  expect(await 不能.page.getByRole("button", { name: `分配 ${长}1`, exact: true }).count()).toBe(0);
  await 不能.page.close();
});

it("已经分给销售的行：看的人能转让就不再摆「分配」「自动分配」；没分的行照旧（1214A）", async () => {
  const { page, errors } = await 打开(true, 1280, true, false, { 已分: true, 能转: true });
  const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
  expect(await page.getByRole("button", { name: `分配 ${长}1`, exact: true }).count()).toBe(0);
  expect(await page.getByRole("button", { name: `自动分配 ${长}1` }).count()).toBe(0);
  expect(await page.getByRole("button", { name: `改派 ${长}1` }).count()).toBe(0);
  expect(await page.getByRole("button", { name: `分配 ${长}2`, exact: true }).count()).toBe(1);
  expect(await page.getByRole("button", { name: `自动分配 ${长}2` }).count()).toBe(1);
  expect(errors).toEqual([]); await page.close();
});

it("已经分给销售的行：看的人转不了（市场管理、不是直属上级的销售管理）留单条「改派」，不摆「分配」「自动分配」；点开还是指定接手人的弹窗（1214A p1 必改 2）", async () => {
  const { page, errors } = await 打开(true, 1280, true, false, { 已分: true });
  const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
  expect(await page.getByRole("button", { name: `分配 ${长}1`, exact: true }).count()).toBe(0);
  expect(await page.getByRole("button", { name: `自动分配 ${长}1` }).count()).toBe(0);
  const 改派 = page.getByRole("button", { name: `改派 ${长}1`, exact: true });
  expect(await 改派.count()).toBe(1);
  expect((await 改派.innerText()).replace(/\s/g, "")).toBe("改派");
  // 没分的行照旧：分配 + 自动分配，没有改派
  expect(await page.getByRole("button", { name: `分配 ${长}2`, exact: true }).count()).toBe(1);
  expect(await page.getByRole("button", { name: `自动分配 ${长}2` }).count()).toBe(1);
  expect(await page.getByRole("button", { name: `改派 ${长}2` }).count()).toBe(0);
  await 改派.click();
  await page.getByRole("dialog").first().waitFor();
  expect(errors).toEqual([]); await page.close();
});

it("项目页筛到线索阶段：已分给销售的行和原新线索页一样——能转让的不摆分配钮，转不了的摆「改派」，都不摆「自动分配」（T-1214 并页后总控定）", async () => {
  const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
  for (const 能转 of [false, true]) {
    const { page, errors } = await 打开(false, 1280, true, true, { 已分: true, 能转, phase: "线索" });
    if (!(await page.getByRole("button", { name: `分配 ${长}2`, exact: true }).count())) await page.getByText("列表", { exact: true }).click();
    await page.getByRole("button", { name: `分配 ${长}2`, exact: true }).waitFor();
    expect(await page.getByRole("button", { name: `分配 ${长}1`, exact: true }).count()).toBe(0);
    expect(await page.getByRole("button", { name: `自动分配 ${长}1` }).count()).toBe(0);
    expect(await page.getByRole("button", { name: `改派 ${长}1`, exact: true }).count()).toBe(能转 ? 0 : 1);
    expect(errors).toEqual([]); await page.close();
  }
});

it("市场角色从线索入口进「我分出去的」（阶段 = 线索）：先是列表、有「分配」和「待分配新线索」那一行；点「看板」还能切回（T-1214 并页后）", async () => {
  const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
  const { page, errors } = await 打开(false, 1280, true, true, { 换回: true, 看板: true, phase: "线索", 市场: true, 待分配: true });
  await page.getByRole("button", { name: `分配 ${长}2`, exact: true }).waitFor();
  expect(await page.locator(".pipe").count()).toBe(0);
  expect(await page.getByTestId("home-await-assign").count()).toBe(1);
  await page.getByRole("radiogroup", { name: "列表 / 看板" }).getByText("看板", { exact: true }).click();
  await page.locator(".pipe").waitFor();
  expect(errors).toEqual([]); await page.close();
  // 手机宽和原新线索页一样一行一张卡
  const 手机 = await 打开(false, 390, true, true, { 换回: true, phase: "线索", 市场: true, 样式: true });
  await 手机.page.locator(".dl-card").first().getByRole("button", { name: /^分配 / }).waitFor();
  expect(await 手机.page.locator(".dl-card").count()).toBe(3);
  expect(手机.errors).toEqual([]); await 手机.page.close();
});

it("市场角色从线索入口进，「下一步时间」「回公海日」默认摆出来；别的入口照旧收着；收过不再摆；1366 宽页面不横滚", async () => {
  const { page, errors } = await 打开(false, 1366, true, true, { 换回: true, phase: "线索", 市场: true, 样式: true });
  const 头 = (名: string) => page.getByRole("columnheader", { name: 名, exact: true });
  await 头("下一步时间").waitFor();
  expect(await 头("回公海日").count()).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  console.log("T-1284 1366 表内横滚量", await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll<HTMLElement>(".ant-table-content, .ant-table-body")].map((e) => e.scrollWidth - e.clientWidth))));
  // 在「列」里收掉「下一步时间」，重进还是收着
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.getByRole("checkbox", { name: "下一步时间" }).click();
  await expect.poll(() => 头("下一步时间").count()).toBe(0);
  const 重进 = async (phase: string) => {
    await page.reload();
    await page.addScriptTag({ content: bundle });
    await page.evaluate((o) => (window as unknown as { __画: (v: boolean, f: boolean, e: boolean, x: 选项) => void }).__画(false, true, true, o), { 换回: true, phase, 市场: true } as 选项);
    // 市场角色不带阶段 = 看板，点到列表再看列
    if (!phase) await page.getByRole("radiogroup", { name: "列表 / 看板" }).getByText("列表", { exact: true }).click();
    await 头("负责人").waitFor();
  };
  await 重进("线索");
  expect(await 头("下一步时间").count()).toBe(0);
  expect(await 头("回公海日").count()).toBe(1);
  // 别的入口（不带阶段）两列照旧收着
  await 重进("");
  expect(await 头("下一步时间").count()).toBe(0);
  expect(await 头("回公海日").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("线索页空库（/leads、并过去的项目视图带阶段=线索）：页面自带的阶段不算在筛，写空库引导；人另外搜了才叫没有符合条件（T-1214 并页后）", async () => {
  for (const [新线索, 项目视图] of [[true, false], [false, true]]) {
    const { page, errors } = await 打开(新线索, 1280, false, true, { phase: "线索", 项目视图, 空: true });
    await page.getByText("还没有新线索").waitFor();
    expect(await page.getByText("没有符合条件的").count()).toBe(0);
    // 筛选行还在：阶段是人选的时候，当场改得回来
    expect(await page.getByPlaceholder(/项目名称/).first().isVisible()).toBe(true);
    expect(errors).toEqual([]); await page.close();
    const 搜 = await 打开(新线索, 1280, false, true, { phase: "线索", 项目视图, 空: true, 搜: "甲" });
    await 搜.page.getByText("没有符合条件的").first().waitFor();
    expect(await 搜.page.getByText("还没有新线索").count()).toBe(0);
    expect(搜.errors).toEqual([]); await 搜.page.close();
  }
});

// 「下一步时间」列不裁字（1214A）：能改（按钮）与不能改（纯文字）两种、最长的两种说法（远期带年、逾期天数最多位），1280 / 1440 / 手机宽各量一次；
// 能改的那种量按钮里那层字（省略号由它做）：按钮自己两边各撑出 16px 点击区，量按钮会把点击区当成裁字
// 日期都按今年往后 70 年 / 往前 30 年算（不写死日历日期），期望只看「文字没被裁」不看具体天数
for (const 宽 of [1280, 1366, 1440, 390]) {
  it(`下一步时间列不裁字：宽 ${宽}`, async () => {
    const { page, errors } = await 打开(true, 宽, true, true, { 下一步: true, 样式: true });
    await page.waitForFunction(() => document.querySelectorAll(".nst-text").length > 0);
    const 被裁 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".nst-text, td .fulltext")].filter((e) => /年|逾期/.test(e.innerText)).map((e) => (e.matches("button") ? (e.querySelector<HTMLElement>(":scope > span") ?? e) : e)).map((e) => ({ 字: e.innerText, 滚: e.scrollWidth, 宽: e.clientWidth })).filter((x) => x.滚 > x.宽));
    expect(被裁).toEqual([]);
    const 量到 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".nst-text, td .fulltext")].filter((e) => /年|逾期/.test(e.innerText)).length);
    expect(量到).toBeGreaterThan(0);
    // 列从 176 收回 150（1214A p1）：1280 / 1366 表内不比改前多横滚。表内横滚量 = 表格滚动容器 scrollWidth - clientWidth；
    // 列窄了只会少不会多，所以这里直接钉死「不超过 0」，超了说明别的列把表撑宽了，与这一列无关也要先看
    if (宽 === 1280 || 宽 === 1366) {
      const 横滚量 = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll<HTMLElement>(".ant-table-content, .ant-table-body")].map((e) => e.scrollWidth - e.clientWidth)));
      expect(横滚量, `宽 ${宽} 表内横滚量`).toBe(0);
    }
    expect(errors).toEqual([]); await page.close();
  });
}

// 1215A-20：能改的「下一步时间」没填时按钮里只有一个「—」，手机宽 / 触屏上 .row-act 的 min-width 44 把它顶到按钮正中，比表头右偏约 16px；
// 量「—」的左缘和同列表头文字的左缘（两格内边距相同），差 ≤ 1。1280（桌面）也量一遍防回退
for (const 宽 of [1280, 390]) {
  it(`下一步时间没填的「—」和表头左对齐：宽 ${宽}`, async () => {
    const { page, errors } = await 打开(true, 宽, true, true, { 下一步: true, 下一步空: true, 样式: true });
    try {
      await page.waitForFunction(() => document.querySelectorAll(".nst-wrap").length > 0);
      const 量 = await page.evaluate(() => {
        const 格 = [...document.querySelectorAll<HTMLElement>("td.ant-table-cell")].find((td) => td.querySelector(".nst-wrap") && td.querySelector(".nst-wrap")!.textContent!.trim() === "—");
        if (!格) return null;
        const 表头 = [...document.querySelectorAll<HTMLElement>("th.ant-table-cell")].find((th) => th.className.split(/\s+/).some((c) => c.startsWith("dl-col-") && 格.classList.contains(c)));
        if (!表头) return null;
        const 字左 = (el: HTMLElement) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().left; };
        const 钮字 = 格.querySelector<HTMLElement>(".nst-btn > span") ?? 格.querySelector<HTMLElement>(".nst-text")!;
        return { 钮字左: 字左(钮字), 头字左: 字左(表头.querySelector<HTMLElement>(".dl-th, .ant-table-column-title") ?? 表头) };
      });
      expect(量, "要有一行「—」和它的表头").not.toBeNull();
      expect(Math.abs(量!.钮字左 - 量!.头字左), `宽 ${宽} 「—」比表头偏`).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("企业版项目首页：「新建」一个按钮（没有下拉、没有「去公海看」），点了直接开一张建档表单，不先问新老客户（T-1214）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(false, w, false, true);
    expect(await page.getByRole("button", { name: "新建方式" }).count()).toBe(0);
    expect(await page.getByText("去公海看").count()).toBe(0);
    const 钮 = page.getByRole("button", { name: /新建$/ });
    expect(await 钮.count()).toBe(1);
    const box = (await 钮.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await 钮.click();
    await page.locator(".wizard-stub").waitFor();
    expect(await page.locator(".wizard-stub").innerText()).toBe("新建");
    expect(await page.getByRole("dialog", { name: "新增项目" }).count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调?.map((x) => x[0]))).toEqual(["取建档数据"]);
    expect(await 去了(page)).toEqual([]);
    expect(errors).toEqual([]); await page.close();
  }
});

const 长名 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";

it("企业版项目列表（11-01 会议 §11）：1024 宽每格一行不折，项目名省略号、悬停看全；页面不横滚。非企业版照旧折行", async () => {
  const { page, errors } = await 打开(false, 1024, false, true, { 样式: true });
  await page.getByText("列表", { exact: true }).click();
  await page.locator(".ant-table-tbody td.dl-col-name").first().waitFor();
  const 量 = await page.evaluate(() => {
    const tds = Array.from(document.querySelectorAll<HTMLElement>(".ant-table-tbody > tr.ant-table-row > td"));
    const 折了的 = tds.filter((td) => {
      if (getComputedStyle(td).whiteSpace !== "nowrap") return true;
      const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange(); r.selectNodeContents(n);
        const 顶 = new Set(Array.from(r.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top)));
        if (顶.size > 1) return true;
      }
      return false;
    });
    return { 格: tds.length, 折了: 折了的.map((t) => t.className + " | " + t.innerText.slice(0, 20)), 横滚: document.documentElement.scrollWidth > innerWidth };
  });
  expect(量.格).toBeGreaterThan(6);
  expect(量.折了).toEqual([]);
  expect(量.横滚).toBe(false);
  const 名格 = page.locator(".ant-table-tbody td.dl-col-name").first();
  expect(await 名格.evaluate((td) => Array.from(td.querySelectorAll<HTMLElement>("*")).some((el) => el.scrollWidth > el.clientWidth + 1))).toBe(true);
  // 11-04 用户：「一行显示不下的用... 但是悬浮要做好，鼠标移上去可以看完整。」全文留在格里，截了的那层带省略号；
  // 悬停浮层是 (app) 布局里全站挂的 TruncTip（这里没挂布局），见 tests/ent-inline-phone-fit.ui.test.ts
  expect(await 名格.innerText()).toContain(`${长名}1`);
  expect(await 名格.evaluate((td) => Array.from(td.querySelectorAll<HTMLElement>("*")).filter((el) => el.scrollWidth > el.clientWidth + 1).every((el) => getComputedStyle(el).textOverflow === "ellipsis"))).toBe(true);
  expect(errors).toEqual([]); await page.close();

  const 老 = await 打开(false, 1024, false, false, { 样式: true });
  await 老.page.getByText("列表", { exact: true }).click();
  const 老名格 = 老.page.locator(".ant-table-tbody td.dl-col-name").first();
  await 老名格.waitFor();
  expect(await 老.page.locator(".dl-one-line").count()).toBe(0);
  expect(await 老名格.evaluate((td) => getComputedStyle(td).whiteSpace)).not.toBe("nowrap");
  await 老.page.close();
});

it("企业版项目看板（11-01 会议 C12）：1024 宽五列，右沿渐隐 +「→ 还有 N 列」，点了往右滑到头；滑动条在列头上面、页面不横滚", async () => {
  const { page, errors } = await 打开(false, 1024, false, true, { 样式: true, 看板: true });
  const 提示 = page.locator(".pipe-more-right");
  await 提示.waitFor();
  const 数 = async () => Number((await 提示.innerText()).match(/还有\s*(\d+)\s*列/)?.[1] ?? 0);
  const 起 = await 数();
  expect(起).toBeGreaterThan(0);
  expect(await page.locator(".pipe-wrap.pipe-fade-right").count()).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // 滑动条在列头上面（T-1177），看板最底下那根收起
  await page.locator(".pipe-slider").waitFor();
  expect(await page.locator(".pipe").evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe("none");
  expect((await page.locator(".pipe-slider").boundingBox())!.y).toBeLessThan((await page.locator(".pipe-h").first().boundingBox())!.y);
  // 提示在可视区、点得中
  const box = (await 提示.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1024);
  for (let i = 0; i < 起; i++) {
    const 前 = await page.locator(".pipe").evaluate((el) => el.scrollLeft);
    await 提示.click();
    await expect.poll(() => page.locator(".pipe").evaluate((el) => el.scrollLeft), { timeout: 10000 }).toBeGreaterThan(前);
    if (i < 起 - 1) await expect.poll(数, { timeout: 10000 }).toBe(起 - i - 1);
  }
  // 到头：这一行照留（看板不上下跳，11-12 复审），按钮藏起来
  await expect.poll(() => 提示.evaluate((el) => getComputedStyle(el).visibility), { timeout: 10000 }).toBe("hidden");
  expect(await page.locator(".pipe-wrap.pipe-fade-right").count()).toBe(0);
  // 最后一列整列露出来
  expect(await page.locator(".pipe").evaluate((el) => {
    const 末 = el.lastElementChild!.getBoundingClientRect(); return 末.right <= el.getBoundingClientRect().right + 1;
  })).toBe(true);
  expect(errors).toEqual([]); await page.close();
});

it("企业版项目看板卡片（11-12 客户详情合并第 3 批；原型 pr.view / cu.view 11-15 改「卡片名字不截断」）：第一行客户名、第二行项目名，折行写完不省略；点卡片进客户详情停在这个项目；三种宽度不撑出", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(false, w, false, true, { 样式: true, 看板: true });
    try {
      const 卡 = page.locator(".pipe-card").first();
      await 卡.waitFor();
      const 行们 = await 卡.evaluate((el) => {
        const t = el.querySelector(".pipe-card-t") as HTMLElement, o = el.querySelector(".pipe-card-m .pipe-card-o") as HTMLElement;
        const 多行 = (x: HTMLElement) => x.getBoundingClientRect().height > parseFloat(getComputedStyle(x).lineHeight) * 1.5;
        const 没裁 = (x: HTMLElement) => x.scrollWidth <= x.clientWidth + 1 && getComputedStyle(x).textOverflow !== "ellipsis";
        return { 第一: t.innerText, 第二: o.innerText, 折行: 多行(t) && 多行(o), 没裁: 没裁(t) && 没裁(o), 卡不出列: el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1 };
      });
      expect(行们.第一, `宽 ${w}`).toMatch(/^某某超长名字.*第二期$/);
      expect(行们.第二, `宽 ${w}`).toMatch(/第二期10$/);
      expect(行们.折行 && 行们.没裁 && 行们.卡不出列, `宽 ${w}`).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      await 卡.click();
      expect(await 去了(page), `宽 ${w}`).toEqual(["/customers/c10?project=p10"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户页的看板视图（11-12 第 3 批 C17 / C15）：只画看板这一块——没有项目页页头、没有「看板 / 列表」、没有离职交接；没有「新增项目」（11-12 进了客户页页头「新建 ▾」），没别的按钮时看板上面不留工具行；卡片点进客户详情", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(false, w, false, true, { 样式: true, 看板: true, 客户页: true });
    try {
      expect(await page.locator(".page-head").count(), `宽 ${w}`).toBe(0);
      expect(await page.locator(".ant-segmented").count(), `宽 ${w}`).toBe(0);
      expect(await page.locator(".pipe-col").count(), `宽 ${w}`).toBe(5);
      expect(await page.getByRole("button", { name: /离职交接/ }).count(), `宽 ${w}`).toBe(0);
      expect(await page.getByRole("button", { name: /新增项目|新建项目|新建/ }).count(), `宽 ${w}`).toBe(0);
      expect(await page.locator(".cust-board-tool").count(), `宽 ${w}`).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      await page.locator(".pipe-card").first().click();
      expect(await 去了(page), `宽 ${w}`).toEqual(["/customers/c10?project=p10"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户页看板每列各自取数（11-12）：没摆全的列底才有「再看」，写清已显示几个；点了只在这一列后面接上、别的列不动、不跳转；加载中按钮禁用；没有整页翻页器", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(false, w, false, true, { 样式: true, 每列: true, 客户页: true, 查询: "?keyword=abc" });
    try {
      const 列们 = page.locator(".pipe-col");
      expect(await 列们.nth(0).locator(".pipe-card").count(), `宽 ${w}`).toBe(20);
      const 钮 = page.getByRole("button", { name: "线索：再看 5 个，已显示 20 / 25" });
      expect(await 钮.count(), `宽 ${w}`).toBe(1);
      expect(await 列们.nth(0).locator(".pipe-more-n").innerText(), `宽 ${w}`).toBe("已显示 20 / 25");
      // 摆全了的列没有「再看」；看板底下没有整页共用的翻页器、没有「这一页没有，翻页看」
      expect(await page.locator(".pipe-more").count(), `宽 ${w}`).toBe(1);
      expect(await page.locator(".ant-pagination").count(), `宽 ${w}`).toBe(0);
      expect(await page.locator("body").innerText(), `宽 ${w}`).not.toContain("翻页看");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      // 按钮整个落在列里（列最窄 240 一行放得下）
      const 钮框 = (await 钮.boundingBox())!, 列框 = (await 列们.nth(0).boundingBox())!;
      expect(钮框.x + 钮框.width, `宽 ${w}`).toBeLessThanOrEqual(列框.x + 列框.width + 1);
      const 别的列 = await 列们.nth(1).innerText();
      await 钮.click();
      await page.waitForFunction(() => document.querySelector(".pipe-more .ant-btn")?.getAttribute("aria-busy") === "true");
      expect(await page.locator(".pipe-more .ant-btn").isDisabled(), `宽 ${w}`).toBe(true);
      await page.waitForFunction(() => document.querySelectorAll(".pipe-col")[0].querySelectorAll(".pipe-card").length === 25);
      // 原型 pr.more：接上来的 5 张带「刚加的」样式（滑入、淡亮一下），原来的 20 张不带
      expect(await 列们.nth(0).locator(".pipe-card.pipe-card-new").count(), `宽 ${w}`).toBe(5);
      expect(await page.locator(".pipe-card.pipe-card-new").count(), `宽 ${w}`).toBe(5);
      expect(await page.locator(".pipe-more").count(), `宽 ${w}`).toBe(0);
      expect(await 列们.nth(1).innerText(), `宽 ${w}`).toBe(别的列);
      const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调.filter((c) => c[0] === "再看一列"));
      expect(调, `宽 ${w}`).toEqual([["再看一列", "?keyword=abc", "线索", 20]]);
      expect(await 去了(page), `宽 ${w}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("「再看」慢请求晚回来（审查 D1）：改了筛选、新一屏又再看了两次之后，旧回包丢掉，不盖掉新一屏已展开的卡片、按钮不误收", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 每列: true, 客户页: true });
  try {
    const 第一列卡 = () => page.locator(".pipe-col").nth(0).locator(".pipe-card").count();
    await page.evaluate(() => { (window as unknown as { __手动: boolean }).__手动 = true; });
    const 放 = (i: number, 起: number, 个: number, 总: number) => page.evaluate(([i, 起, 个, 总]) => {
      const w = window as unknown as { __挂起: { r: (x: unknown) => void }[] };
      const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期";
      w.__挂起[i].r({ ok: true, 总, 行: Array.from({ length: 个 }, (_, k) => ({ id: `p${起 + k}`, name: `${长}${起 + k}`, customerId: "c", customerName: 长, ownerId: "u0", ownerName: "王0", phase: "线索", node: "潜客培育", result: null, exceptionCategory: null, exceptionReason: null, pooled: false, amount: 1, currency: "CNY", updatedAt: new Date().toISOString() })) });
    }, [i, 起, 个, 总] as const);
    // ① 旧一屏点「再看」，回包挂着
    await page.getByRole("button", { name: "线索：再看 5 个，已显示 20 / 25" }).click();
    // ② 改了筛选：服务端给了新的一屏（第一列 45 个）
    await page.evaluate(() => (window as unknown as { __画: (a: boolean, b: boolean, c: boolean, o: object) => void }).__画(false, false, true, { 每列: true, 客户页: true, 数: 45 }));
    // 新一屏没有在加载中的按钮
    const 钮1 = page.getByRole("button", { name: "线索：再看 20 个，已显示 20 / 45" });
    await 钮1.waitFor();
    expect(await 钮1.isDisabled()).toBe(false);
    // ③ 新一屏再看两次
    await 钮1.click();
    await 放(1, 200, 20, 45);
    const 钮2 = page.getByRole("button", { name: "线索：再看 5 个，已显示 40 / 45" });
    await 钮2.waitFor();
    await 钮2.click();
    // ④ 旧一屏那一包这时才回来（老的 21–25）：丢掉
    await 放(0, 120, 5, 25);
    await page.waitForTimeout(100);
    expect(await 第一列卡()).toBe(40);
    expect(await page.locator(".pipe-col").nth(0).locator(".pipe-more-n").innerText()).toBe("已显示 40 / 45");
    expect(await page.locator(".pipe-col").nth(0).getByText(/采购项目第二期12[0-4]$/).count()).toBe(0);
    // 新一屏第二次的回包到了：接上，摆全了按钮才收
    await 放(2, 220, 5, 45);
    await page.waitForFunction(() => document.querySelectorAll(".pipe-col")[0].querySelectorAll(".pipe-card").length === 45);
    expect(await page.locator(".pipe-more").count()).toBe(0);
    const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调.filter((c) => c[0] === "再看一列").map((c) => c[3]));
    expect(调).toEqual([20, 20, 40]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户页看板不取列表页（行 是空的）时，「不问归属」也看卡片（审查 D2）：卡片上有别的负责人，负责人名照显示", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 每列: true, 客户页: true, 单人: true });
  try {
    // 候选人只有王0 一位，卡片里有 u1（已不在的成员这类）的：不能当成「全是我的」把负责人藏掉
    const t = await page.locator(".pipe-col").nth(0).innerText();
    expect(t).toContain("王101");
    expect(t).toContain("王100");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("/projects 看板也每列各自取数：「再看」走项目页的动作、带地址栏条件", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 每列: true, 查询: "?ownerId=u1" });
  try {
    await page.getByRole("button", { name: "线索：再看 5 个，已显示 20 / 25" }).click();
    await page.waitForFunction(() => document.querySelectorAll(".pipe-col")[0].querySelectorAll(".pipe-card").length === 25);
    const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调.filter((c) => String(c[0]).startsWith("再看")));
    expect(调).toEqual([["再看项目页一列", "?ownerId=u1", "线索", 20]]);
    expect(await page.locator(".ant-pagination").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户页看板（每列）不动地址栏上客户列表的页码（审查 D3）", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 每列: true, 客户页: true, 查询: "?page=3", 要的页: "3" });
  try {
    await page.waitForTimeout(100);
    expect(new URL(page.url()).searchParams.get("page")).toBe("3");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户页看板视图筛到线索、能分配：筛选行不再摆只带路的「分配」（原型 pr.guide，11-15），「我分出去的」照留", async () => {
  const { page, errors } = await 打开(false, 1280, true, true, { 看板: true, 客户页: true, phase: "线索", 查询: "?keyword=abc&phase=%E7%BA%BF%E7%B4%A2&page=3" });
  try {
    await page.locator(".cust-board-tool").getByRole("button", { name: /我分出去的/ }).waitFor();
    expect(await page.locator(".cust-board-tool").getByRole("button", { name: /^(send )?分配$/ }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("市场角色客户页的「我分出去的」视图（X-107）：原项目页整页（页头叫客户、自己的看板 / 列表照留），筛选行最左一颗「客户列表 / 我分出去的」停在我分出去的；点客户列表记下并回客户页", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 看板: true, 换回: true, 查询: "?q=x&hl=p1" });
  try {
    expect(await page.getByRole("heading").first().innerText()).toBe("客户");
    expect(await page.locator(".page-head .ant-segmented").count()).toBe(1);
    // 「客户列表 / 我分出去的」在筛选行最左（同客户页，11-12），不再单独一行；页头的新建和客户页同一颗（能建就是一颗「新建」）
    expect(await page.locator(".cust-view-seg").count()).toBe(0);
    expect(await page.locator(".pipe-top > :first-child").getAttribute("class")).toBe("list-view-seg");
    expect(await page.locator(".page-head").getByRole("button", { name: /新增项目/ }).count()).toBe(0);
    expect((await page.locator(".page-head").getByRole("button", { name: /新建/ }).innerText()).trim()).toBe("新建");
    const 切 = page.getByRole("radiogroup", { name: "客户列表 / 我分出去的" });
    expect(await 切.locator(".ant-segmented-item-selected").innerText()).toBe("我分出去的");
    await 切.getByText("客户列表", { exact: true }).click();
    // B2：切回客户列表只去掉 view / q / hl，不再写 cookie
    // q / hl 只对转来那一次，切走就去掉
    expect((await 去了(page)).at(-1)).toBe("/customers");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("宽屏五列放得下的时候不出「还有 N 列」也不渐隐", async () => {
  const { page } = await 打开(false, 1920, false, true, { 样式: true, 看板: true });
  await page.locator(".pipe-col").first().waitFor();
  // 1920 下列宽封顶 360，五列加间距放得下
  expect(await page.locator(".pipe").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.locator(".pipe-more-right").count()).toBe(0);
  expect(await page.locator(".pipe-wrap.pipe-fade-right").count()).toBe(0);
  await page.close();
});

it("企业版项目页阶段筛到「线索」（11-01 会议 §5）：页头有「我分出去的」、每行能分；不显示配额字样；只带路的「分配」已去掉（pr.guide）", async () => {
  for (const w of [1024, 1366]) {
    const { page, errors } = await 打开(false, w, true, true, { phase: "线索" });
    // 原型 pr.guide（11-15）：页头那颗只带路的「分配」去掉，分配入口在每行末尾和勾选后的「自动分配」
    expect(await page.getByRole("button", { name: /^send 分配$|^分配$/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /我分出去的/ }).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (!(await page.getByRole("button", { name: `分配 ${长名}1`, exact: true }).count())) await page.getByText("列表", { exact: true }).click();
    await page.getByRole("button", { name: `分配 ${长名}1`, exact: true }).waitFor();
    // 自动分配：提示只写分给了谁，不写配额
    await page.getByRole("button", { name: `自动分配 ${长名}1` }).click();
    await page.getByText("已分给 王1", { exact: false }).first().waitFor();
    expect(await page.locator("body").innerText()).not.toContain("配额");
    const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调);
    expect(调.find((c) => c[0] === "自动分配线索")).toEqual(["自动分配线索", "p1", { 项目: true, 原负责人: "u1" }]);
    // 指定接手人的弹窗：不写配额（第 1 行已分出去、行末写着结果，换第 2 行）
    await page.getByRole("button", { name: `分配 ${长名}2`, exact: true }).click();
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    expect(await 框.innerText()).not.toContain("配额");
    expect(await 去了(page)).toEqual([]);
    expect(errors).toEqual([]); await page.close();
  }
});

it("项目页没筛线索阶段、或不能分配的人、或非企业版：页头没有「分配」", async () => {
  for (const [能分, 企, phase] of [[true, true, ""], [true, true, "商机"], [false, true, "线索"], [true, false, "线索"]] as const) {
    const { page, errors } = await 打开(false, 1280, 能分, 企, { phase });
    expect(await page.getByRole("button", { name: /^send 分配$|^分配$/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /我分出去的/ }).count()).toBe(0);
    expect(errors).toEqual([]); await page.close();
  }
});

it("批量自动分配（原型 pr.autobatch）：结果原地写进每一行——分给谁、没分的原因，不再弹结果清单", async () => {
  const { page, errors } = await 打开(true, 1280, true);
  await page.evaluate(() => { (window as unknown as { __批量: unknown }).__批量 = { ok: true, 结果: [
    { leadId: "p1", name: "一", ok: true, toUserId: "u1", 接手人: "王1", 已分: 1, 配额: null, 为什么: "按顺序" },
    { leadId: "p2", name: "二", ok: false, error: "这条线的销售本月都满额了" },
  ] }; });
  await page.locator("tr[data-row-key=p1] .ant-checkbox-input").check();
  await page.locator("tr[data-row-key=p2] .ant-checkbox-input").check();
  await page.getByRole("button", { name: /自动分配$/ }).filter({ hasNot: page.locator("xx") }).first().click();
  await page.getByRole("dialog").filter({ hasText: "自动分配 2 条线索" }).getByRole("button", { name: "分出去 2 条" }).click();
  await page.locator("tr[data-row-key=p1] .assign-done", { hasText: "已分给 王1" }).waitFor();
  const 败 = page.locator("tr[data-row-key=p2] .assign-fail");
  expect(await 败.innerText()).toBe("没分：这条线的销售本月都满额了");
  // 悬停说明走统一浅色提示，不用原生 title
  expect(await 败.getAttribute("title")).toBeNull();
  await 败.hover();
  await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)", { hasText: "这条线的销售本月都满额了" }).waitFor();
  await page.mouse.move(0, 0);
  expect(await page.getByTestId("lead-auto-assign-result").count()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]); await page.close();
});

it("新线索页照旧：自动分配的提示带配额", async () => {
  const { page } = await 打开(true, 1280, true);
  await page.getByRole("button", { name: `自动分配 ${长名}1` }).click();
  await page.getByText("配额 不限", { exact: false }).first().waitFor();
  await page.close();
});

it("新线索页·单条自动分配有项目一起转（P-转-07）：先列出来，取消就不分；点「一起转」才分", async () => {
  const { page, errors } = await 打开(true, 1280, true);
  await page.evaluate(() => { (window as unknown as { __带走: unknown }).__带走 = { 项目数: 1, 项目: [{ name: "公海的项目", 客户: "甲公司", 负责人: "线索公海" }] }; });
  const 框 = page.getByRole("dialog").filter({ hasText: "会一起转走" });
  const 调了 = (n: string) => page.evaluate((名) => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).filter((x) => x[0] === 名), n);
  await page.getByRole("button", { name: `自动分配 ${长名}1` }).click();
  await 框.getByText("会一起转走的 1 个项目").first().waitFor();
  expect((await 调了("分配带走的项目"))[0][2]).toBeUndefined();
  await 框.getByRole("button", { name: /^取\s?消$/ }).click();
  await 框.waitFor({ state: "hidden" });
  expect(await 调了("自动分配线索")).toEqual([]);
  await page.getByRole("button", { name: `自动分配 ${长名}1` }).click();
  await 框.getByRole("button", { name: "一起转" }).click();
  await page.waitForFunction(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).some((x) => x[0] === "自动分配线索"));
  expect(errors).toEqual([]);
  await page.close();
});

it("客户公海里的项目不给「分配」「自动分配」键；线索公海（客户不在公海）的也只给能管公海的人（审核 11-18 分配 P0-3：服务端会拦的不摆）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 打开(true, w, true, true, { 公海: true });
    await page.locator(".ant-table-row").nth(1).waitFor();
    expect(await page.locator(".ant-table-row").count()).toBe(2);
    expect(await page.getByRole("button", { name: /^分配 .*5$/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^自动分配 .*5$/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^分配 .*4$/ }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^自动分配 .*4$/ }).count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("P-公海-10：销售管理 / 总管理看客户公海里的项目有「分配」（整包），没有「自动分配」", async () => {
  const { page, errors } = await 打开(true, 1280, true, true, { 公海: true, 管公海: true });
  await page.getByRole("button", { name: /^分配 .*4$/ }).waitFor();
  expect(await page.getByRole("button", { name: /^自动分配 .*4$/ }).count()).toBe(0);
  expect(await page.getByRole("button", { name: /^自动分配 .*5$/ }).count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

it("客户页看板视图给了筛选行那一格（board-slot）：「分配」类按钮画进那一格；「→ 还有 N 列」摆回看板上方（右对齐一行小字，不进那一格）；点得中", async () => {
  // 没筛线索阶段：那一格空着；看板上方只有「→ 还有 N 列」这一句，没有工具行
  const { page, errors } = await 打开(false, 1024, false, true, { 样式: true, 看板: true, 客户页: true, 工具位: true });
  try {
    const 提示 = page.locator(".pipe-top.pipe-top-hint > .pipe-more-right");
    await 提示.waitFor();
    expect(await page.locator("#slot > *").count()).toBe(0);
    expect(await page.locator(".cust-board-tool").count()).toBe(0);
    const 行 = await page.locator(".pipe-top.pipe-top-hint").evaluate((el) => ({ 高: el.getBoundingClientRect().height, 右: Math.abs(el.getBoundingClientRect().right - (el.lastElementChild as HTMLElement).getBoundingClientRect().right) <= 1 }));
    expect(行.右).toBe(true);
    expect(行.高).toBeLessThanOrEqual(24);
    const 前 = await page.locator(".pipe").evaluate((el) => el.scrollLeft);
    await 提示.click();
    await expect.poll(() => page.locator(".pipe").evaluate((el) => el.scrollLeft)).toBeGreaterThan(前);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  // 筛到线索阶段、能分配：「我分出去的」也在那一格；只带路的「分配」去掉了（pr.guide，11-15）
  const 分 = await 打开(false, 1280, true, true, { 看板: true, 客户页: true, phase: "线索", 工具位: true });
  try {
    expect(await 分.page.locator(".cust-board-tool").count()).toBe(0);
    expect(await 分.page.locator("#slot").getByRole("button", { name: /我分出去的/ }).count()).toBe(1);
    expect(await 分.page.locator("#slot").getByRole("button", { name: /^(send )?分配$/ }).count()).toBe(0);
    expect(分.errors).toEqual([]);
  } finally { await 分.page.close(); }
});

it("市场角色「我分出去的」页头：一个「新建」，点了取建档数据、直接开「新建」表单（同客户页，T-1214）", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 看板: true, 换回: true, 能新建客户: true });
  try {
    const 钮 = page.locator(".page-head").getByRole("button", { name: /新建/ });
    expect((await 钮.innerText()).replace(/\s+/g, "")).toBe("新建");
    expect(await 钮.getAttribute("aria-haspopup")).toBeNull();
    await 钮.click();
    await page.locator(".wizard-stub").waitFor();
    expect(await page.locator(".wizard-stub").innerText()).toBe("新建");
    expect(await page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调?.map((x) => x[0]))).toEqual(["取建档数据"]);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "新建" }).waitFor({ state: "hidden" });
    await expect.poll(() => 钮.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await 去了(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("市场角色「我分出去的」页头：没设业务角色 / 只读管理员（能新建和领取 = 否，服务端建项目、建客户都拒）不摆「新建项目」，两样都没有整颗不摆", async () => {
  for (const [o, 应] of [[{ 能新建: false, 能新建客户: false }, null], [{ 能新建: false, 能新建客户: true }, "新建"]] as const) {
    const { page, errors } = await 打开(false, 1280, false, true, { 看板: true, 换回: true, ...o });
    try {
      const 钮 = page.locator(".page-head").getByRole("button", { name: /新建|新增项目/ });
      expect(await 钮.count(), JSON.stringify(o)).toBe(应 ? 1 : 0);
      if (应) {
        expect((await 钮.innerText()).trim()).toBe(应);
        expect(await 钮.getAttribute("aria-haspopup")).toBeNull();
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户页看板没有更多列时，看板上方不留那一行提示（不占位）", async () => {
  const { page, errors } = await 打开(false, 1920, false, true, { 样式: true, 看板: true, 客户页: true, 工具位: true });
  try {
    await page.locator(".pipe-col").first().waitFor();
    expect(await page.locator(".pipe-more-right").count()).toBe(0);
    expect(await page.locator(".pipe-top").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("市场角色「我分出去的」页头点「新建」等取建档数据时：按钮转圈、点不了（不像没反应）；取到了开向导、按钮恢复", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 看板: true, 换回: true, 能新建客户: true });
  try {
    await page.evaluate(() => { (window as unknown as { __慢取档: boolean }).__慢取档 = true; });
    const 钮 = page.locator(".page-head").getByRole("button", { name: /新建/ });
    await 钮.click();
    await expect.poll(() => 钮.evaluate((el) => el.classList.contains("ant-btn-loading"))).toBe(true);
    expect(await page.locator(".wizard-stub").count()).toBe(0);
    await page.evaluate(() => (window as unknown as { __放取档: () => void }).__放取档());
    await page.locator(".wizard-stub").waitFor();
    await expect.poll(() => 钮.evaluate((el) => el.classList.contains("ant-btn-loading"))).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("看板横向溢出时「→ 还有 N 列」那一行一直在：滑到头按钮藏起来（不可聚焦），看板上下不跳；焦点在按钮上滑到头不掉到 body", async () => {
  const { page, errors } = await 打开(false, 1024, false, true, { 样式: true, 看板: true, 客户页: true, 工具位: true });
  try {
    const 提示 = page.locator(".pipe-top.pipe-top-hint > .pipe-more-right");
    await 提示.waitFor();
    const 顶 = () => page.locator(".pipe").evaluate((el) => Math.round(el.getBoundingClientRect().top));
    const 起 = await 顶();
    // 键盘点到头：焦点在按钮上
    await 提示.focus();
    for (let i = 0; i < 12 && !(await 提示.evaluate((el) => el.classList.contains("pipe-more-end"))); i++) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
    }
    expect(await 提示.evaluate((el) => el.classList.contains("pipe-more-end"))).toBe(true);
    expect(await 提示.evaluate((el) => getComputedStyle(el).visibility)).toBe("hidden");
    expect(await 提示.getAttribute("tabindex")).toBe("-1");
    expect(await 顶()).toBe(起);
    expect(await page.evaluate(() => document.activeElement !== document.body && !!document.activeElement?.closest(".pipe"))).toBe(true);
    // 滑回最左：按钮回来，看板还是没跳
    await page.locator(".pipe").evaluate((el) => { el.scrollLeft = 0; });
    await expect.poll(() => 提示.evaluate((el) => el.classList.contains("pipe-more-end"))).toBe(false);
    expect(await 顶()).toBe(起);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("看板 ⇄ 列表原地变形（原型 pr.view）：同一批项目从卡片滑到行、再滑回卡片；卡片名字折行写完不截断（1024 / 1280）；列头计数照常", async () => {
  for (const w of [1024, 1280]) {
    const { page, errors } = await 打开(false, w, false, true, { 看板: true, 同批: true, 样式: true });
    await page.evaluate(() => {
      const 记: { 标签: string; 键: string; 起: string }[] = ((window as unknown as { __动: unknown[] }).__动 = []) as never;
      const 原 = Element.prototype.animate;
      Element.prototype.animate = function (this: HTMLElement, k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) {
        const 首 = Array.isArray(k) ? (k[0] as Record<string, unknown>) : {};
        记.push({ 标签: this.tagName, 键: this.dataset.morphKey ?? this.dataset.rowKey ?? "", 起: String(首.transform ?? "") });
        return 原.call(this, k, o);
      };
    });
    const 卡 = page.locator(".pipe-card[data-morph-key]");
    expect(await 卡.count()).toBe(5);
    // 名字不截断：折行写完、没被裁，读到的是全名
    const 量 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pipe-card .pipe-card-full")].map((el) => ({ 裁: el.scrollWidth > el.clientWidth + 1, ws: getComputedStyle(el).whiteSpace, 字: el.textContent ?? "" })));
    expect(量.length).toBeGreaterThanOrEqual(10);
    for (const x of 量) { expect(x.裁).toBe(false); expect(x.ws).toBe("normal"); }
    expect(量.some((x) => x.字.startsWith("某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期1"))).toBe(true);
    expect(await page.locator(".pipe-n").first().innerText()).toBe("1");
    // 看板 → 列表：看得见的卡片对应的行从卡片的位置滑过来（translate 起步），不是整块淡入；
    // 横向滑在看板框外、没露出来的那一列不量（行照样淡入）
    const 露着 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pipe-card[data-morph-key]")].filter((el) => { const r = el.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }).map((el) => el.dataset.morphKey!).sort());
    expect(露着.length).toBeGreaterThanOrEqual(3);
    await page.locator(".ant-segmented").getByText("列表", { exact: true }).click();
    await page.locator("tr[data-row-key='p10']").waitFor();
    const 动1 = await page.evaluate(() => (window as unknown as { __动: { 标签: string; 键: string; 起: string }[] }).__动);
    expect(动1.filter((x) => x.标签 === "TR" && x.起.startsWith("translate(")).map((x) => x.键).sort()).toEqual(露着);
    expect(await page.locator(".proj-view-in").count()).toBe(0);
    // 列表 → 看板：同样滑回卡片
    await page.evaluate(() => { (window as unknown as { __动: unknown[] }).__动.length = 0; });
    await page.locator(".ant-segmented").getByText("看板", { exact: true }).click();
    await 卡.first().waitFor();
    const 动2 = await page.evaluate(() => (window as unknown as { __动: { 标签: string; 键: string; 起: string }[] }).__动);
    expect(动2.filter((x) => x.标签 === "DIV" && x.起.startsWith("translate(")).length).toBeGreaterThanOrEqual(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  }
});

it("减弱动态：看板 ⇄ 列表直接换，不位移", async () => {
  const { page } = await 打开(false, 1280, false, true, { 看板: true, 同批: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    const 记: string[] = ((window as unknown as { __动: string[] }).__动 = []);
    const 原 = Element.prototype.animate;
    Element.prototype.animate = function (this: HTMLElement, k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) {
      const 首 = Array.isArray(k) ? (k[0] as Record<string, unknown>) : {};
      if (String(首.transform ?? "").startsWith("translate(")) 记.push(this.tagName);
      return 原.call(this, k, o);
    };
  });
  await page.locator(".ant-segmented").getByText("列表", { exact: true }).click();
  await page.locator("tr[data-row-key='p10']").waitFor();
  expect(await page.evaluate(() => (window as unknown as { __动: string[] }).__动)).toEqual([]);
  await page.close();
});

it("项目列表里只看进度的行（已分给销售、点不进详情）：项目名悬停有说明、行尾小字「只看进度」手机宽也看得见；别的行没有；点不进详情", async () => {
  for (const w of [390, 1280]) {
    const { page, errors } = await 打开(false, w, false, true, { 只看: true, 样式: true });
    try {
      await page.getByText("列表", { exact: true }).click();
      await page.locator(".ant-table-tbody td.dl-col-name").first().waitFor();
      const 只看行 = page.locator("tr.row-readonly");
      expect(await 只看行.count()).toBe(1);
      const 注 = 只看行.locator(".proj-ro-note");
      expect(await 注.innerText()).toBe("只看进度");
      expect(await 注.getAttribute("title")).toBe("已分给销售，只能看进度");
      expect(await 只看行.locator(".fulltext").first().getAttribute("title")).toMatch(/已分给销售，只能看进度$/);
      expect(await 注.isVisible()).toBe(true);
      expect(await page.locator(".proj-ro-note").count()).toBe(1);
      await 注.click();
      expect(await 去了(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("项目列表里同时「只看进度 + 重复咨询」的行：重复咨询小标和「只看进度」小字都显示、都不被顶掉", async () => {
  const { page, errors } = await 打开(false, 1280, false, true, { 只看: true, 只看重复: true, 样式: true });
  try {
    await page.getByText("列表", { exact: true }).click();
    await page.locator(".ant-table-tbody td.dl-col-name").first().waitFor();
    const 行 = page.locator("tr.row-readonly");
    expect(await 行.locator(".proj-repeat-tag").count()).toBe(1);
    expect(await 行.locator(".proj-repeat-tag").innerText()).toMatch(/重复咨询/);
    expect(await 行.locator(".proj-ro-note").innerText()).toBe("只看进度");
    expect(await 行.locator(".fulltext").first().getAttribute("title")).toMatch(/已分给销售，只能看进度$/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1109 新线索列表 1280：只看进度的短标不挤项目名（名字至少 8 个汉字宽），操作键靠右贴着格子右边，一行只有一颗键时操作列收窄", async () => {
  const { page, errors } = await 打开(true, 1280, true, true, { 只看: true, 已分: false, 样式: true });
  try {
    await page.locator("tr.row-readonly .proj-ro-note").waitFor();
    const 名宽 = await page.locator("tr.row-readonly .fulltext").first().evaluate((e) => e.getBoundingClientRect().width);
    expect(名宽).toBeGreaterThanOrEqual(104);
    const 差 = await page.locator("tr[data-row-key='p2'] td.ant-table-cell-fix-end").evaluate((td) => {
      const 键 = [...td.querySelectorAll("button")];
      return td.getBoundingClientRect().right - Math.max(...键.map((b) => b.getBoundingClientRect().right));
    });
    expect(差).toBeLessThanOrEqual(20);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// T-0465：手机（390）新线索页一行一张卡，不再是横滚表格；没有「列」键，排序和「选择」在卡片上方一行；1280 照旧表格
const 不横溢 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth
  && [...document.querySelectorAll(".dl-card, .dl-card button, .dl-sort-bar, .list-sel")].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 0.5));
it("T-0465 企业版新线索页 390：出卡片（节点、客户、下一步、负责人、分配键），无「列」键、只有一颗排序且默认收起的「创建时间」也能排，不横向溢出；1280 照旧表格", async () => {
  const { page, errors } = await 打开(true, 390, true, true, { 样式: true, 下一步: true });
  await page.locator(".dl-card").first().waitFor();
  expect(await page.locator(".dl-card").count()).toBe(3);
  const 首卡 = page.locator(".dl-card").first();
  const 文 = await 首卡.innerText();
  for (const 要 of ["潜客培育", "负责人", "下一步", "回公海日"]) expect(文).toContain(要);
  expect(await 首卡.getByRole("button", { name: /^分配 / }).count()).toBe(1);
  // 小字和值同一行（长客户名自己省略，不掉到下一行）
  expect(await 首卡.locator(".dl-card-extra:has(> i)").evaluateAll((们) => 们.every((e) => { const [a, b] = [...e.children].map((x) => x.getBoundingClientRect()); return !b || b.top < a.bottom; }))).toBe(true);
  expect(await page.getByRole("button", { name: "选择要显示的列" }).count()).toBe(0);
  expect(await page.getByRole("button", { name: /^排序：/ }).count()).toBe(1);
  expect(await 不横溢(page)).toBe(true);
  await page.locator(".dl-sort-bar .dl-sort-btn").click();
  await page.getByRole("menuitem", { name: /创建时间/ }).click();
  expect((await 去了(page)).at(-1)).toContain("sort=created-");
  expect(errors).toEqual([]); await page.close();
  const 宽 = await 打开(true, 1280, true, true, { 样式: true });
  expect(await 宽.page.locator(".dl-card").count()).toBe(0);
  expect(await 宽.page.getByRole("button", { name: "选择要显示的列" }).count()).toBe(1);
  expect(await 宽.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await 宽.page.close();
});

it("T-0465 新线索页 390 勾选：全选本页 3 条、批量条写「条」且整条在视口内，勾选态不画分配键、点卡不进详情；取消退出", async () => {
  const { page, errors } = await 打开(true, 390, true, true, { 样式: true, 下一步: true });
  await page.locator(".dl-card").first().waitFor();
  await page.getByRole("button", { name: "选择", exact: true }).click();
  expect(await page.locator(".dl-card button").filter({ hasText: "分配" }).count()).toBe(0);
  await page.getByRole("button", { name: "全选本页" }).click();
  const 条 = page.locator(".list-sel");
  expect(await 条.innerText()).toContain("3 条已选");
  expect(await 条.getByRole("button", { name: /自动分配$/ }).isEnabled()).toBe(true);
  await page.waitForTimeout(400); // 条滑上来的动画
  const 框 = (await 条.boundingBox())!;
  expect(框.y, JSON.stringify(框)).toBeGreaterThanOrEqual(0);
  expect(框.y + 框.height, JSON.stringify(框)).toBeLessThanOrEqual(800);
  expect(await 不横溢(page)).toBe(true);
  await page.locator(".dl-card").first().locator(".dl-card-top").click({ force: true });
  expect(await 条.innerText()).toContain("2 条已选");
  expect(await 去了(page)).toEqual([]);
  await page.getByRole("button", { name: "取消", exact: true }).click();
  expect(await 条.count()).toBe(0);
  expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(0);
  // 全选 → 去掉中间一张 → 自动分配：交给服务端的正是剩下那两条
  await page.getByRole("button", { name: "选择", exact: true }).click();
  await page.getByRole("button", { name: "全选本页" }).click();
  await page.locator('.dl-card[data-row-key="p2"] .dl-card-top').click({ force: true });
  expect(await 条.innerText()).toContain("2 条已选");
  await 条.getByRole("button", { name: /自动分配$/ }).click();
  await page.getByRole("dialog").filter({ hasText: "自动分配 2 条线索" }).getByRole("button", { name: "分出去 2 条" }).click();
  const 交了 = () => page.evaluate(() => ((window as unknown as { __调?: unknown[][] }).__调 ?? []).filter((x) => x[0] === "批量自动分配").map((x) => x[1]));
  await expect.poll(交了).toEqual([["p1", "p3"]]);
  expect(errors).toEqual([]); await page.close();
});

it("T-0465 新线索页 390：不能分配的人没有「选择」，卡上也没有分配键", async () => {
  const { page, errors } = await 打开(true, 390, false, true, { 样式: true });
  await page.locator(".dl-card").first().waitFor();
  expect(await page.getByRole("button", { name: "选择", exact: true }).count()).toBe(0);
  expect(await page.locator(".dl-card button").filter({ hasText: "分配" }).count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("市场角色存过老列设置（阶段、渠道摆过、最近更新收过）：线索入口三列收着，在这儿勾出来只记在这儿；别的入口照旧，阶段照旧锁着", async () => {
  const { page, errors } = await 打开(false, 1366, true, true, { 换回: true, phase: "线索", 市场: true });
  const 头 = (名: string) => page.getByRole("columnheader", { name: 名, exact: true });
  const 项 = (名: string) => page.getByRole("checkbox", { name: 名, exact: true });
  const 列单 = () => page.getByRole("button", { name: "选择要显示的列" }).click();
  const 重进 = async (phase: string) => {
    await page.reload();
    await page.addScriptTag({ content: bundle });
    await page.evaluate((o) => (window as unknown as { __画: (v: boolean, f: boolean, e: boolean, x: 选项) => void }).__画(false, true, true, o), { 换回: true, phase, 市场: true } as 选项);
    if (!phase) await page.getByRole("radiogroup", { name: "列表 / 看板" }).getByText("列表", { exact: true }).click();
    await 头("负责人").waitFor();
  };
  const 三列 = async () => [await 头("阶段").count(), await 头("渠道").count(), await 头("最近更新").count()];
  await page.evaluate(() => localStorage.setItem("list-cols:ent-projects-market", JSON.stringify(["customer", "phase", "node", "verify", "owner", "amount", "source", "-updatedAt"])));
  await 重进("线索");
  expect(await 三列()).toEqual([0, 0, 0]);
  await 重进("");
  expect(await 三列()).toEqual([1, 1, 0]);
  await 列单();
  expect(await 项("阶段").isDisabled()).toBe(true);
  // 回线索入口勾出阶段、渠道：这里能勾能收（不锁）
  await 重进("线索");
  await 列单();
  expect(await 项("阶段").isDisabled()).toBe(false);
  await 项("阶段").click();
  await 项("渠道").click();
  await expect.poll(三列).toEqual([1, 1, 0]);
  await 项("阶段").click();
  await expect.poll(三列).toEqual([0, 1, 0]);
  await 重进("线索");
  expect(await 三列()).toEqual([0, 1, 0]);
  // 别处：这里收掉的阶段照旧摆着；在别处收渠道、勾最近更新，不带回线索入口
  await 重进("");
  expect(await 三列()).toEqual([1, 1, 0]);
  await 列单();
  await 项("渠道").click();
  await 项("最近更新").click();
  await expect.poll(三列).toEqual([1, 0, 1]);
  await 重进("线索");
  expect(await 三列()).toEqual([0, 1, 0]);
  expect(errors).toEqual([]); await page.close();
});
