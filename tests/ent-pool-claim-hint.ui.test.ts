/**
 * 公海行「领取」被领取闸挡下的反馈（12-03 审查建议）：挡下时出一条轻提示（同一秒只一次），一次领取进行中时该行按钮转圈、再点不重复领。
 * 闸的判定规则（菜单开合后 500ms 内不接、进行中不接）在 ent-pool-click-guard.test.ts。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 列表桩: Plugin = { name: "claim-hint", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D({open}){return <div data-testid='import-drawer' data-open={String(open)}/>}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=async(ids)=>{window.__放=ids;return{ok:true,updated:1,unchanged:0,没权限:ids.length-1,放了:ids.slice(0,1)}},领取=async(ids)=>{window.__领取次数=(window.__领取次数||0)+1;await new Promise(r=>{window.__放行=r});return{ok:true,updated:1,unchanged:0}},分配公海=f,撤销公海=async(动作,原)=>{window.__撤=[动作,原];return{ok:true}},退回原因选项=async()=>[];`);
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

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true}];
    const 行=(id)=>({id,name:'公海客户'+id,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:null,salesOwnerName:null,pool:{reason:'手动',pooledAt:'2026-10-01T00:00:00.000Z'},createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const rows=[行('c1'),行('c2')];
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={2} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{pool:"1"}} 客户数={0} 公海数={2} 客户页签="公海" 企业版/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [列表桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.stack ?? e.message));
  await page.route("http://claim-hint.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://claim-hint.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.locator("button.row-act").first().waitFor();
  return { page, errors };
}

it("领取进行中：该行按钮转圈；再点别行被闸挡下，出一条提示、同一秒只出一次；领完恢复", async () => {
  const { page, errors } = await 开();
  try {
    const 领 = (id: string) => page.locator(`tr[data-row-key="${id}"] button[aria-label^="领取"]`);
    await 领("c1").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __领取次数?: number }).__领取次数)).toBe(1);
    await expect.poll(() => 领("c1").evaluate(el => el.classList.contains("ant-btn-loading"))).toBe(true);
    expect(await 领("c2").evaluate(el => el.classList.contains("ant-btn-loading"))).toBe(false);
    await 领("c2").click(); await 领("c1").click({ force: true });
    const 提示 = page.getByText("操作太快了，请稍后再点");
    await 提示.first().waitFor();
    expect(await 提示.count(), "同一秒只弹一次").toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __领取次数?: number }).__领取次数), "被挡的不再发领取").toBe(1);
    await page.evaluate(() => (window as unknown as { __放行: () => void }).__放行());
    await expect.poll(() => 领("c1").evaluate(el => el.classList.contains("ant-btn-loading"))).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
