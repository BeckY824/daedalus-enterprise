/**
 * E-698 批量退公海二次确认：一次勾超过 10 家，确认框写「将把 N 家客户退回公海」并多一条家数提醒；10 家（含）以内照旧；
 * 取消不执行。只前端确认，服务端不强制。认元素用 role / 文字。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string;
const 桩: Plugin = { name: "cust-list-confirm", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(u){window.__push=u},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/ImportDrawer$/, "export default function D(){return null}");
  stub(/follow-ups\/plans\/PlansDrawer$/, "export default function P(){return null}");
  stub(/^\.\/export-client$/, "export const 完整导出=async()=>({ok:true});");
  stub(/pool-claim-actions$|(^\.\/|customers\/)pool-actions$/, `const f=${空跑};export const 放进公海=async(...a)=>{(window.__调??=[]).push(['放',...a]);return window.__放回??{ok:true,updated:a[0].length,unchanged:0}},放回额度预告=async(n,ids)=>{(window.__问??=[]).push(ids);return{已用:0,会挂起:0,审批人:null,...(window.__预告?{线索判断:window.__预告}:{})}},领取=f,分配公海=f,撤销公海=f,退回原因选项=async()=>['联系不上','预算不足','其他'];`);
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
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,saveChannel=f,供应商候选=async()=>[];
    export const assignSalesOwner=async(ids,to,因)=>{(window.__调??=[]).push(['转',ids,to,因]);return window.__转回??{ok:true,updated:ids.length,unchanged:0,原值:ids.map(id=>({id,值:'me'}))}};
    export const deleteCustomers=async(ids)=>{(window.__调??=[]).push(['删',ids]);return window.__删回??{ok:true,deleted:ids.length}};
    export const 删除前清点=async()=>({跟进:6,计划和待办:0,签约:0,签约金额:[],联系人:2,线索:0,进回收站:true,保留天数:30,项目:1});
    export const 客户删除预检=async()=>({ok:true});
    export const 转走项目预览of=async(ids,to)=>{if(window.__慢预览)await window.__慢预览;return({项目数:1,项目:[{name:'VR 乐园二期'+名,客户:名,负责人:null}],...(window.__要说明?{要说明:true,同事在推:[],最近跟进:null,重复咨询:0}:{}),...(window.__要确认===undefined?{}:{要确认:typeof window.__要确认==='function'?window.__要确认(to):window.__要确认})})};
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
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张'+'超长名字'.repeat(8),email:'s2',role:'SALES',active:true},{id:'u3',name:'小李',email:'s3',role:'SALES',active:true}];
    const 行=(id,owner,名)=>({id,name:名+长,phone:'1380000000'+id.slice(1),school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:owner,salesOwnerName:owner==='me'?'小王':'小张',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const rows=Array.from({length:12},(_,i)=>行('c'+(i+1),'me','我的'+(i+1)));
    window.__render=()=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={12} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{}} 客户数={12} 企业版 能转出自己的 删不了ids={['c3']} 转让原因={{选项:['工作调整','其他'],自己:'me'}}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 页面照 AppShell 套一层正文：手机档的左右内距在它身上，白模块向外扩的 8 落在里面 */
async function 开(包: string, width: number, 等: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  // 真页面列表外面有 .main 的左右内边距（白模块的 1px 边向外让，贴着视口挂会假撑出 2px）
  await page.route("http://cust-confirm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}#root{padding:0 var(--content-pad-x,26px)}</style><main class='main app-content'><div id='root'></div></main>" }));
  await page.goto("http://cust-confirm.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.locator(等).first().waitFor();
  return { page, errors };
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 批量钮 = (page: Page, 字: RegExp) => page.locator(".list-sel").getByRole("button", { name: 字 });
const 框 = (page: Page) => page.getByRole("dialog");
/** 框不撑出页面、框里也没横滚；确认键整个在视口里、中心点没被盖住 */
async function 框量(page: Page, 键: RegExp) {
  const 不撑出 = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const 框内 = await 框(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth);
  const 点得到 = await 框(page).getByRole("button", { name: 键 }).evaluate((el) => {
    const r = el.getBoundingClientRect(); const 顶 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight && (el === 顶 || el.contains(顶));
  });
  return { 不撑出, 框内, 点得到 };
}
const 好 = { 不撑出: true, 框内: true, 点得到: true };


const 勾n = async (page: Page, n: number) => { for (let i = 1; i <= n; i++) await page.locator(`tr[data-row-key="c${i}"] .ant-checkbox-input`).check(); };

for (const [n, 弹] of [[10, false], [11, true]] as const) {
  it(`勾 ${n} 家退回公海：${弹 ? "确认框写「将把 N 家客户退回公海」+ 家数提醒" : "照旧「把 N 位退回公海」，没有「将把」和家数提醒"}`, async () => {
    const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
    try {
      await 勾n(page, n);
      await 批量钮(page, /退回公海/).click();
      await expect.poll(() => 框(page).isVisible()).toBe(true);
      const 字 = await 框(page).innerText();
      if (弹) {
        expect(字).toContain(`将把 ${n} 家客户退回公海`);
        expect(字).toContain(`这次一共 ${n} 家`);
      } else {
        expect(字).toContain(`把 ${n} 位退回公海`);
        expect(字).not.toContain("将把");
        expect(字).not.toContain("这次一共");
      }
      expect(await 调(page)).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("勾 11 家：取消不执行，确认才退", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await 勾n(page, 11);
    await 批量钮(page, /退回公海/).click();
    await expect.poll(() => 框(page).innerText()).toContain("将把 11 家客户退回公海");
    await 框(page).getByRole("button", { name: /^取\s?消$/ }).click();
    await expect.poll(() => 框(page).isVisible()).toBe(false);
    expect(await 调(page), "取消不执行").toEqual([]);

    await 批量钮(page, /退回公海/).click();
    await 框(page).getByRole("radio", { name: "联系不上" }).click();
    expect(await 框量(page, /^退回公海$/)).toEqual(好);
    await 框(page).getByRole("button", { name: "退回公海" }).click();
    await expect.poll(async () => ((await 调(page))[0] ?? [])[1]).toHaveLength(11);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

const 预告 = { 线索: 3, 选项: ["有效但不想跟", "需培育"] };
it("T-0853 退多位、名下有线索：只多一问，没选确认键点不了；选了带给服务端一次；被拒原因写在框里不关框；390 宽放得下", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await page.evaluate((预) => { Reflect.set(window, "__预告", 预); Reflect.set(window, "__放回", { ok: false, error: "线索变了，重新点一次" }); }, 预告);
    await 勾n(page, 11);
    await 批量钮(page, /退回公海/).click();
    await expect.poll(() => 框(page).innerText()).toContain("名下有 3 条线索一起进公海");
    expect(await page.evaluate(() => (Reflect.get(window, "__问") as string[][]).map((x) => x.length)), "一批只问一次").toEqual([11]);
    expect(await 框(page).getByRole("radiogroup", { name: /线索判断/ }).count()).toBe(1);
    expect(await 框(page).getByRole("radio", { name: "无效" }).count()).toBe(0);
    const 确认 = 框(page).getByRole("button", { name: /^退回公海$/ });
    await 框(page).getByRole("radio", { name: "联系不上" }).click();
    expect(await 确认.isDisabled(), "没选线索判断").toBe(true);
    await 框(page).getByRole("radio", { name: "需培育" }).click();
    expect(await 确认.isDisabled()).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await 框量(page, /^退回公海$/)).toEqual(好);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/T-0853-390.png` });
    await page.setViewportSize({ width: 1280, height: 900 });
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/T-0853-1280.png` });
    await 确认.click();
    await expect.poll(() => 框(page).getByRole("alert").innerText()).toContain("线索变了");
    await page.evaluate(() => Reflect.deleteProperty(window, "__放回"));
    await 确认.click();
    await expect.poll(() => 框(page).isVisible()).toBe(false);
    const 放 = await 调(page);
    expect(放).toHaveLength(2);
    expect(放[1].slice(2)).toEqual(["联系不上", "需培育"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-0853 不用问（开关关着 / 名下没线索）：框里没有线索判断，交上去的和原来一样只有客户和原因", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await 勾n(page, 2);
    await 批量钮(page, /退回公海/).click();
    await 框(page).getByRole("radio", { name: "联系不上" }).click();
    expect(await 框(page).innerText()).not.toContain("线索判断");
    await 框(page).getByRole("button", { name: "退回公海" }).click();
    await expect.poll(async () => (await 调(page)).length).toBe(1);
    expect((await 调(page))[0]).toEqual(["放", ["c1", "c2"], "联系不上"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-0902 退了一部分、有几位没放：390 宽提示条折行，原因看得全", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    const 条 = page.locator(".undo-bar");
    await page.evaluate((r) => Reflect.set(window, "__放回", r), { ok: true, updated: 1, unchanged: 0, 没权限: 0, 放了: ["c1"], 刚变了: 1, 有订单: 1, 订单项目: "超长订单项目名".repeat(6) });
    await 勾n(page, 3);
    await 批量钮(page, /退回公海/).click();
    await 框(page).getByRole("radio", { name: "联系不上" }).click();
    await 框(page).getByRole("button", { name: /^退回公海$/ }).click();
    await expect.poll(() => 条.innerText()).toContain("1 位刚换了负责人或刚有变动，没放（刷新后再看）");
    await page.setViewportSize({ width: 390, height: 844 });
    const 量 = await 条.evaluate((el) => {
      const 字 = el.querySelector(".undo-t")!, r = el.getBoundingClientRect();
      return { 看得全: 字.scrollWidth <= 字.clientWidth + 1 && 字.scrollHeight <= 字.clientHeight + 1, 在屏里: r.left >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight };
    });
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/T-0902-390.png` });
    expect(量).toEqual({ 看得全: true, 在屏里: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
