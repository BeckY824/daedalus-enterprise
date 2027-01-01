/**
 * 「放回公海」按钮只给能放的人（P-公海-05）：服务端页面把 能放回客户公海（permissions.ts，和动作 放进公海 同一处）的结果传下来，
 * 这里看界面照着摆——
 *   客户详情：能放公海 = false 不摆「退回公海」，true 才摆；
 *   客户列表批量条：勾的全在 放不了ids 里不摆「放回公海」；有一位放得了就摆，点了照旧整批交给服务端（放不了的服务端跳过、提示几位没放）。
 * 1024 / 1280 / 1366 宽、超长客户名：批量条和详情页头不撑出页面、按钮点得到。
 * 判定本身（七种角色 × 客户归谁）在 ent-pool-return-perm-matrix.test.ts。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string, 详情包: string;
const 列表桩: Plugin = { name: "import-perm-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/^\.\/ImportDrawer$/, "export default function D({open}){return <div data-testid='import-drawer' data-open={String(open)}/>}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=async(ids,因)=>{window.__放=ids;window.__放因=因;return{ok:true,updated:1,unchanged:0,没权限:ids.length-1,放了:ids.slice(0,1)}},领取=f,分配公海=f,撤销公海=async(动作,原)=>{window.__撤=[动作,原];return{ok:true}},退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  // 表单那两份料点开才取（11-15，form-data-action.ts）：首屏给了 channels 的用例用不上；没给的点开拿这一份
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:window.__表单渠道??[],建档:window.__表单建档??null});", "async()=>null"));
  // 企业版「新增客户」弹窗（10-31 会议，新客户带潜客培育项目）：向导本身另有测试，这里只看导入导出按钮
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  // 页头「新建 ▾ → 新建项目」那条路（projects/NewProjectFlow.tsx，点了才挂）：里面的选客户、建项目都是 server action，这里换成一块牌子
  stub(/projects\/NewProjectFlow$/, "export default function F(){return <div className='new-proj-flow-stub'/>}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/follow-pick-actions$|^(\.\/|\.\.\/)actions$/, `const f=${空跑};
    export const saveCustomer=async x=>{window.__存=x;return{ok:true,id:'new'}},checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[],savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
const 详情桩: Plugin = { name: "customer-modules", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷=(window.__刷??0)+1},push(u){window.__push=u}});export const usePathname=()=>\"/customers/x\";");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|NewProjectEntry|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/research\/ResearchEntry$/, "export const useResearchEntry=()=>false;");
  stub(/research-actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:'桩'});");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async(ids,因)=>{window.__放因=因;window.__办时记号=window.__在离开(location.pathname);return window.__放回??{ok:false}},领取=async()=>({ok:false}),撤销公海=领取,退回原因选项=async()=>[];");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});"));
  stub(/customer-detail-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const 读同客户上一条=async()=>({ok:true,上一条:null});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 打包 = async (contents: string, plugin: Plugin) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
beforeAll(async () => {
  列表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {原因手写Provider} from '@/components/ReasonWriteGate';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true},{id:'u3',name:'小李',email:'s3',role:'SALES',active:true}];
    const 行=(id,owner,名)=>({id,name:名+长,phone:'1380000000'+id.slice(1),school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:owner,salesOwnerName:owner==='me'?'小王':'小张',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const rows=[行('c1','me','我的'),行('c2','u2','下属的'),行('c3','u2','别线的'),行('c4','u2','别线的二')];
    window.__render=({放不了})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><原因手写Provider 门槛={window.__手写||null}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={4} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{}} 客户数={4} 企业版 能转出自己的 放不了ids={放不了}/>
    </我Provider></原因手写Provider></BusinessProvider></App></ConfigProvider>);
  `, 列表桩);
  详情包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {记来处} from '@/lib/record-from';import {原因手写Provider} from '@/components/ReasonWriteGate';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    window.__记来处=记来处;
    import {正在离开} from '@/lib/leaving';window.__在离开=正在离开;
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'qa',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    const 项目们=[{id:'p1',name:'项目一',phase:'进行中',node:'报价',result:null,pooledAt:null,amount:0,currency:'CNY'}];
    const 项目={跟进去处:[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null,下一步文字:null}],待办计划:[],followUps:[]};
    window.__render=({能放})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><原因手写Provider 门槛={window.__手写||null}><div className='shell'><nav className='rail' aria-label='主导航'/><main className='main app-content' style={{padding:'22px 26px'}}><div>
      <Record customer={{id:'a',extra:null,name:长,phone:'13800138000',school:长,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'u2',salesOwnerName:'小张',signedAmount:0,updatedAt:'2026-01-01T02:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={users} channels={[]} aiEnabled={false} followUpsHasMore={false} 项目们={项目们} 参与项目们={[]} 关联们={[]} 旺旺们={[]} 企业版 能放公海={能放} 能转让客户 {...项目}/>
    </div></main></div></原因手写Provider></BusinessProvider></App></ConfigProvider>);
  `, 详情桩);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(包: string, 参: object, width: number, 等: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://pool-btn.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://pool-btn.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(x => (window as unknown as { __render: (x: object) => void }).__render(x), 参);
  await page.locator(等).first().waitFor();
  return { page, errors };
}
const 宽们 = [1024, 1280, 1366];
const 不撑出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** 按钮整个在视口里、中心点没被别的盖住 */
const 点得到 = (page: Page, sel: string, 字: RegExp) => page.locator(sel).filter({ hasText: 字 }).first().evaluate((el) => {
  const r = el.getBoundingClientRect();
  const 顶 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.left >= 0 && r.right <= window.innerWidth && r.width > 0 && (el === 顶 || el.contains(顶));
});
const 勾 = async (page: Page, ids: string[]) => { for (const id of ids) await page.locator(`tr[data-row-key="${id}"] .ant-checkbox-input`).check(); };
// 企业版批量条按钮 11-12 起叫「退回公海」（D3，和确认框一个说法）
const 批量放回 = (page: Page) => page.locator(".list-sel button").filter({ hasText: /退回公海/ });

it("客户列表批量条：勾的全是放不了的，不摆「退回公海」（三种宽度）", async () => {
  for (const w of 宽们) {
    const { page, errors } = await 开(列表包, { 放不了: ["c3", "c4"] }, w, "tr.ant-table-row");
    try {
      await 勾(page, ["c3", "c4"]);
      await page.locator(".list-sel").waitFor();
      expect(await 批量放回(page).count(), `宽 ${w}`).toBe(0);
      expect(await 不撑出(page), `宽 ${w}`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户列表批量条：勾的里有放得了的就摆，不撑出页面、点得到；点了整批交给服务端", async () => {
  for (const w of 宽们) {
    const { page, errors } = await 开(列表包, { 放不了: ["c3", "c4"] }, w, "tr.ant-table-row");
    try {
      await 勾(page, ["c1", "c2", "c3"]);
      await expect.poll(() => 批量放回(page).count(), { message: `宽 ${w}` }).toBe(1);
      expect(await 不撑出(page), `宽 ${w}`).toBe(true);
      expect(await 点得到(page, ".list-sel button", /退回公海/), `宽 ${w}`).toBe(true);
      await 批量放回(page).click();
      // 批量的确认框也叫「退回公海」（11-12 D3）；11-15 换成后果框：标题不带问号，后果分条
      const 框 = page.getByRole("dialog");
      await expect.poll(() => 框.innerText()).toMatch(/把 \d+ 位退回公海/);
      await 框.getByRole("button", { name: "退回公海" }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __放?: string[] }).__放 ?? null)).toEqual(["c1", "c2", "c3"]);
      // 放不了的服务端跳过，底部撤销条里说几位没放（不再弹顶部提示）
      await expect.poll(() => page.locator(".undo-bar").innerText()).toMatch(/2 位你放不了，没放/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("客户列表批量退回后点撤销：只撤这次真放进去的（服务端回的 放了），没放的不交上去（复审 M1）", async () => {
  const { page, errors } = await 开(列表包, {}, 1280, "tr.ant-table-row");
  try {
    await 勾(page, ["c1", "c2", "c3"]);
    await 批量放回(page).click();
    await page.getByRole("dialog").getByRole("button", { name: "退回公海" }).click();
    await page.locator(".undo-bar").getByRole("button", { name: /撤销/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __撤?: unknown }).__撤 ?? null)).toEqual(["放进", [{ id: "c1", 值: "" }]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户列表：没传 放不了ids（都放得了）照旧摆", async () => {
  const { page, errors } = await 开(列表包, {}, 1280, "tr.ant-table-row");
  try {
    await 勾(page, ["c2"]);
    await expect.poll(() => 批量放回(page).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("客户详情：能放公海 = false「更多操作」里没有「客户退回公海」，true 才有；三种宽度页头不撑出、点得到", async () => {
  for (const w of 宽们) {
    for (const 能放 of [false, true]) {
      const { page, errors } = await 开(详情包, { 能放 }, w, ".rec-head");
      try {
        // 11-12 用户「右上角只保存三个按钮」：客户退回公海收进「客户操作 ▾」（11-21 教练点评改版 PR1 合进「更多操作 ▾」）；能放 = false 时菜单里没有这项（一项都没有整颗不摆）
        const 头钮 = page.locator(".rec-head-acts button").filter({ hasText: /更多操作/ });
        expect(await 不撑出(page), `宽 ${w}`).toBe(true);
        let 项数 = 0;
        if (await 头钮.count()) {
          expect(await 点得到(page, ".rec-head-acts button", /更多操作/), `宽 ${w}`).toBe(true);
          expect(await 头钮.evaluate((el) => el.getBoundingClientRect().height <= 40), `宽 ${w}`).toBe(true);
          await 头钮.click();
          const 项 = page.locator(".rec-head-menu").last().getByRole("menuitem", { name: /^客户退回公海$/ });
          if (能放) await 项.waitFor();
          项数 = await 项.count();
        }
        expect(项数, `宽 ${w} 能放 ${能放}`).toBe(能放 ? 1 : 0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }
});

it.each([[true, "列表批量"], [false, "列表批量"], [true, "客户详情"], [false, "客户详情"]])("T-1086 退回公海框：开关 %s（%s）", async (开, 处) => {
  const 列表 = 处 === "列表批量";
  // 开关值在应用壳下发：渲染前放到窗上
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript((v) => { (window as unknown as { __手写: unknown }).__手写 = v ? { 字: 10, 词: 5 } : null; }, 开);
  await page.route("http://pool-btn.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://pool-btn.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 列表 ? 列表包 : 详情包 });
  await page.evaluate(x => (window as unknown as { __render: (x: object) => void }).__render(x), 列表 ? { 放不了: [] } : { 能放: true });
  try {
    if (列表) { await 勾(page, ["c1"]); await 批量放回(page).click(); }
    else {
      await page.getByRole("button", { name: /更多操作/ }).first().click();
      await page.getByRole("menuitem", { name: /退回公海/ }).click();
    }
    const 框 = page.getByRole("dialog");
    await 框.waitFor();
    if (!开) expect(await 框.getByRole("textbox").count()).toBe(0);
    else {
      const 格 = 框.getByRole("textbox", { name: "退回原因" });
      expect(await 格.getAttribute("placeholder")).toContain("下一位接手的人");
      const 键 = 框.getByRole("button", { name: /退回公海/ });
      expect(await 键.isDisabled()).toBe(true);
      await 格.fill("对方今年没有预算了，明年再说"); // 编造
      await 键.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __放因?: string }).__放因 ?? null)).toBe("对方今年没有预算了，明年再说");
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

const 来处 = "/projects?page=2&phase=x";
const 放了 = { ok: true, updated: 1, unchanged: 0, 没权限: 0, 放了: ["a"] };
it.each([
  ["从项目列表第 2 页带筛选进来：回那张列表", 来处, 放了, 来处, ""],
  ["直接打开详情：回默认列表", "", 放了, "/customers", ""],
  ["超过当日额度挂了审批：留在详情、写明在等审批", 来处, { ok: true, updated: 0, unchanged: 0, 没权限: 0, 放了: [], 待审批: 1, 待审批归: "测试主管" }, null, "审批"],
  ["退回失败：留在详情、写原因", 来处, { ok: false, error: "测试：这次没退成" }, null, "测试：这次没退成"],
] as const)("T-1757 详情点「退回公海」%s", async (_名, 来, 回, 去, 话) => {
  const { page, errors } = await 开(详情包, { 能放: true }, 1280, ".rec-head");
  try {
    await page.evaluate(([来, 回]) => {
      const w = window as unknown as { __放回: unknown; __记来处: (p: string, 前: unknown, 沿用: boolean) => void };
      w.__放回 = 回;
      history.replaceState(null, "", "/customers/a");
      if (来) w.__记来处("/customers/a", { path: (来 as string).split("?")[0], href: 来 }, false);
    }, [来, 回] as const);
    await page.getByRole("button", { name: /更多操作/ }).first().click();
    await page.getByRole("menuitem", { name: /退回公海/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /退回公海/ }).click();
    const 跳 = () => page.evaluate(() => (window as unknown as { __push?: string }).__push ?? null);
    if (去) await expect.poll(跳).toBe(去);
    else {
      await expect.poll(() => page.locator("body").innerText()).toContain(话);
      expect(await 跳()).toBe(null);
    }
    // 办的时候记号在（404 页据此只说「正在返回」）；走开的留着，没成、挂审批的撤掉
    expect(await page.evaluate(() => (window as unknown as { __办时记号?: boolean }).__办时记号)).toBe(true);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __在离开: (p: string) => boolean }).__在离开("/customers/a"))).toBe(!!去);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
