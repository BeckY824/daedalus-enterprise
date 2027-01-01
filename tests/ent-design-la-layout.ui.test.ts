/**
 * 设计语言 L-A（11-21，客户列表页头 + 工具栏 / 筛选；落地计划「L-A」，依据《现在-客户列表》L1 / L2 / L6）：
 *   L-新1 「重置」只在真筛了东西时看得见：币种（sortCurrency）、停在默认范围都不算「筛了」（3703 复现的哑按钮）
 *   L-新3 / D31 页头主按钮「新建 ▾」固定最右，「离职交接」排在它左边；市场管理的客户页（我分出去的）同序，「列表 | 看板」同客户页顺序
 *   L-新4 「导出」悬停说清按什么导、导多少（不加确认框，P-界面-40）
 *   L-新13 导出中 / 导完那句不挤页头按钮：挪到页头下一行
 *   L-新5 / D06 1366 / 390 同一摆法：外面只摆搜索、客户状态、负责人，阶段 / 进程收进「更多筛选」，按钮写字；390 筛选少占行、首屏多露行
 *   L-新6 负责人下拉同名的带部门；L-新7 客户状态下拉释义一行；D37 「全部 X」一个颜色；D35 导入 / 导出图标分开；K9 390「我分出去的」标题不挤
 *   排版门槛：Windows 1024 / 1280 / 1366（左栏 220）+ 手机 390，超长客户名 / 同事名；页面不横滚、关键按钮 elementFromPoint 点得中
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string, 市场包: string;
const 列表桩: Plugin = { name: "design-la-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),客户停用筛选项=async()=>({custStatus:[],customerType:[]});");
  stub(/^\.\/ImportDrawer$/, "export default function D({open}){return <div data-testid='import-drawer' data-open={String(open)}/>}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  // 导出：window.__导出放 拿到放行的钩子（看导出中那一行），放了回一个结果（看导完那一句）
  stub(/^\.\/export-client$/, "export const 完整导出=async(f,b,进度)=>{进度('正在导出客户：18000 / 19497');await new Promise(r=>window.__导出放=r);return {客户:19497,跟进:63794}};");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=f,领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return <div className='new-proj-flow-stub'/>}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[];
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

/* 市场管理的客户页（我分出去的）= ProjectsView 换回客户列表：桩照 ent-new-leads.ui.test.ts（同一个 ProjectsView），这里不点分配、建项目，回空就行 */
const 市场桩: Plugin = { name: "design-la-market", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|project-member-actions$|project-create-actions$|project-verify-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", `const f=${好};export const 回项目邀请=f,批项目入组申请=f,市场复核Action=f,总管理终判Action=f,看板推进预检=async()=>({ok:true,还差:[]}),改项目节点=f,记完成节点被拦=f,编辑项目=f,看板补必填料=async()=>({ok:false,error:'x'});export const 补填项目底价=async()=>({ok:true});`));
  stub(/project-profile-actions$|project-edit-actions$|^\.\.\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f,补填项目底价=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=f,撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>({线:'内贸'}),分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>({users:[],要下一步:false,企业:null});");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/customer-board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0});");
  stub(/^\.\/board-actions$/, "export const 再看项目页一列=async()=>({ok:true,行:[],总:0});export const 项目标签筛选项=async()=>({启用:[],停用:[]});");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 打包 = async (contents: string, plugin: Plugin) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
beforeAll(async () => {
  列表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {themeConfig} from '@/lib/theme';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    // 两位同名的销售（L-新6）：部门不同；还有一位超长名字的同事
    const users=[{id:'me',name:'小王',email:'s1',部门:'内贸一部'},{id:'u2',name:'张伟',email:'s2',部门:'内贸销售一部'},{id:'u3',name:'张伟',email:'s3',部门:'外贸销售二部'},{id:'u4',name:'一个名字特别特别长的同事'.repeat(2),email:'s4',部门:null}];
    const 行=(id,owner)=>({id,name:长+id,phone:'+86 138 0000 0000 转 8888',school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'潜在',salesOwnerId:owner,salesOwnerName:users.find(u=>u.id===owner).name,createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:'2026-11-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:'阿拉伯联合酋长国',extra:{level:'A'},customerNo:12345678});
    const rows=Array.from({length:20},(_,i)=>行('c'+i,['me','u2','u3','u4'][i%4]));
    const 释义={潜在:'有过接触、还没有明确需求的客户；先建立联系、了解对方的业务和采购节奏，等待需求出现',意向:'对方有明确需求并愿意继续沟通，正在比较方案和报价，需要持续推进',成交:'已经签约或下单的客户',交付:'正在交付中的客户'};
    window.__render=(o={})=>{const 管=o.管!==false;const 范围={值:o.范围||(管?'visible':'mine'),默认:管?'visible':'mine',选项:管?['mine','joined','visible']:['mine','joined']};
      root.render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={19497} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} 企业版 项目看板 能新建和领取={o.新建!==false} 能转出自己的={!!o.能转}
        filters={{phase:'',node:'',scope:范围.值,...(o.筛||{})}} 排序币种={o.币种} 客户数={19497} 能导入导出={o.导入导出!==false} 待交接={o.交接===undefined?3:o.交接} 客户范围={范围}
        客户状态选项={['潜在','意向','成交','交付']} 字典释义={{状态:释义,类型:{}}}/>
      </我Provider></BusinessProvider></App></ConfigProvider>);};
  `, 列表桩);
  市场包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import {themeConfig} from '@/lib/theme';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    const row=(i)=>({id:'p'+i,name:长+i,customerId:'c'+i,customerName:长,ownerId:'u'+(i%2),ownerName:'一个名字特别特别长的同事'+i,phase:'线索',node:'线索验证',result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1234567,currency:'CNY',updatedAt:new Date().toISOString()});
    const 市场={视角:'市场管理',创建人们:[{id:'u0',name:'王0'},{id:'u1',name:'王1'}]};
    window.__render=()=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
      <Projects 行={[row(1),row(2),row(3)]} 列={[]} 总数={3} 页={1} 每页={20} users={[{id:'u0',name:'王0',email:'a'},{id:'u1',name:'王1',email:'b'}]} filters={{keyword:'',ownerId:'',pool:'',phase:''}}
        企业版 市场={市场} 待交接={2} 基址="/customers" 标题="客户" 换回客户列表 能新建客户 能新建/>
    </BusinessProvider></App></ConfigProvider>);
  `, 市场桩);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 打开一页：桌面宽左边留出左栏 220（壳里正文就这么宽）；手机宽左栏收起、按触屏开 */
async function 开(w: number, 参: Record<string, unknown> = {}, 本机: Record<string, unknown> = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: w < 768 ? 800 : 900 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://design-la.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><html><style>body{margin:0}</style><div id='root'></div></html>` }));
  await page.goto("http://design-la.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: w >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:12px 16px}" });
  await page.evaluate((x) => { for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v)); }, 本机);
  await page.addScriptTag({ content: 列表包 });
  await page.evaluate((x) => (window as unknown as { __render: (x: object) => void }).__render(x), 参);
  await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" }); // ≤767 是轻卡片、表格只藏不卸
  if (process.env.LA_SHOT) await page.screenshot({ path: `${process.env.LA_SHOT}/la-${w}-${Object.keys(参).join("_") || "base"}.png` });
  return { page, errors };
}

/** 页头右上那组按钮从左到右的字；离职交接只认「离职交接」三个字 */
// 「跟进计划」旁的 ⓘ（1215A-24）是说明、不是操作按钮，不进钮序
const 页头钮序 = (page: Page) => page.locator(".page-head-a button:not(.sc-info)").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").replace(/\s+/g, "").replace(/\d+$/, "").replace(/^离职交接.*/, "离职交接")));
const 点得中 = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect(); const 中 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { 字: (el.textContent ?? "").trim() || el.outerHTML.slice(0, 160), 中: !!中 && el.contains(中), 在屏: r.left >= 0 && r.right <= document.documentElement.clientWidth + 1 };
}));
const 页横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
const 重置看得见 = (page: Page) => page.locator(".list-reset").evaluate((el) => !el.classList.contains("is-off") && getComputedStyle(el).visibility !== "hidden");

it("L-新1：没筛（地址只带默认币种、默认范围）「重置」看不见；真筛了一项才出来", async () => {
  const { page, errors } = await 开(1366, { 币种: "CNY" });
  try {
    expect(await 重置看得见(page)).toBe(false);
    await page.close();
    const 筛了 = await 开(1366, { 币种: "CNY", 筛: { custStatus: "潜在" } });
    expect(await 重置看得见(筛了.page)).toBe(true);
    expect(筛了.errors).toEqual([]);
    await 筛了.page.close();
    // 换到非默认范围也算筛了（重置回到这个人的默认范围）
    const 换范围 = await 开(1366, { 币种: "USD", 范围: "joined" });
    expect(await 重置看得见(换范围.page)).toBe(true);
    await 换范围.page.close();
    expect(errors).toEqual([]);
  } finally { if (!page.isClosed()) await page.close(); }
});

for (const w of [1024, 1280, 1366, 390]) {
  it(`L-新3 / D35：页头「导入 · 导出 · 离职交接 · 新建 ▾」，新建在最右；每颗点得中、页面不横滚（${w} 宽）`, async () => {
    const { page, errors } = await 开(w);
    try {
      expect(await 页头钮序(page)).toEqual(["导入", "导出", "跟进计划", "离职交接", "新建"]); // UI-08 2-二-1a：跟进计划 0 条也常显（手机宽由 CSS 收起）
      for (const x of await 点得中(page, w < 768 ? ".page-head-a button:not(.cust-head-follow):not(.sc-info)" : ".page-head-a button")) expect(x, `${w} 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
      expect(await 页横滚(page)).toBe(false);
      // D35：导入、导出两颗图标不一样
      const 图标 = await page.locator(".page-head-a button .anticon").evaluateAll((xs) => xs.slice(0, 2).map((x) => x.querySelector("svg")?.innerHTML ?? "")); // 图标改成自己画的（T-1094），没有读屏名，比图形
      expect(图标[0]).not.toBe("");
      expect(图标[0]).not.toBe(图标[1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("M1-c：390 宽导入、导出只剩图标也是触屏点击区（≥ 44×44，--hit-touch），点得中", async () => {
  const { page, errors } = await 开(390);
  try {
    const 两颗 = page.locator(".page-head-a .cust-head-io");
    expect(await 两颗.count()).toBe(2);
    const 尺寸 = await 两颗.evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { 宽: r.width, 高: r.height, 名: b.getAttribute("aria-label") ?? b.textContent }; }));
    for (const x of 尺寸) {
      expect(x.宽, `${x.名} 宽`).toBeGreaterThanOrEqual(44);
      expect(x.高, `${x.名} 高`).toBeGreaterThanOrEqual(44);
    }
    for (const x of await 点得中(page, ".page-head-a .cust-head-io")) expect(x, `390 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
    expect(await 页横滚(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("L-新3：销售（没有导入导出、没有离职交接）只剩「新建 ▾」；只读管理员一颗都没有", async () => {
  const { page, errors } = await 开(1366, { 导入导出: false, 交接: null, 管: false });
  try {
    expect(await 页头钮序(page)).toEqual(["跟进计划", "新建"]); // UI-08 2-二-1a
    await page.close();
    const 读 = await 开(1366, { 导入导出: false, 交接: null, 新建: false });
    expect(await 页头钮序(读.page)).toEqual(["跟进计划"]); // UI-08 2-二-1a：只读也看得到跟进计划入口
    await 读.page.close();
    expect(errors).toEqual([]);
  } finally { if (!page.isClosed()) await page.close(); }
});

it("L-新4 / L-新13：导出悬停说清范围和条数；导出中、导完那句在页头下一行，页头按钮不挪位", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 导出 = page.locator(".page-head-a button").filter({ hasText: "导出" });
    await 导出.hover();
    await expect.poll(() => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText().catch(() => "")).toMatch(/^按当前范围「我可见的」导出 19,497 位客户/);
    const 位置 = () => page.locator(".page-head-a button").evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().left)));
    const 原 = await 位置();
    await 导出.click();
    await expect.poll(() => page.getByRole("button", { name: "取消导出" }).count()).toBe(1);
    // 导出中：进度和「取消导出」不在页头按钮那一排
    expect(await page.locator(".page-head-a").getByText("正在导出客户").count()).toBe(0);
    expect(await page.locator(".page-head-a").getByRole("button", { name: "取消导出" }).count()).toBe(0);
    expect(await 位置()).toEqual(原);
    await page.evaluate(() => (window as unknown as { __导出放: () => void }).__导出放());
    await expect.poll(() => page.getByText(/已完整导出 19497 位客户/).count()).toBe(1);
    expect(await page.locator(".page-head-a").getByText(/已完整导出/).count()).toBe(0);
    expect(await 位置()).toEqual(原);
    expect(await 页横滚(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [1280, 1366]) {
  it(`L-新5：外面只摆搜索 / 客户状态 / 负责人，阶段 / 进程收进「更多筛选」，按钮写字（${w} 宽）`, async () => {
    const { page, errors } = await 开(w);
    try {
      expect(await page.getByRole("combobox", { name: "阶段" }).count()).toBe(0);
      expect(await page.getByRole("combobox", { name: "客户状态" }).count()).toBe(1);
      const 更多 = page.getByRole("button", { name: /^更多筛选/ });
      expect(await 更多.locator(".cf-more-t").evaluate((el) => getComputedStyle(el).display)).not.toBe("none");
      await 更多.click();
      await expect.poll(() => page.locator(".ant-popover").getByRole("combobox", { name: "阶段" }).count()).toBe(1);
      expect(await 页横滚(page)).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const w of [1024, 1280, 1366]) {
  it(`筛选行和「列」一行、点得中（${w} 宽、超长名字）`, async () => {
    const { page, errors } = await 开(w);
    try {
      const 行 = await page.locator(".list-bar").evaluate((el) => el.getBoundingClientRect().height);
      expect(行, `${w} 宽筛选行一行`).toBeLessThanOrEqual(40);
      for (const x of await 点得中(page, ".list-bar button:not(.ant-input-clear-icon)")) if (x.字 !== "重置") expect(x, `${w} 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
      expect(await 页横滚(page)).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("D06：390 宽筛选少占行——表头在首屏一半以上，首屏露出的行比原来多（表格从 y ≤ 360 开始）", async () => {
  const { page, errors } = await 开(390);
  try {
    const 表顶 = await page.locator(".ant-table-thead").first().evaluate((el) => el.getBoundingClientRect().top);
    expect(表顶).toBeLessThanOrEqual(360);
    for (const x of await 点得中(page, ".list-bar button:not(.ant-input-clear-icon)")) if (x.字 !== "重置") expect(x, `390 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
    expect(await 页横滚(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 筛选行里每个下拉的占位字 / 选中字：截没截（scrollWidth > clientWidth） */
const 截了的下拉 = (page: Page) => page.locator(".list-bar .ant-select").evaluateAll((xs) => xs.flatMap((x) => {
  const t = (x.querySelector(".ant-select-placeholder") ?? x.querySelector(".ant-select-content")) as HTMLElement | null;
  return t && t.scrollWidth > t.clientWidth + 1 ? [(t.textContent ?? "").trim()] : [];
}));
/** 筛选行占几排：各格（不显示的除外）的 top 去重 */
const 筛选排数 = (page: Page) => page.locator(".list-bar").evaluate((b) => new Set([...b.querySelectorAll(":scope > .list-view-seg, :scope > .ant-space > .ant-space-item, :scope > .ant-btn, :scope > .ant-dropdown-trigger")]
  .filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden").map((e) => Math.round(e.getBoundingClientRect().top))).size);

/* 手机页头三行（UI-1226 丑四）。依据：用户 12-25 一轮审看＋总控看图；原 390「外面摆状态 / 负责人 / 更多筛选、三排」的断言随之改写 */
it("390：首张卡之前三行（标题＋新建 / 页签 / 搜索＋筛选＋排序＋选择），触控高 44", async () => {
  const { page, errors } = await 开(390, { 管: false, 导入导出: false, 交接: null, 能转: true }); // 能批量转让的人才有「选择」（T-0813）
  try {
    const 卡顶 = await page.locator(".dl-cards > li").first().evaluate((e) => e.getBoundingClientRect().top);
    console.log("首张卡 y =", Math.round(卡顶));
    const 中线 = await page.evaluate((顶) => [...document.querySelectorAll(".page-head h1, .page-head button:not(.sc-info), .cust-scope, .list-bar input, .list-bar button, .dl-sort-bar button, .list-bar .ant-segmented")]
      .map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0 && r.bottom <= 顶 && !(r.height < 20 && r.width < 20)).map((r) => r.top + r.height / 2).sort((a, b) => a - b), 卡顶);
    expect(中线.filter((y, i) => i === 0 || y - 中线[i - 1] > 20).length).toBe(3);
    for (const s of [".page-head-a .ant-btn:visible", ".list-bar .ant-input-affix-wrapper:visible", ".filter-sheet-btn", ".dl-sort-btn"]) expect((await page.locator(s).first().boundingBox())!.height, s).toBeGreaterThanOrEqual(44);
    // 「跟进计划」手机页头由 CSS 收起（顶栏已有日历入口，同上面 L-新3 那条的选法），不算点不中
    for (const x of await 点得中(page, ".page-head-a button:not(.cust-head-follow):not(.sc-info), .list-bar button:not(.ant-input-clear-icon)")) expect(x, x.字).toEqual({ 字: x.字, 中: true, 在屏: true });
    expect(await page.getByRole("button", { name: "选择", exact: true }).count()).toBe(1);
    expect(await 页横滚(page)).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：筛选项都在底部面板里、能选到并写进地址栏；已选个数写在钮上，关掉面板不丢", async () => {
  const { page, errors } = await 开(390, { 筛: { custStatus: "意向", star: "1" } });
  try {
    const 钮 = page.locator(".filter-sheet-btn");
    expect(await 钮.innerText()).toBe("筛选（2）");
    await 钮.click();
    const 面 = page.locator(".filter-sheet");
    for (const 名 of ["客户状态", "负责人", "阶段", "进程"]) expect(await 面.getByRole("combobox", { name: 名 }).count(), 名).toBe(1);
    for (const 名 of ["只看星标", /重置/] as const) expect(await 面.getByRole("button", { name: 名 }).count(), String(名)).toBe(1);
    expect(await 面.locator('[aria-label="列表 / 看板 / 项目"]').count()).toBe(1);
    expect(await 面.innerText()).toContain("意向");
    await 选到(page, 面.getByRole("combobox", { name: "负责人" }), "小王");
    await expect.poll(() => page.evaluate(() => decodeURIComponent((window as unknown as { __push?: string }).__push ?? ""))).toContain("salesOwnerId=me");
    await 面.getByRole("button", { name: /close|关闭/i }).click();
    await expect.poll(() => 面.getByRole("button", { name: "只看星标" }).isVisible()).toBe(false);
    expect(await 钮.innerText()).toBe("筛选（3）");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1440：电脑宽不出「筛选」钮和手机排序条，状态 / 负责人仍摆在外面", async () => {
  const { page, errors } = await 开(1440);
  try {
    expect(await page.locator(".filter-sheet-btn, .dl-sort-bar, .list-bar-m").count()).toBe(0);
    for (const 名 of ["客户状态", "负责人"]) expect(await page.locator(".list-bar").getByRole("combobox", { name: 名 }).count()).toBe(1);
    if (process.env.DUMP) (await import("node:fs")).writeFileSync(process.env.DUMP, JSON.stringify(await page.locator(".page-head *, .list-bar *").evaluateAll((xs) => xs.map((e) => { const r = e.getBoundingClientRect(); return [e.tagName, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)].join(); }))));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1366：「全部客户状态」照全写", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 状态 = page.locator(".list-bar .ant-select").filter({ has: page.getByRole("combobox", { name: "客户状态" }) });
    expect(await 状态.locator(".ant-select-placeholder").innerText()).toBe("全部客户状态");
    expect(await 截了的下拉(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("L-新6：负责人下拉里同名的两位带部门，别的照旧只写名字", async () => {
  const { page, errors } = await 开(1366);
  try {
    // 1440 以下筛选行放不下时负责人先收进「更多筛选」（T-0553）
    await page.getByRole("button", { name: /^更多筛选/ }).click();
    await page.getByRole("combobox", { name: "负责人" }).click();
    const 项 = await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").allInnerTexts();
    expect(项).toContain("张伟（内贸销售一部）");
    expect(项).toContain("张伟（外贸销售二部）");
    expect(项).toContain("小王");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户状态下拉每项释义换行显示全，不截断", async () => {
  const { page, errors } = await 开(1366);
  try {
    await page.getByRole("combobox", { name: "客户状态" }).click();
    const 释 = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) [data-testid="dict-note-option"] > .muted');
    await expect.poll(() => 释.count()).toBe(4);
    const 量 = await 释.evaluateAll((xs) => xs.map((x) => ({ 宽出: x.scrollWidth - x.clientWidth, 高出: x.scrollHeight - x.clientHeight, 字: x.textContent })));
    for (const m of 量) { expect(m.宽出).toBeLessThanOrEqual(0); expect(m.高出).toBeLessThanOrEqual(1); }
    expect(量[0].字).toMatch(/等待需求出现$/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("D37：筛选行里「全部 X」一个颜色（不是 faint 浅灰）", async () => {
  const { page, errors } = await 开(1366);
  try {
    const 色们 = await page.locator(".list-bar .ant-select-placeholder").evaluateAll((xs) => [...new Set(xs.map((x) => getComputedStyle(x).color))]);
    expect(色们.length).toBe(1);
    const faint = await page.evaluate(() => { const d = document.createElement("i"); d.style.color = "var(--text-faint)"; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    expect(色们[0]).not.toBe(faint);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 市场管理的客户页（我分出去的）：列表视图（看法记在本机，先写成「列表」再开） */
async function 开市场(w: number): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: w < 768 ? 800 : 900 }, ...(w < 768 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://design-la.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://design-la.test/customers");
  await page.evaluate(() => { localStorage.setItem("projects-view", JSON.stringify("列表")); });
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: w >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:12px 16px}" });
  await page.addScriptTag({ content: 市场包 });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.locator(".page-head h1").waitFor();
  if (process.env.LA_SHOT) await page.screenshot({ path: `${process.env.LA_SHOT}/la-market-${w}.png` });
  return { page, errors };
}
/** 页头右上那组从左到右：分段按钮记成「分段:各项」，按钮记字 */
const 市场页头序 = (page: Page) => page.locator(".page-head-a .ant-space-item > *").evaluateAll((xs) => xs.map((x) => x.classList.contains("ant-segmented")
  ? `分段:${[...x.querySelectorAll(".ant-segmented-item")].map((i) => (i.textContent ?? "").trim()).join("|")}`
  : (x.textContent ?? "").replace(/\s+/g, "").replace(/\d+$/, "")));

for (const w of [1024, 1366, 390]) {
  it(`L-新3 / D31：市场管理的客户页同客户页的序——「列表 | 看板」· 离职交接 · 新建 ▾（最右）；K9 标题不挤（${w} 宽）`, async () => {
    const { page, errors } = await 开市场(w);
    try {
      expect(await 市场页头序(page)).toEqual(["分段:列表|看板", "离职交接", "新建"]);
      const h1 = await page.locator(".page-head h1").evaluate((el) => ({ 截了: el.scrollWidth > el.clientWidth + 1, 宽: el.getBoundingClientRect().width }));
      expect(h1.截了, `${w} 宽标题「客户」不截`).toBe(false);
      for (const x of await 点得中(page, ".page-head-a button, .page-head-a .ant-segmented-item")) expect(x, `${w} 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
      expect(await 页横滚(page)).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const w of [1280, 1366, 390]) {
  it(`L-新5 / D06：市场管理客户页筛选同客户页一个摆法——阶段 / 进程在「更多筛选」里、按钮写字，390 三排、下拉不截（${w} 宽）`, async () => {
    const { page, errors } = await 开市场(w);
    try {
      await page.locator(".list-bar .cf-probe[data-cf-ready]").waitFor({ state: "attached" });
      if (w < 768) expect(await page.getByRole("combobox", { name: "阶段" }).count()).toBe(0);
      const 更多 = page.getByRole("button", { name: /^更多筛选/ });
      expect(await 更多.locator(".cf-more-t").evaluate((el) => getComputedStyle(el).display)).not.toBe("none");
      expect(await 筛选排数(page)).toBe(w < 768 ? 3 : 1);
      expect(await 截了的下拉(page)).toEqual([]);
      if (await page.getByRole("combobox", { name: "阶段" }).count() === 0) {
        await 更多.click();
        await expect.poll(() => page.locator(".ant-popover").getByRole("combobox", { name: "阶段" }).count()).toBe(1);
      }
      for (const x of await 点得中(page, ".list-bar button:not(.ant-input-clear-icon)")) if (x.字 !== "重置") expect(x, `${w} 宽 ${x.字}`).toEqual({ 字: x.字, 中: true, 在屏: true });
      expect(await 页横滚(page)).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("D37：市场管理客户页筛选行「全部成员 / 全部创建人 / 全部阶段 / 全部进程」一个颜色", async () => {
  const { page, errors } = await 开市场(1366);
  try {
    const 色们 = await page.locator(".list-bar .ant-select").evaluateAll((xs) => [...new Set(xs.map((x) => {
      const t = x.querySelector(".ant-select-placeholder") ?? x.querySelector(".ant-select-content-value, .ant-select-selection-item") ?? x;
      return getComputedStyle(t).color;
    }))]);
    expect(色们.length).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 11-26：1024 宽「更多筛选」弹层右边超出屏幕 9px（实操量到）。按钮靠右、弹层 bottomLeft 往右开，antd 只肯往回挪一个箭头的量，
   挪不够就伸出视口。弹层（含「自定义筛选项」清单那一屏）要整个在视口里、两边各留 ≥8px；筛了几项、市场管理的客户页同理 */
const 弹层边 = (page: Page) => page.evaluate(() => {
  const p = [...document.querySelectorAll<HTMLElement>(".ant-popover")].find((e) => !e.classList.contains("ant-popover-hidden") && e.getBoundingClientRect().width > 0)!;
  const r = p.getBoundingClientRect(), vw = document.documentElement.clientWidth;
  return { 左: Math.round(r.left), 右余: Math.round(vw - r.right), 宽: Math.round(r.width) };
});
// 手机（<768）没有「更多筛选」弹层了，筛选项进底部面板（依据：用户 12-25 一轮审看＋总控看图），390 / 375 由上面「底部面板」用例守
for (const w of [768, 1024, 1199, 1200, 1240, 1280, 1440, 1536]) {
  it(`「更多筛选」弹层贴在视口里、两边各留 ≥8px，点开清单那一屏也是（${w} 宽）`, async () => {
    for (const [名, 开法] of [["客户列表", () => 开(w)], ["客户列表筛了两项", () => 开(w, { 筛: { custStatus: "潜在", stage: "线索" } })], ["市场管理客户页", () => 开市场(w)],
      // Windows / Linux 竖滚动条占宽（15px）：antd 按 innerWidth 算会少扣这一条
      ["客户列表带竖滚动条", async () => { const x = await 开(w); await x.page.addStyleTag({ content: "html{overflow-y:scroll}::-webkit-scrollbar{width:15px}" }); return x; }]] as const) {
      const { page, errors } = await 开法();
      try {
        await page.getByRole("button", { name: /^更多筛选/ }).click();
        await expect.poll(() => page.locator(".ant-popover:visible").count()).toBeGreaterThan(0);
        await page.waitForTimeout(350);
        const a = await 弹层边(page);
        expect(a.左, `${名} ${w} 宽弹层左边`).toBeGreaterThanOrEqual(8);
        expect(a.右余, `${名} ${w} 宽弹层右边`).toBeGreaterThanOrEqual(8);
        const 清单 = page.locator(".ant-popover:visible").getByRole("button", { name: "自定义筛选项" });
        if (await 清单.count()) {
          await 清单.click(); await page.waitForTimeout(350);
          const b = await 弹层边(page);
          expect(b.左, `${名} ${w} 宽清单左边`).toBeGreaterThanOrEqual(8);
          expect(b.右余, `${名} ${w} 宽清单右边`).toBeGreaterThanOrEqual(8);
        }
        expect(await 页横滚(page)).toBe(false);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  });
}

/* F-049 补点（待办 740）：「更多筛选」弹层整个在视口里（右缘 ≤ innerWidth），页面不横滚，弹层里每个字段不比弹层宽、弹层自己不出滚动条 */
// 手机（<768）没有「更多筛选」弹层了，筛选项进底部面板（依据：用户 12-25 一轮审看＋总控看图），390 / 375 由上面「底部面板」用例守
for (const w of [768, 1024, 1199, 1200, 1280, 1440]) {
  it(`「更多筛选」弹层右缘不过视口、页面不横滚、弹层内字段不截（${w} 宽）`, async () => {
    const { page, errors } = await 开(w);
    try {
      await page.getByRole("button", { name: /^更多筛选/ }).click();
      await expect.poll(() => page.locator(".ant-popover:visible").count()).toBeGreaterThan(0);
      await page.waitForTimeout(350);
      const m = await page.evaluate(() => {
        const p = [...document.querySelectorAll<HTMLElement>(".ant-popover")].find((e) => !e.classList.contains("ant-popover-hidden") && e.getBoundingClientRect().width > 0)!;
        const pr = p.getBoundingClientRect(), inner = p.querySelector<HTMLElement>(".ant-popover-container, .ant-popover-inner") ?? p;
        const 越界 = [...inner.querySelectorAll<HTMLElement>("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > pr.right + 0.5; }).length;
        const d = document.documentElement;
        return { 右: pr.right, 视口: window.innerWidth, 页宽: d.scrollWidth, 页可视: d.clientWidth, 内宽: inner.scrollWidth, 内可视: inner.clientWidth, 越界 };
      });
      expect(m.右, `${w} 宽弹层右缘`).toBeLessThanOrEqual(m.视口);
      expect(m.页宽, `${w} 宽页面横滚`).toBeLessThanOrEqual(m.页可视);
      expect(m.内宽, `${w} 宽弹层内容被截`).toBeLessThanOrEqual(m.内可视);
      expect(m.越界, `${w} 宽弹层内伸出弹层右缘的元素`).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

// T-1129：销售管理 1280 宽，搜索框、手机号框的灰色占位字不被切。占位字不算进 input.scrollWidth，按输入框字体量
for (const w of [390, 1280, 1366, 1440]) {
  it(`T-1129：搜索框、手机号框占位字整句放得下（${w} 宽）`, async () => {
    // 手机号默认收着：桌面宽按自己挑过「摆在外面」开；390 按默认开
    const { page, errors } = await 开(w, {}, w < 768 ? {} : { "list-filters:customers": ["phone"] });
    try {
      // 正式页面的筛选条在白底外壳里（1200–1439 搜索框收到 184px，最窄的一档），这里照外壳补上两个类
      await page.addStyleTag({ content: ".fp-search{transition:none!important}" }); // 换类后宽度有过渡，量终值
      await page.locator(".list-bar").first().evaluate((el) => { el.classList.add("pipe-top"); el.parentElement!.classList.add("list-wmod"); });
      const 量 = await page.locator(".list-bar .fp-search input, .list-bar input[inputmode='tel']").evaluateAll((els) => els.map((el) => {
        const i = el as HTMLInputElement; const s = getComputedStyle(i);
        const c = document.createElement("canvas").getContext("2d")!; c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        return { 框宽: i.parentElement!.getBoundingClientRect().width, 白底: !!i.closest(".list-wmod > .pipe-top.list-bar"), 占位字: i.placeholder, 要: Math.ceil(c.measureText(i.placeholder).width), 有: i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) };
      }));
      if (process.env.LA_SHOT) console.log(w, JSON.stringify(量));
      expect(量.length).toBe(w < 768 ? 1 : 2);
      if (w === 1280 || w === 1366) expect(量[0].框宽).toBeLessThanOrEqual(184);
      for (const x of 量) expect(x.要, `${w} 宽「${x.占位字}」要 ${x.要}px、框内 ${x.有}px`).toBeLessThanOrEqual(x.有);
      expect(await 页横滚(page)).toBe(false);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

/** 带 LA_SHOT 目录时拍玻璃、深色各一张（看图用，不参与断言） */
async function 拍(page: import("playwright").Page, 名: string) {
  if (!process.env.LA_SHOT) return;
  await page.screenshot({ path: `${process.env.LA_SHOT}/${名}-frost.png` });
  const 标 = await page.addStyleTag({ content: 读样式文件("dark.css") + 读样式文件("antd-dark.css") });
  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${process.env.LA_SHOT}/${名}-dark.png` });
  await page.evaluate(() => document.documentElement.removeAttribute("data-mode"));
  await 标.evaluate((e) => (e as Element).remove());
}

/* 看图修（UI-1226 戌）：多选框的字和单选框同一个缩进；更多筛选弹层滚动条离框 8px */
const 字缩进 = (page: Page, 面: string) => page.locator(`${面} .ant-select`).evaluateAll((xs) => xs.filter((x) => x.getClientRects().length > 0).map((x) => {
  const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent!.trim() && n.parentElement!.getClientRects().length ? 1 : 3) /* 手机上藏着的长占位字不算 */ });
  const n = w.nextNode()!; const r = document.createRange(); r.selectNodeContents(n);
  return { 字: n.textContent!.trim(), 多: x.classList.contains("ant-select-multiple"), 缩: Math.round(r.getBoundingClientRect().left - x.getBoundingClientRect().left) };
}));
const 缩进齐 = (们: Awaited<ReturnType<typeof 字缩进>>) => {
  expect(们.some((x) => x.多), JSON.stringify(们)).toBe(true);
  expect(们.some((x) => !x.多), JSON.stringify(们)).toBe(true);
  const 单 = 们.find((x) => !x.多)!.缩;
  expect(单).toBeGreaterThanOrEqual(8);
  for (const x of 们) expect(Math.abs(x.缩 - 单), `${x.字} ${JSON.stringify(们)}`).toBeLessThanOrEqual(1);
};

it("更多筛选弹层：多选框占位字和单选框同一缩进；滚动条和框之间留 8px", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.setViewportSize({ width: 1440, height: 420 }); // 矮窗口，弹层要里面滚
    await page.getByRole("button", { name: /^更多筛选/ }).click();
    const 滚 = page.locator(".ant-popover .cf-more-scroll");
    await 滚.waitFor();
    await page.waitForTimeout(400); // 弹层放大出场走完再量
    缩进齐(await 字缩进(page, ".ant-popover"));
    await page.setViewportSize({ width: 1440, height: 900 }); await 拍(page, "more-1440");
    await page.keyboard.press("Escape"); await page.setViewportSize({ width: 1440, height: 420 });
    await page.getByRole("button", { name: /^更多筛选/ }).click(); await page.waitForTimeout(400);
    await 拍(page, "more-1440-矮");
    const 量 = await 滚.evaluate((el) => {
      const 框们 = [...el.querySelectorAll(".ant-select, .ant-picker, .ant-input-affix-wrapper")].map((x) => x.getBoundingClientRect().right);
      return { 要滚: el.scrollHeight > el.clientHeight, 空: el.getBoundingClientRect().left + el.clientWidth - Math.max(...框们), 宽: el.querySelector(".ant-space")!.getBoundingClientRect().width };
    });
    expect(量.要滚).toBe(true);
    expect(量.空).toBeGreaterThanOrEqual(7.5);
    expect(Math.round(量.宽), "框的宽度不因让位变窄").toBe(220);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390 筛选面板：多选框占位字、选了值的字都和单选框同一缩进", async () => {
  for (const 筛 of [{}, { custStatus: "意向" }]) {
    const { page, errors } = await 开(390, { 筛 });
    try {
      await page.locator(".filter-sheet-btn").click();
      await page.locator(".filter-sheet-body .ant-select").first().waitFor();
      await page.waitForTimeout(400);
      缩进齐(await 字缩进(page, ".filter-sheet-body"));
      await 拍(page, `sheet-390-${Object.keys(筛).length}`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/* 下拉的占位字全站一个色：弹层、手机面板里没选值的和筛选行「全部负责人」同色，玻璃和深色对比度都 ≥4.5 */
const 占位色 = (page: Page, 面: string) => page.locator(面).evaluate((root) => {
  const 画 = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const 像素 = (...层: string[]) => { for (const c of 层) { 画.fillStyle = c; 画.fillRect(0, 0, 1, 1); } return [...画.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const 亮 = (p: number[]) => p.map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const 变 = (n: string) => { const d = document.createElement("i"); d.style.color = `var(${n})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  return { 应: 变("--ink-soft"), 们: [...root.querySelectorAll<HTMLElement>(".ant-select-placeholder")].filter((x) => x.getClientRects().length).map((x) => {
    const 底 = [变("--panel"), getComputedStyle(x.closest(".ant-select")!).backgroundColor];
    const 色 = getComputedStyle(x).color; const [a, b] = [亮(像素(...底)), 亮(像素(...底, 色))];
    return { 字: x.textContent, 色, 比: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  }) };
});
for (const [w, 面] of [[1440, ".ant-popover"], [390, ".filter-sheet-body"]] as const) it(`占位字和筛选行同色、对比度 ≥4.5（${w} 宽，玻璃和深色）`, async () => {
  const { page, errors } = await 开(w);
  try {
    if (w >= 768) await page.getByRole("button", { name: /^更多筛选/ }).click(); else await page.locator(".filter-sheet-btn").click();
    await page.locator(`${面} .ant-select`).first().waitFor();
    await page.waitForTimeout(400);
    for (const 暗 of [false, true]) {
      if (暗) { await page.addStyleTag({ content: 读样式文件("dark.css") + 读样式文件("antd-dark.css") }); await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark")); await page.waitForTimeout(400); }
      const r = await 占位色(page, 面);
      expect(r.们.map((x) => x.字)).toEqual(expect.arrayContaining([expect.stringMatching(/阶段/), expect.stringMatching(/进程/)]));
      for (const x of r.们) { expect(x.色, `${x.字} ${暗}`).toBe(r.应); expect(x.比, `${x.字} ${暗}`).toBeGreaterThanOrEqual(4.5); }
      if (process.env.LA_SHOT) await page.screenshot({ path: `${process.env.LA_SHOT}/placeholder-${w}-${暗 ? "dark" : "frost"}.png` });
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 勾选表左右留白同「联系人」表（各 16）；勾中的行是一块圆角淡蓝底、不描边（离白卡边 8；12-26 用户） */
it.each([1440, 390])("勾选框离白卡左 16、末列离右 16，勾中行圆角底离边 8（%i）", async (w) => {
  const { page, errors } = await 开(w, { 能转: true });
  try {
    if (w < 768) return; // 手机是轻卡片、没有表格勾选框
    const 量 = () => page.evaluate(() => {
      const 卡 = document.querySelector(".list.list-wmod")!.getBoundingClientRect();
      const 表 = document.querySelector(".ant-table-content, .ant-table-body")!.getBoundingClientRect();
      const 行 = [...document.querySelectorAll<HTMLElement>("tr.ant-table-row")].slice(0, 2);
      const 框 = (td: Element) => { const s = getComputedStyle(td, "::before"), r = td.getBoundingClientRect(); return { 左: r.left + parseFloat(s.left) - 表.left, 右: 表.right - (r.right - parseFloat(s.right)), 宽: [s.borderTopWidth, s.borderBottomWidth, s.borderLeftWidth, s.borderRightWidth], 底: s.backgroundColor, 层: s.zIndex, 角: s.borderTopLeftRadius + " " + s.borderTopRightRadius, 影: getComputedStyle(td).boxShadow }; };
      return {
        卡差: [表.left - 卡.left, 卡.right - 表.right],
        勾左: 行.map((tr) => tr.querySelector(".ant-checkbox")!.getBoundingClientRect().left - 表.left),
        表头勾左: document.querySelector("thead .ant-checkbox")!.getBoundingClientRect().left - 表.left,
        末距: [...行, document.querySelector<HTMLElement>("thead tr")!].map((tr) => getComputedStyle(tr.lastElementChild!).paddingRight),
        星右余: 行.map((tr) => { const td = tr.firstElementChild!; return td.getBoundingClientRect().right - td.querySelector(".dl-sel-with")!.lastElementChild!.getBoundingClientRect().right; }),
        首: 行.map((tr) => 框(tr.firstElementChild!)), 末: 行.map((tr) => 框(tr.lastElementChild!)),
      };
    });
    await page.locator("tr.ant-table-row .ant-checkbox-input").nth(0).check();
    await page.locator("tr.ant-table-row .ant-checkbox-input").nth(1).check();
    await page.mouse.move(2, 2); // 悬停的行底色深一层，这里量没悬停的
    for (const 滚 of [0, 99999]) {
      await page.evaluate((x) => { document.querySelector(".ant-table-content, .ant-table-body")!.scrollLeft = x; }, 滚);
      const m = await 量();
      expect(m.卡差.every((x) => Math.abs(x) <= 1.5)).toBe(true);
      for (const x of [...m.勾左, m.表头勾左]) expect(Math.abs(x - 16)).toBeLessThanOrEqual(1);
      expect(m.末距).toEqual(["16px", "16px", "16px"]);
      for (const x of m.星右余) expect(x).toBeGreaterThanOrEqual(-0.5);
      for (const x of m.首) { expect(Math.abs(x.左 - 8)).toBeLessThanOrEqual(1); expect(x.宽).toEqual(["0px", "0px", "0px", "0px"]); expect([x.底, x.层]).toEqual(["rgba(37, 99, 235, 0.12)", "-1"]); expect(x.角.startsWith("10px")).toBe(true); expect(x.影).toBe("none"); }
      for (const x of m.末) { expect(Math.abs(x.右 - 8)).toBeLessThanOrEqual(1); expect(x.宽).toEqual(["0px", "0px", "0px", "0px"]); expect(x.角.endsWith("10px")).toBe(true); }
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
