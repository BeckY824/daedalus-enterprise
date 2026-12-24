import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* T-1073「填完一位，接着填下一位」：客户页「我待跟的」点记沟通 → 记录页表单 → 存 / 先不填 / 关。
   记录页、表单、记沟通钮、列表回位（ListMemory）都是真的；路由、服务端动作是桩，due-next 由 page.route 假答 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "next-due-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, `import{useSyncExternalStore as U}from'react';
    const 听=new Set();const 报=()=>听.forEach(f=>f());const 订=f=>{听.add(f);return()=>听.delete(f)};
    const 走=(法,h)=>{window.__去.push(h);history[法](null,'',h);window.scrollTo(0,0);报()};
    window.addEventListener('popstate',报);
    const R={refresh(){},push:h=>走('pushState',h),replace:h=>走('replaceState',h)};
    export const useRouter=()=>R;
    export const usePathname=()=>U(订,()=>location.pathname);
    export const useSearchParams=()=>new URLSearchParams(U(订,()=>location.search));`);
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|LinkedCustomers|NewProjectEntry)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/^\.\/ai$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/^\.\.\/actions$/, 补全动作桩("src/app/(app)/customers/actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/^\.\/useCustomerResearch$/, "export function CustomerResearchCard(){return null} export function CustomerResearchTag(){return null}");
  stub(/^\.\/EntResearchCard$/, "export default function EntResearchCard(){return null}");
  stub(/^\.\/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 项目沟通须知=async()=>(window.__须知??{ok:true,能记:false}),记项目沟通Action=async(id,x)=>{window.__项目存={id,...x};return{ok:true,followUpId:'f1',自动推到:window.__推到}};"));
  stub(/^\.\/actions$/, `
    export const 读同客户上一条=async()=>({ok:true,复制:false});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=async(...a)=>{window.__存.push(a);return window.__存失败?{ok:false,error:'这次没存上'}:{ok:true,id:'f9'}},deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
  
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {带记沟通} from '@/app/(app)/customers/DueFollow';import {ListMemory} from '@/components/ListReturn';import {usePathname} from 'next/navigation';
    window.__去=[];window.__存=[];
    const 行们=Array.from({length:60},(_,i)=>({id:'c'+i,name:'客户'+i}));
    const 列=带记沟通([{key:'action',render:()=>null}],r=>r.name)[0];
    const 名单=<main style={{padding:12}}><table><tbody className='ant-table-tbody'>{行们.map((r,i)=><tr className='ant-table-row' key={r.id} style={{height:48}}><td>{r.name}</td><td>{列.render(undefined,r,i)}</td></tr>)}</tbody></table></main>;
    const 页=(id)=><Record key={id} customer={{id,extra:null,name:'客户'+id.slice(1),phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={[]} channels={[]} aiEnabled={false} followUps={[]} followUpsHasMore={false} 项目们={[]} 旺旺们={[]} 跟进去处={[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null}]} 待办计划={[]}/>;
    const 根=()=>{const p=usePathname();return <><ListMemory/>{p==='/customers'?名单:页(p.split('/')[2])}<nav className='m-bottom-nav' aria-label='底栏'>底栏</nav></>};
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell has-bottom-nav'><根/></div></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" } as never)).outputFiles![0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 宽们 = [["电脑", 1280, 800], ["手机 375", 375, 700]] as const;
const 列表址 = "/customers?scope=due";
/** 队 = 「我待跟的」整张名单；记过的下一次就不在「还到期」里了（照服务端：记了沟通就不算待跟） */
async function open(宽: number, 高: number, 队 = ["c20", "c21", "c22", "c23"]) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://next-due.test/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname !== "/api/customers/due-next") return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" });
    const 记过 = u.searchParams.has("href") ? [] : await page.evaluate(() => (window as unknown as { __存: unknown[] }).__存.length ? (window as unknown as { __记过: string[] }).__记过 : []);
    return r.fulfill({ json: { ids: 队.filter((x) => !记过.includes(x)) } });
  });
  await page.goto("http://next-due.test" + 列表址);
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => Object.assign(window, { __记过: [] }));
  await page.locator("tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 地址 = (page: Page) => page.evaluate(() => location.pathname + location.search);
const 去过 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去);
const 框 = (page: Page) => page.locator(".ant-modal:visible").filter({ has: page.getByRole("button", { name: /^保\s*存$/ }) });
/** 滚到名单中段，点那一位的「记沟通」；返回点之前的滚动位置 */
async function 从列表记(page: Page, id: string) {
  const 钮 = page.getByRole("button", { name: `记沟通 客户${id.slice(1)}`, exact: true });
  await page.evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(250); // ListMemory 隔 150ms 记一次滚动位置
  const y = await page.evaluate(() => window.scrollY);
  await 钮.click();
  await 开着(page, id);
  return y;
}
/** 这一位的记录页开着、表单弹出来了 */
async function 开着(page: Page, id: string) {
  await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(`/customers/${id}`); // 保存钮摆完「已保存」才回调，默认 1 秒不够
  await expect.poll(() => page.locator(".rec-head").innerText()).toContain(`客户${id.slice(1)}`);
  await 框(page).waitFor();
}
async function 填并存(page: Page, id: string) {
  await 框(page).locator("textarea").first().fill("电话聊了报价和交期，对方下周回复确认数量和付款方式");
  await page.evaluate((x) => (window as unknown as { __记过: string[] }).__记过.push(x), id);
  await 框(page).getByRole("button", { name: /^保\s*存$/ }).click();
}
/** 底部三颗钮都在屏内、点得到（没被底栏之类盖住） */
async function 底钮不挡(page: Page) {
  for (const 名 of [/^取\s*消$/, "先不填，下一位", /^保\s*存$/]) {
    const 钮 = 框(page).getByRole("button", { name: 名 });
    await 钮.scrollIntoViewIfNeeded();
    expect(await 钮.evaluate((e) => {
      const r = e.getBoundingClientRect(), 点 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && !!点 && e.contains(点);
    }), String(名)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

for (const [端, 宽, 高] of 宽们) {
  it(`${端}：存完打开下一位；先不填到下一位；最后一位存完提示「都跟完了」回列表`, async () => {
    const { page, errors } = await open(宽, 高, ["c20", "c21", "c22"]);
    try {
      await 从列表记(page, "c20");
      await 底钮不挡(page);
      await 填并存(page, "c20");
      await 开着(page, "c21");
      await 框(page).getByRole("button", { name: "先不填，下一位" }).click();
      await 开着(page, "c22");
      await page.evaluate(() => (window as unknown as { __记过: string[] }).__记过.push("c21")); // c21 当作别处记过了：走到头没有漏的
      await 填并存(page, "c22");
      await page.getByText("都跟完了").waitFor();
      await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(列表址);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：中途关掉回列表原来的滚动位置`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      const y = await 从列表记(page, "c20");
      expect(y).toBeGreaterThan(300);
      await 填并存(page, "c20");
      await 开着(page, "c21");
      await 框(page).getByRole("button", { name: /^取\s*消$/ }).click();
      await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(列表址);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：存失败不跳走、字还在`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      await 从列表记(page, "c20");
      await page.evaluate(() => Object.assign(window, { __存失败: true }));
      await 填并存(page, "c20");
      await page.getByText("这次没存上").first().waitFor();
      await page.waitForTimeout(300);
      expect(await 地址(page)).toBe("/customers/c20");
      expect(await 框(page).locator("textarea").first().inputValue()).toContain("报价和交期");
      expect(await 去过(page)).toHaveLength(1); // 只有进来那一下
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：从别处进来（地址上没有 next=1）不接力`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      // 先走过一趟接力（sessionStorage 里留着名单），再从别处进另一位
      await 从列表记(page, "c20");
      await page.evaluate(() => { history.pushState(null, "", "/customers/c22?do=followup"); dispatchEvent(new PopStateEvent("popstate")); });
      await 开着(page, "c22");
      expect(await 框(page).getByRole("button", { name: "先不填，下一位" }).count()).toBe(0);
      await 填并存(page, "c22");
      await expect.poll(() => 框(page).count(), { timeout: 5000 }).toBe(0);
      await page.waitForTimeout(300);
      expect(await 地址(page)).toBe("/customers/c22");
      expect(await 去过(page)).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);
}
