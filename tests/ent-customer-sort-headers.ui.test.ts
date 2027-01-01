/**
 * 客户列表排序统一用表头箭头（12-09）：右上角单独的「排序」按钮已去掉；
 * 有天然先后的列（创建时间、转入时间、最近跟进、等级）才带箭头，名称 / 状态不带；
 * 点表头切换 sort 参数；当前按哪列、升降序箭头亮着（默认 = 创建时间降序）
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 列表桩: Plugin = { name: "import-perm-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u;if(window.__服务端换)setTimeout(()=>window.__设板(b=>!b),60)},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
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
  // 牌子放在一个真的 antd 弹框里：看「关了焦点回到『新建』」用（弹框关掉把焦点还给打开那一刻有焦点的元素）
  stub(/projects\/NewProjectFlow$/, "import {useState} from 'react';import {Modal} from 'antd';export default function F(){const [o,s]=useState(true);return <Modal open={o} title='新增项目' footer={null} onCancel={()=>s(false)}><div className='new-proj-flow-stub'/></Modal>}");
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
    const 行=(id)=>({id,name:'客户'+id,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'跟进中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:T(1),updatedAt:T(1),lastFollowAt:T(30),转入时间:id==='c1'?T(5):null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:null,extra:{level:'A'},customerNo:12});
    const T=(d)=>new Date(1e12+d*864e5).toISOString();
    const rows=[行('c1'),行('c2')];
    const s=window.__sort||'';
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView 节点排序={s.startsWith('node')?s:''} 项目概况={window.__概况} rows={rows} total={2} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{phase:'',node:'',sort:s}} 客户数={2} 企业版 项目看板 能新建和领取 创建排序={s.startsWith('created')?s:''} 跟进排序={s.startsWith('follow')?s:''} 转入排序={s.startsWith('in-')?s:''} 编号排序={s.startsWith('no-')?s:''} 等级排序={s.startsWith('level')?s:''}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [列表桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cust-sort.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://cust-sort.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: w >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:12px 16px}" });
  await page.evaluate(() => localStorage.setItem("list-cols:customers", JSON.stringify(["phone", "level", "projectNode", "custStatus", "salesOwnerName", "lastFollowAt", "createdAt", "transferInAt"])));
  await page.evaluate((x) => Object.assign(window, x), 设);
  await page.addScriptTag({ content: 包 });
  // 窄屏（≤767）是轻卡片、表格只藏不卸：等行挂上即可，不要求可见
  await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" });
  return { page, errors };
}
const 参数 = (page: Page) => page.evaluate(() => new URL(String((window as unknown as { __push?: string }).__push || "/x"), "http://a").searchParams.get("sort") ?? "");

const 有箭头的列 = (page: Page) => page.evaluate(() => [...document.querySelectorAll("thead th")].filter((th) => th.querySelector(".ant-table-column-sorters")).map((th) => (th.textContent ?? "").trim()));
const 亮着的 = (page: Page) => page.evaluate(() => [...document.querySelectorAll("thead th.ant-table-column-sort")].map((th) => `${(th.textContent ?? "").trim()}:${th.querySelector(".ant-table-column-sorter-up.active") ? "升" : th.querySelector(".ant-table-column-sorter-down.active") ? "降" : "?"}`));

for (const w of [1280, 390]) {
  it(`${w} 宽：右上角没有「排序」按钮；只有有先后的列带表头箭头，名称 / 状态不带`, async () => {
    const { page, errors } = await 开(w);
    // 电脑宽没有任何「排序」按钮；窄宽（轻卡片、表头隐藏）在卡片上方有一个紧凑的排序菜单钮（12-10，见下方用例）
    expect(await page.getByRole("button", { name: "排序" }).count()).toBe(w >= 768 ? 0 : 1);
    expect(await page.locator(".cust-sort-btn").count()).toBe(0);
    const 列 = await 有箭头的列(page);
    for (const 要 of ["创建时间", "转入时间", "最近跟进", "编号"]) expect(列.some((t) => t.includes(要)), `${w} 缺 ${要}`).toBe(true);
    for (const 不要 of ["客户名称", "客户状态", "负责人"]) expect(列.some((t) => t.includes(不要)), `${w} 不该有 ${不要}`).toBe(false);
    expect(errors).toEqual([]); await page.close();
  });
}

it("编号（T-0158）：点表头 → no-asc → no-desc → 回默认；带 sort=no-desc 进来时编号的降序箭头亮", async () => {
  const { page } = await 开(1280);
  await page.locator("thead th.dl-col-customerNo").click();
  expect(await 参数(page)).toBe("no-asc");
  await page.close();
  const 二 = await 开(1280, { __sort: "no-asc" });
  expect(await 亮着的(二.page)).toEqual([expect.stringContaining("编号:升")]);
  await 二.page.locator("thead th.dl-col-customerNo").click();
  expect(await 参数(二.page)).toBe("no-desc");
  await 二.page.close();
  const 三 = await 开(1280, { __sort: "no-desc" });
  expect(await 亮着的(三.page)).toEqual([expect.stringContaining("编号:降")]);
  await 三.page.locator("thead th.dl-col-customerNo").click();
  expect(await 参数(三.page)).toBe("");
  await 三.page.close();
});

it("默认（没带 sort）：创建时间的降序箭头亮着；点创建时间 → created-asc；再点 → 回默认（空）", async () => {
  const { page } = await 开(1280);
  expect(await 亮着的(page)).toEqual([expect.stringContaining("创建时间:降")]);
  await page.locator("thead th.dl-col-createdAt").click();
  expect(await 参数(page)).toBe("created-asc");
  await page.close();
  const 二 = await 开(1280, { __sort: "created-asc" });
  expect(await 亮着的(二.page)).toEqual([expect.stringContaining("创建时间:升")]);
  await 二.page.locator("thead th.dl-col-createdAt").click();
  expect(await 参数(二.page)).toBe("");
  await 二.page.close();
});

it("转入时间：点表头 → in-desc → in-asc → 回默认；带 sort=in-desc 进来时转入时间的降序箭头亮；没有转入时间的行写「—」", async () => {
  const { page } = await 开(1280);
  const 头 = page.locator("thead th.dl-col-transferInAt");
  await 头.click();
  expect(await 参数(page)).toBe("in-desc");
  await page.close();
  const 二 = await 开(1280, { __sort: "in-desc" });
  expect(await 亮着的(二.page)).toEqual([expect.stringContaining("转入时间:降")]);
  expect(await 二.page.locator("tr.ant-table-row").nth(1).locator("td.dl-col-transferInAt").innerText()).toBe("—");
  await 二.page.locator("thead th.dl-col-transferInAt").click();
  expect(await 参数(二.page)).toBe("in-asc");
  await 二.page.close();
  const 三 = await 开(1280, { __sort: "in-asc" });
  expect(await 亮着的(三.page)).toEqual([expect.stringContaining("转入时间:升")]);
  await 三.page.locator("thead th.dl-col-transferInAt").click();
  expect(await 参数(三.page)).toBe("");
  await 三.page.close();
});

it("带着 sort=follow-desc 进来：只有最近跟进的降序箭头亮，创建时间不再亮", async () => {
  const { page } = await 开(1280, { __sort: "follow-desc" });
  expect(await 亮着的(page)).toEqual([expect.stringContaining("最近跟进:降")]);
  await page.close();
});

it("三态循环：等级 升 → 降 → 回默认（第 3 次点击去掉 sort；3703 实操曾停在降序）", async () => {
  const 点后 = async (sort: string) => {
    const { page } = await 开(1280, sort ? { __sort: sort } : {});
    await page.locator("thead th.dl-col-level").click();
    const v = await 参数(page); await page.close(); return v;
  };
  expect(await 点后("")).toBe("level-asc");
  expect(await 点后("level-asc")).toBe("level-desc");
  expect(await 点后("level-desc")).toBe("");
});

it("默认列（创建时间，默认降序）：降 → 升 → 回默认；显式 created-desc 同样", async () => {
  for (const [进来, 点后] of [["", "created-asc"], ["created-desc", "created-asc"], ["created-asc", ""]] as const) {
    const { page } = await 开(1280, 进来 ? { __sort: 进来 } : {});
    await page.locator("thead th.dl-col-createdAt").click();
    expect(await 参数(page), `进来 ${进来 || "默认"}`).toBe(点后);
    await page.close();
  }
});

it("键盘：表头回车和点击走同一套循环", async () => {
  const { page } = await 开(1280, { __sort: "follow-desc" });
  await page.locator("thead th.dl-col-lastFollowAt").focus();
  await page.keyboard.press("Enter");
  expect(await 参数(page)).toBe("");
  await page.close();
});

it("窄宽（390）卡片上方有排序菜单：当前排序名跟表头同一份 sort；选同一项走同一循环；菜单项 = 表头可排的列", async () => {
  const 钮 = (page: Page) => page.getByRole("button", { name: /^排序/ });
  const { page, errors } = await 开(390);
  expect(await 钮(page).count()).toBe(1);
  expect(await 钮(page).getAttribute("aria-label")).toBe("排序：创建时间 ↓"); // 默认 = 创建时间降序，和表头亮的一致
  await 钮(page).click();
  const 项 = await page.getByRole("menuitem").allInnerTexts();
  for (const 要 of ["创建时间", "转入时间", "最近跟进", "级别"]) expect(项.some((t) => t.includes(要)), `菜单缺 ${要}`).toBe(true);
  expect(项.some((t) => t.includes("客户名称") || t.includes("客户状态"))).toBe(false);
  await page.getByRole("menuitem", { name: /最近跟进/ }).click();
  expect(await 参数(page)).toBe("follow-asc");
  expect(errors).toEqual([]); await page.close();
  const 二 = await 开(390, { __sort: "follow-asc" });
  expect(await 钮(二.page).getAttribute("aria-label")).toBe("排序：最近跟进 ↑");
  await 钮(二.page).click();
  await 二.page.getByRole("menuitem", { name: /最近跟进/ }).click();
  expect(await 参数(二.page)).toBe("follow-desc");
  await 二.page.close();
  const 三 = await 开(390, { __sort: "follow-desc" });
  await 钮(三.page).click();
  await 三.page.getByRole("menuitem", { name: /最近跟进/ }).click();
  expect(await 参数(三.page)).toBe("");
  await 三.page.close();
});

it("电脑宽（1280）不出现排序菜单钮", async () => {
  const { page } = await 开(1280);
  expect(await page.locator(".dl-sort-bar").count()).toBe(0);
  await page.close();
});

for (const w of [1280, 1440]) {
  it(`当前节点（1214A-sort2）${w} 宽：有表头箭头；列名没被挤断（scrollWidth ≤ clientWidth）；点表头 → node-asc → node-desc → 回默认；带 sort=node-desc 进来降序箭头亮`, async () => {
    const 概况 = { c1: { 项目数: 1, 当前节点: "方案敲定", 当前阶段: "商机" }, c2: { 项目数: 1, 当前节点: "交付验收", 当前阶段: "订单" } };
    const { page, errors } = await 开(w, { __概况: 概况 });
    expect(await 有箭头的列(page)).toEqual(expect.arrayContaining([expect.stringContaining("当前节点")]));
    const 量 = await page.evaluate(() => { const th = document.querySelector("thead th.dl-col-projectNode") as HTMLElement; const t = th.querySelector(".ant-table-column-title") as HTMLElement; return { 列宽: Math.round(th.getBoundingClientRect().width), 标题宽: Math.round(t.getBoundingClientRect().width), 标题scroll: t.scrollWidth, 标题client: t.clientWidth, 文: (t.textContent ?? "").trim() }; });
    console.log(`量 ${w}：当前节点列 ${量.列宽}px，列名 ${量.标题宽}px（scroll ${量.标题scroll} / client ${量.标题client}）`);
    expect(量.文).toBe("当前节点");
    expect(量.标题scroll, "列名没被截断").toBeLessThanOrEqual(量.标题client);
    await page.locator("thead th.dl-col-projectNode").click();
    expect(await 参数(page)).toBe("node-asc");
    expect(errors).toEqual([]);
    await page.close();
    const 降 = await 开(w, { __概况: 概况, __sort: "node-desc" });
    expect(await 亮着的(降.page)).toEqual([expect.stringContaining("当前节点:降")]);
    await 降.page.locator("thead th.dl-col-projectNode").click();
    expect(await 参数(降.page)).toBe("");
    await 降.page.close();
  });
}
