/**
 * 客户列表确认改版（PR7a，原型 cu.transfer / cu.return / cu.delete / cu.bulkdel / cu.handover，P-界面-40/42/43、P-转-16）：
 *   每个要确认的事「不确认不生效」：点了取消，服务端动作一次都没调；
 *   批量删除 / 转让被服务端挡（权限）：原因写在框里、框不关，页面上没有任何「已删除 / 已转给」的成功说法；
 *   批量删除勾到别人的：不整批拦，框里写「跳过」谁，只把自己的交给服务端；
 *   转让三层合一：选人、一起转走的项目、生效（负责人本人 = 接手人确认后生效）、原因在一个框里；
 *   确认接手：不再弹确认，按钮原地变「✓ 已接手」；拒收开框写原因（T-1565）；
 *   1024 / 1280 / 1366 宽、超长客户名：框不撑出页面、确认键点得到。
 * 认元素用 role / 文字，不认 antd 内部类名。
 */
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 列表包: string, 交接包: string;
const 桩: Plugin = { name: "cust-list-confirm", setup(b) { 时间线动作桩(b);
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
    export const 确认交接=记('确认'),拒收交接=async(id,因)=>{(window.__调??=[]).push(['拒收',id,因]);return window.__交接回??{ok:true,客户:0}},撤回交接=记('撤回'),改接手人=记('改');`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    const 名='某某超长贸易进出口有限公司'.repeat(6);
    export const saveCustomer=f,checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,bulkFollowStatus=f,撤销改负责人=f,saveChannel=f,供应商候选=async()=>[];
    export const assignSalesOwner=async(ids,to,因)=>{(window.__调??=[]).push(['转',ids,to,因]);return window.__转回??{ok:true,updated:ids.length,unchanged:0,原值:ids.map(id=>({id,值:'me'}))}};
    export const 取全部客户ids=async(条件)=>{(window.__调??=[]).push(['全',条件]);return window.__全回??{ok:true,ids:[],只读:0}};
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
    import CustomersView from '@/app/(app)/customers/CustomersView';import {切换视图Provider} from '@/components/ViewAsContext';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张'+'超长名字'.repeat(8),email:'s2',role:'SALES',active:true},{id:'u3',name:'小李',email:'s3',role:'SALES',active:true}];
    const 行=(id,owner,名)=>({id,name:名+长,phone:'1380000000'+id.slice(1),school:长,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',salesOwnerId:owner,salesOwnerName:owner==='me'?'小王':'小张',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null});
    const rows=[行('c1','me','我的一'),行('c2','me','我的二'),行('c3','u2','别人的')];
    window.__render=(视图)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><切换视图Provider value={!!视图}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} total={3} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{}} 客户数={3} 企业版 能转出自己的 删不了ids={['c3']} 转让原因={{选项:['工作调整','其他'],自己:'me'}}/>
    </我Provider></切换视图Provider></BusinessProvider></App></ConfigProvider>);
  `);
  交接包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    const root=createRoot(document.getElementById('root'));
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const h={id:'h1',kind:'转让',自己的:false,发起人:'李想',从:'李想',给:'小王',接手人id:'me',客户:[长,'B'+长],客户总数:3,reason:null,状态:'待确认',确认说明:'',我能撤回:false,我能改接手人:false};
    window.__render=()=>root.render(<ConfigProvider locale={zhCN}><App><HandoverPending 等我确认={[h]} 我发起的={[]} 我="me"/></App></ConfigProvider>);
    // 模拟 router.refresh 之后：这笔已不在等我确认里
    window.__重画=()=>root.render(<ConfigProvider locale={zhCN}><App><HandoverPending 等我确认={[]} 我发起的={[]} 我="me"/></App></ConfigProvider>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(包: string, width: number, 等: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  // 真页面列表外面有 .main 的左右内边距（白模块的 1px 边向外让，贴着视口挂会假撑出 2px）
  await page.route("http://cust-confirm.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}#root{padding:0 var(--content-pad-x,26px)}</style><div id='root'></div>" }));
  await page.goto("http://cust-confirm.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.locator(等).first().waitFor();
  return { page, errors };
}
/** 方案 C（12-07）：交接横幅默认只给汇总一条，「查看并处理」点开才见每笔的确认接手 / 拒收；点开后按钮、后果和原有断言一字不改 */
const 点开交接面板 = async (page: Page) => { await page.getByTestId("cu-handover-toggle").click(); await page.getByTestId("cu-handover-panel").waitFor(); };
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 勾 = async (page: Page, ids: string[]) => { for (const id of ids) await page.locator(`tr[data-row-key="${id}"] .ant-checkbox-input`).check(); };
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

it("退回公海：后果分条、原因点选（「其他」必填）；取消不生效，确认才退、撤销条出来（三种宽度、超长名）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 开(列表包, w, "tr.ant-table-row");
    try {
      await 勾(page, ["c1", "c2"]);
      await 批量钮(page, /退回公海/).click();
      await expect.poll(() => 框(page).innerText()).toMatch(/把 2 位退回公海[\s\S]*领不回[\s\S]*一起退[\s\S]*可撤/);
      const 确认 = 框(page).getByRole("button", { name: "退回公海" });
      expect(await 确认.isDisabled(), "没选原因点不了").toBe(true);
      await 框(page).getByRole("radio", { name: "其他" }).click();
      expect(await 确认.isDisabled(), "选了其他没写点不了").toBe(true);
      await 框(page).getByRole("button", { name: /^取\s?消$/ }).click();
      await expect.poll(() => 框(page).isVisible()).toBe(false);
      expect(await 调(page), "取消不生效").toEqual([]);

      await 批量钮(page, /退回公海/).click();
      await 框(page).getByRole("radio", { name: "其他" }).click();
      await 框(page).getByRole("textbox").fill("客户已转给集团采购");
      expect(await 框量(page, /^退回公海$/), `宽 ${w}`).toEqual(好);
      await 框(page).getByRole("button", { name: "退回公海" }).click();
      await expect.poll(() => 调(page)).toEqual([["放", ["c1", "c2"], "其他：客户已转给集团采购"]]);
      await expect.poll(() => page.locator(".undo-bar").innerText()).toMatch(/已退回公海 2 位/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("批量删除：勾到别人的不整批拦，框里写跳过谁、只删自己的；取消不生效", async () => {
  const { page, errors } = await 开(列表包, 1024, "tr.ant-table-row");
  try {
    await 勾(page, ["c1", "c3"]);
    await 批量钮(page, /删除/).click();
    await expect.poll(() => 框(page).innerText()).toMatch(/删除[^「\n]+「我的一[\s\S]*跳过[\s\S]*别人的[\s\S]*不是你负责的，留在原处[\s\S]*能恢复/);
    expect(await 框量(page, /^删除$/)).toEqual(好);
    await 框(page).getByRole("button", { name: /^取\s?消$/ }).click();
    await expect.poll(() => 框(page).isVisible()).toBe(false);
    expect(await 调(page), "取消不生效").toEqual([]);
    await 批量钮(page, /删除/).click();
    await 框(page).getByRole("button", { name: /^删除$/ }).click();
    await expect.poll(() => 调(page)).toEqual([["删", ["c1"]]]);
    // 删完说一句：哪位、几天内能恢复（天数是清点回来的那个数，不写死）
    await expect.poll(() => page.locator("body").innerText()).toMatch(new RegExp(`已删除${DEFAULT_BUSINESS.customer}「我的一[^」]*」，30 天内可恢复`));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量删除被服务端挡：原因写在框里、框不关，没有成功说法", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await page.evaluate(() => { (window as unknown as { __删回: unknown }).__删回 = { ok: false, error: "你没有删除这些客户的权限" }; });
    await 勾(page, ["c1", "c2"]);
    await 批量钮(page, /删除/).click();
    await 框(page).getByRole("button", { name: "删除 2 位" }).click();
    await expect.poll(() => 框(page).getByRole("alert").innerText()).toMatch(/你没有删除这些客户的权限/);
    expect(await 框(page).isVisible()).toBe(true);
    expect(await page.locator("body").innerText()).not.toMatch(/已删除/);
    expect(await page.locator(".undo-bar").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量删两位：标题和删完那句写几位", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await 勾(page, ["c1", "c2"]);
    await 批量钮(page, new RegExp(`^delete 删除${DEFAULT_BUSINESS.customer}$|^删除${DEFAULT_BUSINESS.customer}$`)).click();
    await expect.poll(() => 框(page).innerText()).toContain(`删除 2 位${DEFAULT_BUSINESS.customer}`);
    await 框(page).getByRole("button", { name: "删除 2 位" }).click();
    await expect.poll(() => page.locator("body").innerText()).toContain(`已删除 2 位${DEFAULT_BUSINESS.customer}，30 天内可恢复`);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("勾两位、只删成一位（另一位已在别处删掉）：删完那句写 1 位，不写是哪位", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await page.evaluate(() => Object.assign(window, { __删回: { ok: true, deleted: 1 } }));
    await 勾(page, ["c1", "c2"]);
    await 批量钮(page, new RegExp(`删除${DEFAULT_BUSINESS.customer}$`)).click();
    await 框(page).getByRole("button", { name: "删除 2 位" }).click();
    await expect.poll(() => page.locator("body").innerText()).toMatch(/已删除[^\n]*天内可恢复/);
    expect(await page.locator("body").innerText()).toContain(`已删除 1 位${DEFAULT_BUSINESS.customer}，30 天内可恢复`);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("切换视图（看别人视角）：行尾和批量的编辑、删除都收起", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    expect(await page.getByRole("button", { name: /^更多操作 我的一/ }).count(), "平时有「⋯」").toBe(1);
    await page.evaluate(() => (window as unknown as { __render: (v: boolean) => void }).__render(true));
    await expect.poll(() => page.getByRole("button", { name: /^更多操作 / }).count(), { message: "菜单里只有编辑、删除的，整颗不摆" }).toBe(0);
    // T-1059：看别人时一样批量操作都做不了，勾选列整列不给，也就没有批量条
    await expect.poll(() => page.locator('tr[data-row-key="c1"] .ant-checkbox-input').count()).toBe(0);
    expect(await page.locator(".list-sel").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("勾的全是别人的：删除键灰着", async () => {
  const { page } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await 勾(page, ["c3"]);
    expect(await 批量钮(page, /删除/).isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it("行菜单删除：后果框，取消不生效", async () => {
  const { page } = await 开(列表包, 1366, "tr.ant-table-row");
  try {
    await page.getByRole("button", { name: /^更多操作 我的一/ }).click();
    await page.getByRole("menuitem", { name: `删除${DEFAULT_BUSINESS.customer}`, exact: true }).click();
    await expect.poll(() => 框(page).innerText()).toMatch(/一起走[\s\S]*2 位联系人、1 个项目、6 条沟通记录进回收站/);
    await page.keyboard.press("Escape");
    await expect.poll(() => 框(page).isVisible()).toBe(false);
    expect(await 调(page)).toEqual([]);
  } finally { await page.close(); }
});

it("转让三层合一：按钮写全「转让给同事」，一个框里选人、一起转走、生效（本人 = 申请移交）、原因；取消不生效（三种宽度、超长名）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 开(列表包, w, "tr.ant-table-row");
    try {
      await page.evaluate(() => { (window as unknown as { __要确认: unknown }).__要确认 = true; });
      await 勾(page, ["c1", "c2"]);
      expect(await page.locator(".list-sel").innerText()).not.toMatch(/…/);
      await 批量钮(page, /转让给同事$/).click();
      await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小张");
      await page.keyboard.press("Enter");
      await expect.poll(() => 框(page).innerText()).toMatch(/一起转走[\s\S]*会一起转走的 1 个项目[\s\S]*生效[\s\S]*接手人确认后生效，确认前仍在你名下；7 天内不确认自动作废[\s\S]*转让原因（可不选）/);
      expect(await 框量(page, /^转给小张/), `宽 ${w}`).toEqual(好);
      await 框(page).getByRole("button", { name: /^取\s?消$/ }).click();
      await expect.poll(() => 框(page).isVisible()).toBe(false);
      expect(await 调(page), "取消不生效").toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("转让框原因区不跳变：预览慢回来时先只显示加载态（不先摆字典单选）；回来说要说明就换成必填输入框，说不要就摆单选", async () => {
  for (const 要说明 of [true, false]) {
    const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
    try {
      await page.evaluate((v) => {
        const w = window as unknown as { __要说明: boolean; __放: () => void; __慢预览: Promise<void> };
        w.__要说明 = v;
        w.__慢预览 = new Promise<void>((r) => { w.__放 = r; });
      }, 要说明);
      await 勾(page, ["c1"]);
      await 批量钮(page, /转让给同事$/).click();
      await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小李");
      await page.keyboard.press("Enter");
      await 框(page).getByTestId("transfer-why-pending").waitFor();
      expect(await 框(page).getByRole("radio", { name: "工作调整" }).count(), "预览没回来不摆字典单选").toBe(0);
      expect(await 框(page).getByRole("button", { name: "转给小李" }).isDisabled(), "预览没回来确认键灰").toBe(true);
      await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
      if (要说明) {
        await 框(page).getByRole("textbox", { name: "转让原因" }).waitFor();
        expect(await 框(page).getByRole("radio", { name: "工作调整" }).count(), "要说明时不摆单选").toBe(0);
      } else {
        await 框(page).getByRole("radio", { name: "工作调整" }).waitFor();
        expect(await 框(page).getByRole("textbox", { name: "转让原因" }).count()).toBe(0);
      }
      expect(await 框(page).getByTestId("transfer-why-pending").count(), "加载态收起").toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("转让被服务端挡：原因写在框里，框不关，没有「已转给」；放行后带原因转、上次选的人记住", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    await page.evaluate(() => { (window as unknown as { __转回: unknown }).__转回 = { ok: false, error: "只能转自己负责的客户" }; });
    await 勾(page, ["c1"]);
    await 批量钮(page, /转让给同事$/).click();
    await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小李");
    await page.keyboard.press("Enter");
    await 框(page).getByRole("radio", { name: "工作调整" }).click();
    await 框(page).getByRole("button", { name: "转给小李" }).click();
    await expect.poll(() => 框(page).getByRole("alert").innerText()).toMatch(/只能转自己负责的客户/);
    expect(await 框(page).isVisible()).toBe(true);
    expect(await page.locator("body").innerText()).not.toMatch(/已转给|已发起/);
    expect(await page.locator(".undo-bar").count()).toBe(0);

    await page.evaluate(() => { (window as unknown as { __转回: unknown }).__转回 = { ok: true, updated: 0, unchanged: 0, 交接中: 1, 申请移交: true }; });
    await 框(page).getByRole("button", { name: "转给小李" }).click();
    await expect.poll(() => 框(page).isVisible()).toBe(false);
    expect((await 调(page)).at(-1)).toEqual(["转", ["c1"], "u3", "工作调整"]);
    // 再开：默认接手人为空（不记上次）
    await 勾(page, ["c2"]);
    await 批量钮(page, /转让给同事$/).click();
    await expect.poll(() => 框(page).isVisible()).toBe(true);
    expect(await 框(page).innerText()).not.toMatch(/默认上次选的/);
    expect(await 框(page).getByRole("button", { name: "转给小李" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("确认接手：不再弹确认，按钮原地变「✓ 已接手」；拒收先开框，取消不生效（1024 宽、超长名）", async () => {
  const { page, errors } = await 开(交接包, 1024, "button");
  try {
    await 点开交接面板(page);
    await page.getByRole("button", { name: /^拒\s?收$/ }).click();
    expect(await 调(page), "点一下拒收只是问，不生效").toEqual([]);
    await page.getByRole("dialog").getByRole("button", { name: /^取\s?消$/ }).click();
    await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
    expect(await 调(page)).toEqual([]);
    await page.getByRole("button", { name: /^确认接手$/ }).click();
    // 方案 C 横幅本身也是 role=status，认「已接手」那一格
    await expect.poll(() => page.locator(".cu-ho-done").innerText()).toMatch(/已接手/);
    expect(await page.locator(".cu-ho-done .anticon-check").count()).toBe(1);
    expect(await page.getByRole("dialog").count(), "没有确认框").toBe(0);
    expect(await 调(page)).toEqual([["确认", "h1"]]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("T-1565 拒收写原因：空着、超长按钮灰；没办成框和字都留着；办成了带原因、框关上（1280 / 390）", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await 开(交接包, w, "button");
    try {
      await 点开交接面板(page);
      await page.getByRole("button", { name: /^拒\s?收$/ }).click();
      const 框 = page.getByRole("dialog"), 钮 = 框.getByRole("button", { name: /拒\s?收$/ }), 字 = 框.getByLabel("拒绝原因");
      await 字.waitFor();
      expect(await 钮.isDisabled()).toBe(true);
      await 钮.locator("xpath=..").hover();
      await expect.poll(() => page.getByText("先写拒绝原因", { exact: true }).count()).toBeGreaterThan(0);
      await 字.fill("   ");
      expect(await 钮.isDisabled()).toBe(true);
      await 字.fill("长".repeat(101));
      expect(await 钮.isDisabled()).toBe(true);
      expect(await 框.innerText()).toContain("超出 1 字");
      await 字.fill(" 手上客户太多 ");
      await page.evaluate(() => { Reflect.set(window, "__交接回", { ok: false, error: "没办成" }); });
      await 钮.click();
      await expect.poll(() => 框.getByRole("alert").innerText()).toBe("没办成");
      expect(await 字.inputValue()).toBe(" 手上客户太多 ");
      await page.evaluate(() => { Reflect.set(window, "__交接回", undefined); });
      await 钮.click();
      await expect.poll(() => page.getByRole("dialog").count()).toBe(0);
      expect(await 调(page)).toEqual([["拒收", "h1", "手上客户太多"], ["拒收", "h1", "手上客户太多"]]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("确认接手被挡：原因写在横幅里，按钮还在", async () => {
  const { page } = await 开(交接包, 1280, "button");
  try {
    await 点开交接面板(page);
    await page.evaluate(() => { (window as unknown as { __交接回: unknown }).__交接回 = { ok: false, error: "这笔交接已被撤回" }; });
    await page.getByRole("button", { name: /^确认接手$/ }).click();
    await expect.poll(() => page.getByRole("alert").filter({ hasText: "这笔交接已被撤回" }).count()).toBeGreaterThan(0);
    await expect.poll(() => page.getByRole("button", { name: /确认接手$/ }).count()).toBe(1);
  } finally { await page.close(); }
});

it("转让框「生效」按服务端判定写（P-转-16）：要确认 / 直接生效 / 取不到写中性说法，不写错", async () => {
  const { page, errors } = await 开(列表包, 1280, "tr.ant-table-row");
  try {
    // 转给小张要确认、小李直接生效（服务端 转让走交接 按人、按勾的客户判）
    await page.evaluate(() => { (window as unknown as { __要确认: unknown }).__要确认 = (to: string) => to === "u2"; });
    await 勾(page, ["c1"]);
    await 批量钮(page, /转让给同事$/).click();
    const 生效 = () => 框(page).locator(".csq-row").filter({ hasText: "生效" }).innerText();
    await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小张");
    await page.keyboard.press("Enter");
    await expect.poll(生效).toMatch(/接手人确认后生效/);
    await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小李");
    await page.keyboard.press("Enter");
    await expect.poll(生效).toMatch(/马上转到「小李」名下/);
    await 框(page).getByRole("button", { name: /^取\s?消$/ }).click();
    // 预览没带「要确认」（取不到）：写中性说法
    await page.evaluate(() => { (window as unknown as { __要确认: unknown }).__要确认 = undefined; });
    await 批量钮(page, /转让给同事$/).click();
    await 框(page).getByRole("combobox", { name: "转给谁" }).fill("小李");
    await page.keyboard.press("Enter");
    await expect.poll(生效).toMatch(/以接手人确认为准，或直接生效/);
    expect(await 生效()).not.toMatch(/马上转到/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("批量条浮在列表底部（cu.select）：表格不往下挪；条贴可视区底部；滚到底不压最后一行；× 一键清空（三种宽度、超长名）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await 开(列表包, w, "tr.ant-table-row");
    try {
      await page.setViewportSize({ width: w, height: 360 });
      const 表顶 = () => page.locator(".ant-table").first().evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      const 前 = await 表顶();
      await 勾(page, ["c1", "c2"]);
      const 条 = page.getByRole("toolbar", { name: "批量操作" });
      await expect.poll(() => 条.innerText()).toMatch(/2\s*位已选/);
      expect(await 表顶(), `宽 ${w} 表格不挪`).toBe(前);
      expect(await 条.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
      // 没滚：条在可视区里（贴底），按钮点得到
      expect(await 条.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight + 0.5), `宽 ${w}`).toBe(true);
      expect(await 条.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth), `宽 ${w}`).toBe(true);
      // 滚到底：最后一行整行在条上面，不被压
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const 量 = await page.evaluate(() => {
        const 行们 = document.querySelectorAll("tr.ant-table-row"); const 末 = 行们[行们.length - 1].getBoundingClientRect();
        const 条 = document.querySelector('[role="toolbar"][aria-label="批量操作"]')!.getBoundingClientRect();
        return 末.bottom <= 条.top + 0.5;
      });
      expect(量, `宽 ${w} 不压最后一行`).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await 条.getByRole("button", { name: "取消选择" }).click();
      await expect.poll(() => 条.count()).toBe(0);
      expect(await page.locator('tr.ant-table-row .ant-checkbox-input:checked').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("确认接手后服务端回了一句（部分没转成）：横幅里写出来，刷新后横幅留着、点收起才没", async () => {
  const { page, errors } = await 开(交接包, 1024, "button");
  try {
    await 点开交接面板(page);
    await page.evaluate(() => { (window as unknown as { __交接回: unknown }).__交接回 = { ok: true, 客户: 1, 说: "已接手 1 位客户；另有 2 位客户在交接期间已被处理，没转" }; });
    await page.getByRole("button", { name: /^确认接手$/ }).click();
    await expect.poll(() => page.locator(".cu-ho-said").filter({ hasText: "没转" }).count()).toBe(1);
    // 刷新后这笔已不在「等我确认」里：横幅留着把这句写出来
    await page.evaluate(() => (window as unknown as { __重画: () => void }).__重画());
    await expect.poll(() => page.locator("body").innerText()).toMatch(/另有 2 位客户在交接期间已被处理，没转/);
    // 方案 C：原横幅标题里的「，你已确认」改成这一行的「已确认」胶囊 + 「✓ 已接手」，仍要写出「我已确认」这件事
    expect(await page.getByTestId("cu-ho-row-h1").innerText()).toMatch(/已确认[\s\S]*已接手/);
    expect(await page.getByTestId("cu-ho-row-h1").locator(".cu-ho-done .anticon-check").count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole("button", { name: "收起" }).click();
    await expect.poll(() => page.locator("body").innerText()).not.toMatch(/没转/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("F-078 确认接手后落点：1 位写名字并链到客户页；多于 3 位写「等 N 位」并给客户列表入口；刷新后留着、可收起", async () => {
  const { page, errors } = await 开(交接包, 1024, "button");
  try {
    await 点开交接面板(page);
    await page.evaluate(() => { (window as unknown as { __交接回: unknown }).__交接回 = { ok: true, 客户: 1, 接手: { 总数: 1, 客户: [{ id: "cx1", name: "落点客户甲" }] } }; });
    await page.getByRole("button", { name: /^确认接手$/ }).click();
    await expect.poll(() => page.getByTestId("ho-landing").innerText()).toMatch(/已转到你名下：落点客户甲$/);
    expect(await page.getByRole("link", { name: "落点客户甲" }).getAttribute("href")).toBe("/customers/cx1");
    expect(await page.getByRole("link", { name: /客户列表/ }).count(), "1 位不给列表入口").toBe(0);
    await page.evaluate(() => (window as unknown as { __重画: () => void }).__重画());
    await expect.poll(() => page.getByTestId("ho-landing").count()).toBe(1);
    // 接下的那笔留着给人看，不再算进「等处理」（T-1547）
    expect(await page.getByTestId("cu-handover-bar").innerText()).toContain("已接下 1 笔客户交接");
    expect(await page.getByTestId("cu-handover-toggle").innerText()).not.toMatch(/处理|\(/);
    await page.getByRole("button", { name: "收起" }).click();
    await expect.poll(() => page.getByTestId("ho-landing").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 二 = await 开(交接包, 1024, "button");
  try {
    await 点开交接面板(二.page);
    await 二.page.evaluate(() => { (window as unknown as { __交接回: unknown }).__交接回 = { ok: true, 客户: 5, 接手: { 总数: 5, 客户: [{ id: "a", name: "甲" }, { id: "b", name: "乙" }, { id: "c", name: "丙" }] } }; });
    await 二.page.getByRole("button", { name: /^确认接手$/ }).click();
    await expect.poll(() => 二.page.getByTestId("ho-landing").innerText()).toMatch(/已转到你名下：甲、乙、丙 等 5 位，去客户列表查看/);
    expect(await 二.page.getByRole("link", { name: "去客户列表查看" }).getAttribute("href")).toBe("/customers");
    expect(await 二.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(二.errors).toEqual([]);
  } finally { await 二.page.close(); }
});

it("T-0305 只交项目确认后：横幅给项目链接（点名字去项目页），多于 3 个给项目看板入口", async () => {
  const { page, errors } = await 开(交接包, 1024, "button");
  try {
    await 点开交接面板(page);
    await page.evaluate(() => { (window as unknown as { __交接回: unknown }).__交接回 = { ok: true, 客户: 0, 说: "已接手 1 个项目", 接手: { 总数: 0, 客户: [], 项目总数: 5, 项目: [{ id: "px1", name: "落点项目甲" }, { id: "px2", name: "乙" }, { id: "px3", name: "丙" }] } }; });
    await page.getByRole("button", { name: /^确认接手$/ }).click();
    await expect.poll(() => page.getByTestId("ho-landing-projects").innerText()).toMatch(/已转到你名下的项目：落点项目甲、乙、丙 等 5 个，去项目看板查看/);
    expect(await page.getByRole("link", { name: "落点项目甲" }).getAttribute("href")).toBe("/projects/px1");
    expect(await page.getByTestId("ho-landing").count(), "没有客户就不出客户那行").toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
