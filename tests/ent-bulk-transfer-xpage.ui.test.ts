/**
 * 客户页批量转让：跨页全选（11-29）
 *   - 本页全勾、筛选结果比本页多 -> 「已选本页 N 位 · 选择全部 M 位（按当前筛选）」；点了按同一份筛选取全部 id
 *   - 选了全部后批量条只留「转让给同事」；翻页勾选保留；换筛选清空；服务端拒了原因写在条上
 *   - 转让框默认接手人为空；375 / 390 / 1280 宽不横溢
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string;
const 桩: Plugin = { name: "bulk-transfer-xpage", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/^\.\/pool-actions$/, `const f=${空跑};export const 放进公海=async(ids,因)=>{(window.__调??=[]).push(['放',ids,因]);return{ok:true,updated:ids.length,unchanged:0}},领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>['联系不上','预算不足','其他'];`);
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/projects\/new\/ProjectWizard$/, "export function 建档弹窗(){return null}");
  stub(/projects\/NewProjectFlow$/, "export default function F(){return null}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/^\.\/handover-actions$/, `
    const 记=(k)=>async(id)=>{(window.__调??=[]).push([k,id]);return window.__交接回??{ok:true,客户:3}};
    export const 确认交接=记('确认'),拒收交接=记('拒收'),撤回交接=记('撤回'),改接手人=记('改');`);
  stub(/^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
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
    const 行=(id,名)=>({id,name:名,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const 页行=[[行('c1','甲客户'),行('c2','乙客户'),行('c3','丙客户')],[行('c4','丁客户'),行('c5','戊客户'),行('c6','己客户')]];
    // 参：{页:1|2, 总:60, 词:筛选关键词}
    window.__render=(参)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={页行[(参.页??1)-1]} total={参.总??60} page={参.页??1} requestedPage={String(参.页??1)} pageSize={3} users={users} channels={[]} filters={{keyword:参.词??''}} 客户数={参.总??60} 企业版 能转出自己的 转让原因={{选项:['工作量调整'],自己:'me'}} />
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 页?: number; 总?: number; 词?: string };
async function 开(width: number, 参: 参 = {}, 设: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://bulk-transfer-xpage.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://bulk-transfer-xpage.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ content: "@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}" }); await page.addScriptTag({ content: 列表包 });
  await page.evaluate(([参, 设]) => { for (const [k, v] of Object.entries(设)) Reflect.set(window, k, v); (window as unknown as { __render: (x: unknown) => void }).__render(参); }, [参, 设] as const);
  await page.addStyleTag({ content: ".dl-cards{display:none}.dl-cards-on .ant-table{display:block}" }); // ≤767 默认画轻卡片（表格只藏不卸）；本用例测的是表格的勾选 / 横滚，关掉卡片露出表格
  await page.locator("tr.ant-table-row").first().waitFor(); // ≤767 是轻卡片、表格只藏不卸
  return { page, errors };
}
const 重画 = (page: Page, 参: 参) => page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render(x), 参);
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 勾 = async (page: Page, ids: string[]) => { for (const id of ids) await page.locator(`tr[data-row-key="${id}"] .ant-checkbox-input`).check(); };
const 条 = (page: Page) => page.getByTestId("cross-page-select");
const 不横溢 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const 全ids = Array.from({ length: 60 }, (_, i) => "x" + i);

it("跨页全选：本页全勾且总数比本页多 -> 出「选择全部 60 位」；点了按筛选取全部、批量条只留「转让给同事」、转让框默认接手人为空、交上去是全部 60 位", async () => {
  for (const w of [375, 390, 1280]) {
    const { page, errors } = await 开(w, { 总: 60, 词: "甲" }, { __全回: { ok: true, ids: 全ids, 只读: 2 } });
    try {
      expect(await 条(page).count()).toBe(0);
      await 勾(page, ["c1", "c2"]);
      expect(await 条(page).count()).toBe(0);
      await 勾(page, ["c3"]);
      await 条(page).waitFor();
      expect(await 条(page).innerText()).toContain("已选本页 3 位");
      await 条(page).getByRole("button", { name: "选择全部 60 位（按当前筛选）" }).click();
      await expect.poll(() => 条(page).innerText()).toMatch(/已选全部 60 位（按当前筛选，只读的 2 位已剔除）/);
      expect((await 调(page)).filter((x) => x[0] === "全").map((x) => (x[1] as { keyword: string }).keyword)).toEqual(["甲"]);
      const 批量条 = page.locator(".list-sel");
      expect(await 批量条.innerText()).toContain("60 位已选");
      expect(await 批量条.getByRole("button", { name: /转让给同事$/ }).count()).toBe(1);
      for (const 钮 of [/删除/, /退回公海/, /放回公海/]) expect(await 批量条.getByRole("button", { name: 钮 }).count()).toBe(0);
      expect(await 不横溢(page)).toBe(true);
      await 批量条.getByRole("button", { name: /转让给同事$/ }).click();
      const 框 = page.getByRole("dialog");
      await 框.waitFor();
      expect(await 框.locator(".ant-select-selection-item").count()).toBe(0);
      expect(await 框.getByRole("button", { name: /^转给/ }).count()).toBe(0);
      await 框.getByRole("combobox", { name: "转给谁" }).click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小张" }).click();
      await 框.getByRole("button", { name: "转给小张" }).click();
      await expect.poll(async () => (await 调(page)).some((x) => x[0] === "转")).toBe(true);
      const 转 = (await 调(page)).find((x) => x[0] === "转")!;
      expect(转[1]).toEqual(全ids);
      expect(转[2]).toBe("u2");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("跨页全选：无权转让的剔掉有提示；选了全部后又取消几位，条上改写「已选 N 位」不再写「已选全部」", async () => {
  const ids = ["c1", "c2", "c3", ...Array.from({ length: 57 }, (_, i) => "x" + i)];
  const { page, errors } = await 开(1280, { 总: 63, 词: "" }, { __全回: { ok: true, ids, 只读: 0, 无权: 3 } });
  try {
    await 勾(page, ["c1", "c2", "c3"]);
    await 条(page).getByRole("button", { name: /选择全部 63 位/ }).click();
    await expect.poll(() => 条(page).innerText()).toMatch(/已选全部 60 位（按当前筛选，无权转让或移交中的 3 位已剔除）/);
    await page.locator('tr[data-row-key="c1"] .ant-checkbox-input').uncheck();
    await expect.poll(() => 条(page).innerText()).toMatch(/已选 59 位/);
    expect(await 条(page).innerText()).not.toContain("已选全部");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("跨页全选：选了全部后翻页，页外勾选保留；换了筛选条件才清空；取消选择清空并收起条", async () => {
  const { page, errors } = await 开(1280, { 总: 60, 词: "" }, { __全回: { ok: true, ids: 全ids, 只读: 0 } });
  try {
    await 勾(page, ["c1", "c2", "c3"]);
    await 条(page).getByRole("button", { name: /选择全部 60 位/ }).click();
    await expect.poll(() => 条(page).innerText()).toMatch(/已选全部 60 位（按当前筛选）/);
    await 重画(page, { 页: 2, 总: 60, 词: "" });
    await page.locator('tr[data-row-key="c4"]').waitFor();
    expect(await page.locator(".list-sel").innerText()).toContain("60 位已选");
    expect(await 条(page).innerText()).toContain("已选全部 60 位");
    // 页外保留：本页的行没勾上（不在名单里），取消勾一行 -> 59
    await 重画(page, { 页: 2, 总: 60, 词: "" });
    await 重画(page, { 页: 1, 总: 60, 词: "" });
    await page.locator('tr[data-row-key="c1"]').waitFor();
    expect(await page.locator(".list-sel").innerText()).toContain("60 位已选");
    // 换筛选：清空
    await 重画(page, { 页: 1, 总: 60, 词: "乙" });
    await expect.poll(() => page.locator(".list-sel").count()).toBe(0);
    expect(await 条(page).count()).toBe(0);
    // 再选再清除
    await 勾(page, ["c1", "c2", "c3"]);
    await 条(page).getByRole("button", { name: /选择全部 60 位/ }).click();
    await 条(page).getByRole("button", { name: "清除选择" }).click();
    await expect.poll(() => page.locator(".list-sel").count()).toBe(0);
    expect(await 条(page).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("跨页全选：没有跨页（总数 = 本页）不出条；服务端拒（超上限）时原因写在条上、勾选仍是本页", async () => {
  const 无 = await 开(1280, { 总: 3 });
  try {
    await 勾(无.page, ["c1", "c2", "c3"]);
    expect(await 条(无.page).count()).toBe(0);
    expect(await 无.page.locator(".list-sel").innerText()).toContain("3 位已选");
  } finally { await 无.page.close(); }
  const 拒 = await 开(1280, { 总: 3000 }, { __全回: { ok: false, error: "按当前筛选有 3000 位，超过一次最多选 2000 位，请先缩小筛选范围" } });
  try {
    await 勾(拒.page, ["c1", "c2", "c3"]);
    await 条(拒.page).getByRole("button", { name: /选择全部 3000 位/ }).click();
    await expect.poll(() => 条(拒.page).getByRole("alert").innerText()).toContain("超过一次最多选 2000 位");
    expect(await 拒.page.locator(".list-sel").innerText()).toContain("3 位已选");
    expect(拒.errors).toEqual([]);
  } finally { await 拒.page.close(); }
});

it("转让后撤销条时长：99 位 8 秒、100 位 10 秒", async () => {
  for (const [位数, 毫秒] of [[99, 8000], [100, 10000]] as const) {
    const ids = Array.from({ length: 位数 }, (_, i) => "x" + i);
    const { page, errors } = await 开(1280, { 总: 60, 词: "甲" }, { __全回: { ok: true, ids, 只读: 0 } });
    try {
      await 勾(page, ["c1", "c2", "c3"]);
      await 条(page).getByRole("button", { name: /^选择全部/ }).click();
      await page.locator(".list-sel").getByRole("button", { name: /转让给同事$/ }).click();
      const 框 = page.getByRole("dialog");
      await 框.getByRole("combobox", { name: "转给谁" }).click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小张" }).click();
      await 框.getByRole("button", { name: "转给小张" }).click();
      const 撤销条 = page.locator(".undo-bar");
      await 撤销条.waitFor();
      expect(await 撤销条.locator(".undo-ring").evaluate((el) => (el as unknown as HTMLElement).style.getPropertyValue("--undo-ms"))).toBe(`${毫秒}ms`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
