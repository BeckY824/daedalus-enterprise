/**
 * 1213A 条线总管理转「本线非下属」的客户：列表页面入口（真浏览器里挂真 CustomersView + DataList）。
 * 这些客户在「只读」名单里（读得到、写不了），但服务端放行转让：勾选框能勾、操作列出「转让」、批量条只留「转让给同事」；
 * 别线 / 虚线下属的照旧灰、只写「只能看」；混进只读行时退回公海 / 删除 / 批量状态都不摆（服务端本来就整批拦，tests/ent-line-director-transfer-db.test.ts）。
 * 没有日期相关逻辑，不依赖真实今天。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "line-readonly-transfer", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷过=(window.__刷过||0)+1},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=f,领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>[];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[];
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {设列表主人} from '@/lib/list-return';
    // 外壳报现在是谁（AppShell 渲染时调）：window.__人 换人
    设列表主人(window.__人||'A');
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}];
    const 行=(id,phone,pool)=>({id,name:'某某贸易有限公司'+id,phone,school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'跟进中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'2000-10-01T00:00:00.000Z',updatedAt:'2000-10-01T00:00:00.000Z',lastFollowAt:'2000-11-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:'备注'.repeat(20),addrCountry:'中国',extra:{level:'A'},customerNo:Number(id.slice(1)),pool:pool?{reason:'超时回收'}:null});
    // 四行：c1 自己的（能改能删）、c2 别线 / 虚线下属的只读（不能转）、c3 本线非下属的只读但能转、c4 本线非下属的只读但能转
    const rows=[行('c1','13800000001'),行('c2','13800000002'),行('c3','13800000003'),行('c4','13800000004')].map((r)=>({...r,pool:window.__公海行===r.id?{reason:'超时回收'}:null}));
    function Root(){
      return <CustomersView rows={rows} total={4} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{phase:'',node:''}} 客户数={4} 企业版 项目概况={{}} 项目看板 能分配公海={window.__能分配!==false} 只读ids={window.__只读||[]} 只读能转ids={window.__能转||[]} 取同线可选人={window.__公海行?async(范围)=>{(window.__取??=[]).push(范围);return{可选:null,话:null,放回过:{u2:'某客户'}}}:undefined}/>;
    }
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <Root/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


async function 开(page: Page, 只读: string[], 能转: string[], 能分配 = true) {
  await page.goto("http://localhost/customers?page=1");
  await page.evaluate(([a, b, c]) => { Object.assign(window, { __只读: a, __能转: b, __能分配: c }); }, [只读, 能转, 能分配] as const);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.addStyleTag({ content: ".dl-cards{display:none}.dl-cards-on .ant-table{display:block}" });
  await page.locator("tr.ant-table-row").first().waitFor();
}
async function 新页(errors: string[]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://localhost/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  return page;
}
const 框 = (page: Page, id: string) => page.locator(`tr[data-row-key=${id}] .ant-checkbox-input`);
const 勾 = async (page: Page, id: string) => { await 框(page, id).check(); };
const 钮 = (page: Page, 名: RegExp) => page.getByRole("button", { name: 名 });

it("条线总管理：本线非下属的行能勾、操作列出「转让」；别线 / 虚线下属的行灰着、只写「只能看」", async () => {
  const errors: string[] = [];
  const page = await 新页(errors);
  try {
    await 开(page, ["c2", "c3", "c4"], ["c3", "c4"]);
    expect(await 框(page, "c1").isDisabled(), "自己的").toBe(false);
    expect(await 框(page, "c2").isDisabled(), "别线 / 虚线下属").toBe(true);
    expect(await 框(page, "c3").isDisabled(), "本线非下属").toBe(false);
    expect(await 框(page, "c4").isDisabled(), "本线非下属").toBe(false);
    const 行 = (id: string) => page.locator(`tr[data-row-key=${id}]`);
    expect(await 行("c2").innerText()).toContain("只能看");
    expect(await 行("c2").getByRole("button", { name: /^转让/ }).count()).toBe(0);
    expect(await 行("c3").innerText()).not.toContain("只能看");
    expect(await 行("c3").getByRole("button", { name: /^转让/ }).count()).toBe(1);
    // 只读行不给编辑 / 删除：操作列没有「⋯」菜单
    expect(await 行("c3").getByRole("button", { name: /更多操作/ }).count()).toBe(0);
    expect(await 行("c1").getByRole("button", { name: /更多操作/ }).count()).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __push?: string }).__push)).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量条：只勾本线非下属的 → 只出「转让给同事」（能点）；混着自己的也一样；只勾自己的照旧有删除 / 退回公海", async () => {
  const errors: string[] = [];
  const page = await 新页(errors);
  try {
    await 开(page, ["c2", "c3", "c4"], ["c3", "c4"]);
    await 勾(page, "c1");
    await 钮(page, /转让给同事/).waitFor();
    expect(await 钮(page, /删除/).count(), "只勾自己的：有删除").toBe(1);
    expect(await 钮(page, /退回公海/).count(), "只勾自己的：有退回公海").toBe(1);
    await 勾(page, "c3");
    await 勾(page, "c4");
    expect(await 钮(page, /转让给同事/).isDisabled(), "混选能转").toBe(false);
    expect(await 钮(page, /删除/).count(), "混着只读行：不摆删除").toBe(0);
    expect(await 钮(page, /退回公海/).count(), "混着只读行：不摆退回公海").toBe(0);
    await 框(page, "c1").uncheck();
    expect(await 钮(page, /转让给同事/).isDisabled(), "只勾本线非下属").toBe(false);
    expect(await 钮(page, /删除/).count()).toBe(0);
    expect(await 钮(page, /退回公海/).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("普通销售管理 / 销售（只读名单里没有「能转」的）：只读行照旧灰、只写「只能看」，没有「转让」", async () => {
  const errors: string[] = [];
  const page = await 新页(errors);
  try {
    await 开(page, ["c2", "c3", "c4"], [], false);
    for (const id of ["c2", "c3", "c4"]) {
      expect(await 框(page, id).isDisabled(), id).toBe(true);
      expect(await page.locator(`tr[data-row-key=${id}]`).innerText()).toContain("只能看");
      expect(await page.locator(`tr[data-row-key=${id}]`).getByRole("button", { name: /^转让/ }).count()).toBe(0);
    }
    expect(await 框(page, "c1").isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量条提示：含本线非下属的只读行 → 说「含 N 位只能转让的客户，其他操作先去掉这几位」；只勾自己的没有这句", async () => {
  const errors: string[] = [];
  const page = await 新页(errors);
  try {
    await 开(page, ["c2", "c3", "c4"], ["c3", "c4"]);
    const 提示 = page.getByTestId("只能转让提示");
    await 勾(page, "c1");
    await 钮(page, /转让给同事/).waitFor();
    expect(await 提示.count(), "只勾自己的：没有提示").toBe(0);
    await 勾(page, "c3");
    await 勾(page, "c4");
    expect(await 提示.innerText()).toBe("含 2 位只能转让的客户，其他操作先去掉这几位");
    await 框(page, "c4").uncheck();
    expect(await 提示.innerText()).toBe("含 1 位只能转让的客户，其他操作先去掉这几位");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("星标里的公海客户：行菜单「分配给同事」里刚被收回过的那位灰着、写原因（T-1330）", async () => {
  const errors: string[] = [];
  const page = await 新页(errors);
  try {
    await page.addInitScript(() => Object.assign(window, { __公海行: "c1" }));
    await 开(page, [], []);
    await page.locator("tr.ant-table-row").first().getByRole("button", { name: /更多操作/ }).click();
    await page.getByRole("menuitem", { name: "分配给同事" }).hover();
    const 项 = page.getByRole("menuitem", { name: /小李/ });
    await 项.filter({ hasText: "刚从 TA 名下收回：某客户" }).waitFor();
    expect(await 项.getAttribute("aria-disabled")).toBe("true");
    expect(await page.evaluate(() => (window as unknown as { __取: unknown[] }).__取)).toEqual([{ 客户: ["c1"], 公海: true }]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
