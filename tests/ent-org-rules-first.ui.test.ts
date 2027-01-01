/**
 * 设置 → 组织架构：组织规则放这一屏最上面（11-01 会议 §5「组织规则放设置首屏」）。
 *
 *   组织规则单独一块、排第一；通讯录同步挪到它下面，那段同步说明默认收起，点「同步说明」展开
 *   不能改的人：没有通讯录同步那块，组织规则照旧第一
 *   Windows 1024 / 1280 / 1366：不横向撑出
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { 补全动作桩 } from "./helpers/action-stubs";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 打包 as 套件打包, 开页, 动作桩插件 } from "./settings-ui-kit";

let browser: Browser, bundle: string, 成员包: string;
const plugin: Plugin = { name: "org-rules-first", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^\.\.?\/LeadAssignCard$/, "export default function C(){return <div data-testid='lead-assign-card'/>}");
  stub(/^\.\.?\/FeishuConnectCard$/, "export default function F(){return null}");
  stub(/^\.\.?\/FeishuPushSwitch$/, "export default function P(){return null}export const useFeishuPush=()=>null;");
  stub(/(^|\/)feishu-connect-actions$/, 补全动作桩("src/actions/feishu-connect-actions.ts", `export const 飞书表概况=async()=>({ok:false,error:'没接'});`));
  stub(/^\.\.?\/org-actions$|^@\/app\/\(app\)\/settings\/org-actions$/, 补全动作桩("src/app/(app)/settings/org-actions.ts", `const f=${空跑};export const 建部门=f,改部门=f,删部门=f,设规则=f,设字段权限=f,设改权限=f,设市场部门=f,设只看某人=f,设回收站副手=f,设成员=async()=>{if(window.__慢)await new Promise(r=>{window.__放=r});return{ok:true}},
    设通讯录同步=f,立即同步通讯录=f,设职务对照=f,设通讯录凭据=f,设通讯录间隔=f,
    通讯录概况=async()=>({ok:true,角色们:[],来源们:[{源:'feishu',名:'飞书',开:false,上次:null,角色对照:{},职务们:[],间隔分钟:60,凭据:{齐了:false,字段:[]}}]});`));
  stub(/^\.\.\/paste-switch-actions$/, `export const 设粘贴开关=${空跑};`);
  stub(/^\.\.\/pool-rating-switch-actions$/, `export const 设认领评级=${空跑};`);
  stub(/lead-assign-actions$|^(\.\.\/)+leads\/assign-actions$/, `export const 设不设配额=${空跑};export const 设扫库检测=${空跑};export const 设重复咨询自动落定=${空跑};export const 读线部门设置=async()=>({设的:{内贸:[],外贸:[]},还没勾:[],能改:true});export const 设线部门=${空跑};export const 设重复咨询沉睡自动分配=${空跑};export const 设待认领提醒=${空跑};export const 设市场判定=${空跑};export const 设公海按业务线=${空跑};`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const root=createRoot(document.getElementById('root'));
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__render=({能改})=>root.render(<App><OrgTab value={{
      部门:[],成员:[人('a','某某超长名字的业务员'.repeat(3),'sales_mgr'),人('b','小王','sales')],能改,是老板:能改,
      规则开着:{按组织看客户:false,线索分配:true,字段权限:false,市场复核:true,超时自动转:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:[]}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, banner: { js: "var process=globalThis.process??{env:{}};" }, plugins: [plugin, 动作桩插件], logLevel: "silent" })).outputFiles[0].text;
  // 单 3 起成员在「成员与部门」的表 + 抽屉里改，那一例用设置页共用套件（动作自动换假的）打 MembersTab + OrgTab
  成员包 = await 套件打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    import OrgTab from '@/app/(app)/settings/OrgTab';
    const 人=(id,name,bizRole)=>({id,name,deptId:null,bizRole,line:null,managerId:null,dottedManagerId:null});
    window.__act=async(n)=>{if(n==='设成员'&&window.__慢)await new Promise(r=>{window.__放=r});if(n==='飞书表概况')return{ok:false,error:'没接'};if(n==='通讯录概况')return{ok:true,角色们:[],来源们:[]};return{ok:true}};
    window.__render=()=>{
      const 成员=[人('a','某某超长名字的业务员'.repeat(3),'sales_mgr'),人('b','小王','sales')];
      const 们=成员.map(m=>({id:m.id,name:m.name,email:m.id,title:'',role:'SALES',active:true,customerCount:1,oppCount:0,业务角色:[m.bizRole],系统管理员:{on:false,有线:true},不管设置:false,followCount:3}));
      const 组织={部门:[],成员,能改:true,是老板:true,规则开着:{按组织看客户:false,线索分配:false,字段权限:false,市场复核:true,超时自动转:true},字段权限:{},字段权限挡:null,改权限:{},线索分配:null,可标已开票:[],可标已开票停用:[],可标已开票候选:[]};
      createRoot(document.getElementById('root')).render(<App><div className="set-body" style={{maxWidth:1100}}>
        <MembersTab users={们} me={{id:'a',name:'某某超长名字的业务员',email:'a',role:'SALES',title:'',avatar:null}} isAdmin 企业版 下属可停用={[]} 部门={组织.部门} 组织={组织}/>
        <OrgTab value={组织}/>
      </div></App>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(能改: boolean, width = 1366) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://org.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://org.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  if (errors.length) throw new Error(`打包脚本加载报错：${errors.join(" | ")}`);
  await page.evaluate(x => (window as unknown as { __render: (x: { 能改: boolean }) => void }).__render(x), { 能改 });
  await page.getByTestId("org-rules").waitFor().catch(e => { throw new Error(`组织规则没出来；页面报错：${errors.join(" | ")}\n${e.message}`); });
  return { page, errors };
}
/** 这一屏每块卡片的标题，按页面上的先后 */
const 卡片顺序 = (page: import("playwright").Page) => page.locator(".ant-card-head-title").allInnerTexts();

it("组织规则排第一块，通讯录同步在它下面；同步说明默认收起，点开能看", async () => {
  const { page, errors } = await open(true);
  try {
    await page.getByTestId("org-sync").waitFor();
    const 顺序 = await 卡片顺序(page);
    expect(顺序[0]).toBe("组织规则");
    expect(顺序.indexOf("通讯录同步")).toBeGreaterThan(0);
    // 线索分配那块跟着组织规则（规则开了才有），通讯录同步在它后面
    expect(await page.evaluate(() => {
      const 分配 = document.querySelector("[data-testid=lead-assign-card]")!, 同步 = document.querySelector("[data-testid=org-sync]")!;
      return !!(分配.compareDocumentPosition(同步) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    const 说明 = page.getByTestId("org-sync-why");
    expect(await 说明.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    expect(await page.getByText("只读不写回", { exact: false }).isVisible()).toBe(false);
    await 说明.locator("summary").click();
    await page.getByText("只读不写回", { exact: false }).waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("不能改的人：没有通讯录同步，组织规则照旧第一", async () => {
  const { page, errors } = await open(false);
  try {
    const 顺序 = await 卡片顺序(page);
    expect(顺序[0]).toBe("组织规则");
    expect(顺序).not.toContain("通讯录同步");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：组织规则在首屏、不横向撑出", async (w) => {
  const { page } = await open(true, w);
  try {
    await page.getByTestId("org-sync").waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const box = (await page.getByTestId("org-rules").boundingBox())!;
    expect(box.y).toBeLessThan(900);
    expect(box.x + box.width).toBeLessThanOrEqual(w);
  } finally { await page.close(); }
});

it("原型 st.switch：一项在存时只灰这一项（抽屉里这位的框），组织规则开关、别的成员入口照常能点（不锁整页）", async () => {
  const { page, errors } = await 开页(browser, 成员包, {});
  try {
    await page.locator(".member-table tr.ant-table-row").first().waitFor();
    await page.evaluate(() => { (window as unknown as { __慢: boolean }).__慢 = true; });
    // 单 3 起业务线在成员抽屉里改：点成员行开抽屉，改小王的业务线，保存时设成员卡着不回
    await page.locator(".member-table tr.ant-table-row", { hasText: "小王" }).locator("td").nth(2).click();
    await page.getByTestId("member-drawer").waitFor();
    await 选到(page, page.getByRole("combobox", { name: "小王 的业务线" }), "外贸");
    await page.locator(".ant-select-dropdown:visible").waitFor({ state: "detached" }).catch(() => {}); // 等下拉收完，慢机器上它会挡住「保存」
    await page.locator('[data-set-id="member.drawer.save"]').click();
    await expect.poll(() => page.getByRole("combobox", { name: "小王 的业务线" }).isDisabled()).toBe(true);
    // 在存的只灰这位抽屉里的框；组织规则开关、别的成员的打开入口这时都还能动
    expect(await page.getByRole("switch", { name: "按组织架构看客户" }).isDisabled()).toBe(false);
    expect(await page.getByRole("switch", { name: "无效线索要市场复核" }).isDisabled()).toBe(false);
    expect(await page.getByRole("button", { name: /^打开 某某超长名字的业务员.* 的详情$/ }).isDisabled()).toBe(false);
    await page.evaluate(() => { const w = window as unknown as { __慢: boolean; __放?: () => void }; w.__慢 = false; w.__放?.(); });
    // 存完抽屉收起
    await page.getByTestId("member-drawer").waitFor({ state: "detached" });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
