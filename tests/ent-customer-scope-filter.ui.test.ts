/**
 * 客户页「范围」筛选的界面（客户 11-18 第 12 题）：
 * - 销售：「我负责的 / 我参与的 / 我待跟的」，默认停在我负责的；有管理范围的多一项「我可见的」
 * - 摆在标题旁边（企业版项目模式原来「客户 / 公海」页签的位置），不进筛选行；选中项写进地址栏 scope（换一项 = 回第一页重查）
 * - 1024 / 1280 / 1366 宽（左栏 220）、超长客户名 / 同事名：筛选行仍一行、范围每格字不溢出（scrollWidth）、
 *   每格中心点得中（elementFromPoint）、页面不横向撑出；手机宽（375）四项也在屏内、点得中、不横滚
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
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[],savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import {切换视图Provider} from '@/components/ViewAsContext';
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'一个名字特别特别长的同事'.repeat(2),email:'s2',role:'SALES',active:true}];
    const 行=(id,owner)=>({id,name:长+id,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'跟进中',salesOwnerId:owner,salesOwnerName:owner==='me'?'小王':users[1].name,createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:'2026-11-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:'阿拉伯联合酋长国',extra:{level:'A'},customerNo:12});
    const 到期=[{下一步:'回访',过期:3,另有:2,本人:true},{下一步:'把上次说的阶梯报价和交期重新发一版给对方采购确认'.repeat(2),过期:12,另有:0,本人:true},{下一步:'',过期:0,另有:0,本人:true}];
    const 画=()=>{const rows=window.__空?[]:window.__到期?[0,1,2].map(i=>({...行('c'+(i+1),'me'),到期:window.__无原定?undefined:到期[i]})):[行('c1','me'),行('c2','u2'),行('c3','me')];
    const 管=!!window.__管理;
    const 范围={值:window.__范围||(管?'visible':'mine'),默认:管?'visible':'mine',选项:管?['mine','joined','due','visible']:['mine','joined','due']};
    根.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}><切换视图Provider value={!!window.__视图}>
      <CustomersView rows={rows} total={rows.length} page={1} requestedPage="1" pageSize={20} users={users} channels={[]} filters={{phase:'',node:'',scope:范围.值,star:window.__星?'1':''}} 客户数={3} 企业版 项目看板 能新建和领取 客户范围={范围}/>
    </切换视图Provider></我Provider></BusinessProvider></App></ConfigProvider>);};
    const 根=createRoot(document.getElementById('root'));window.__重画=画;画();
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [列表桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(w: number, 设: Record<string, unknown> = {}): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cust-scope.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
  // 个数的小请求：默认回 128；__数 = null 当取不到，__慢 = 先扣着、调 放数 才回
  await page.route("**/api/customers/due-next?count=1", (r) => (设.__数 === null ? r.fulfill({ status: 500, body: "x" }) : r.fulfill({ json: { 数: 128 } })));
  await page.goto("http://cust-scope.test");
  await page.addStyleTag({ content: 读全局样式() });
  // 桌面宽左边留出 220 的左栏（壳里正文就这么宽）；手机宽左栏收起
  await page.addStyleTag({ content: w >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:12px 16px}" });
  await page.evaluate((x) => Object.assign(window, x), 设);
  await page.addScriptTag({ content: 包 });
  await page.locator(设.__空 ? ".cust-scope" : "tr.ant-table-row").first().waitFor({ state: "attached" }); // ≤767 是轻卡片、表格只藏不卸
  return { page, errors };
}
const 范围格 = (page: Page) => page.locator(".cust-scope");
/** 范围那一排：选中的是哪项；每一格字不溢出、中心点得中（没被页头别的东西盖住）；整排在屏内、页面不横滚 */
const 量 = (page: Page) => 范围格(page).evaluate((el) => {
  const 格们 = [...el.querySelectorAll(".ant-segmented-item")] as HTMLElement[];
  const 在屏 = document.documentElement.clientWidth;
  return {
    字: (el.querySelector(".ant-segmented-item-selected") as HTMLElement | null)?.innerText.trim(),
    字溢出: 格们.some((g) => { const t = g.querySelector(".ant-segmented-item-label") as HTMLElement; return !t || t.scrollWidth > t.clientWidth + 1; }),
    点得中: 格们.every((g) => { const r = g.getBoundingClientRect(); const 中 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!中 && g.contains(中); }),
    页横滚: document.documentElement.scrollWidth > 在屏,
    右界内: el.getBoundingClientRect().right <= 在屏 + 1,
  };
});
const 选 = (page: Page, 名: string) => 范围格(page).locator(".ant-segmented-item").filter({ hasText: 名 }).click();
const 项们 = (page: Page) => 范围格(page).locator(".ant-segmented-item").allInnerTexts();
const 推到 = (page: Page) => page.evaluate(() => (window as unknown as { __push?: string }).__push ?? "");

for (const w of [1024, 1280, 1366]) {
  it(`销售：默认我负责的，两项；筛选行一行、不溢出、点得中（${w} 宽）`, async () => {
    const { page, errors } = await 开(w);
    try {
      expect(await 量(page)).toEqual({ 字: "我负责的", 字溢出: false, 点得中: true, 页横滚: false, 右界内: true });
      expect(await page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height), `宽 ${w} 筛选行一行`).toBeLessThanOrEqual(40);
      await expect.poll(() => 项们(page)).toEqual(["我负责的", "我参与的", "我待跟的 128"]);
      await 选(page, "我参与的");
      await expect.poll(() => 推到(page)).toMatch(/[?&]scope=joined(&|$)/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("有管理范围：四项、默认我可见的；1024 宽筛选行一行", async () => {
  const { page, errors } = await 开(1024, { __管理: true });
  try {
    expect(await 量(page)).toEqual({ 字: "我可见的", 字溢出: false, 点得中: true, 页横滚: false, 右界内: true });
    expect(await page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(40);
    await expect.poll(() => 项们(page)).toEqual(["我负责的", "我参与的", "我待跟的 128", "我可见的"]);
    await 选(page, "我负责的");
    await expect.poll(() => 推到(page)).toMatch(/[?&]scope=mine(&|$)/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [1280, 375]) {
  it(`我待跟的（${w} 宽）：行上有「记沟通」，点了带着接力进记录页`, async () => {
    const { page, errors } = await 开(w, { __范围: "due" });
    try {
      await page.route("**/api/customers/due-next*", (r) => r.fulfill({ json: { ids: ["c1", "c2", "c3"] } }));
      await page.getByRole("button", { name: /^记沟通 .*c2$/ }).click();
      await expect.poll(() => 推到(page)).toBe("/customers/c2?do=followup&next=1");
      expect(await page.evaluate(() => Object.entries(sessionStorage).find(([k]) => k.includes("list-return-next"))?.[1])).toContain('"队":["c1","c2","c3"]');
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("个数后补：四个页签都有；补上时页签不挪；换了一批行重取；取不到不显示也不报错", async () => {
  for (const 范围 of ["mine", "joined", "due", "visible"]) {
    const { page, errors } = await 开(1280, { __范围: 范围, __管理: true });
    try {
      await expect.poll(() => 项们(page)).toEqual(["我负责的", "我参与的", "我待跟的 128", "我可见的"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  const { page, errors } = await 开(1280, { __数: null });
  try {
    const 宽们 = () => 范围格(page).locator(".ant-segmented-item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    await page.waitForLoadState("networkidle");
    expect((await 项们(page)).map((s) => s.trim())).toEqual(["我负责的", "我参与的", "我待跟的"]);
    const 空时 = await 宽们();
    await page.route("**/api/customers/due-next?count=1", (r) => r.fulfill({ json: { 数: 127 } }));
    await page.evaluate(() => (window as unknown as { __重画: () => void }).__重画());
    await expect.poll(() => 项们(page)).toEqual(["我负责的", "我参与的", "我待跟的 127"]);
    expect(await 宽们()).toEqual(空时);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("地址栏带着我参与的：停在这一项", async () => {
  const { page, errors } = await 开(1280, { __范围: "joined" });
  try {
    expect((await 量(page)).字).toBe("我参与的");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机宽（375）有管理范围、四项：整排在屏内、每格点得中、页面不横滚", async () => {
  const { page, errors } = await 开(375, { __管理: true });
  try {
    expect(await 量(page)).toEqual({ 字: "我可见的", 字溢出: false, 点得中: true, 页横滚: false, 右界内: true });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("手机宽（375）：范围那格在屏内、点得中、页面不横滚，能换项", async () => {
  const { page, errors } = await 开(375);
  try {
    expect(await 量(page)).toEqual({ 字: "我负责的", 字溢出: false, 点得中: true, 页横滚: false, 右界内: true });
    await 选(page, "我参与的");
    await expect.poll(() => 推到(page)).toMatch(/scope=joined/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/*
  空库（PR #354 E2E 红：workbench「空库时不摆筛选栏」、ui-walkthrough「零数据要有空状态」）：服务端总把默认范围补进 filters.scope，
  原来按「filters 有值 = 在筛」判，空库永远判不出——筛选栏照摆、空态成了「没有符合条件的」。停在默认那项不算筛；换了别的项筛出 0 条才是「没对上」
*/
for (const 管 of [false, true]) {
  it(`空库、停在默认范围（${管 ? "有管理范围" : "销售"}）：不摆筛选栏、画空库引导，范围那格还在`, async () => {
    const { page, errors } = await 开(1280, { __空: true, __管理: 管 });
    try {
      await expect.poll(() => page.locator(".empty-state").count()).toBe(1);
      expect(await page.locator(".list-bar").count()).toBe(0);
      expect(await 范围格(page).count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("换到非默认范围筛出 0 条：不算空库，筛选栏留着、写「没有符合条件的」", async () => {
  const { page, errors } = await 开(1280, { __空: true, __范围: "joined" });
  try {
    await expect.poll(() => page.locator(".list-none").count()).toBe(1);
    expect(await page.locator(".empty-state").count()).toBe(0);
    expect(await page.locator(".list-bar").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* T-1073「说清为什么到期」：名单行上写原定和过期几天；电脑放进「最近跟进」那一列（负责人全是本人时收掉「负责人」，整表不加宽），手机换掉「负责人」那一格 */
const 量行 = (page: Page) => page.evaluate(() => ({
  行高: [...document.querySelectorAll<HTMLElement>("tr.ant-table-row, li.dl-card")].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)),
  表宽: document.querySelector<HTMLElement>(".ant-table-content table, .ant-table-body table")?.offsetWidth ?? 0,
  页溢出: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  过期露全: [...document.querySelectorAll<HTMLElement>(".due-late")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right <= e.closest<HTMLElement>("td, .dl-card")!.getBoundingClientRect().right + 0.5),
}));
for (const w of [375, 390, 1024, 1280]) {
  it(`${w} 宽「我待跟的」：行上有原定和过期几天，行高不变、不溢出、不加宽`, async () => {
    const 前 = await 开(w, { __到期: true, __无原定: true, __范围: "due" });
    const { page, errors } = await 开(w, { __到期: true, __范围: "due" });
    try {
      const [旧, 新] = [await 量行(前.page), await 量行(page)];
      expect(新.页溢出).toBeLessThanOrEqual(0);
      expect(新.行高).toEqual(旧.行高);
      expect(新.表宽).toBeLessThanOrEqual(旧.表宽 + 1); // 并列后浏览器分列取整差 1px
      expect(新.过期露全).toEqual([true, true, true]);
      const 字 = (await page.locator(w < 768 ? "[data-testid=dl-cards]" : ".ant-table-content table, .ant-table-body table").first().innerText()).replace(/\s+/g, " ");
      expect(字).toMatch(/原定：回访 ?· 过期 3 天 ?· 另有 2 条/);
      expect(字).toContain("今天到期");
      expect(字).not.toContain("负责人");
      expect(字).toContain(w < 768 ? "最近跟进" : "原定 · 最近跟进");
      expect([...errors, ...前.errors]).toEqual([]);
    } finally { await page.close(); await 前.page.close(); }
  }, 30_000);
}

it("375「我待跟的」加只看星标、客户没到期：卡片照样写负责人是谁", async () => {
  const { page, errors } = await 开(375, { __到期: true, __无原定: true, __星: true, __范围: "due" });
  try {
    const 卡 = page.locator("li.dl-card").first();
    await 卡.waitFor();
    expect(await 卡.innerText()).toContain("小王");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const [名, 设] of [["同时选了「只看星标」", { __星: true }], ["切换视图看别人", { __视图: true }]] as const) {
  it(`我待跟的、${名}：行上不出「记沟通」`, async () => {
    for (const w of [1280, 375]) {
      const { page, errors } = await 开(w, { __到期: true, __范围: "due", ...设 });
      try {
        // 只看星标的手机卡片不换原定那句，等行 / 卡片出来就行
        await page.locator("tr.ant-table-row, li.dl-card").filter({ visible: true }).first().waitFor();
        expect(await page.getByRole("button", { name: /^记沟通 / }).count()).toBe(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 30_000);
}

it("「列」里藏过「最近跟进」：我待跟的照样看得到原定，菜单里灰着勾上，存的设置不改；别的页签照旧藏着", async () => {
  const 存 = JSON.stringify(["phone", "-lastFollowAt"]);
  const 藏着开 = async (范围: string) => {
    const x = await 开(1280, { __到期: true, __范围: 范围 });
    // 先存设置再重挂一遍
    await x.page.evaluate((v) => localStorage.setItem("list-cols:customers", v), 存);
    await x.page.reload();
    await x.page.addStyleTag({ content: 读全局样式() });
    await x.page.evaluate((r) => Object.assign(window, { __到期: true, __范围: r }), 范围);
    await x.page.addScriptTag({ content: 包 });
    await x.page.locator("tr.ant-table-row").first().waitFor();
    return x;
  };
  const 存的 = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("list-cols:customers")!) as string[]);
  const 别页 = await 藏着开("mine");
  const { page, errors } = await 藏着开("due");
  try {
    expect(await 别页.page.locator(".ant-table-thead").innerText()).not.toContain("最近跟进");
    await page.locator(".due-late").filter({ visible: true }).first().waitFor();
    expect(await page.locator(".ant-table-thead").innerText()).toContain("原定 · 最近跟进");
    expect(await 存的(page)).toEqual(JSON.parse(存));
    await page.getByRole("button", { name: "选择要显示的列" }).click();
    const 项 = page.getByRole("checkbox", { name: "原定 · 最近跟进" });
    expect([await 项.isChecked(), await 项.isDisabled()]).toEqual([true, true]);
    // 在这一页签动别的列，藏着「最近跟进」那一条照旧带着
    await page.locator(".ant-dropdown-menu").getByRole("checkbox", { disabled: false }).first().click();
    await expect.poll(async () => (await 存的(page)).join()).not.toBe(JSON.parse(存).join());
    expect(await 存的(page)).toContain("-lastFollowAt");
    expect(await 存的(page)).not.toContain("lastFollowAt");
    expect([...errors, ...别页.errors]).toEqual([]);
  } finally { await page.close(); await 别页.page.close(); }
}, 30_000);
