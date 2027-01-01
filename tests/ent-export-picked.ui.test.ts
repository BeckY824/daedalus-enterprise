/**
 * T-0842 客户列表勾了几位再导出：页头那颗变成「导出勾选的 N 位」，只把勾选的交去导；
 * 没勾选、取消勾选、翻页后清掉勾选（列表现有做法）都照旧是「导出」全部；跨页全选后翻页勾选还在，照导全部勾选的
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string;
const 桩: Plugin = { name: "export-picked", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async(条件,b,进度,signal,勾选)=>{(window.__调??=[]).push(['导',条件,勾选]);return window.__导回??{客户:勾选?勾选.length:60,跟进:0}};");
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
    const 行=(id,名)=>({id,name:名,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:'me',salesOwnerName:'小王',createdAt:new Date(1_700_013_600_000).toISOString(),updatedAt:new Date(1_700_013_600_000).toISOString(),lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const 页行=[[行('c1','甲客户'),行('c2','乙客户'),行('c3','丙客户')],[行('c4','丁客户'),行('c5','戊客户'),行('c6','己客户')]];
    // 参：{页:1|2, 总:60, 词:筛选关键词, 多钮:页头按钮最多的角色}
    window.__render=(参)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={页行[(参.页??1)-1]} total={参.总??60} page={参.页??1} requestedPage={String(参.页??1)} pageSize={3} users={users} channels={[]} filters={{keyword:参.词??''}} 客户数={参.总??60} 企业版 能转出自己的 {...(参.挡话?{新建挡话:参.挡话,能新建:false}:{})} {...(参.多钮?{待交接:3,重复待处理:2,疑似重复数:120,客户范围:{值:'visible',默认:'visible',选项:['mine','joined','visible']}}:{})} 转让原因={{选项:['工作量调整'],自己:'me'}} />
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 参 = { 页?: number; 总?: number; 词?: string; 多钮?: boolean; 挡话?: string };
// 本文件的页面手机宽都照真页面留 .app-content 的左右页边距：客户列表的白块向页边外扩 8
async function 开(width: number, 参: 参 = {}, 设: Record<string, unknown> = {}, 留卡片 = false, 触屏 = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, ...(触屏 ? { hasTouch: true, isMobile: true } : {}) }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  // 真页面列表外面有 .main 的左右内边距（白模块的 1px 边向外让，贴着视口挂会假撑出 2px）
  await page.route("http://export-picked.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}#root{padding:0 var(--content-pad-x,26px)}</style><div id='root'></div>" }));
  await page.goto("http://export-picked.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 列表包 });
  await page.evaluate(([参, 设]) => { for (const [k, v] of Object.entries(设)) Reflect.set(window, k, v); (window as unknown as { __render: (x: unknown) => void }).__render(参); }, [参, 设] as const);
  if (!留卡片) await page.addStyleTag({ content: ".dl-cards{display:none}.dl-cards-on .ant-table{display:block}" }); // ≤767 默认画轻卡片（表格只藏不卸）；本用例测的是表格的勾选 / 横滚，关掉卡片露出表格
  if (!留卡片) await page.locator("tr.ant-table-row").first().waitFor(); // ≤767 是轻卡片、表格只藏不卸
  return { page, errors };
}
const 重画 = (page: Page, 参: 参) => page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render(x), 参);
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 勾 = async (page: Page, ids: string[]) => { for (const id of ids) await page.locator(`tr[data-row-key="${id}"] .ant-checkbox-input`).check(); };
const 条 = (page: Page) => page.getByTestId("cross-page-select");
const 全ids = Array.from({ length: 60 }, (_, i) => "x" + i);

const 导钮 = (page: Page) => page.locator(".cust-head-io").nth(1);
const 导过 = async (page: Page) => (await 调(page)).filter((x) => x[0] === "导").map((x) => x[2]);
const 名 = (page: Page) => 导钮(page).getAttribute("aria-label");

it("没勾选是「导出」、不带名单；勾两位写「导出勾选的 2 位」、只交这两位；取消勾选回到「导出」", async () => {
  const { page, errors } = await 开(1440, { 总: 60, 词: "甲" });
  try {
    expect(await 名(page)).toBe("导出");
    await 导钮(page).click();
    await expect.poll(() => 导过(page)).toEqual([undefined]);
    await 勾(page, ["c1", "c3"]);
    await expect.poll(() => 名(page)).toBe("导出勾选的 2 位");
    expect((await 导钮(page).innerText()).trim()).toBe("导出勾选的 2 位");
    await 导钮(page).hover();
    await page.getByRole("tooltip").filter({ hasText: "只导出勾选的 2 位" }).waitFor();
    await 导钮(page).click();
    await expect.poll(() => 导过(page)).toEqual([undefined, ["c1", "c3"]]);
    await page.getByText("已导出勾选的 2 位").waitFor();
    await page.getByRole("button", { name: "取消选择" }).click();
    await expect.poll(() => 名(page)).toBe("导出");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("勾选的里有几位没导出来：导完那句写明几位", async () => {
  const { page } = await 开(1440, { 总: 60 }, { __导回: { 客户: 1, 跟进: 0 } });
  try {
    await 勾(page, ["c1", "c2", "c3"]);
    await 导钮(page).click();
    await page.getByText(/另外 2 位.*没有导出/).waitFor();
  } finally { await page.close(); }
});

it("翻页：普通勾选照列表现有做法清掉，回到「导出」；跨页全选翻页后还在，导的是全部勾选的", async () => {
  const { page } = await 开(1440, { 总: 60 }, { __全回: { ok: true, ids: 全ids, 只读: 0 } });
  try {
    await 勾(page, ["c1"]);
    await expect.poll(() => 名(page)).toBe("导出勾选的 1 位");
    await 重画(page, { 页: 2, 总: 60 });
    await expect.poll(() => 名(page)).toBe("导出");
    await 重画(page, { 页: 1, 总: 60 });
    await 勾(page, ["c1", "c2", "c3"]);
    await 条(page).getByRole("button", { name: /选择全部 60 位/ }).click();
    await expect.poll(() => 名(page)).toBe("导出勾选的 60 位");
    await 重画(page, { 页: 2, 总: 60 });
    await page.locator('tr[data-row-key="c4"]').waitFor();
    expect(await 名(page)).toBe("导出勾选的 60 位");
    await 导钮(page).click();
    await expect.poll(() => 导过(page)).toEqual([全ids]);
  } finally { await page.close(); }
});

it("悬停说明：「选择全部」不含不能转让的、要导整个筛选结果先取消勾选；只有一页（没有「选择全部」）时不提它；没勾选也不提", async () => {
  const { page } = await 开(1440, { 总: 60 });
  const 说明 = async () => { await page.mouse.move(0, 800); await 导钮(page).hover(); return page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText().catch(() => ""); };
  try {
    await expect.poll(说明).toMatch(/^按当前条件导出 60 位/);
    expect(await 说明()).not.toContain("选择全部");
    await 勾(page, ["c1", "c2"]);
    await expect.poll(说明).toMatch(/^只导出勾选的 2 位.*「选择全部」不含不能转让的.*先取消勾选/);
    await 重画(page, { 总: 3 });
    await 勾(page, ["c1", "c2"]);
    await expect.poll(说明).toMatch(/^只导出勾选的 2 位\S*（含跟进记录）$/);
  } finally { await page.close(); }
});

const 可见字 = async (page: Page) => (await 导钮(page).innerText()).trim(); // innerText 不含 display:none 的字
const 不横溢 = (page: Page) => page.evaluate(() => {
  const 头 = document.querySelector(".page-head")!.getBoundingClientRect();
  const 出 = [...document.querySelectorAll(".page-head button")].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && (r.right > 头.right + 1 || r.left < 头.left - 1));
  return document.documentElement.scrollWidth <= window.innerWidth && 出.length === 0;
});
for (const w of [390, 768, 1024]) for (const 多钮 of [false, true]) it(`${w} 宽${多钮 ? "、页头按钮最多（范围、离职交接、重复客户都在）、电脑宽再让出左栏 240" : ""}：勾选后按钮看得见「导出勾选的 N 位」，取消后回到图标，页头都不横溢`, async () => {
  const { page, errors } = await 开(w, { 总: 60, 多钮 }, {}, w < 768);
  try {
    if (多钮 && w >= 768) await page.addStyleTag({ content: "#root{margin-left:240px;padding:0 16px}" });
    expect(await 可见字(page)).toBe("");
    const 原宽 = (await 导钮(page).boundingBox())!.width;
    expect(await 不横溢(page)).toBe(true);
    if (w < 768) {
      await page.getByRole("button", { name: "选择", exact: true }).click();
      await page.getByRole("checkbox", { name: "选中 乙客户" }).locator("visible=true").click();
    } else await 勾(page, ["c1", "c3"]);
    await expect.poll(() => 可见字(page)).toMatch(/^导出勾选的 \d+ 位$/);
    await 导钮(page).evaluate((b) => Promise.all(b.getAnimations().map((x) => x.finished.catch(() => null)))); // 左右留边有过渡，走完再量
    const 框 = (await 导钮(page).boundingBox())!;
    expect(await 导钮(page).evaluate((b) => parseFloat(getComputedStyle(b).paddingLeft)), "左右留边").toBeGreaterThanOrEqual(12);
    expect(框.width).toBeGreaterThan(原宽 + 40);
    if (w < 768) expect(框.height).toBeGreaterThanOrEqual(44); // 触屏点击区不变小
    expect(await 不横溢(page)).toBe(true);
    if (w >= 768) {
      await page.getByRole("button", { name: "取消选择" }).click();
      await expect.poll(() => 可见字(page)).toBe("");
      await expect.poll(async () => (await 导钮(page).boundingBox())!.width).toBe(原宽);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("1024 宽触屏平板：没勾选时导入、导出两颗点击区都不小于 44×44；勾选后看得见字、仍不小于 44 高", async () => {
  const { page } = await 开(1024, { 总: 60 }, {}, false, true);
  try {
    expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
    for (const i of [0, 1]) {
      const 框 = (await page.locator(".cust-head-io").nth(i).boundingBox())!;
      expect(框.width, `第 ${i + 1} 颗宽`).toBeGreaterThanOrEqual(44);
      expect(框.height, `第 ${i + 1} 颗高`).toBeGreaterThanOrEqual(44);
    }
    await 勾(page, ["c1", "c3"]);
    await expect.poll(() => 可见字(page)).toMatch(/^导出勾选的 \d+ 位$/);
    expect((await 导钮(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  } finally { await page.close(); }
});

for (const 宽 of [1440, 390]) it(`设了「只看某人」（T-0929）${宽} 宽：「新建」「导入」灰着，点了写原因；「导出」照旧能点`, async () => {
  const 话 = "你设了「只看某人」，只能看，不能改，要改请找管理员";
  const { page, errors } = await 开(宽, { 总: 60, 挡话: 话 }, {}, true, 宽 === 390);
  try {
    for (const 钮 of [page.locator(".cust-head-io").first(), page.locator("button").filter({ hasText: /^新建$/ }).first()]) {
      expect(await 钮.isDisabled()).toBe(true);
      const 壳 = page.locator(".why-off[data-off]").filter({ has: 钮 }).last();
      expect(await 壳.getAttribute("aria-description")).toBe(话);
      if (宽 === 390) await 壳.tap(); else await 壳.hover();
      await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").filter({ hasText: 话 }).first().waitFor();
    }
    expect(await 导钮(page).isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
