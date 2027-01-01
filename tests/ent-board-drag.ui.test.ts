/**
 * P-界面-45 看板不再拖动换阶段（E-1412 第 14 条 / E-1413，T-1007）：项目页、客户页的项目看板上，鼠标、触屏长按、键盘都挪不动卡片，
 * 手型是可点开的样子，点卡片 / 回车照旧进详情。换阶段、补必填走项目详情里原来的手动入口
 * （那条路的用例在 ent-project-fill-required.ui.test.ts 等处）。服务端动作照旧记桩：挪了就会留下记录。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-board-drag", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){window.__去.push(u)},refresh(){window.__刷新=(window.__刷新||0)+1},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 项目的 server action：预检、改节点记下调了什么，回 window.__预检 / window.__改（默认放行）
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|project-profile-actions$|project-edit-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "const 记=(n,默)=>async(...a)=>{(window.__调||=[]).push([n,...a]);const 回=window['__'+n];return typeof 回==='function'?回(...a):回||默};export const 回项目邀请=记('回邀请',{ok:true}),批项目入组申请=记('批入组',{ok:true}),市场复核Action=记('复核',{ok:true}),总管理终判Action=记('终判',{ok:true}),看板推进预检=记('预检',{ok:true,还差:[]}),改项目节点=记('改',{ok:true,变了:true}),编辑项目=记('编辑',{ok:true}),看板补必填料=记('补必填料',{ok:false,error:'读不到'});export const 补填项目底价=async()=>({ok:true});"));
  // 就地补填框（ProjectFillRequired）存字段走 [id] 下的 ../actions
  stub(/project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, "const 记=(n)=>async(...a)=>{(window.__调||=[]).push([n,...a]);return{ok:true}};export const 编辑项目=记('详编'),改项目画像Action=记('画像'),勾项目交付=记('交付'),补填项目底价=记('底价');export const 项目沟通须知=async()=>({ok:false});");
  stub(/price-actions$/, "export const 读请财务填Action=async()=>null,请财务填Action=async()=>null;");
  stub(/assign-actions$/, "export const 分配线索=async()=>({ok:true}),自动分配线索=async()=>({ok:true}),撤销自动分配=async()=>({ok:true}),批量自动分配=async()=>({ok:true,结果:[]}),分配候选人=async()=>[],我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});");
  stub(/blocker-actions$/, "const 好=async()=>({ok:true});export const 发布卡点Action=好,认领卡点Action=好,完成卡点Action=好,卡点登记料Action=好,删卡点Action=好,存卡点默认Action=好,存卡点角色开关Action=好,新增原因Action=好,改原因名Action=好,改原因状态Action=好,删原因Action=好,合并原因Action=好;");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Projects from '@/app/(app)/projects/ProjectsView';
    import CustomerBoard from '@/app/(app)/customers/CustomerBoard';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__去=[];
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    const row=(id,node,o={})=>({id,name:长+id,customerId:'c'+id,customerName:'客户'+长,ownerId:'u0',ownerName:'王0',phase:'线索',node,result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1000,currency:'CNY',updatedAt:new Date().toISOString(),...o});
    // 企业版进程列：潜客培育（两张：一张能拖、一张在公海）、线索验证（空）、线索推进（空）、交付结清（出口列，没有阶段）
    const 进程列=()=>[
      {列:'潜客培育',名:'潜客培育',色:'线索',阶段:'线索',空态:'还没有',数:2,合计:[],行:[row('p1','潜客培育'),row('p2','潜客培育',{pooled:true})]},
      {列:'线索验证',名:'线索验证',色:'线索',阶段:'线索',空态:'还没有在线索验证的项目',数:0,合计:[],行:[]},
      {列:'线索推进',名:'线索推进',色:'线索',阶段:'线索',空态:'还没有在线索推进的项目',数:0,合计:[],行:[]},
      {列:'交付结清',名:'交付结清',色:'成功交付',空态:'还没有交付结清的项目',数:0,合计:[],行:[]},
    ];
    // 跨阶段：线索推进（最后一个线索进程）→ 痛点挖掘（商机第一个）
    const 跨列=()=>[
      {列:'线索推进',名:'线索推进',色:'线索',阶段:'线索',空态:'',数:1,合计:[],行:[row('p1','线索推进')]},
      {列:'痛点挖掘',名:'痛点挖掘',色:'商机',阶段:'商机',空态:'还没有在痛点挖掘的项目',数:0,合计:[],行:[]},
    ];
    // 团队版五列（没有阶段）
    const 五列=()=>['线索','商机','订单','成功交付','没成'].map((列,i)=>({列,名:列,色:列,空态:'',数:1,合计:[],行:[row('t'+i,'潜客培育',{phase:列==='没成'?'线索':列})]}));
    window.__画=(o={})=>{const root=(window.__root||=createRoot(document.getElementById('root')));
      if(o.客户看板) return root.render(<App><CustomerBoard 行们={[{id:'k1',name:'客户甲',customerAttr:null,salesOwnerName:'王0',pool:false,extra:{}}]} 字典={[]} 加载中={false} 页={1} 每页={20} 总数={1} 翻页={()=>{}} 去={(id)=>window.__去.push(id)}/></App>);
      root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <Projects 行={[]} 列={o.团队?五列():o.跨?跨列():进程列()} 每列={{}} 总数={2} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'},{id:'u1',name:'王1',email:'b'}]} filters={{keyword:'',ownerId:'',pool:'',phase:''}} 企业版={!o.团队} 客户页={!!o.客户页}
          {...(o.旧卡点?{卡点们:[{id:'b0',code:'BLK-20261119-001',title:'',projectId:'p1',项目:'一期',followUpId:'f0',phase:'线索',type:'中度卡点',impact:'短期不影响',原因们:[{id:'r1',name:'价格',status:'启用'}],description:'',status:'待接受',发布人:'王0',resourceRequest:null,solution:null,result:null,resolvedAt:null,createdAt:new Date().toISOString(),流转:[],认领:[],进度:{完成:0,共:0},能:{认领:true,完成:false,最后一个:false,删:false},有标题:false}]}:{})}/>
      </BusinessProvider></App>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 设 = { 团队?: boolean; 客户看板?: boolean; 客户页?: boolean; 旧卡点?: boolean; 跨?: boolean; 触屏?: boolean };
async function 打开(width = 1280, o: 设 = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: !!o.触屏 }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/projects");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => { (window as unknown as { __画: (o: unknown) => void }).__画(x); }, o);
  await page.locator(".pipe-col").first().waitFor();
  return { page, errors };
}
const 全部调用 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 去了 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去);
const 列 = (page: Page, i: number) => page.locator(".pipe-col").nth(i);
/** 第一列第一张（p1：以前能拖的那张） */
const 卡 = (page: Page) => 列(page, 0).locator(".pipe-card").first();

/** 挪没挪：卡还在第一列、计数不变、没问过服务端、没有拖动专用的浮层和撤销条 */
async function 原地(page: Page) {
  await page.waitForTimeout(200);
  expect(await 全部调用(page)).toEqual([]);
  expect(await 列(page, 0).locator(".pipe-card").count()).toBe(2);
  expect(await 列(page, 1).locator(".pipe-card").count()).toBe(0);
  expect(await 列(page, 0).locator(".pipe-n").innerText()).toBe("2");
  expect(await page.locator(".board-gate, .undo-bar, .ant-modal, .is-dragging, .is-drop, .is-drop-no").count()).toBe(0);
}

/** 用鼠标从 p1 按下拖到第 i 列中间（分几步走，像人拖） */
async function 拖到(page: Page, i: number) {
  const a = (await 卡(page).boundingBox())!, b = (await 列(page, i).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 4, { steps: 2 });
  await page.mouse.move(b.x + b.width / 2, b.y + 60, { steps: 6 });
  await page.mouse.up();
}

it("看板上不再摆「我的卡点」（11-19 用户：拿掉，只留复盘页）：/projects 和客户页看板都没有，服务端照老样子塞了卡点也不画", async () => {
  for (const 客户页 of [false, true]) {
    const { page, errors } = await 打开(1280, { 客户页, 旧卡点: true });
    expect(await page.getByText("我的卡点").count(), String(客户页)).toBe(0);
    expect(await page.getByText("BLK-20261119-001").count(), String(客户页)).toBe(0);
    expect(errors).toEqual([]); await page.close();
  }
});

it("鼠标拖不动：卡片没有拖动属性和读屏说明、手型是可点开的样子，拖到别的列阶段不变；点卡片照旧进详情（项目页、客户页看板）", async () => {
  for (const [w, 客户页] of [[1024, false], [1280, true], [1366, false]] as const) {
    const { page, errors } = await 打开(w, { 客户页 });
    try {
      expect(await page.locator("[aria-roledescription], [draggable=true], #board-drag-hint").count()).toBe(0);
      // 返回看板时高亮刚点过的那张认这个属性（ListReturn / flash），不随拖动一起拿掉
      expect(await page.locator(".pipe-card[data-card-id]").count()).toBe(2);
      expect(await 卡(page).getAttribute("aria-describedby")).toBeNull();
      expect(await 卡(page).evaluate((e) => getComputedStyle(e).cursor)).toBe("pointer");
      await 拖到(page, 1);
      await 原地(page);
      await 卡(page).click();
      expect((await 去了(page)).at(-1)).toContain("p1");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("触屏长按再划到别的列：阶段不变", async () => {
  const { page, errors } = await 打开(390, { 触屏: true });
  try {
    const cdp = await page.context().newCDPSession(page);
    const a = (await 卡(page).boundingBox())!;
    const x = a.x + a.width / 2, y = a.y + a.height / 2;
    const 触 = (type: "touchStart" | "touchMove" | "touchEnd", px?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: px === undefined ? [] : [{ x: px, y }] });
    await 触("touchStart", x);
    await page.waitForTimeout(600);
    for (let i = 1; i <= 6; i++) await 触("touchMove", x + i * 45);
    await 触("touchEnd");
    await 原地(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("键盘不能挪：Alt+→ / Alt+← 什么都不发生；回车照旧进详情；跨阶段也不再弹确认", async () => {
  for (const 跨 of [false, true]) {
    const { page, errors } = await 打开(1280, { 跨 });
    try {
      await 卡(page).focus();
      await page.keyboard.press("Alt+ArrowRight");
      await page.keyboard.press("Alt+ArrowLeft");
      await page.waitForTimeout(200);
      expect(await 全部调用(page)).toEqual([]);
      expect(await page.getByRole("dialog").count()).toBe(0);
      expect(await 列(page, 1).locator(".pipe-card").count()).toBe(0);
      await 卡(page).focus();
      await page.keyboard.press("Enter");
      expect((await 去了(page)).at(-1)).toContain("p1");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("不开项目模式（客户看板按客户属性分列）、团队版五列：同样没有可拖的卡片", async () => {
  const 客户 = await 打开(1280, { 客户看板: true });
  try {
    expect(await 客户.page.locator(".pipe-card").count()).toBe(1);
    expect(await 客户.page.locator("[aria-roledescription]").count()).toBe(0);
    expect(客户.errors).toEqual([]);
  } finally { await 客户.page.close(); }
  const 团队 = await 打开(1280, { 团队: true });
  try {
    expect(await 团队.page.locator(".pipe-card").count()).toBe(5);
    expect(await 团队.page.locator("[aria-roledescription]").count()).toBe(0);
    expect(团队.errors).toEqual([]);
  } finally { await 团队.page.close(); }
});
