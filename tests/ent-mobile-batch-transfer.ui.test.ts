/**
 * T-0736（E-1412-03）：手机宽（≤767）客户列表能进入勾选、选多位、批量转让、取消。
 * 走的是电脑端同一个批量转让框、同一个服务端动作、同一套「能不能转」判定；不能批量的人手机上看不到任何入口。
 */
import { 选到 } from "./helpers/pick-option";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string;
const 桩: Plugin = { name: "mobile-batch", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=async(ids,因)=>{(window.__调??=[]).push(['放',ids,因]);return{ok:true,updated:ids.length,unchanged:0}},领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>['联系不上','预算不足','其他'];`);
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/(^|\/)handover-actions$/, `
    const 记=(k)=>async(id)=>{(window.__调??=[]).push([k,id]);return window.__交接回??{ok:true,客户:3}};
    export const 确认交接=记('确认'),拒收交接=记('拒收'),撤回交接=记('撤回'),改接手人=记('改');`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    const 名='某某超长贸易进出口有限公司'.repeat(6);
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,bulkFollowStatus=f,撤销改负责人=f,saveChannel=f,供应商候选=async()=>[];
    export const assignSalesOwner=async(ids,to,因)=>{(window.__调??=[]).push(['转',ids,to,因]);return window.__转回??{ok:true,updated:ids.length,unchanged:0,原值:ids.map(id=>({id,值:'me'}))}};
    export const 取全部客户ids=async(条件)=>{(window.__调??=[]).push(['全',条件]);return window.__全回??{ok:true,ids:[],只读:0}};
    export const deleteCustomers=async(ids)=>{(window.__调??=[]).push(['删',ids]);return window.__删回??{ok:true,deleted:ids.length}};
    export const 删除前清点=async()=>({跟进:6,计划和待办:0,签约:0,签约金额:[],联系人:2,线索:0,进回收站:true,保留天数:30,项目:1});
    export const 客户删除预检=async()=>({ok:true});
    export const 转走项目预览of=async(ids,to)=>({项目数:1,项目:[{name:'VR 乐园二期'+名,客户:名,负责人:null}],...(window.__要确认===undefined?{}:{要确认:typeof window.__要确认==='function'?window.__要确认(to):window.__要确认})});
    export const savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };


const 打包 = async (contents: string) => (await build({ stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
beforeAll(async () => {
  列表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';
    const root=createRoot(document.getElementById('root'));
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    const 行=(id,名)=>({id,name:名,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'2000-01-01T00:00:00.000Z',updatedAt:'2000-01-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const 页行=[[行('c1',长),行('c2','乙客户'),行('c3','丙客户')],[行('c4','丁客户'),行('c5','戊客户'),行('c6','己客户')]];
    // 参：{页:1|2, 总:60, 词:筛选关键词}
    window.__render=(参)=>root.render(<div className='has-bottom-nav'><ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={页行[(参.页??1)-1]} total={参.总??60} page={参.页??1} requestedPage={String(参.页??1)} pageSize={3} users={users} channels={[]} 只读ids={参.只读??[]} 放不了ids={参.放不了??[]} 删不了ids={参.删不了??[]} filters={{keyword:参.词??''}} 客户数={参.总??60} 企业版 能转出自己的={参.能转??true} 没开通批量转让={参.没批量??false} 能删={参.能删??true} 转让原因={{选项:['工作量调整'],自己:'me'}} />
    </我Provider></BusinessProvider></App></ConfigProvider></div>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 没批量?: boolean; 能删?: boolean; 页?: number; 总?: number; 词?: string; 能转?: boolean; 只读?: string[]; 放不了?: string[]; 删不了?: string[] };
async function 开(width: number, 参: 参 = {}, 设: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width, height: 844 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://mobile-batch.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root' style='padding:0 12px'></div>" }));
  await page.goto("http://mobile-batch.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 列表包 });
  await page.evaluate(([参, 设]) => { for (const [k, v] of Object.entries(设)) Reflect.set(window, k, v); (window as unknown as { __render: (x: unknown) => void }).__render(参); }, [参, 设] as const);
  await page.locator(width < 768 ? ".dl-card" : "tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 重画 = (page: Page, 参: 参) => page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render(x), 参);
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 去过 = (page: Page) => page.evaluate(() => (window as unknown as { __push?: string }).__push ?? null);
const 卡 = (page: Page, id: string) => page.locator(`.dl-card[data-row-key="${id}"]`);
// 按屏幕坐标点（和手指一样）：勾选态里卡内容不接点击，落点归整张卡
const 点处 = async (page: Page, id: string, 哪: string) => {
  const b = (await 卡(page, id).locator(哪).boundingBox())!;
  await page.mouse.click(b.x + 4, b.y + b.height / 2);
};
const 点卡 = (page: Page, id: string) => 点处(page, id, ".dl-card-meta");
const 进勾选 = (page: Page) => page.getByRole("button", { name: "选择", exact: true }).click();
const 批量条 = (page: Page) => page.locator(".list-sel");
const 不横溢 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth
  && [...document.querySelectorAll(".dl-card, .dl-sort-bar, .list-sel, .list-xsel")].every((e) => e.getBoundingClientRect().right <= window.innerWidth + 0.5));

it("P-界面-79 390：进入勾选、点卡即选、看到已选几位、转让给同事交的就是选中的那几位；完了回到点卡进详情", async () => {
  const { page, errors } = await 开(390);
  try {
    expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(0);
    await 进勾选(page);
    expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(3);
    // 长名字那张：点名字也是勾选，不进详情
    await 点处(page, "c1", ".dl-card-name");
    await 点卡(page, "c2");
    expect(await 去过(page)).toBeNull();
    expect(await 卡(page, "c1").getAttribute("aria-checked")).toBe("true");
    expect(await 批量条(page).innerText()).toContain("2 位已选");
    expect(await 不横溢(page)).toBe(true);
    // 手机上只摆「转让给同事」
    for (const 钮 of [/删除/, /退回公海/, /放回公海/]) expect(await 批量条(page).getByRole("button", { name: 钮 }).count()).toBe(0);
    await 批量条(page).getByRole("button", { name: /转让给同事$/ }).click();
    const 框 = page.getByRole("dialog");
    await 选到(page, 框.getByRole("combobox", { name: "转给谁" }), "小张");
    await 框.getByRole("button", { name: "转给小张" }).click();
    await expect.poll(async () => (await 调(page)).find((x) => x[0] === "转")?.slice(1, 3)).toEqual([["c1", "c2"], "u2"]);
    await expect.poll(() => page.locator(".dl-card .ant-checkbox").count()).toBe(0);
    expect(await 批量条(page).count()).toBe(0);
    await 框.waitFor({ state: "hidden" }); // 框收起的动画里遮罩还挡着点击
    await 点卡(page, "c3");
    expect(await 去过(page)).toBe("/customers/c3");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：取消退出并清空；键盘空格能勾；条抬到底栏上面、右边让出悬浮球", async () => {
  const { page, errors } = await 开(390);
  try {
    await 进勾选(page);
    await 卡(page, "c2").focus();
    await page.keyboard.press("Space");
    expect(await 批量条(page).innerText()).toContain("1 位已选");
    const 位 = await 批量条(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { bottom: parseFloat(s.bottom), right: el.getBoundingClientRect().right, 宽: window.innerWidth };
    });
    // 底栏高 56（18-nav-mobile.css 的 --bnav-h），条要贴在它上面
    expect(位.bottom, JSON.stringify(位)).toBeGreaterThanOrEqual(56);
    expect(位.right, JSON.stringify(位)).toBeLessThanOrEqual(位.宽 - 56);
    await page.getByRole("button", { name: "取消", exact: true }).click();
    expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(0);
    expect(await 批量条(page).count()).toBe(0);
    await 进勾选(page);
    expect(await 卡(page, "c2").getAttribute("aria-checked")).toBe("false");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：全选本页后能选全部（跨页）；翻页保留、换筛选清空，同电脑端", async () => {
  const 全ids = Array.from({ length: 60 }, (_, i) => "x" + i);
  const { page, errors } = await 开(390, { 总: 60 }, { __全回: { ok: true, ids: 全ids, 只读: 0 } });
  try {
    await 进勾选(page);
    await page.getByRole("button", { name: "全选本页" }).click();
    expect(await 批量条(page).innerText()).toContain("3 位已选");
    await page.getByTestId("cross-page-select").getByRole("button", { name: "选择全部 60 位（按当前筛选）" }).click();
    await expect.poll(() => 批量条(page).innerText()).toContain("60 位已选");
    expect(await 不横溢(page)).toBe(true);
    await 重画(page, { 页: 2, 总: 60 });
    await 卡(page, "c4").waitFor();
    expect(await 批量条(page).innerText()).toContain("60 位已选");
    await 重画(page, { 页: 1, 总: 60, 词: "乙" });
    await expect.poll(() => 批量条(page).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：跨页全选后那颗钮叫「取消本页」、只去掉本页；没跨页全选时还叫「取消全选」", async () => {
  const 全ids = ["c1", "c2", "c3", ...Array.from({ length: 57 }, (_, i) => "x" + i)];
  const { page, errors } = await 开(390, { 总: 60 }, { __全回: { ok: true, ids: 全ids, 只读: 0 } });
  try {
    await 进勾选(page);
    await page.getByRole("button", { name: "全选本页" }).click();
    expect(await page.locator(".dl-pick-all").innerText()).toBe("取消全选");
    await page.getByTestId("cross-page-select").getByRole("button", { name: /选择全部 60 位/ }).click();
    await expect.poll(() => 批量条(page).innerText()).toContain("60 位已选");
    await page.getByRole("button", { name: "取消本页" }).click();
    expect(await 批量条(page).innerText()).toContain("57 位已选");
    expect(await page.locator(".dl-pick-all").innerText()).toBe("全选本页");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：只读行勾不了、全选本页不算它", async () => {
  const { page, errors } = await 开(390, { 总: 3, 只读: ["c2"] });
  try {
    await 进勾选(page);
    expect(await 卡(page, "c2").getAttribute("aria-disabled")).toBe("true");
    await 点卡(page, "c2");
    expect(await 批量条(page).count()).toBe(0);
    await page.getByRole("button", { name: "全选本页" }).click();
    expect(await 批量条(page).innerText()).toContain("2 位已选");
    expect(await 去过(page)).toBeNull();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：不能批量转让的人看不到任何入口，点卡照旧进详情", async () => {
  const { page, errors } = await 开(390, { 能转: false });
  try {
    expect(await page.getByRole("button", { name: "选择", exact: true }).count()).toBe(0);
    expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(0);
    await 点卡(page, "c2");
    expect(await 去过(page)).toBe("/customers/c2");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1280：不出手机那排「选择」钮，表格勾选和批量条照旧", async () => {
  const { page, errors } = await 开(1280);
  try {
    expect(await page.getByRole("button", { name: "选择", exact: true }).count()).toBe(0);
    await page.locator('tr[data-row-key="c2"] .ant-checkbox-input').check();
    expect(await 批量条(page).innerText()).toContain("1 位已选");
    expect(await 批量条(page).getByRole("button", { name: /退回公海/ }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-0456 1280：批量条「删除客户」「转让给同事」灰着时，键盘也读得到为什么；换勾能动的就不出", async () => {
  const { page, errors } = await 开(1280, { 放不了: ["c2"], 删不了: ["c2"] });
  try {
    await page.locator('tr[data-row-key="c2"] .ant-checkbox-input').check();
    for (const [钮, 话] of [[/删除客户$/, "勾的都不是你负责的，删不了；换勾你负责的客户再删"], [/转让给同事$/, "不能由你转让"]] as const) {
      const 灰 = 批量条(page).getByRole("button", { name: 钮 });
      expect(await 灰.isDisabled()).toBe(true);
      await 灰.locator("xpath=..").focus();
      await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").filter({ hasText: 话 }).waitFor();
    }
    await page.locator('tr[data-row-key="c3"] .ant-checkbox-input').check();
    const 删 = 批量条(page).getByRole("button", { name: /删除客户$/ });
    expect(await 删.isEnabled()).toBe(true);
    expect(await 删.locator("xpath=..").getAttribute("tabindex")).toBeNull();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("P-界面-79 390：勾了不能由自己转的，「转让给同事」灰着，为什么直接写在条里（手机没有悬停）", async () => {
  const { page, errors } = await 开(390, { 放不了: ["c2"] });
  try {
    await 进勾选(page);
    await 点卡(page, "c2");
    expect(await 批量条(page).getByRole("button", { name: /转让给同事$/ }).isDisabled()).toBe(true);
    expect(await 批量条(page).innerText()).toContain("不能由你转让");
    expect(await 批量条(page).getByText(/不能由你转让/).isVisible()).toBe(true);
    expect(await 不横溢(page)).toBe(true);
    await 点卡(page, "c2"); await 点卡(page, "c3");
    expect(await 批量条(page).innerText()).not.toContain("不能由你转让");
    expect(await 批量条(page).getByRole("button", { name: /转让给同事$/ }).isEnabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("390：条上的 × 和「取消」一样，清空并退出勾选；「选择」「全选本页」「×」手指热区 ≥ 44、不被裁", async () => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  page.setDefaultTimeout(5000);
  try {
    await page.route("http://mobile-batch.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><style>body{margin:0}</style><div id='root' style='padding:0 12px'></div>" }));
    await page.goto("http://mobile-batch.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 列表包 });
    await 重画(page, {});
    await page.locator(".dl-card").first().waitFor();
    // 盒子中心上下左右各 21px 都落在自己身上
    const 够 = (选: string) => page.locator(选).evaluate((el) => {
      const b = el.getBoundingClientRect(), x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2;
      return [[0, -21], [0, 21], [-21, 0], [21, 0]].filter(([dx, dy]) => { const 点 = document.elementFromPoint(x + dx, y + dy); return !(点 && el.contains(点)); });
    });
    expect(await 够(".dl-sort-bar > .ant-btn:last-child")).toEqual([]);
    await 进勾选(page);
    expect(await 够(".dl-pick-all")).toEqual([]);
    expect(await 够(".dl-sort-bar > .ant-btn:last-child")).toEqual([]);
    await 点卡(page, "c2");
    await page.waitForTimeout(400);
    expect(await 够(".list-sel-float-x")).toEqual([]);
    await 批量条(page).getByRole("button", { name: "取消选择" }).click();
    expect(await 批量条(page).count()).toBe(0);
    expect(await page.locator(".dl-card .ant-checkbox").count()).toBe(0);
    expect(await page.getByRole("button", { name: "选择", exact: true }).count()).toBe(1);
  } finally { await page.context().close(); }
});

it("390：没给手机批量的卡片页，带着勾选缩到手机宽也不露电脑批量条（退回公海、删除）；拉宽了还在", async () => {
  const { page, errors } = await 开(1280, { 能转: false });
  try {
    await page.locator('tr[data-row-key="c2"] .ant-checkbox-input').check();
    expect(await 批量条(page).count()).toBe(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".dl-card").first().waitFor();
    expect(await 批量条(page).count()).toBe(0);
    expect(await page.getByTestId("cross-page-select").count()).toBe(0);
    await page.setViewportSize({ width: 1280, height: 844 });
    await expect.poll(() => 批量条(page).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 「选择全部」的请求还在路上，人已经换了筛选 / 取消 / 翻页 / 去掉了一位：旧名单回来不能再勾上（会转错人）
for (const 宽 of [390, 1280]) for (const 怎么 of ["换词", "取消", "翻页", "去掉一位"] as const) it(`${宽}：「选择全部」请求途中${怎么}，旧名单回来不勾上`, async () => {
  const { page, errors } = await 开(宽, { 总: 60 });
  try {
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__全回 = new Promise((r) => { w.__放 = () => r({ ok: true, ids: Array.from({ length: 60 }, (_, i) => "x" + i), 只读: 0 }); }); });
    if (宽 < 768) { await 进勾选(page); await page.getByRole("button", { name: "全选本页" }).click(); }
    else await page.getByRole("checkbox", { name: "全选本页" }).first().check();
    await page.getByTestId("cross-page-select").getByRole("button", { name: /选择全部 60 位/ }).click();
    await expect.poll(async () => (await 调(page)).filter((x) => x[0] === "全").length).toBe(1);
    if (怎么 === "换词") await 重画(page, { 页: 1, 总: 60, 词: "乙" });
    else if (怎么 === "翻页") await 重画(page, { 页: 2, 总: 60 });
    else if (怎么 === "去掉一位") { if (宽 < 768) await 点卡(page, "c2"); else await page.locator('tr[data-row-key="c2"] .ant-checkbox-input').uncheck(); }
    else if (宽 < 768) await page.getByRole("button", { name: "取消", exact: true }).click();
    else await 批量条(page).getByRole("button", { name: "取消选择" }).click();
    // 去掉一位：剩下两位还勾着；别的几种整份清空
    const 还勾着 = async () => ((await 批量条(page).count()) ? (await 批量条(page).innerText()).match(/\d+ 位已选/)?.[0] : "无");
    const 应剩 = 怎么 === "去掉一位" ? "2 位已选" : "无";
    await expect.poll(还勾着).toBe(应剩);
    await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await page.waitForTimeout(200);
    expect(await 还勾着()).toBe(应剩);
    expect(await page.getByTestId("cross-page-select").count()).toBe(0);
    // 作废之后还能重新选全部，不会卡在「正在取全部名单…」
    if (怎么 === "翻页") await page.locator(宽 < 768 ? '.dl-card[data-row-key="c4"]' : 'tr[data-row-key="c4"]').waitFor();
    if (宽 < 768) { if (怎么 === "取消") await 进勾选(page); await page.getByRole("button", { name: "全选本页" }).click(); }
    else await page.getByRole("checkbox", { name: "全选本页" }).first().check();
    await page.getByTestId("cross-page-select").getByRole("button", { name: /选择全部 60 位/ }).click();
    await expect.poll(() => 批量条(page).innerText()).toContain("60 位已选");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("没开通批量转让（付费，T-0813）：手机没有「选择」入口；电脑勾了也没有「转让给同事」，打开着照旧有", async () => {
  const 手机 = await 开(390, { 没批量: true });
  try {
    expect(await 手机.page.getByRole("button", { name: "选择", exact: true }).count()).toBe(0);
    expect(手机.errors).toEqual([]);
  } finally { await 手机.page.close(); }
  for (const 没批量 of [false, true]) {
    const { page, errors } = await 开(1280, { 没批量 });
    try {
      await page.locator("tr.ant-table-row .ant-checkbox-input").first().check();
      await page.locator("tr.ant-table-row .ant-checkbox-input").nth(1).check();
      expect(await page.getByRole("button", { name: /转让给同事$/ }).count()).toBe(没批量 ? 0 : 1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("没开通批量转让：全选本页后不给「选择全部」；一样批量操作都没有的人连勾选列也没有，还能退回公海 / 删除的照旧勾", async () => {
  const 都放不了 = ["c1", "c2", "c3"];
  for (const [参, 有勾, 有跨页] of [
    [{ }, true, true],
    [{ 没批量: true }, true, false],
    [{ 没批量: true, 能删: false }, true, false], // 还能退回公海
    [{ 没批量: true, 放不了: 都放不了 }, true, false], // 还有删除
    [{ 没批量: true, 能删: false, 放不了: 都放不了 }, false, false],
  ] as const) {
    const { page, errors } = await 开(1280, { ...参, 总: 60, ...("放不了" in 参 ? { 放不了: [...参.放不了] } : {}) });
    try {
      await page.locator('tr[data-row-key="c2"]').waitFor();
      expect(await page.locator("tr.ant-table-row .ant-checkbox-input").count()).toBe(有勾 ? 3 : 0);
      if (有勾) {
        await page.getByRole("checkbox", { name: "全选本页" }).first().check();
        expect(await 批量条(page).innerText()).toContain("3 位已选");
        expect(await page.getByTestId("cross-page-select").count()).toBe(有跨页 ? 1 : 0);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
