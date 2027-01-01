/**
 * 客户页页头「重复客户处理」入口（左栏没有「项目」，/projects/attach 只能从通知进）：有等我动手的才出、带数；0 / 没给不出；
 * 窄宽度（768–1199）同离职交接钮收成图标 + 数，字靠 aria-label / Tooltip。数怎么算在 tests/ent-repeat-inquiry-v1.test.ts「角标的数」。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string;
const 列表桩: Plugin = { name: "import-perm-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/^\.\/ImportDrawer$/, "export default function D({open}){return <div data-testid='import-drawer' data-open={String(open)}/>}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=async(ids)=>{window.__放=ids;return{ok:true,updated:1,unchanged:0,没权限:ids.length-1}},领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  // 表单那两份料点开才取（11-15，form-data-action.ts）：首屏给了 channels 的用例用不上；没给的点开拿这一份
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:window.__表单渠道??[],建档:window.__表单建档??null});", "async()=>null"));
  // 企业版「新增客户」弹窗（10-31 会议，新客户带潜客培育项目）：向导本身另有测试，这里只看导入导出按钮
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  // 页头「新建 ▾ → 新建项目」那条路（projects/NewProjectFlow.tsx，点了才挂）：里面的选客户、建项目都是 server action，这里换成一块牌子
  stub(/projects\/NewProjectFlow$/, "export default function F(){return <div className='new-proj-flow-stub'/>}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=async x=>{window.__存=x;return{ok:true,id:'new'}},checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[];
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 打包 = async (contents: string, plugin: Plugin) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
beforeAll(async () => {
  列表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    const 行=(id)=>({id,name:'客户'+长,phone:'13800000000',school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:'u2',salesOwnerName:'小张',createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null});
    const 范围={值:'我可见的',默认:'我可见的',选项:['我负责的','我参与的','我可见的']};
    window.__render=({待交接,重复待处理,导入导出=true,有范围=true})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <div style={{padding:'16px'}}><CustomersView rows={[行('c1'),行('c2')]} total={2} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{}} 客户数={2} 企业版 能导入导出={导入导出} 待交接={待交接} 重复待处理={重复待处理} 客户范围={有范围?范围:undefined}/></div>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, 列表桩);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(参: object, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, ...(width < 768 ? { isMobile: true, hasTouch: true } : {}) }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://head.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://head.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 列表包 });
  await page.evaluate(x => (window as unknown as { __render: (x: object) => void }).__render(x), 参);
  await page.locator(".page-head-a").first().waitFor();
  return { page, errors };
}

it("有待处理的重复咨询：页头出现「重复客户处理」按钮，数对、指向 /projects/attach；超过 99 显示 99+", async () => {
  const { page, errors } = await 开({ 重复待处理: 3 }, 1440);
  try {
    const 钮 = page.locator('.page-head-a button[aria-label="重复客户处理 3"]');
    expect(await 钮.count()).toBe(1);
    expect((await 钮.locator(".cust-head-ho-t").textContent())?.trim()).toBe("重复客户处理");
    expect((await 钮.locator(".cust-head-ho-n").textContent())?.trim()).toBe("3");
    expect(await page.locator('.page-head-a a[href="/projects/attach"]').count()).toBe(1);
    await page.evaluate(() => (window as unknown as { __render: (x: object) => void }).__render({ 重复待处理: 120 }));
    expect((await page.locator('.page-head-a button[aria-label="重复客户处理 120"] .cust-head-ho-n').textContent())?.trim()).toBe("99+");
  } finally { await page.close(); }
  expect(errors).toEqual([]);
});

it("没有待处理（0 / 没给）：页头不出现「重复客户处理」；和离职交接钮互不影响", async () => {
  for (const 参 of [{ 重复待处理: 0 }, { 重复待处理: null }, {}, { 待交接: 2 }]) {
    const { page, errors } = await 开(参, 1440);
    try {
      expect(await page.locator('.page-head-a button[aria-label^="重复客户处理"]').count(), JSON.stringify(参)).toBe(0);
      expect(await page.locator('.page-head-a a[href="/projects/attach"]').count()).toBe(0);
    } finally { await page.close(); }
    expect(errors).toEqual([]);
  }
  const { page } = await 开({ 待交接: 2, 重复待处理: 4 }, 1440);
  try {
    expect(await page.locator('.page-head-a button[aria-label="离职交接 2"]').count()).toBe(1);
    expect(await page.locator('.page-head-a button[aria-label="重复客户处理 4"]').count()).toBe(1);
  } finally { await page.close(); }
});

it.each([1024, 390])("%ipx：窄宽度按钮仍在屏里、点得到、不横滚（768–1199 收成图标 + 数）", async (w) => {
  const { page, errors } = await 开({ 重复待处理: 5, 待交接: 3 }, w);
  try {
    const 钮 = page.locator('.page-head-a button[aria-label="重复客户处理 5"]');
    expect(await 钮.count()).toBe(1);
    if (w >= 768) {
      expect(await 钮.locator(".cust-head-ho-t").isVisible()).toBe(false);
      expect(await 钮.locator(".anticon").first().isVisible()).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
    const r = await 钮.boundingBox();
    expect(r && r.x >= 0 && r.x + r.width <= w).toBe(true);
  } finally { await page.close(); }
  expect(errors).toEqual([]);
});
