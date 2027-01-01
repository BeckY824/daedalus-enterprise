/**
 * 客户表格「当前节点」「项目数」两列（11-12 客户详情合并第 3 批，定稿 UI 表格）：
 *   表头这两列紧跟客户名；当前节点画成标签、一行放不下省略号（悬停看全文是全站 TruncTip）；没有我能看的项目写「—」、项目数 0；
 *   1024 / 1280 / 1366 宽、超长客户名和超长节点名：每格一行、页面不横向撑出；「阶段」「进程」两个筛选照定稿摆外面，
 *   筛选行一行放不下时自动收进「更多筛选」（筛选行始终一行）；1920 宽摆得下就在外面。
 * 数据怎么算（只算我能看的、最近有动静的那个）在 tests/ent-customer-list-queries.test.ts。
 */
import { 选到 } from "./helpers/pick-option";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
/*
  「联系电话」#381 实操起默认显示、紧跟编号（客户口径「号码可以全部显示」）；三态开着「项目数」默认收进「列」给它腾位置（PR #384，用户定方案 A）。
  三态开着的三条（默认列宽、最近跟进带一句、国家）按默认列量（带号码）：1366 不出表格内部横滚，1280 内部横滚 ≤ 80、滚到最左客户 / 编号 / 联系电话整列看得见。
  只量其余各列摆法的两条（两列紧跟客户名、回收状态位置）先把号码藏起来（和人在「列」里取消勾一样）再量；号码默认显示见 ent-cust-list-phone-state.ui.test.ts
*/
const 藏号码 = (page: import("playwright").Page) => page.evaluate(() => localStorage.setItem("list-cols:customers", JSON.stringify(["-phone"])));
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
  stub(/projects\/new\/ProjectWizard$/, "import {Modal} from 'antd';export function 建档弹窗(p){return <Modal open={!!p.open} title={p.标题} footer={null} onCancel={p.onClose} afterClose={p.afterClose}><div className='new-wizard-stub'/></Modal>}");
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/board-fill-action$|\/project-actions$|customer-actions$|customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${空跑};export const 改项目下一步时间=f;
    export const saveCustomer=async x=>{window.__存=x;return{ok:true,id:'new'}},checkDuplicate=async()=>null,推荐人候选=async()=>[],patchCustomer=f,
    assignSalesOwner=f,取全部客户ids=f,bulkFollowStatus=f,撤销改负责人=f,deleteCustomers=f,删除前清点=async()=>({}),客户删除预检=async()=>({ok:true}),转走项目预览of=async()=>({项目数:0,项目:[]}),saveChannel=f,供应商候选=async()=>[],savePlan=f,deletePlan=f,saveTask=f;`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot,hydrateRoot} from 'react-dom/client';import {renderToString} from 'react-dom/server';import {createCache,extractStyle,StyleProvider} from '@ant-design/cssinjs';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import TruncTip from '@/components/TruncTip';import {看板工具位} from '@/components/customer/board-slot';import {createPortal} from 'react-dom';
    // 看板视图最坏情况（11-12 审查）：看板往筛选行右端那一格放「分配」「我分出去的」（ProjectsView 客户页筛到线索、能分配时）
    const 假看板=()=>{const 位=React.useContext(看板工具位);const [有,set有]=React.useState(!!window.__看板工具);React.useEffect(()=>{window.__切工具=set有},[]);return <div className='fake-board'>项目看板{window.__卡&&['c1','c2','c3'].map(k=><div key={k} className='pipe-card' data-morph-key={k}>{k}</div>)}{有&&位&&createPortal(<><button type='button' className='ant-btn ant-btn-default'><span>分配</span></button><button type='button' className='ant-btn ant-btn-default'><span>我分出去的</span></button></>,位)}</div>};
    const 长='某某超长贸易进出口有限公司'.repeat(6);
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'一个名字特别特别长的同事',email:'s2',role:'SALES',active:true}];
    const 行=(id,owner)=>({id,name:长+id,phone:'1380000000'+id.slice(1),school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'跟进中',salesOwnerId:owner,salesOwnerName:owner==='me'?'小王':'一个名字特别特别长的同事',createdAt:'2026-10-01T00:00:00.000Z',updatedAt:'2026-10-01T00:00:00.000Z',lastFollowAt:'2026-11-01T00:00:00.000Z',signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:window.__无国家?null:'阿拉伯联合酋长国',extra:{level:'A'},customerNo:id==='c1'?12:id==='c2'?123456:null});
    // __多行 = N：真实规模（行数 ≥50、长公司名、长号码 / 节点名、每行都有项目概况和回收状态），量四宽横滚用
    const 多=window.__多行||0;
    const 多行们=Array.from({length:多},(_,i)=>({...行('m'+i,i%3?'u2':'me'),name:长+i,phone:'+8613800'+String(100000+i),expectedSignAt:'2027-03-0'+(1+i%9)+'T00:00:00.000Z',customerNo:100000+i}));
    const rows0=(多?多行们:[行('c1','me'),行('c2','u2'),行('c3','me')]).map(r=>window.__待删&&r.id==='c1'?{...r,待删:true}:r).map(r=>window.__公海?{...r,pool:{reason:'超时回收'}}:r);
    // __自定行 = [{phone, custStatus}…]：按这几行的号码 / 客户状态造行（其余字段同 行()），量联系电话、客户状态格用
    const rows=window.__自定行?window.__自定行.map((p,i)=>({...行('x'+i,i%3?'u2':'me'),name:'客户'+i,customerNo:200000+i,...p})):rows0;
    const 项目概况=多?Object.fromEntries(多行们.map((r,i)=>[r.id,{项目数:1+i%12,当前节点:'异常 · 某个后台改得特别特别长的节点名字'+i,当前阶段:'订单'}])):{c1:{项目数:12,当前节点:'异常 · 某个后台改得特别特别长的节点名字',当前阶段:'订单'},c2:{项目数:1,当前节点:'方案敲定',当前阶段:'商机'}};
    const 根=()=>{const [板,set板]=React.useState(!!window.__看板);window.__设板=set板;const [换,set换]=React.useState(null);window.__换行=(fn)=>set换(rows.map(fn));return 树里(板,换??rows)};
    const 树里=(板,rows)=>(<ConfigProvider locale={zhCN}><App>{window.__浮&&<TruncTip/>}<BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
      <CustomersView rows={rows} 客户状态选项={window.__状态选项||[]} total={window.__自定行?rows.length:(多||3)} page={1} requestedPage="1" pageSize={window.__自定行?rows.length:(多||20)} users={users} channels={[]} filters={{phase:window.__阶段||'',node:'',...(window.__池页?{pool:'1'}:{}),...(window.__三态?{triState:''}:{})}} 三态标={window.__三态?{...Object.fromEntries(多行们.map((r,i)=>[r.id,i%4===0?{态:'待回收',几天后进公海:12}:i%4===1?{态:'暂缓回收中'}:{态:'不计时'}])),c1:{态:'待回收',几天后进公海:12},c2:{态:'暂缓回收中'},...(window.__缺c3?{}:{c3:{态:'不计时'}})}:undefined} 客户数={3} 企业版 项目概况={项目概况} 最近一句={window.__一句} 项目看板={!window.__非项目} 能新建和领取={!window.__不能新建} 能领公海={!window.__不能领公海} 待交接={window.__交接??null} 看板体={板?<假看板/>:undefined} 市场视图={!!window.__市场} 切星={window.__待删?async()=>({ok:true,收藏了:true}):undefined} 客户范围={window.__范围?{值:'mine',默认:'mine',选项:['mine','joined','visible']}:undefined} 仅项目行={window.__仅项目?[{id:'x1',name:'仅项目的'+长,shortName:null,school:null,customerNo:123456,customerType:'某个特别长的客户类型名字',customerAttr:null,地区:'浙江省 杭州市 西湖区',当前节点:'某个后台改得特别特别长的节点名字',当前阶段:'商机',项目数:2,仅项目:true}]:undefined} 仅项目超了={!!window.__超了} 疑似重复数={window.__重复数??null}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);
    const 树=<根/>;
    const el=document.getElementById('root');
    // __静态：先只放服务端出的那份 HTML（React 还没接管），window.__水合() 再接管——照真实页面的先后
    if(window.__静态){const c=createCache();const h=renderToString(<StyleProvider cache={c}>{树}</StyleProvider>);document.head.insertAdjacentHTML('beforeend',extractStyle(c));el.innerHTML=h;window.__水合=()=>hydrateRoot(el,树);}
    else createRoot(el).render(树);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", loader: { ".css": "empty" }, alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [列表桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 摆法: string[] = [];
it("两列紧跟客户名；节点标签一行省略、—、0；三种宽度每格一行、页面不撑出；阶段 / 进程摆外面、放不下收进更多筛选，筛选行一行", async () => {
  // 左边留出 220 的左栏（壳里正文就这么宽）
  for (const [w, 右栏] of [[1024, 0], [1280, 0], [1366, 0], [1920, 0]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await 藏号码(page);
      // UI-08 2-二-1e：1200–1599 项目数默认收进「列」；这条要量项目数那一列，所以先勾上
      if (w >= 1200 && w <= 1599) await page.evaluate(() => localStorage.setItem("list-cols:customers", JSON.stringify(["-phone", "projectCountOn"])));
      await page.addStyleTag({ content: `#root{margin-left:220px;margin-right:${右栏}px;padding:22px 26px}` });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 头 = await page.locator("thead th").allInnerTexts();
      const 名位 = 头.findIndex((t) => t.trim() === "客户");
      expect(头.slice(名位, 名位 + 4).map((t) => t.trim()), `宽 ${w}`).toEqual(w <= 1366 ? ["客户", "编号", "最近跟进", "操作"] : ["客户", "编号", "当前节点", "项目数"]); // 这条藏了联系电话、另勾了项目数：1366 及以下按能领取的操作列宽算放不下，「最近跟进」和操作挪到编号后面；1920 放得下（T-0909）
      // 客户编号（11-17 客户抬头 PR-1）：默认显示（可收起）、紧跟客户名；NO. + 5 位、过了 99999 的 6 位都一行放全不截；还没编号的写短号
      const 号 = await page.evaluate((列) => [...document.querySelectorAll("tr.ant-table-row")].map((tr) => {
        const td = tr.children[列] as HTMLElement, cs = getComputedStyle(td);
        const r = document.createRange(); r.selectNodeContents(td);
        return { 字: td.innerText.trim(), 放全: r.getBoundingClientRect().width <= td.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5 };
      }), 头.findIndex((t) => t.trim() === "编号"));
      expect(号, `宽 ${w}`).toEqual([{ 字: "NO.00012", 放全: true }, { 字: "NO.123456", 放全: true }, { 字: "#C3", 放全: true }]);
      const 格 = await page.evaluate(() => {
        const 行们 = [...document.querySelectorAll("tr.ant-table-row")] as HTMLElement[];
        const 列 = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").findIndex((th) => (th as HTMLElement).innerText.trim() === "当前节点");
        return 行们.map((tr) => {
          const tds = [...tr.children] as HTMLElement[];
          const 标签 = tds[列].querySelector(".ant-tag") as HTMLElement | null;
          return {
            节点: tds[列].innerText.trim(), 数: tds[列 + 1].innerText.trim(),
            截了: 标签 ? 标签.scrollWidth > 标签.clientWidth && getComputedStyle(标签).textOverflow === "ellipsis" : null,
            标签在格里: 标签 ? 标签.getBoundingClientRect().right <= tds[列].getBoundingClientRect().right + 0.5 : null,
            行高: tr.getBoundingClientRect().height,
          };
        });
      });
      expect(格.map((g) => [g.数, g.节点 === "—"]), `宽 ${w}`).toEqual([["12", false], ["1", false], ["0", true]]);
      expect(格[0].截了 && 格[0].标签在格里, `宽 ${w}`).toBe(true);
      expect(格[1].截了, `宽 ${w}`).toBe(false);
      // 每格一行：超长客户名的行和普通行一样高（折行会把行撑高）
      expect(Math.max(...格.map((g) => g.行高)) - Math.min(...格.map((g) => g.行高)), `宽 ${w}`).toBeLessThanOrEqual(1);
      expect(格[0].行高, `宽 ${w}`).toBeLessThanOrEqual(60);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
      // 阶段、进程照定稿摆外面；筛选行一行放不下就先收进「更多筛选」：哪种宽度都是一行，阶段要么在外面、要么在「更多筛选」里
      const 筛选组高 = await page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height);
      expect(筛选组高, `宽 ${w} 筛选行一行`).toBeLessThanOrEqual(40);
      const 外面 = await page.getByRole("combobox", { name: "阶段" }).count();
      if (!外面) {
        await page.getByRole("button", { name: /^更多筛选/ }).click();
        await expect.poll(() => page.locator(".ant-popover").getByRole("combobox", { name: "阶段" }).count(), { message: `宽 ${w}` }).toBe(1);
        expect(await page.locator(".ant-popover").getByRole("combobox", { name: "进程" }).count(), `宽 ${w}`).toBe(1);
      } else expect(await page.getByRole("combobox", { name: "进程" }).count(), `宽 ${w}`).toBe(1);
      摆法.push(`${w}${右栏 ? "+AI栏" : ""}:${外面 ? "外面" : "更多筛选"}`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
// 客户三态开着（11-12 三态界面 B 组）：多「回收状态」一列（和「客户状态」分开）、多「回收状态」筛选；三种宽度筛选行仍一行、每格一行、页面不撑出。
// PR #384 起三态开着「项目数」默认收进「列」，回收状态紧跟当前节点
it("三态开着：回收状态列紧跟当前节点（项目数默认收起）、和客户状态两列；1024 / 1280 / 1366 筛选行一行、每格一行、不横向撑出", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") }); await 藏号码(page);
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => { (window as unknown as { __三态: boolean }).__三态 = true; });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 头 = (await page.locator("thead th").allInnerTexts()).map((t) => t.trim());
      const 名位 = 头.indexOf("客户");
      expect(头.slice(名位, 名位 + 5), `宽 ${w}`).toEqual(w <= 1280 ? ["客户", "编号", "最近跟进", "操作", "当前节点"] : ["客户", "编号", "当前节点", "回收状态", "客户状态"]); // 这条藏了联系电话：1024 / 1280 放不下，「最近跟进」和操作挪到编号后面；1366 放得下（T-0909）
      // 三态开着列收窄了，编号照样一行放全（含 6 位的 NO.123456）
      expect(await page.evaluate((列) => [...document.querySelectorAll("tr.ant-table-row")].every((tr) => {
        const td = tr.children[列] as HTMLElement, cs = getComputedStyle(td), r = document.createRange(); r.selectNodeContents(td);
        return r.getBoundingClientRect().width <= td.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
      }), 头.indexOf("编号")), `宽 ${w} 编号放全`).toBe(true);
      const 列 = 头.indexOf("回收状态");
      const 格 = await page.evaluate((列) => [...document.querySelectorAll("tr.ant-table-row")].map((tr) => { const td = ([...tr.children].filter((c) => getComputedStyle(c).display !== "none"))[列] as HTMLElement; return { 字: td.innerText.trim(), 高: tr.getBoundingClientRect().height }; }), 列);
      expect(格.map((g) => g.字), `宽 ${w}`).toEqual(["即将回收 · 12 天后进公海", "暂缓待收", "不计时"]);
      expect(Math.max(...格.map((g) => g.高)), `宽 ${w}`).toBeLessThanOrEqual(60);
      expect(await page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height), `宽 ${w} 筛选行一行`).toBeLessThanOrEqual(40);
      // 回收状态筛选要么在外面、要么收在「更多筛选」里
      if (!(await page.getByRole("combobox", { name: "回收状态" }).count())) {
        await page.getByRole("button", { name: /^更多筛选/ }).click();
        await expect.poll(() => page.locator(".ant-popover").getByRole("combobox", { name: "回收状态" }).count(), { message: `宽 ${w}` }).toBe(1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
/*
  三态开着，默认列（客户、编号、联系电话、当前节点、回收状态、客户状态、级别、国家、负责人、最近跟进 + 勾选 + 操作；11-17 起预计签约默认收进「列」、加了编号；
  PR #384 起联系电话默认显示、项目数默认收进「列」）：
  量法：左栏 220 + 正文左右各 26 内边距，表格框 = .ant-table-content 的 clientWidth（1280 → 1008，1366 → 1094，1024 → 752）；
  1366 框里的 scrollWidth 不超过 clientWidth（不出内部横向滚动）；1280 内部横滚不超过 80、滚到最左时客户 / 编号 / 联系电话整列看得见；
  最后一个数据列（最近跟进）右边界不越过固定的操作列左边界；
  1024 允许内部横滚：滚到最右时最后一个数据列不被操作列盖住，滚到最左时第一个数据列不被勾选列盖住。
  表头都不截（scrollWidth ≤ clientWidth），「项目数」三个字放得下。三态关着列宽照旧（只有项目数 64 → 72）
*/
it("三态开着：默认列在 1280 / 1366 不横向滚、最后一列看得全；1024（左栏收成 64）也不横滚（T-1097）；表头不截", async () => {
  for (const [w, 三] of [[1024, true], [1280, true], [1366, true], [1024, false]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: `#root{margin-left:${w === 1024 ? 64 : 220}px;padding:22px 26px}` });
      if (三) await page.evaluate(() => { (window as unknown as { __三态: boolean }).__三态 = true; });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 量 = (到: "左" | "右") => page.evaluate((到) => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        框.scrollLeft = 到 === "右" ? 框.scrollWidth : 0;
        const ths = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none") as HTMLElement[];
        const 数据 = ths.filter((t) => !t.classList.contains("ant-table-selection-column") && t.innerText.trim() !== "" && !t.classList.contains("dl-col-action"));
        const 操作 = ths.find((t) => t.classList.contains("dl-col-action"))!; // 放不下时它不钉右（T-0909）
        const 勾 = ths.find((t) => t.classList.contains("ant-table-selection-column"))!;
        return {
          框宽: 框.clientWidth, 内宽: 框.scrollWidth,
          头: 数据.map((t) => t.innerText.trim()), 宽们: 数据.map((t) => t.offsetWidth),
          // 字比格子的内容区宽就是截了（不用 th 的 scrollWidth：固定列的阴影伪元素会把它撑大）
          截了的头: ths.filter((t) => { const r = document.createRange(); r.selectNodeContents(t); const cs = getComputedStyle(t); return r.getBoundingClientRect().width > t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5; }).map((t) => t.innerText.trim()),
          末右: 数据.at(-1)!.getBoundingClientRect().right, 操作左: 操作.getBoundingClientRect().left,
          首左: 数据[0].getBoundingClientRect().left, 勾右: 勾.getBoundingClientRect().right,
          // 客户 / 编号 / 联系电话三列整列在可视区里（框左右之间、不被勾选列和操作列盖住）
          前三整列: ["客户", "编号", "联系电话"].map((名) => {
            const th = ths.find((t) => t.innerText.trim() === 名);
            if (!th) return `${名}:没有`;
            const r = th.getBoundingClientRect(), 框r = 框.getBoundingClientRect();
            const 左界 = th.classList.contains("ant-table-cell-fix-start") || th.classList.contains("ant-table-cell-fix-left") ? 框r.left : Math.max(框r.left, 勾.getBoundingClientRect().right);
            return r.left >= 左界 - 0.5 && r.right <= Math.min(框r.right, (操作.classList.contains("ant-table-cell-fix-end") ? 操作.getBoundingClientRect().left : 框.getBoundingClientRect().right)) + 0.5 ? `${名}:全` : `${名}:${Math.round(r.left)}-${Math.round(r.right)}`;
          }),
        };
      }, 到);
      const 右 = await 量("右");
      expect(右.截了的头, `宽 ${w} 表头不截`).toEqual([]);
      const 放不下 = 右.头.at(-1) !== "最近跟进"; // 按列定义判断放不下时「最近跟进」和操作挪到编号后面、操作不钉右（T-0909）
      if (w === 1024) expect(右.内宽 - 右.框宽, "1024 表格不内部横滚").toBeLessThanOrEqual(1);
      if (!放不下) expect(右.末右, `宽 ${w} 最后一列不被操作列盖住`).toBeLessThanOrEqual(右.操作左 + 0.5);
      // 11-17 PR-1：多了默认显示的「编号」；「预计签约」三态开着默认收进「列」（腾位置给编号）；
      // PR #384：「联系电话」默认显示、紧跟编号，三态开着「项目数」默认收进「列」（用户定方案 A）
      if (三 && w !== 1024) expect(右.头, `宽 ${w}`).toEqual(["客户", "编号", ...(放不下 ? ["最近跟进"] : []), "联系电话", "当前节点", "回收状态", "客户状态", "级别", "国家", "负责人", ...(放不下 ? [] : ["最近跟进"])]);
      // 12-08 UI-1208e A1：各列给合理最小宽，放不下就表内横滚；1280 内部横滚不超过 300，1366 不超过 210，滚到最左时客户 / 编号 / 联系电话整列看得见
      if (三 && w === 1366) expect(右.内宽 - 右.框宽, `宽 ${w} 内部横滚不超过 210`).toBeLessThanOrEqual(210);
      if (三 && w === 1280) {
        expect(右.内宽 - 右.框宽, `宽 ${w} 内部横滚不超过 300`).toBeLessThanOrEqual(300);
        expect((await 量("左")).前三整列, `宽 ${w} 滚到最左`).toEqual(["客户:全", "编号:全", "联系电话:全"]);
      }
      if (!三) {
        // 大一号的表头字（换皮肤 / 系统字体更宽时）：「项目数」三个字照样放得下（三态开着它默认收着，在三态关着的这一轮、量完列宽之后量）
        await page.addStyleTag({ content: ":root{--fs-note:16px}" });
        expect((await 量("右")).截了的头.filter((t) => t === "项目数"), "表头 16px").toEqual([]);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
/*
  「最近跟进」带一句（员工反馈 2I，11-17）：时间在前、「 · 一句」接在后面，和时间同一行；放不下省略号（悬停看全文靠全站 TruncTip，量的是整格），
  没有一句的只摆时间。列宽不动：1024 / 1280 / 1366、三态开关、超长客户名，每格一行、行高不变，三态开着 1280 / 1366 不出表格内部横滚，页面不横向撑出
*/
it("最近跟进带一句：时间在前、一句接后面一行省略；没有的只摆时间；行高不变、1280 / 1366 不横滚", async () => {
  for (const [w, 三] of [[1024, true], [1280, true], [1366, true], [1024, false], [1280, false], [1366, false]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate((三) => {
        const x = window as unknown as { __三态: boolean; __一句: Record<string, string> };
        x.__三态 = 三;
        x.__一句 = { c1: "客户说下周三之前要看到改过的报价单，另外样品寄到深圳仓库，联系人换成采购部的新同事".repeat(2), c2: "已发" };
      }, 三);
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        框.scrollLeft = 框.scrollWidth;
        const ths = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none") as HTMLElement[];
        const 列 = ths.findIndex((t) => t.innerText.trim() === "最近跟进");
        const 行们 = [...document.querySelectorAll("tr.ant-table-row")] as HTMLElement[];
        return {
          格: 行们.map((tr) => {
            const td = ([...tr.children].filter((c) => getComputedStyle(c).display !== "none"))[列] as HTMLElement;
            const 格 = td.querySelector(".follow-cell") as HTMLElement;
            const 时间 = 格.firstElementChild as HTMLElement;
            const cs = getComputedStyle(td);
            const 内右 = td.getBoundingClientRect().right - parseFloat(cs.paddingRight) + 0.5;
            return {
              字: 格.innerText.trim(), 有句: !!格.querySelector(".follow-note"),
              截了: 格.scrollWidth > 格.clientWidth && getComputedStyle(格).textOverflow === "ellipsis",
              格在格里: 格.getBoundingClientRect().right <= 内右,
              时间在前: 时间.classList.contains("muted") && 时间.getBoundingClientRect().left <= 格.getBoundingClientRect().left + 0.5,
              一行: 格.getBoundingClientRect().height < 时间.getBoundingClientRect().height * 1.5 && getComputedStyle(格).whiteSpace === "nowrap",
              高: tr.getBoundingClientRect().height,
            };
          }),
          框宽: 框.clientWidth, 内宽: 框.scrollWidth, 页宽: document.documentElement.scrollWidth,
        };
      });
      const [一, 二, 三行] = 量.格;
      expect([一.有句, 二.有句, 三行.有句], `宽 ${w}`).toEqual([true, true, false]);
      expect(一.字, `宽 ${w}`).toMatch(/ · 客户说下周三之前要看到改过的报价单/);
      expect(二.字, `宽 ${w}`).toMatch(/ · 已发$/);
      expect(三行.字, `宽 ${w}`).not.toContain("·");
      expect(一.截了, `宽 ${w} 长的一句省略`).toBe(true);
      for (const g of 量.格) expect([g.格在格里, g.时间在前, g.一行], `宽 ${w}`).toEqual([true, true, true]);
      expect(Math.max(...量.格.map((g) => g.高)) - Math.min(...量.格.map((g) => g.高)), `宽 ${w} 行高不变`).toBeLessThanOrEqual(1);
      expect(一.高, `宽 ${w}`).toBeLessThanOrEqual(60);
      // 12-08 UI-1208e A1：各列给合理最小宽，放不下就表格内横滚（不压窄列、不藏列）；1280 内部横滚不超过 300，页面本身不撑出
      if (三 && w === 1280) expect(量.内宽 - 量.框宽, `宽 ${w} 内部横滚不超过 300`).toBeLessThanOrEqual(300);
      expect(量.页宽, `宽 ${w} 页面不横向撑出`).toBeLessThanOrEqual(w);
      摆法.push(`一句 ${w}${三 ? " 三态" : ""}: 框 ${量.框宽} 内 ${量.内宽} 页 ${量.页宽} 行高 ${一.高}`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
/*
  国家一列固定摆（员工反馈 1C，11-16）：原来这一页没人填国家就不摆，翻一页这一列时有时无。这一页全没填：照样有「国家」一列、每格「—」；
  1024 / 1280 / 1366、超长客户名：页面不横向撑出，三态开着 1280 / 1366 表格不出内部横滚、最后一列（最近跟进）不被操作列盖住；
  国家筛选（企业版按客户地址的国家）默认收在「更多筛选」里
*/
it("这一页没人填国家：「国家」一列照摆、每格「—」；三种宽度不横向撑出；国家筛选在更多筛选里", async () => {
  for (const [w, 三] of [[1024, true], [1280, true], [1366, true], [1024, false], [1366, false]] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate((三) => { const x = window as unknown as { __无国家: boolean; __三态: boolean }; x.__无国家 = true; x.__三态 = 三; if (innerWidth === 1024) localStorage.setItem("list-cols:customers", "[]"); /* T-1097：1024 默认收起「国家」，这里量自己勾过列的人 */ }, 三);
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        框.scrollLeft = 框.scrollWidth;
        const ths = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none") as HTMLElement[];
        const 列 = ths.findIndex((t) => t.innerText.trim() === "国家");
        const 数据 = ths.filter((t) => !t.classList.contains("ant-table-selection-column") && t.innerText.trim() !== "" && !t.classList.contains("dl-col-action"));
        const 操作 = ths.find((t) => t.classList.contains("dl-col-action"))!; // 放不下时它不钉右（T-0909）
        const 名 = document.querySelector("tr.ant-table-row td a, tr.ant-table-row td .clamp-1") as HTMLElement | null;
        return {
          列,
          格: 列 < 0 ? [] : [...document.querySelectorAll("tr.ant-table-row")].map((tr) => (tr.children[列] as HTMLElement).innerText.trim()),
          高: Math.max(...[...document.querySelectorAll("tr.ant-table-row")].map((tr) => tr.getBoundingClientRect().height)),
          框宽: 框.clientWidth, 内宽: 框.scrollWidth,
          末右: 数据.at(-1)!.getBoundingClientRect().right, 操作左: 操作.getBoundingClientRect().left, 末: 数据.at(-1)!.innerText.trim(),
          页宽: document.documentElement.scrollWidth,
          名截: 名 ? 名.scrollWidth > 名.clientWidth : null,
        };
      });
      expect(量.列, `宽 ${w} 有国家一列`).toBeGreaterThan(0);
      expect(量.格, `宽 ${w}`).toEqual(["—", "—", "—"]);
      expect(量.高, `宽 ${w} 每格一行`).toBeLessThanOrEqual(60);
      const 挪了 = 量.操作左 < 量.末右; // 放不下时「最近跟进」和操作挪到编号后面（T-0909）
      if (量.内宽 > 量.框宽 + 1) expect(挪了, `宽 ${w} 横滚时一定挪了`).toBe(true);
      expect(量.末, `宽 ${w}`).toBe(挪了 ? "负责人" : "最近跟进");
      if (!挪了) expect(量.末右, `宽 ${w} 最后一列不被操作列盖住`).toBeLessThanOrEqual(量.操作左 + 0.5);
      // 12-08 UI-1208e A1：各列给合理最小宽，放不下就表格内横滚（不压窄列、不藏列）；1280 内部横滚不超过 300，页面本身不撑出
      if (三 && w === 1280) expect(量.内宽 - 量.框宽, `宽 ${w} 内部横滚不超过 300`).toBeLessThanOrEqual(300);
      expect(量.页宽, `宽 ${w} 页面不横向撑出`).toBeLessThanOrEqual(w);
      if (!(await page.getByRole("combobox", { name: "国家" }).count())) {
        await page.getByRole("button", { name: /^更多筛选/ }).click();
        await expect.poll(() => page.locator(".ant-popover").getByRole("combobox", { name: "国家" }).count(), { message: `宽 ${w}` }).toBe(1);
      }
      摆法.push(`国家 ${w}${三 ? " 三态" : ""}: 框 ${量.框宽} 内 ${量.内宽} 末右 ${Math.round(量.末右)} 操作左 ${Math.round(量.操作左)} 页 ${量.页宽}`);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
/*
  「超过 N 天没跟进」+ 按最近跟进排（员工反馈 1I，11-16）：筛选默认收在「更多筛选」里；选上时没在按别的排，地址带上 sort=follow-asc（最久没跟进的在前）；
  「最近跟进」表头能点着排（企业版），三态开着列宽 92 时表头带排序箭头也不截（上面「表头不截」那条同样量着）
*/
it("久未跟进筛选在更多筛选里，选上顺手按最近跟进正序；点「最近跟进」表头排序", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 去了 = () => page.evaluate(() => (window as unknown as { __push?: string }).__push ?? "");
    await page.getByRole("button", { name: /^更多筛选/ }).click();
    await 选到(page, page.locator(".ant-popover .ant-select", { has: page.getByRole("combobox", { name: "久未跟进" }) }), "超过 30 天没跟进");
    await expect.poll(去了).toContain("idleDays=30");
    expect(new URLSearchParams((await 去了()).split("?")[1]).get("sort")).toBe("follow-asc");
    // 再点一下「更多筛选」收起弹层（弹层开着会盖住表头）
    await page.getByRole("button", { name: /^更多筛选/ }).click();
    await expect.poll(() => page.locator(".ant-popover:visible").count()).toBe(0);
    await page.evaluate(() => { (window as unknown as { __push?: string }).__push = ""; });
    await page.locator("thead th", { hasText: "最近跟进" }).click();
    await expect.poll(去了).toContain("sort=follow-");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
/*
  「超过 N 天没跟进」自定义天数（1I，原话「可统一设定时间」）：下拉最后一项「自定义天数…」换成填天数的框，回车写 idleDays=N；
  框在「更多筛选」弹层里：1024 / 1280 / 1366 弹层不出窗口、框里「超过 … 天」放得下（不截）、页面不横向撑出
*/
it("久未跟进自定义天数：选「自定义天数…」填 45 回车写 idleDays=45；三种宽度弹层和框都放得下", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => { (window as unknown as { __三态: boolean }).__三态 = true; });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      await page.getByRole("button", { name: /^更多筛选/ }).click();
      await page.locator(".ant-popover .ant-select", { has: page.getByRole("combobox", { name: "久未跟进" }) }).click();
      await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "自定义天数…" }).first().click(); // 选完格子换成填天数的框
      const 框 = page.getByRole("spinbutton", { name: "久未跟进天数" });
      await expect.poll(() => 框.evaluate((el) => document.activeElement === el), { message: `宽 ${w} 框拿到焦点` }).toBe(true);
      await 框.fill("45");
      const 量 = await page.evaluate(() => {
        const 入 = document.querySelector("[aria-label='久未跟进天数']") as HTMLInputElement;
        const 盒 = 入.closest(".ant-input-number") as HTMLElement;
        const 层 = 入.closest(".ant-popover") as HTMLElement;
        const b = 盒.getBoundingClientRect(), p = 层.getBoundingClientRect();
        return {
          盒: [Math.round(b.left), Math.round(b.right)], 层: [Math.round(p.left), Math.round(p.right)], 窗: innerWidth,
          字截: 入.scrollWidth > 入.clientWidth, 盒撑出: 盒.scrollWidth > 盒.clientWidth + 1, 高: Math.round(b.height),
          页宽: document.documentElement.scrollWidth,
          中心是框: (document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest(".ant-input-number") ?? null) === 盒,
        };
      });
      摆法.push(`自定义天数 ${w}: 框 ${量.盒.join("–")} 弹层 ${量.层.join("–")} 窗 ${量.窗} 高 ${量.高} 页 ${量.页宽}`);
      expect(量.层[0], `宽 ${w}`).toBeGreaterThanOrEqual(0);
      expect(量.层[1], `宽 ${w} 弹层不出窗口`).toBeLessThanOrEqual(量.窗);
      expect(量.盒[0], `宽 ${w}`).toBeGreaterThanOrEqual(量.层[0]);
      expect(量.盒[1], `宽 ${w} 框在弹层里`).toBeLessThanOrEqual(量.层[1]);
      expect(量.字截, `宽 ${w} 45 放得下`).toBe(false);
      expect(量.盒撑出, `宽 ${w} 「超过 … 天」不撑出`).toBe(false);
      expect(量.中心是框, `宽 ${w} 框没被盖住`).toBe(true);
      expect(量.页宽, `宽 ${w} 页面不横向撑出`).toBeLessThanOrEqual(w);
      await 框.press("Enter");
      await expect.poll(() => page.evaluate(() => (window as unknown as { __push?: string }).__push ?? ""), { message: `宽 ${w}` }).toContain("idleDays=45");
      const q = new URLSearchParams((await page.evaluate(() => (window as unknown as { __push?: string }).__push ?? "")).split("?")[1]);
      expect(q.get("sort"), `宽 ${w}`).toBe("follow-asc");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
// 公海页签（三态开着照样给回收状态一列）：这一页有公海里的客户，「负责人」不收，「公海（原 X）」标签放得下
it("三态开着、这一页是公海里的客户：负责人列照旧 140，「公海（原 小王）」不被截", async () => {
  for (const w of [1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => { const g = window as unknown as { __三态: boolean; __公海: boolean }; g.__三态 = true; g.__公海 = true; });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        框.scrollLeft = 框.scrollWidth;
        const ths = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none") as HTMLElement[];
        const 列 = ths.findIndex((t) => t.innerText.trim() === "负责人");
        const 标们 = [...document.querySelectorAll("tr.ant-table-row")].map((tr) => (tr.children[列] as HTMLElement).querySelector(".pool-tag") as HTMLElement | null);
        return { 宽: ths[列].offsetWidth, 标: 标们.map((t) => t ? { 字: t.innerText.trim(), 截了: t.scrollWidth > t.clientWidth } : null) };
      });
      expect(量.宽, `宽 ${w}`).toBeGreaterThanOrEqual(140);
      expect(量.标.filter((t) => t?.字 === "公海（原 小王）").map((t) => t!.截了), `宽 ${w}`).toEqual([false, false]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
/**
 * 水合接管后等排版定下来再量（原来固定等 600 ms：慢机 / CPU 限速 4–6 倍时水合和 antd 表格重算列宽还没完，量到「内部横滚 86 / 24」的中间态，一绿一红；
 * 限速下 1.3 秒后才出现，之后稳定为 0，条件相同连跑几十次稳定复现）。
 * 两个信号：① 最后一行已被 React 接管（行元素上有 __reactFiber 记号 = 水合到了这里）；② 表格各层尺寸 / 子树连续 20 帧没有 ResizeObserver、MutationObserver 回调。
 * 帧数跟机器快慢一起拉长，不是写死的毫秒；断言一条没放宽。
 */
async function 等排版定(page: import("playwright").Page) {
  await page.evaluate(() => new Promise<void>((done) => {
    const 行们 = () => [...document.querySelectorAll("tbody tr.ant-table-row")];
    let 静帧 = 0, 水合 = false;
    const 动 = () => { 静帧 = 0; };
    const ro = new ResizeObserver(动), mo = new MutationObserver(动);
    const 挂 = () => {
      const 表 = document.querySelector(".ant-table");
      if (!表) return;
      for (const e of [表, ...表.querySelectorAll(".ant-table-content, table, thead th")]) ro.observe(e);
      mo.observe(表, { subtree: true, childList: true, attributes: true });
    };
    const 帧 = () => {
      const 末 = 行们().at(-1);
      if (!水合 && 末 && Object.keys(末).some((k) => k.startsWith("__reactFiber$"))) { 水合 = true; 挂(); 静帧 = 0; }
      if (水合 && ++静帧 >= 20) { ro.disconnect(); mo.disconnect(); done(); return; }
      requestAnimationFrame(帧);
    };
    requestAnimationFrame(帧);
  }));
}

/*
  PR #384 方案 A 跟进：三态开着「项目数」只认三态开着之后在「列」里主动勾出来的（存键「+projectCount」）。
  列设置存的是全部可见列，三态开着动过任何一列的老设置都带着 projectCount——那不算主动，照样收起；三态关着照旧认老设置
*/
async function 开列表(page: import("playwright").Page, 设: { 三态?: boolean; 公海?: boolean; 存?: string[] }) {
  if (设.存) await page.evaluate((v) => localStorage.setItem("list-cols:customers", JSON.stringify(v)), 设.存);
  await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
  await page.evaluate((x) => Object.assign(window, { __三态: !!x.三态, __公海: !!x.公海 }), 设);
  await page.addScriptTag({ content: 包 });
  // 手机宽表格是藏着的（卡片替代），等它挂上即可，不等可见
  await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" });
}
// 本文件的页面手机宽都照真页面留 .app-content 的左右页边距：客户列表的白块向页边外扩 8
async function 新列表页(w: number, errors: string[]) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(1_796_000_000_000); // 注入的固定时钟：样例日期都在同一年里，跨年另有专门的用例
  page.on("pageerror", e => errors.push(e.message));
  await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
  await page.goto("http://cust-cols.test");
  return page;
}
const 有项目数 = (page: import("playwright").Page) => page.locator("thead th.dl-col-projectCount").count();
const 存的列 = (page: import("playwright").Page) => page.evaluate(() => JSON.parse(localStorage.getItem("list-cols:customers") ?? "null") as string[] | null);

it("三态开着：老设置里带着 projectCount（动过别的列时整份存下的）不算主动，项目数照样收起；三态关着照旧显示；老设置藏过的三态关着照旧藏", async () => {
  const errors: string[] = [];
  const page = await 新列表页(1366, errors);
  try {
    const 老设置 = ["phone", "projectNode", "projectCount", "level", "custStatus", "salesOwnerName", "lastFollowAt", "createdAt"];
    await 开列表(page, { 三态: true, 存: 老设置 });
    expect(await 有项目数(page)).toBe(0);
    // 老设置里别的照认：勾过的创建时间显示
    expect(await page.locator("thead th.dl-col-createdAt").count()).toBe(1);
    await page.setViewportSize({ width: 1920, height: 900 }); // UI-08 2-二-1e：三态关着在 1200–1599 也收项目数，这一段按 1920 量「三态关着照旧显示」
    await page.reload(); await 开列表(page, { 三态: false, 存: 老设置 });
    expect(await 有项目数(page)).toBe(1);
    await page.reload(); await 开列表(page, { 三态: false, 存: ["-projectCount"] });
    expect(await 有项目数(page)).toBe(0);
    // 三态开着、没存过列设置：默认收着
    await page.evaluate(() => localStorage.clear());
    await page.reload(); await 开列表(page, { 三态: true });
    expect(await 有项目数(page)).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("三态开着在「列」里主动勾上项目数：显示、刷新后仍显示，老设置里的 projectCount 留着；再取消就收起、刷新后仍收着；三态关了照老设置", async () => {
  const errors: string[] = [];
  const page = await 新列表页(1366, errors);
  const 勾 = async (勾上: boolean) => {
    await page.getByRole("button", { name: "选择要显示的列" }).click();
    const 框 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").getByRole("checkbox", { name: "项目数" });
    await expect.poll(() => 框.isChecked()).toBe(!勾上);
    await 框.click();
    await expect.poll(() => 框.isChecked()).toBe(勾上);
    // 列单受控：只认再点一次按钮 / 点到外面才收
    await page.getByRole("button", { name: "选择要显示的列" }).click();
    await expect.poll(() => page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").count()).toBe(0);
  };
  try {
    await 开列表(page, { 三态: true, 存: ["phone", "projectCount", "createdAt"] });
    expect(await 有项目数(page)).toBe(0);
    await 勾(true);
    await expect.poll(() => 有项目数(page)).toBe(1);
    expect(await 存的列(page)).toEqual(expect.arrayContaining(["projectCountOn", "projectCount", "createdAt", "phone"]));
    await page.reload(); await 开列表(page, { 三态: true });
    expect(await 有项目数(page)).toBe(1);
    await 勾(false);
    await expect.poll(() => 有项目数(page)).toBe(0);
    expect(await 存的列(page)).toEqual(expect.arrayContaining(["-projectCountOn", "projectCount"]));
    expect((await 存的列(page)) ?? [], "偏好键干净：没有「+」或「-+」开头的怪键").not.toEqual(expect.arrayContaining([expect.stringMatching(/^-?\+/)]));
    await page.reload(); await 开列表(page, { 三态: true });
    expect(await 有项目数(page)).toBe(0);
    // 三态关了：认原来那个键（老设置里勾着的 projectCount），照旧显示
    await page.setViewportSize({ width: 1920, height: 900 }); // UI-08 2-二-1e：同上，三态关着按 1920 量
    await page.reload(); await 开列表(page, { 三态: false });
    expect(await 有项目数(page)).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("老键迁移（UI-08 1e）：老设置里的「+projectCount」「-+projectCount」读列偏好时换成「projectCountOn」「-projectCountOn」并写回；勾过的人不用再勾", async () => {
  const errors: string[] = [];
  const page = await 新列表页(1366, errors);
  try {
    await 开列表(page, { 三态: true, 存: ["phone", "+projectCount", "createdAt"] });
    expect(await 有项目数(page)).toBe(1);
    await expect.poll(() => 存的列(page)).toEqual(["phone", "projectCountOn", "createdAt"]);
    await page.reload(); await 开列表(page, { 三态: true, 存: ["phone", "-+projectCount"] });
    expect(await 有项目数(page)).toBe(0);
    await expect.poll(() => 存的列(page)).toEqual(["phone", "-projectCountOn"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("UI-08 1e 修：级别 / 国家表头 1280 / 1440 放得下（scrollWidth ≤ clientWidth），排序箭头不与文字重叠，60 行长名表格不横滚", async () => {
  const 最小宽们: Record<string, number> = {};
  for (const w of [1280, 1440]) {
    const errors: string[] = [];
    const page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => Object.assign(window, { __多行: 60 }));
      await 开列表(page, { 三态: false, 存: ["-phone"] });
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        const r = (th: HTMLElement) => {
          const 字 = th.querySelector(".ant-table-column-title") as HTMLElement | null;
          const 箭 = th.querySelector(".ant-table-column-sorter") as HTMLElement | null;
          const 区 = (e: HTMLElement | null) => { if (!e) return null; const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
          const a = 区(字), b = 箭 ? 箭.getBoundingClientRect() : null;
          const cs = getComputedStyle(th), 需 = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + (a ? a.width : 0) + (b ? b.width : 0);
          return { 宽: th.offsetWidth, 需: Math.ceil(需), 放得下: th.scrollWidth <= th.clientWidth, 不叠: !a || !b || a.right <= b.left + 0.5 || b.right <= a.left + 0.5, 箭在格内: !b || b.right <= th.getBoundingClientRect().right + 0.5 };
        };
        const 找 = (k: string) => document.querySelector(`thead th.dl-col-${k}`) as HTMLElement;
        return { 级别: r(找("level")), 国家: r(找("addrCountry")), 横滚: 框.scrollWidth > 框.clientWidth + 1 };
      });
      expect(量.级别, `宽 ${w}`).toMatchObject({ 放得下: true, 不叠: true, 箭在格内: true });
      expect(量.国家, `宽 ${w}`).toMatchObject({ 放得下: true, 不叠: true, 箭在格内: true });
      expect(量.横滚, `宽 ${w}`).toBe(false);
      最小宽们[`${w}级别`] = 量.级别.宽; 最小宽们[`${w}国家`] = 量.国家.宽; 最小宽们[`${w}级别需`] = 量.级别.需; 最小宽们[`${w}国家需`] = 量.国家.需;
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  console.log("级别/国家实测宽", JSON.stringify(最小宽们));
});

it("UI-08 重上：联系电话列放得下 13 位号码（缩列不压到号码宽以下）、客户名列不低于 92、60 行长名长号码页面不横滚，1366 / 1440 表格也不内部横滚", async () => {
  for (const w of [1280, 1366, 1440]) {
    const errors: string[] = [];
    const page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => Object.assign(window, { __多行: 60 }));
      await 开列表(page, { 三态: false });
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        const 列号 = (k: string) => [...document.querySelectorAll("thead th")].findIndex((t) => t.classList.contains(`dl-col-${k}`));
        const 号 = 列号("phone"), 名 = 列号("name");
        const 行们 = [...document.querySelectorAll("tr.ant-table-row")] as HTMLElement[];
        // 电话格：号码 + 复制键的实际宽 ≤ 格内可用宽（同编号那条的量法）
        const 电话截 = 行们.filter((tr) => {
          const td = tr.children[号] as HTMLElement, cs = getComputedStyle(td);
          const r = document.createRange(); r.selectNodeContents(td);
          return r.getBoundingClientRect().width > td.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5;
        }).length;
        const 名宽 = (行们[0].children[名] as HTMLElement).offsetWidth;
        const 跟 = document.querySelector(".follow-cell") as HTMLElement, 尺 = document.createElement("span"); 尺.style.whiteSpace = "nowrap"; 尺.textContent = "今天 22:12"; 跟.parentElement!.appendChild(尺);
        const 钟点差 = 尺.getBoundingClientRect().width - 跟.clientWidth; 尺.remove();
        return { 钟点差, 行数: 行们.length, 电话截, 名宽, 号宽: (行们[0].children[号] as HTMLElement).offsetWidth, 内横滚: 框.scrollWidth - 框.clientWidth, 页横滚: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(量.行数, `宽 ${w}`).toBe(60);
      expect(量.电话截, `宽 ${w} 联系电话格不被截`).toBe(0);
      expect(量.名宽, `宽 ${w} 客户名列下限`).toBeGreaterThanOrEqual(92); // 原 100：让 8 给最近跟进，今天的钟点要整段看得见（UI-1229）
      expect(量.钟点差, `宽 ${w} 最近跟进「今天 22:12」整段看得见`).toBeLessThanOrEqual(0.5);
      expect(量.页横滚, `宽 ${w} 页面不横滚`).toBeLessThanOrEqual(1);
      // 1280 放不下全部列的最小宽时允许表格内横滚（原设计，≤ 80）；1366 / 1440 不内部横滚
      if (w >= 1366) expect(量.内横滚, `宽 ${w} 表格不内部横滚`).toBeLessThanOrEqual(1);
      else expect(量.内横滚, `宽 ${w} 内部横滚`).toBeLessThanOrEqual(80);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// 手机宽（≤767）现状：一行一张轻卡片（.dl-cards），表格只藏不卸（.dl-cards-on .ant-table { display: none }），不再有「操作列钉不钉右」；
// 公海行的「领取」画在卡片右上角，整颗在视口里；非公海行没有领取钮
it("375 宽：客户列表是轻卡片、表格藏起；公海行的领取钮在卡片里、整颗在视口里，没有公海行或领不了（没设业务角色 / 不能领公海）就没有领取钮", async () => {
  for (const [公海, 不能领, 不能领公海] of [[false, false, false], [true, false, false], [true, true, false], [true, false, true]] as const) {
    const errors: string[] = [];
    const page = await 新列表页(375, errors);
    try {
      await page.evaluate((x) => Object.assign(window, { __不能新建: x[0], __不能领公海: x[1], __池页: x[2] }), [不能领, 不能领公海, 公海]);
      await 开列表(page, { 公海 });
      const 量 = await page.evaluate(() => {
        const 卡们 = [...document.querySelectorAll<HTMLElement>(".dl-card")];
        const 领们 = [...document.querySelectorAll<HTMLElement>(".dl-card button[aria-label^='领取']")];
        const 表 = document.querySelector<HTMLElement>(".ant-table")!;
        const 全在 = 领们.every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; });
        return { 卡数: 卡们.length, 表藏了: getComputedStyle(表).display === "none", 领取数: 领们.length, 领取全在视口里: 全在, 页宽: document.documentElement.scrollWidth };
      });
      const 摆 = 公海 && !不能领 && !不能领公海;
      expect(量, `公海 ${公海} 不能领 ${不能领} 不能领公海 ${不能领公海} ${JSON.stringify(量)}`).toEqual({ 卡数: 3, 表藏了: true, 领取数: 摆 ? 3 : 0, 领取全在视口里: true, 页宽: 375 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
// P-公海-01：领取钮按 能领公海（和服务端同一把尺）。市场管理 / 渠道运营能新建、不能领 = 公海行里没有「领取」、操作列 56 宽；销售能领 = 有「领取」、132 宽
it("公海行的「领取」按能领公海摆：市场管理（能新建不能领）不显示，销售显示", async () => {
  for (const [角色, 不能领公海] of [["市场管理", true], ["销售", false]] as const) {
    const errors: string[] = [];
    const page = await 新列表页(1440, errors);
    try {
      await page.evaluate((x) => Object.assign(window, { __不能领公海: x }), 不能领公海);
      await 开列表(page, { 公海: true });
      const 量 = await page.evaluate(() => ({
        领取数: document.querySelectorAll("tr.ant-table-row td.dl-col-action button[aria-label^='领取']").length,
        宽: document.querySelector<HTMLElement>("thead th.dl-col-action")!.offsetWidth,
      }));
      expect(量.领取数 > 0, `${角色} ${JSON.stringify(量)}`).toBe(!不能领公海);
      // UI-08 2-二-1e：1440 表格不再横滚、列按比例铺满，领取列比 132 略宽；没有领取钮时是 56 起
      expect(量.宽 >= 132, `${角色} ${JSON.stringify(量)}`).toBe(!不能领公海);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});
afterAll(async () => { if (process.env.CUST_COLS_DUMP) (await import("node:fs")).writeFileSync(process.env.CUST_COLS_DUMP, 摆法.join("\n")); });

it("拉宽窗口阶段 / 进程回到外面，再拉窄又收进去，筛选行一直一行", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 阶段在外面 = () => page.getByRole("combobox", { name: "阶段" }).count();
    const 一行 = () => page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height <= 40);
    expect(await 阶段在外面()).toBe(0);
    await page.setViewportSize({ width: 1920, height: 900 });
    await expect.poll(阶段在外面).toBe(1);
    expect(await 一行()).toBe(true);
    await page.setViewportSize({ width: 1024, height: 900 });
    await expect.poll(阶段在外面).toBe(0);
    // 窗口一变搜索框宽有个过渡（159 → 140，约几百毫秒）：过渡那几帧筛选组会短暂折一下（11-12 复审实测，整文件跑约一半撞上），等过渡走完再看是一行
    await expect.poll(一行).toBe(true);
  } finally { await page.close(); }
});

/*
  PR #273 CI（window-sizes「最小窗口 1024」）：真实壳里 1024 宽、左栏 220 展开，量到筛选行折成两行、阶段 / 进程还在外面。
  原因：「放不下收进更多筛选」是 React 接管后量出来的，服务端出的那份 HTML 里阶段 / 进程照摆，接管之前筛选行就是折的（慢网、CI 上都看得到）。
  这里照真实条件复现：先只放服务端渲染出的 HTML（不接管）量一次，再接管量一次；量法照那条 E2E——取筛选行里各格的 top（不显示的探针那格不算）、
  「列」也算上；接管后各格右边不越过筛选行（接管前是把放不下的藏在行尾，不是折行）
*/
it("1024 宽、左栏 220：React 接管前后筛选行和「列」都是一行，接管后阶段 / 进程收进更多筛选", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.evaluate(() => { (window as unknown as { __静态: boolean }).__静态 = true; });
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 量 = () => page.locator(".list-bar").evaluate((b) => {
      const 右 = b.getBoundingClientRect().right;
      const 项 = [...b.querySelectorAll(":scope > .list-view-seg, :scope > .ant-space > .ant-space-item, :scope > .ant-btn, :scope > .ant-dropdown-trigger")]
        .filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden");
      return { 行数: new Set(项.map((e) => Math.round(e.getBoundingClientRect().top))).size, 越界: 项.filter((e) => e.getBoundingClientRect().right > 右 + 0.5).length };
    });
    // 接管前放不下的藏在组的行尾（组本身不越界），只看一行
    expect((await 量()).行数, "接管前（服务端 HTML）").toBe(1);
    await page.evaluate(() => { (window as unknown as { __水合: () => void }).__水合(); });
    await expect.poll(() => page.getByRole("combobox", { name: "阶段" }).count(), { message: "接管后放不下，阶段收进更多筛选" }).toBe(0);
    expect(await 量(), "接管后").toEqual({ 行数: 1, 越界: 0 });
    expect(await page.locator(".list-bar").getByRole("button", { name: /列/ }).count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 筛选行里那颗「列表 / 看板」（11-12 用户：「列表｜看板 放到和筛选栏一行，最左边」）：是筛选行第一格、在第一行最左、不被压扁 */
const 量切换 = (page: import("playwright").Page) => page.locator(".list-bar").evaluate((b) => {
  const 格 = b.firstElementChild as HTMLElement;
  const 切 = 格.querySelector(".ant-segmented") as HTMLElement | null;
  const 组 = b.querySelector(":scope > .ant-space") as HTMLElement;
  const 首项 = 组.querySelector(".ant-space-item") as HTMLElement;
  const r = 切?.getBoundingClientRect();
  return {
    第一格: 格.className, 名: 切?.getAttribute("aria-label") ?? null,
    左: r ? Math.round(r.left - b.getBoundingClientRect().left) : null, 右: r ? Math.round(r.right) : null, 顶: r ? Math.round(r.top) : null,
    // 和搜索框同一行、在它左边；两个字都没被截（不被压缩变形）
    同行: r ? Math.abs(r.top + r.height / 2 - (首项.getBoundingClientRect().top + 首项.getBoundingClientRect().height / 2)) <= 2 : false,
    在左: r ? r.right <= 首项.getBoundingClientRect().left : false,
    字全: 切 ? [...切.querySelectorAll<HTMLElement>(".ant-segmented-item-label")].every((x) => x.scrollWidth <= x.clientWidth) : false,
  };
});

it("「列表 / 看板」在筛选行最左（第一格，和搜索框同一行）；不再单独一行；按客户属性分列的看板不摆；点「看板」记下并回客户页（服务端换成项目看板）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      expect(await page.locator(".cust-view-seg").count(), `宽 ${w}`).toBe(0);
      expect(await page.locator(".page-head .ant-segmented[aria-label='列表 / 看板']").count(), `宽 ${w}`).toBe(0);
      const 量 = await 量切换(page);
      expect(量, `宽 ${w}`).toMatchObject({ 第一格: "list-view-seg", 名: "列表 / 看板 / 项目", 左: 0, 同行: true, 在左: true, 字全: true });
      const 切 = page.getByRole("radiogroup", { name: "列表 / 看板" });
      expect(await 切.locator(".ant-segmented-item-selected").innerText()).toBe("列表");
      await 切.getByText("看板", { exact: true }).click();
      expect(await page.evaluate(() => (window as unknown as { __push?: string }).__push)).toBe("/customers");
      expect(await page.evaluate(() => document.cookie)).toContain("customers-view=board");
      // 还是客户列表（换不换是服务端的事），不会冒出按客户属性分列的那块
      expect(await page.locator(".cust-board").count()).toBe(0);
    } finally { await page.close(); }
  }
});

it("切列表 / 看板不跳：两个视图里切换器位置一样（1024 / 1280 / 1366）；看板视图筛选行右端留一格给看板的提示、空着不占位", async () => {
  for (const w of [1024, 1280, 1366]) {
    const 位: unknown[] = [];
    for (const 看板 of [false, true]) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
      try {
        await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
        await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
        await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
        await page.evaluate((v) => { Object.assign(window, { __看板: v }); }, 看板);
        await page.addScriptTag({ content: 包 });
        await page.locator(看板 ? ".fake-board" : "tr.ant-table-row").first().waitFor();
        const 量 = await 量切换(page);
        expect(量.第一格, `宽 ${w} ${看板 ? "看板" : "列表"}`).toBe("list-view-seg");
        位.push([量.左, 量.右, 量.顶]);
        const 端 = page.locator(".list-bar > .list-bar-end");
        expect(await 端.count(), `宽 ${w}`).toBe(看板 ? 1 : 0);
        if (看板) expect(await 端.evaluate((el) => getComputedStyle(el).display), `宽 ${w} 空着不占位`).toBe("none");
      } finally { await page.close(); }
    }
    expect(位[1], `宽 ${w}`).toEqual(位[0]);
  }
});

it("看板视图（C17 / C18 / C15）：页头照客户列表（导入、导出、新建 ▾），离职交接在页头右端带数（设计语言 L-A：排在「新建 ▾」左边，新建最右）；筛选行照摆、表格换成看板；切回列表筛选留着、页码去掉", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test/?keyword=abc&phase=%E5%95%86%E6%9C%BA&page=3&pageSize=50");
      await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ content: `#root{margin-left:220px;padding:22px 26px}` });
      await page.evaluate(() => { Object.assign(window, { __看板: true, __交接: 3 }); });
      await page.addScriptTag({ content: 包 });
      await page.locator(".fake-board").waitFor();
      expect(await page.locator("tr.ant-table-row").count(), `宽 ${w}`).toBe(0);
      // F-056：≤1199 导入 / 导出只留图标（字靠 aria-label），按读屏名比，宽窄都是同一串
      const 钮 = (await page.locator(".page-head button:not(.sc-info)").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") || (e as HTMLElement).innerText))).map((t) => t.replace(/\s+/g, ""));
      // 页头「新建 ▾」（11-12）：看板视图也是这一颗，看板上不再单独有「新增项目」
      expect(钮, `宽 ${w}`).toEqual(["导入", "导出", "跟进计划和待办，要跟0条", "离职交接3", "新建"]); // UI-08 2-二-1a：要跟 0 条也常显
      expect(await page.getByRole("button", { name: /新增项目|分配/ }).count(), `宽 ${w}`).toBe(0);
      // 同一行筛选：搜索框、阶段、进程都在
      expect(await page.getByRole("combobox", { name: "阶段" }).count() + await page.getByText("更多筛选").count(), `宽 ${w}`).toBeGreaterThan(0);
      const 切 = page.locator(".list-bar > .list-view-seg .ant-segmented");
      expect(await 切.locator(".ant-segmented-item-selected").innerText(), `宽 ${w}`).toBe("看板");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `宽 ${w}`).toBe(true);
      await 切.getByText("列表", { exact: true }).click();
      expect(await page.evaluate(() => document.cookie), `宽 ${w}`).toContain("customers-view=list");
      expect(await page.evaluate(() => (window as unknown as { __push?: string }).__push), `宽 ${w}`).toBe("/customers?keyword=abc&phase=%E5%95%86%E6%9C%BA");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("市场成员、市场管理（X-107）：切换叫「客户列表 / 我分出去的」、在筛选行最左，停在客户列表；点「我分出去的」记下看板（服务端换成原项目页那套）", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => { Object.assign(window, { __市场: true }); });
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 切 = page.locator(".list-bar > .list-view-seg:first-child .ant-segmented");
    expect(await 切.getAttribute("aria-label")).toBe("客户列表 / 我分出去的");
    expect(await 切.locator(".ant-segmented-item-label").allInnerTexts()).toEqual(["客户列表", "我分出去的"]);
    expect(await 切.locator(".ant-segmented-item-selected").innerText()).toBe("客户列表");
    await 切.getByText("我分出去的", { exact: true }).click();
    // B2：同一路由，视图写在地址 view=out 上（不再记 cookie）
    expect(await page.evaluate(() => (window as unknown as { __push?: string }).__push)).toBe("/customers?view=out");
  } finally { await page.close(); }
});

it("疑似重复入口（12-08 UI-1208e A1 起是页头胶囊 .cust-dupe-pill）：企业版项目模式（有「范围」）且有组时摆「疑似重复 N ›」胶囊、点了去 /customers/dupes；0 条 / 没给数、市场视图、没有「范围」（非项目模式）都不摆", async () => {
  for (const [设, 有] of [[{ __范围: true, __重复数: 3 }, true], [{ __范围: true, __重复数: 0 }, false], [{ __范围: true }, false], [{ __范围: true, __市场: true, __重复数: 3 }, false], [{ __重复数: 3 }, false]] as const) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.evaluate((x) => { Object.assign(window, x); }, 设);
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 钮 = page.locator(".cust-dupe-pill");
      expect(await 钮.count(), JSON.stringify(设)).toBe(有 ? 1 : 0);
      // 旧的淡链（.cust-dupe-a）已删，任何情形都不再出现
      expect(await page.locator(".cust-dupe-a").count()).toBe(0);
      if (有) {
        expect((await 钮.innerText()).trim()).toBe("疑似重复 3");
        expect(await 钮.locator(".anticon-right").count()).toBe(1);
        await 钮.click();
        await page.waitForFunction(() => (window as unknown as { __push?: string }).__push !== undefined);
        expect(await page.evaluate(() => (window as unknown as { __push?: string }).__push)).toBe("/customers/dupes");
      }
    } finally { await page.close(); }
  }
});

it("页头「新建」（T-1214）：全站一个按钮、不出下拉；键盘回车直接开建档表单（标题「新建」）", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 钮 = page.locator(".page-head").getByRole("button", { name: /新建/ });
    expect(await 钮.count()).toBe(1);
    expect((await 钮.innerText()).replace(/\s+/g, "")).toBe("新建");
    expect(await 钮.getAttribute("aria-haspopup")).toBeNull();
    expect(await page.locator(".new-wizard-stub").count()).toBe(0);
    await 钮.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: "新建" }).waitFor();
    expect(await page.getByRole("menu").count()).toBe(0);
    // 弹框开着、没被同一下回车的后半截点掉
    await page.waitForTimeout(400);
    expect(await page.getByRole("dialog", { name: "新建" }).isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "新建" }).waitFor({ state: "hidden" });
    await expect.poll(() => 钮.evaluate((el) => el === document.activeElement)).toBe(true);
    // 鼠标点开、点右上角关掉：焦点同样回到钮上
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await 钮.click();
    await page.getByRole("dialog", { name: "新建" }).waitFor();
    await page.getByRole("dialog", { name: "新建" }).locator(".ant-modal-close").click();
    await page.getByRole("dialog", { name: "新建" }).waitFor({ state: "hidden" });
    await expect.poll(() => 钮.evaluate((el) => el === document.activeElement)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只能建一样时直接是那一样（写全称、不出下拉）：没开项目模式 = 「新建客户」；没设业务角色 / 只读管理员（能新建和领取 = 否）两样都建不了（服务端建档向导、给老客户建项目同样拒）= 整颗不摆", async () => {
  for (const [旗, 应] of [[{ __非项目: true }, "新建"], [{ __不能新建: true }, null], [{ __不能新建: true, __非项目: true }, null]] as const) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.evaluate((x) => { Object.assign(window, x); }, 旗);
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 钮 = page.locator(".page-head").getByRole("button", { name: /新建/ });
      expect(await 钮.count(), JSON.stringify(旗)).toBe(应 ? 1 : 0);
      if (!应) continue;
      expect((await 钮.innerText()).trim(), JSON.stringify(旗)).toBe(应);
      expect(await 钮.getAttribute("aria-haspopup"), JSON.stringify(旗)).toBeNull();
      await 钮.click();
      expect(await page.getByRole("menu").count(), JSON.stringify(旗)).toBe(0);
      // 没开项目模式走老的新建客户框（一关就整个卸掉）：Esc 关掉后焦点也回到钮上
      await page.getByRole("dialog").waitFor();
      await page.waitForTimeout(400);
      await page.keyboard.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await expect.poll(() => 钮.evaluate((el) => el === document.activeElement)).toBe(true);
    } finally { await page.close(); }
  }
});

it("看板视图最坏情况：1024 宽、左栏 220、筛到线索阶段、能分配（筛选行右端「分配」「我分出去的」）、真筛选组——筛选行不越界，切换器不被压缩，放不下的收进更多筛选", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.evaluate(() => { Object.assign(window, { __看板: true, __看板工具: true, __阶段: "线索" }); });
    await page.addScriptTag({ content: 包 });
    await page.locator(".fake-board").waitFor();
    const 端 = page.locator(".list-bar > .list-bar-end");
    await 端.getByText("我分出去的").waitFor();
    // 「→ 还有 N 列」不在这一格（摆回看板上方）
    expect(await 端.locator(".pipe-more-right").count()).toBe(0);
    await page.waitForTimeout(300);
    const 量 = await 量切换(page);
    expect(量).toMatchObject({ 第一格: "list-view-seg", 同行: true, 在左: true, 字全: true });
    const 界 = await page.locator(".list-bar").evaluate((b) => {
      const r = b.getBoundingClientRect();
      const 子 = [...b.querySelectorAll<HTMLElement>(":scope > *")].filter((x) => getComputedStyle(x).display !== "none");
      // 切换器、筛选组第一行、右端那一格在同一行（组里筛了值才有的「重置」1024 宽时可以折到组的第二行，不越界）
      const 顶们 = new Set([b.querySelector(".list-view-seg"), b.querySelector(":scope > .ant-space > .ant-space-item"), b.querySelector(".list-bar-end")].map((x) => Math.round((x as HTMLElement).getBoundingClientRect().top)));
      const 切 = b.querySelector(".list-view-seg") as HTMLElement;
      return {
        不溢出: b.scrollWidth <= b.clientWidth + 1,
        都在里面: 子.every((x) => x.getBoundingClientRect().right <= r.right + 1 && x.getBoundingClientRect().left >= r.left - 1),
        一行: Math.max(...顶们) - Math.min(...顶们) <= 4,
        切换器没压: 切.getBoundingClientRect().width + 0.5 >= 切.scrollWidth,
      };
    });
    expect(界).toEqual({ 不溢出: true, 都在里面: true, 一行: true, 切换器没压: true });
    // 放不下的先收进「更多筛选」（阶段带着值，也收进去、按钮上记一个数）
    expect(await page.getByRole("combobox", { name: "阶段" }).count()).toBe(0);
    expect(await page.getByRole("button", { name: /^更多筛选/ }).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("筛选组收放跟着右端那一格走：1024 宽、筛到线索，右端按钮出现 → 收进更多筛选，按钮拿走 → 放回来；来回切几次、静置后不振荡", async () => {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    // 左栏 120（比壳里窄一点）：右端没按钮时阶段 / 进程摆得下，有按钮时摆不下
    await page.addStyleTag({ content: "#root{margin-left:60px;padding:22px 26px}" });
    await page.evaluate(() => { Object.assign(window, { __看板: true, __看板工具: false }); });
    await page.addScriptTag({ content: 包 });
    await page.locator(".fake-board").waitFor();
    const 阶段在外面 = () => page.getByRole("combobox", { name: "阶段" }).count();
    const 一行 = () => page.locator(".list-bar > .ant-space").first().evaluate((el) => el.getBoundingClientRect().height <= 40);
    const 切 = (有: boolean) => page.evaluate((v) => (window as unknown as { __切工具: (x: boolean) => void }).__切工具(v), 有);
    await expect.poll(阶段在外面).toBe(1);
    for (let i = 0; i < 3; i++) {
      await 切(true);
      await expect.poll(阶段在外面).toBe(0);
      await expect.poll(一行).toBe(true);
      await 切(false);
      await expect.poll(阶段在外面).toBe(1);
      await expect.poll(一行).toBe(true);
    }
    // 静置：记一段时间里阶段进出的次数，不来回抖
    const 变 = await page.evaluate(async () => {
      let n = 0; let 前 = !!document.querySelector("[aria-label='阶段']");
      const mo = new MutationObserver(() => { const 现 = !!document.querySelector("[aria-label='阶段']"); if (现 !== 前) { n++; 前 = 现; } });
      mo.observe(document.body, { childList: true, subtree: true });
      await new Promise((r) => setTimeout(r, 800));
      mo.disconnect();
      return n;
    });
    expect(变).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「仅项目」一小块（只负责项目的人）：在客户表格上面单独一块、带「仅项目」标签；负责人 / 级别 / 客户状态 / 最近跟进空着；不能勾、没有行菜单；一行省略；1024 / 1280 / 1366 不横滚；点一行进客户页；看板不摆", async () => {
  for (const w of [1024, 1280, 1366]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__仅项目 = true; });
      await page.addScriptTag({ content: 包 });
      const 块 = page.getByTestId("project-only-block");
      await 块.waitFor();
      // 在客户表格上面
      const [块底, 表顶] = await Promise.all([块.evaluate((el) => el.getBoundingClientRect().bottom), page.locator(".list .ant-table").last().evaluate((el) => el.getBoundingClientRect().top)]);
      expect(块底, `宽 ${w}`).toBeLessThanOrEqual(表顶);
      const 行 = 块.locator(".cust-ponly-row");
      expect(await 行.count()).toBe(1);
      expect(await 行.locator(".ant-tag").first().innerText()).toBe("仅项目");
      expect(await 块.locator(".ant-checkbox, .ant-dropdown-trigger, button, table").count(), `宽 ${w}`).toBe(0);
      const 格 = await 行.evaluate((tr) => {
        const 头格 = [...tr.parentElement!.querySelectorAll(".cust-ponly-head > *")] as HTMLElement[];
        const tds = [...tr.children] as HTMLElement[];
        const 名 = tds[0].querySelector("a") as HTMLElement;
        // 列头和格同一套网格列：每格左边和对应列头左边对齐
        const 对齐 = tds.every((td, i) => Math.abs(td.getBoundingClientRect().left - 头格[i].getBoundingClientRect().left) <= 1);
        const 不出格 = tds.every((td) => td.scrollWidth <= td.clientWidth + 1 || getComputedStyle(td).textOverflow === "ellipsis");
        // 编号那格（11-17 客户抬头 PR-1b）：一行放全，不靠省略号
        const 号格 = tds[1];
        return { 号全: 号格.scrollWidth <= 号格.clientWidth, 头: 头格.map((h) => h.innerText.trim()), 字: tds.map((td) => td.innerText.trim()), 对齐, 不出格, 名截: 名.scrollWidth > 名.clientWidth && getComputedStyle(名).textOverflow === "ellipsis", 名悬停: 名.title, 高: tr.getBoundingClientRect().height };
      });
      expect(格.对齐 && 格.不出格, `宽 ${w}`).toBe(true);
      expect(格.头).toEqual(["客户", "编号", "客户类型", "地区", "当前节点", "项目数", "负责人", "级别", "客户状态", "最近跟进"]);
      expect(格.字[1]).toBe("NO.123456");
      expect(格.号全, `宽 ${w} 编号一行放全`).toBe(true);
      expect(格.字.slice(5)).toEqual(["2", "", "", "", ""]);
      expect(格.名截, `宽 ${w}`).toBe(true);
      expect(格.名悬停).toMatch(/^仅项目的/);
      expect(格.高, `宽 ${w}`).toBeLessThanOrEqual(48);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `宽 ${w}`).toBe(true);
      // 整行可点：点在别的格上落到的是客户名那条链接（::after 铺满整行），不是行上另挂的 onClick
      expect(await 行.locator(".cust-ponly-c").nth(2).evaluate((el) => {
        const b = el.getBoundingClientRect();
        return (document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest("a") as HTMLAnchorElement | null)?.getAttribute("href");
      })).toBe("/customers/x1");
      // 下面客户表格的总数照旧 3（这一块不算进去）
      expect(await page.locator(".ant-pagination-total-text").innerText()).toBe("共 3 条");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.evaluate(() => { Object.assign(window, { __仅项目: true, __看板: true }); });
    await page.addScriptTag({ content: 包 });
    await page.locator(".fake-board").waitFor();
    expect(await page.getByTestId("project-only-block").count()).toBe(0);
  } finally { await page.close(); }
  // 超过 50 位：写「前 N 位」，更多去看板
  const 超 = await browser.newPage({ viewport: { width: 1280, height: 900 } }); 超.setDefaultTimeout(5000);
  try {
    await 超.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
    await 超.goto("http://cust-cols.test"); await 超.addStyleTag({ content: 读全局样式() });
    await 超.evaluate(() => { Object.assign(window, { __仅项目: true, __超了: true }); });
    await 超.addScriptTag({ content: 包 });
    await expect.poll(() => 超.getByTestId("project-only-block").locator(".cust-ponly-h").innerText()).toMatch(/前 1 位，更多请在看板里看/);
  } finally { await 超.close(); }
});

it("列表 ⇄ 看板原地变形（原型 cu.view）：点了滑块先到；服务端换成看板那一帧，这位客户的卡片从他那一行滑过去，切回列表同样滑回行；减弱动态直接换", async () => {
  for (const 少 of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      if (少) await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.evaluate(() => {
        const w = window as unknown as { __服务端换: boolean; __卡: boolean; __动: { 标签: string; 键: string; 起: string }[] };
        w.__服务端换 = true; w.__卡 = true; w.__动 = [];
        const 原 = Element.prototype.animate;
        Element.prototype.animate = function (this: HTMLElement, k: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions) {
          const 首 = Array.isArray(k) ? (k[0] as Record<string, unknown>) : {};
          w.__动.push({ 标签: this.tagName, 键: this.dataset.morphKey ?? this.dataset.rowKey ?? "", 起: String(首.transform ?? "") });
          return 原.call(this, k, o);
        };
      });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor();
      const 切 = page.getByRole("radiogroup", { name: "列表 / 看板" });
      await 切.getByText("看板", { exact: true }).click();
      // 滑块先到（服务端还没回）。选中态认单选框 checked：滑块滑动期间 antd 6 暂时摘掉 .ant-segmented-item-selected，认 class 会量在动画中间
      expect(await 切.getByRole("radio", { name: "看板" }).isChecked()).toBe(true);
      await page.locator(".fake-board").waitFor();
      const 动 = () => page.evaluate(() => (window as unknown as { __动: { 标签: string; 键: string; 起: string }[] }).__动.filter((x) => x.起.startsWith("translate(")));
      if (少) expect(await 动()).toEqual([]);
      else expect((await 动()).filter((x) => x.标签 === "DIV").map((x) => x.键).sort()).toEqual(["c1", "c2", "c3"]);
      await page.evaluate(() => { (window as unknown as { __动: unknown[] }).__动.length = 0; });
      await page.getByRole("radiogroup", { name: "列表 / 看板" }).getByText("列表", { exact: true }).click();
      await page.locator("tr.ant-table-row").first().waitFor();
      if (少) expect(await 动()).toEqual([]);
      else expect((await 动()).filter((x) => x.标签 === "TR").map((x) => x.键).sort()).toEqual(["c1", "c2", "c3"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

/*
  UI-08（1210C）：2-二-1a 跟进计划 0 条也常显；2-二-1b 回收状态没有标签的行写「—」；2-二-1e 1200–1599 宽三态没开也用紧凑列宽、项目数 / 预计签约默认收进「列」，
  1440 页面不横向撑出、负责人 / 最近跟进 / 国家在表头里；2-二-1f 底部「条/页」下拉点第二次收起
*/
const 开页 = async (w: number, 预设?: () => void) => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
  await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") }); await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
  await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
  if (预设) await page.evaluate(预设);
  await page.addScriptTag({ content: 包 });
  await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" });
  return page;
};
it("UI-08 1a：跟进计划按钮要跟 0 条也在页头（1440 宽字在、0 不摆圆标）", async () => {
  const page = await 开页(1440);
  try {
    const 钮 = page.getByRole("button", { name: /跟进计划和待办，要跟 0 条/ });
    await 钮.waitFor();
    // UI-1226 丑二：0 的灰底圆标不摆（用户 12-25 一轮审看＋总控看图）
    expect((await 钮.innerText()).replace(/\s+/g, "")).toBe("跟进计划");
    expect(await 钮.locator(".cust-head-follow-n").count()).toBe(0);
  } finally { await page.close(); }
});
it("UI-08 1b：三态开着、某行没有回收状态标签 → 格里写「—」不留空白", async () => {
  const page = await 开页(1440, () => { const x = window as unknown as { __三态: boolean; __缺c3: boolean }; x.__三态 = true; x.__缺c3 = true; });
  try {
    const 格 = await page.evaluate(() => {
      const 列 = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").findIndex((t) => (t as HTMLElement).innerText.trim() === "回收状态");
      return [...document.querySelectorAll("tr.ant-table-row")].map((tr) => (tr.children[列] as HTMLElement).innerText.trim());
    });
    expect(格.at(-1)).toBe("—");
    expect(格.slice(0, 2).every((t) => t !== "" && t !== "—")).toBe(true);
  } finally { await page.close(); }
});
it("UI-08 1e：1440 / 1280 三态没开：项目数 / 预计签约默认不摆，负责人 / 最近跟进 / 国家在；1440 表格不内部横滚、页面不横撑；1024 也收（T-1097）", async () => {
  for (const w of [1440, 1280, 1024] as const) {
    const page = await 开页(w, () => { localStorage.setItem("list-cols:customers", JSON.stringify([])); localStorage.removeItem("list-cols:customers"); });
    try {
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        return { 头: [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").map((t) => (t as HTMLElement).innerText.trim()), 框宽: 框.clientWidth, 内宽: 框.scrollWidth, 页宽: document.documentElement.scrollWidth, 视宽: window.innerWidth };
      });
      expect(量.页宽, `宽 ${w} 页面不横撑`).toBeLessThanOrEqual(量.视宽);
      if (w === 1024) { for (const 名 of ["项目数", "预计签约", "国家", "级别", "编号"]) expect(量.头, "1024").not.toContain(名); continue; }
      for (const 名 of ["负责人", "最近跟进", "国家"]) expect(量.头, `宽 ${w}`).toContain(名);
      expect(量.头, `宽 ${w}`).not.toContain("项目数");
      expect(量.头, `宽 ${w}`).not.toContain("预计签约");
      if (w === 1440) expect(量.内宽 - 量.框宽, "1440 表格内部横滚").toBeLessThanOrEqual(0.5);
    } finally { await page.close(); }
  }
});
it("UI-08 1f：底部「条/页」下拉点开后再点一次触发框就收起；选一项后也收起", async () => {
  const page = await 开页(1440);
  try {
    const 触发 = page.locator(".ant-pagination-options .ant-select").first();
    const 开着 = () => page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").count();
    await 触发.click(); await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").first().waitFor();
    await 触发.click();
    await page.waitForFunction(() => !document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)"));
    expect(await 开着()).toBe(0);
  } finally { await page.close(); }
});
it("UI-08 全宽扫描：390 / 768 / 1024 / 1199 / 1200 / 1240 / 1280 / 1366 / 1440 / 1536 页面都不横向撑出；768–1599 项目数默认收起、其余宽照旧", async () => {
  for (const w of [390, 768, 1024, 1199, 1200, 1240, 1280, 1366, 1440, 1536] as const) {
    const page = await 开页(w);
    try {
      const 量 = await page.evaluate(() => ({ 页宽: document.documentElement.scrollWidth, 视宽: window.innerWidth, 头: [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").map((t) => (t as HTMLElement).innerText.trim()) }));
      expect(量.页宽, `宽 ${w} 页面不横撑`).toBeLessThanOrEqual(量.视宽);
      if (w >= 768) expect(量.头.includes("项目数"), `宽 ${w} 项目数默认收起（T-1097）`).toBe(w >= 1600);
    } finally { await page.close(); }
  }
});

/*
  UI-08 1e 跟进（首帧不闪，改成 CSS 收列）：「项目数」「预计签约」始终在服务端那份 HTML 里；1200–1599 且没动过「列」设置时由页面 CSS 收起
  （th / td / col 一起 display:none，表格总宽 calc 扣掉它们的宽）。不再整块藏表格区。
  照真实先后复现：先只放服务端那份 HTML（首帧，React 还没接管）量一次，再接管、稳定后量一次。
  「摆出来」= 表头真在渲染里（display 不是 none）。四宽 1100 / 1280 / 1440 / 1680：首帧与稳定后两列显示一致、表格区一直可见；
  收起时不出空白列 / 错位：可见表头宽度之和 = 表格宽，且每个可见表头与其下第一行对应格左沿对齐
*/
it("UI-08 1e 首帧：1100 / 1280 / 1440 / 1680 四宽，首帧与稳定后项目数 / 预计签约显示一致、表格区一直可见、收起时不空白不错位", async () => {
  const 对照: string[] = [];
  for (const w of [1100, 1280, 1440, 1680] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") });
      await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => { localStorage.removeItem("list-cols:customers"); (window as unknown as { __静态: boolean }).__静态 = true; });
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" });
      const 量 = () => page.evaluate(() => {
        const 包 = document.querySelector(".cu-morph-wrap") as HTMLElement;
        const 见 = getComputedStyle(包).visibility !== "hidden" && (document.querySelector("tbody tr.ant-table-row") as HTMLElement).getBoundingClientRect().height > 0;
        const ths = [...document.querySelectorAll("thead th")] as HTMLElement[];
        const 摆 = (名: string) => ths.some((t) => t.innerText.trim() === 名 && getComputedStyle(t).display !== "none");
        const 可见 = ths.filter((t) => getComputedStyle(t).display !== "none");
        const 表 = document.querySelector(".ant-table-content > table") as HTMLElement;
        const 行 = [...(document.querySelector("tbody tr.ant-table-row")?.children ?? [])].filter((t) => getComputedStyle(t).display !== "none") as HTMLElement[];
        const 宽和 = 可见.reduce((a, t) => a + t.getBoundingClientRect().width, 0);
        const 错位 = 可见.map((t, i) => Math.abs(t.getBoundingClientRect().left - (行[i]?.getBoundingClientRect().left ?? -999))).reduce((a, b) => Math.max(a, b), 0);
        return { 见, 项目数: 摆("项目数"), 预计签约: 摆("预计签约"), 在DOM: ths.some((t) => t.innerText.trim() === "项目数"), 表宽: 表.getBoundingClientRect().width, 宽和, 错位, 格数: 行.length, 头数: 可见.length };
      });
      const 首帧 = await 量();
      await page.evaluate(() => { (window as unknown as { __水合: () => void }).__水合(); });
      await page.waitForFunction(() => document.querySelectorAll("tbody tr.ant-table-row").length > 0);
      const 稳定 = await 量();
      对照.push(`${w}: 首帧 项目数=${首帧.项目数} 预计签约=${首帧.预计签约}（表格区${首帧.见 ? "可见" : "不可见"}） / 稳定 项目数=${稳定.项目数} 预计签约=${稳定.预计签约}（表格区${稳定.见 ? "可见" : "不可见"}），表宽 首帧 ${Math.round(首帧.表宽)} → 稳定 ${Math.round(稳定.表宽)}`);
      const 中 = w >= 768 && w <= 1599;
      for (const [名, 量果] of [["首帧", 首帧], ["稳定", 稳定]] as const) {
        expect(量果.见, `宽 ${w} ${名}表格区可见`).toBe(true);
        expect(量果.在DOM, `宽 ${w} ${名}项目数始终在渲染出的 HTML 里`).toBe(true);
        expect([量果.项目数, 量果.预计签约], `宽 ${w} ${名}两列显示`).toEqual([!中, !中]);
        expect(量果.格数, `宽 ${w} ${名}表头与首行格数一致`).toBe(量果.头数);
        expect(量果.错位, `宽 ${w} ${名}列对齐`).toBeLessThanOrEqual(1);
        if (中) expect(Math.abs(量果.宽和 - 量果.表宽), `宽 ${w} ${名}收起后表头宽之和与表宽只差边距（无整列空白；1440 左栏后容器比列和宽 6px，原就如此）`).toBeLessThanOrEqual(8);
      }
      expect([首帧.项目数, 首帧.预计签约], `宽 ${w} 首帧与稳定一致`).toEqual([稳定.项目数, 稳定.预计签约]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  console.log(对照.join("\n"));
});

it("UI-08 1e：1440 默认态「列」菜单里项目数 / 预计签约显示未勾；勾上项目数后（存了偏好）表头摆出来、预计签约仍收；1680 默认态菜单是勾着的", async () => {
  for (const w of [1440, 1680] as const) {
    const page = await 开页(w, () => { localStorage.removeItem("list-cols:customers"); });
    try {
      const 勾 = async (名: string) => page.evaluate((n) => {
        const 项 = [...document.querySelectorAll(".ant-dropdown:not(.ant-dropdown-hidden) .ant-checkbox-wrapper")].find((e) => (e as HTMLElement).innerText.trim() === n);
        return !!项?.classList.contains("ant-checkbox-wrapper-checked");
      }, 名);
      await page.getByRole("button", { name: "选择要显示的列" }).click();
      await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-checkbox-wrapper").first().waitFor();
      expect([await 勾("项目数"), await 勾("预计签约")], `宽 ${w} 默认态菜单勾`).toEqual(w === 1440 ? [false, false] : [true, true]);
      if (w === 1440) {
        await page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-checkbox-wrapper", { hasText: "项目数" }).click();
        await page.keyboard.press("Escape");
        const 头 = await page.evaluate(() => [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").map((t) => (t as HTMLElement).innerText.trim()));
        expect(头, "勾上项目数后").toContain("项目数");
        expect(头, "预计签约仍收").not.toContain("预计签约");
        expect(await page.evaluate(() => document.querySelector(".list")?.classList.contains("dl-dflt")), "没勾过的列还是默认态（T-1097：只记手选的那列）").toBe(true);
      }
    } finally { await page.close(); }
  }
});

/*
  UI-08 1e 修（3703 实操 12-10：1440 / 1280 内部横滚 120 / 280）：真实规模（60 行、长公司名、长号码 / 节点名、每行都有项目概况和回收状态）。
  两条根因：① 默认列加起来（含勾选 32）本就比 1200–1599 的框宽，CSS 收两列只是少了一部分——DataList 现在在宽 ≥1200 时按框实量宽，
  把写了 最小宽 的列按比例收窄到刚好放下（只改宽窄、不增减列）；② 三态开着时项目数 / 预计签约本来就按「方案 A」默认收（不看宽），1680 不显示是这条，不是断点。
  量法：左栏 220 + 正文左右各 26（框 = .ant-table-content 的 clientWidth：1280 → 1008，1440 → 1168，1680 → 1408）。
  1100 原来照旧内部横滚，T-1097 起 768–1199 也收次要列、不横滚。
*/
it("UI-08 1e 修：真实规模四宽——1280 / 1440 不内部横滚（差 ≤1），1680 非三态两列显示且不横滚，首帧与稳定两列显隐一致，1100 不横滚（T-1097）", async () => {
  const 对照: string[] = [];
  for (const 三 of [false, true]) for (const w of [1100, 1280, 1440, 1680] as const) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(8000);
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    try {
      if (process.env.CPU_THROTTLE) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.CPU_THROTTLE) });
      await page.route("http://cust-cols.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}@media (max-width:767px){#root{padding:0 var(--content-pad-x)}}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await page.addStyleTag({ content: 读全局样式() });
      await page.addStyleTag({ path: path.resolve("src/app/(app)/tri-state-ui.css") });
      await page.addStyleTag({ path: path.resolve("src/app/(app)/customers/cust-default-cols.css") });
      await page.addStyleTag({ content: `#root{margin-left:${w === 1100 ? 64 : 220}px;padding:22px 26px}` });
      await page.evaluate((t) => { localStorage.removeItem("list-cols:customers"); Object.assign(window, { __静态: true, __多行: 60, __三态: t }); }, 三);
      await page.addScriptTag({ content: 包 });
      await page.locator("tr.ant-table-row").first().waitFor({ state: "attached" });
      const 量 = () => page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement;
        const 头 = [...document.querySelectorAll("thead th")].filter((t) => getComputedStyle(t).display !== "none").map((t) => (t as HTMLElement).innerText.trim());
        return { 差: 框.scrollWidth - 框.clientWidth, 行数: document.querySelectorAll("tbody tr.ant-table-row").length, 头, 项目数: 头.includes("项目数"), 预计签约: 头.includes("预计签约"), 国家: 头.includes("国家"), 最近跟进: 头.includes("最近跟进") };
      });
      const 首帧 = await 量();
      await page.evaluate(() => (window as unknown as { __水合: () => void }).__水合());
      await 等排版定(page);
      const 稳定 = await 量();
      对照.push(`三态=${三} ${w}: 横滚差 首帧 ${首帧.差} / 稳定 ${稳定.差}；项目数 ${稳定.项目数} 预计签约 ${稳定.预计签约}`);
      expect(稳定.行数, "真实规模 ≥50 行").toBeGreaterThanOrEqual(50);
      expect([首帧.项目数, 首帧.预计签约], `三态 ${三} 宽 ${w} 首帧与稳定两列显隐一致`).toEqual([稳定.项目数, 稳定.预计签约]);
      expect([稳定.国家, 稳定.最近跟进], `宽 ${w} 国家（1100 默认收起）/ 最近跟进在表里`).toEqual([w !== 1100, true]);
      // 联系电话列 13 位号码必须放全（最小宽 = 号码宽，不再压到它以下）后，1280 三态开着的默认列（多一列回收状态）放不下的那一小截允许表内横滚（≤80，12-11 UI-08 重上取舍）；其余档仍不横滚
      if (w === 1440 || (w === 1280 && !三)) expect(稳定.差, `三态 ${三} 宽 ${w} 内部横滚差`).toBeLessThanOrEqual(1);
      // 88：联系电话列宽补足格内边距 + 复制键后（号码不截是规矩）比原先多 4，三态 1280 内部横滚从 ≤80 放到 ≤88
      if (w === 1280 && 三) expect(稳定.差, `三态 ${三} 宽 ${w} 内部横滚差`).toBeLessThanOrEqual(88);
      if (w === 1100) expect(稳定.差, "1100 不内部横滚（T-1097）").toBeLessThanOrEqual(1);
      if (w === 1680 && !三) { expect([稳定.项目数, 稳定.预计签约], "1680 非三态两列显示").toEqual([true, true]); expect(稳定.差, "1680 不横滚").toBeLessThanOrEqual(1); }
      if (三) expect([稳定.项目数, 稳定.预计签约], `三态 ${w} 方案 A 默认收`).toEqual([false, false]);
      if (!三 && w >= 768 && w <= 1599) expect([稳定.项目数, 稳定.预计签约], `${w} 默认态两列收起`).toEqual([false, false]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
  console.log(对照.join("\n"));
}, 180_000);

// UI-08 1211c 实操真红：联系电话格（个别行）、客户状态格被截。造数 = 号码各种最长合法形态（国际号带区号 / 括号 / 点分 / 全角括号 / 16 位）+ 状态字典最长名字，
// 三态开着（3703 的真实默认）、25 行；量法同脚本实操 expectNoEllipsis（scope cells：格子和格内任一元素 overflow 非 visible 且内容比框宽 > 1，含 antd 量宽行）
it("UI-08 1211c：联系电话 / 客户状态数据格在 1280 / 1366 / 1440 不被截、客户状态表头不截；1024 页面不横滚", async () => {
  const 号们 = ["+86 138 0013 8000", "+971 50 123 4567", "+1 (415) 555-0123", "+33 1 23 45 67 89", "+49 30 12345678", "+44 20.7946.0958", "+7（495)1234567", "8613800138000123", "13800138000", "", "02166668888", "+86 138 0013 8000 转 8888"];
  const 状态们 = ["潜在", "意向", "成交", "交付", "复购", "忠诚", "丢单", "流失", "异常", "重点跟进客户", "三个月内未联系的老客户", ""];
  const 行们 = Array.from({ length: 25 }, (_, i) => ({ phone: 号们[i % 号们.length], custStatus: 状态们[(i * 5 + 1) % 状态们.length] || null }));
  for (const w of [1024, 1280, 1366, 1440]) {
    const errors: string[] = [];
    const page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate((x) => Object.assign(window, { __自定行: x.行们, __状态选项: x.状态们.filter(Boolean) }), { 行们, 状态们 });
      await 开列表(page, { 三态: true });
      const 量 = await page.evaluate((列们) => {
        const t = document.querySelector("table") as HTMLElement;
        const ths = [...t.querySelectorAll("th")] as HTMLElement[];
        const 截 = (c: Element) => [c, ...c.querySelectorAll("*")].some((x) => {
          if ((x as HTMLElement).clientWidth <= 0) return false;
          const ov = getComputedStyle(x), hidden = ov.overflowX !== "visible" || ov.textOverflow === "ellipsis";
          if (hidden && (x as HTMLElement).scrollWidth - (x as HTMLElement).clientWidth > 1) return true;
          if (hidden && x.childNodes.length) { const r = document.createRange(); r.selectNodeContents(x); if (r.getBoundingClientRect().width - (x as HTMLElement).clientWidth > 1) return true; }
          return false;
        });
        const 出: Record<string, number[]> = {};
        for (const 列 of 列们) {
          const ci = ths.findIndex((th) => (th.textContent || "").trim() === 列);
          出[列] = [];
          [...t.querySelectorAll("tr")].forEach((tr, ri) => {
            const td = tr.children[ci] as HTMLElement | undefined;
            if (td && td.tagName === "TD" && td.offsetParent && 截(td)) 出[列].push(ri);
          });
        }
        const 头 = ths.find((th) => (th.textContent || "").trim() === "客户状态") as HTMLElement | undefined;
        const 头字 = 头 ? (() => { const r = document.createRange(); r.selectNodeContents(头); return r.getBoundingClientRect().width - (头.clientWidth - parseFloat(getComputedStyle(头).paddingLeft) - parseFloat(getComputedStyle(头).paddingRight)); })() : 999;
        return { 出, 头溢出: 头字, 页横滚: document.documentElement.scrollWidth - window.innerWidth, 状态宽: 头?.offsetWidth ?? 0 };
      }, ["联系电话", "客户状态"]);
      expect(量.页横滚, `宽 ${w} 页面不横滚 ${JSON.stringify(量)}`).toBeLessThanOrEqual(1);
      if (w >= 1280) {
        expect(量.出["联系电话"], `宽 ${w} 联系电话被截的行号 ${JSON.stringify(量)}`).toEqual([]);
        expect(量.出["客户状态"], `宽 ${w} 客户状态被截的行号 ${JSON.stringify(量)}`).toEqual([]);
        expect(量.头溢出, `宽 ${w} 客户状态表头不截 ${JSON.stringify(量)}`).toBeLessThanOrEqual(0.5);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// T-0909：钉住的操作列把「最近跟进」整列盖住。收窄后还放不下时「最近跟进」挪到编号后面、操作列不钉；放得下照旧排最后、操作列钉右
for (const w of [1024, 1280, 1440]) for (const 公海 of [false, true])
  it(`T-0909 ${w}${公海 ? " 带领取" : ""}：不横滚就看得全「最近跟进」，没有列被固定列盖住`, async () => {
    const errors: string[] = [], page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await page.evaluate(() => Object.assign(window, { __多行: 60 }));
      await 开列表(page, { 三态: true, 公海 });
      await 等排版定(page);
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement, 框r = 框.getBoundingClientRect();
        const 头 = [...框.querySelectorAll<HTMLElement>("thead th")].filter((t) => t.getClientRects().length);
        const 右钉 = 头.filter((t) => t.classList.contains("ant-table-cell-fix-end")), 界 = Math.min(框r.right, ...右钉.map((t) => t.getBoundingClientRect().left));
        const 跟 = 框.querySelector("th.dl-col-lastFollowAt")!.getBoundingClientRect();
        const 操 = 框.querySelector("th.dl-col-action")!.getBoundingClientRect();
        return { 横滚: 框.scrollWidth - 框.clientWidth, 露出差: Math.round(界 - 跟.right), 跟左: Math.round(跟.left - 框r.left), 右钉: 右钉.length, 操作露出差: Math.round(框r.right - 操.right),
          盖住: 头.filter((t) => !右钉.includes(t) && t.getBoundingClientRect().right > 界 + 1 && 右钉.length).map((t) => t.innerText.trim()),
          页横滚: document.documentElement.scrollWidth - innerWidth, 头: 头.map((t) => t.innerText.trim()) };
      });
      console.log("T-0909", w, 公海, JSON.stringify(量));
      if (process.env.T0909_SHOT) await page.screenshot({ path: `${process.env.T0909_SHOT}/列表-${w}-${公海}.png` });
      expect(量.露出差, "最近跟进右沿在看得见的范围里").toBeGreaterThanOrEqual(-1);
      expect(量.跟左).toBeGreaterThanOrEqual(0);
      expect(量.盖住).toEqual([]);
      expect(量.页横滚).toBeLessThanOrEqual(0);
      if (公海) expect(量.操作露出差, "领取不横滚就看得见").toBeGreaterThanOrEqual(-1);
      expect(量.右钉, "没挪时操作列照旧钉右，挪了不钉").toBe(量.头.at(-1) === "操作" ? 1 : 0);
      if (量.横滚 > 1) expect(量.右钉, "横滚时不钉").toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

const 北京那天 = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
const 去年某天 = new Date(1_796_000_000_000 - 400 * 86_400_000).toISOString(); // 从注入的固定时钟倒推 400 天，一定在上一年或更早
// T-1857：跨年后「最近跟进」写「年-月-日」短写法，列宽不动、横滚一点不多；从 1 月 1 日起每位员工都会看到
for (const w of [1024, 1280, 1366, 1440, 1536, 1920]) for (const 三态 of [true, false])
  it(`跨年 ${w} 三态${三态 ? "开" : "关"}：最近跟进的日期看得全，不横滚就在眼前，没被操作列盖住`, async () => {
    const errors: string[] = [], page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: `#root{margin-left:${w === 1024 ? 64 : 220}px;padding:22px 26px}` });
      await 开列表(page, { 三态 });
      const 横滚 = () => page.evaluate(() => { const 框 = document.querySelector(".ant-table-content") as HTMLElement; return 框.scrollWidth - 框.clientWidth; });
      await 等排版定(page);
      const 原横滚 = await 横滚();
      await page.evaluate((值) => (window as unknown as { __换行: (f: (r: Record<string, unknown>) => unknown) => void }).__换行((r) => ({ ...r, lastFollowAt: 值 })), 去年某天);
      await expect.poll(() => page.locator("td.dl-col-lastFollowAt").first().innerText()).toMatch(new RegExp(`^${北京那天(去年某天)}`));
      await 等排版定(page);
      expect(await 横滚(), "跨年后横滚").toBe(原横滚);
      const 量 = await page.evaluate(() => {
        const 框 = document.querySelector(".ant-table-content") as HTMLElement, 框r = 框.getBoundingClientRect();
        const td = 框.querySelector("tbody td.dl-col-lastFollowAt") as HTMLElement, 字 = td.querySelector(".follow-cell .muted") as HTMLElement, 格 = td.querySelector(".follow-cell") as HTMLElement;
        const 钉 = [...框.querySelectorAll<HTMLElement>("thead th.ant-table-cell-fix-end")].map((t) => t.getBoundingClientRect().left);
        const g = document.createRange(); g.selectNodeContents(字);
        return { 字宽: Math.round(g.getBoundingClientRect().width), 格宽: 格.clientWidth, 露出差: Math.round(Math.min(框r.right, ...钉) - g.getBoundingClientRect().right) };
      });
      expect(量.格宽, JSON.stringify(量)).toBeGreaterThanOrEqual(量.字宽 + 16); // 16 = 真页面这一格比用例里窄 12（3703 实量 70 对 82）+ 余量 4
      expect(量.露出差, JSON.stringify(量)).toBeGreaterThanOrEqual(-1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

const 列序 = (page: import("playwright").Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ant-table-content thead th")]
  .filter((t) => t.getClientRects().length && !t.classList.contains("ant-table-selection-column")).map((t) => t.innerText.trim()));
// T-0909 审查 B1：放不放得下只看列定义，不看这一页有没有公海行、号码多长；换一页数据列序不许变
for (const w of [1024, 1280, 1366, 1440, 1536]) for (const 三态 of [true, false])
  it(`T-0909 ${w} 三态${三态 ? "开" : "关"}：无公海行 → 有公海行和长号码 → 无公海行，列序不变`, async () => {
    const errors: string[] = [], page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: `#root{margin-left:${w === 1024 ? 64 : 220}px;padding:22px 26px}` });
      await 开列表(page, { 三态 });
      const 换 = async (公海: boolean) => {
        await page.evaluate((有) => (window as unknown as { __换行: (f: (r: Record<string, unknown>) => unknown) => void }).__换行((r) => (有 ? { ...r, pool: { reason: "超时回收" }, phone: "+000 0000 000 000" } : { ...r })), 公海);
        await expect.poll(() => page.locator(".ant-table-tbody button[aria-label^='领取 ']").count()).toBe(公海 ? 3 : 0);
        await 等排版定(page);
      };
      await 等排版定(page);
      const 前 = await 列序(page);
      await 换(true); const 中 = await 列序(page);
      await 换(false); const 后 = await 列序(page);
      const 中段 = ["联系电话", "当前节点", ...(三态 ? ["回收状态"] : []), "客户状态", ...(w === 1024 ? [] : ["级别", "国家"]), "负责人"];
      const 挪 = (w < 1440 && !(w === 1024 && !三态)) || (w === 1440 && 三态); // 1024 收了次要列（T-1097）：三态关放得下不挪，三态开按判断宽仍挪；1440 三态开挪、关不挪；1536 都不挪
      expect(前, 挪 ? "挪到编号后面" : "照旧排最后").toEqual(挪 ? ["客户", ...(w === 1024 ? [] : ["编号"]), "最近跟进", "操作", ...中段] : ["客户", ...(w === 1024 ? [] : ["编号"]), ...中段, "最近跟进", "操作"]);
      expect(中, "有公海行").toEqual(前);
      expect(后, "又没有公海行").toEqual(前);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

// T-0909 审查 B2：框宽在画之前就量好，不先按原次序画一帧再挪
it("T-0909 首次打开：表头从第一帧起就是挪好的次序", async () => {
  const errors: string[] = [], page = await 新列表页(1280, errors);
  try {
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.evaluate(() => {
      const 见: string[] = []; Object.assign(window, { __见: 见 });
      new MutationObserver(() => {
        const 头 = [...document.querySelectorAll(".ant-table-content thead th")].map((t) => /dl-col-(\S+)/.exec(t.className)?.[1]).filter(Boolean).join(" ");
        if (头 && 见.at(-1) !== 头) 见.push(头);
      }).observe(document.getElementById("root")!, { subtree: true, childList: true, attributes: true });
    });
    await 开列表(page, { 三态: true, 公海: true });
    await 等排版定(page);
    const 见 = await page.evaluate(() => (window as unknown as { __见: string[] }).__见);
    expect(见).toHaveLength(1);
    expect(见[0]).toContain("customerNo lastFollowAt action");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 挪来的列加宽（让渐隐）要算进收窄：先收窄再加宽会把表撑出 26 的横滚，最右的「负责人」被切
it("T-0909 1280 藏编号、无公海行：表不撑出框，最右「负责人」整格看得见", async () => {
  const errors: string[] = [], page = await 新列表页(1280, errors);
  try {
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await 开列表(page, { 三态: true, 存: ["-customerNo"] });
    await 等排版定(page);
    const 量 = await page.evaluate(() => {
      const 框 = document.querySelector(".ant-table-content") as HTMLElement, 右 = 框.getBoundingClientRect().right;
      const 格们 = [...框.querySelectorAll<HTMLElement>(":is(th, td).dl-col-salesOwnerName")];
      return { 内宽: 框.scrollWidth, 框宽: 框.clientWidth, 格数: 格们.length, 出: Math.round(Math.max(...格们.map((c) => c.getBoundingClientRect().right - 右))) };
    });
    expect((await 列序(page)).slice(0, 3)).toEqual(["客户", "最近跟进", "操作"]);
    expect((await 列序(page)).at(-1)).toBe("负责人");
    expect(量.内宽, JSON.stringify(量)).toBeLessThanOrEqual(量.框宽 + 1);
    expect(量.格数).toBeGreaterThan(1);
    expect(量.出, "负责人整格在框里").toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 藏了「编号」（再藏「最近跟进」）时，挪来的列紧跟钉住的客户名，左边要让出渐隐：字不截、按钮不出格
for (const 藏 of [["-customerNo"], ["-customerNo", "-lastFollowAt"]]) for (const w of [1024, 1280]) for (const 公海 of [false, true])
  it(`T-0909 ${w} 藏 ${藏.join(" ")}${公海 ? " 带领取" : ""}：紧跟客户名的那一列不截字、按钮不出格`, async () => {
    const errors: string[] = [], page = await 新列表页(w, errors);
    try {
      await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
      await 开列表(page, { 三态: true, 公海, 存: 藏 });
      await 等排版定(page);
      const 量 = await page.evaluate((键) => {
        const 格们 = [...document.querySelectorAll<HTMLElement>(`.ant-table-content :is(th, td).dl-col-${键}`)];
        const 表 = document.querySelector(".ant-table-content") as HTMLElement;
        return { 横滚: 表.scrollWidth - 表.clientWidth, 头: [...document.querySelectorAll(".ant-table-content thead th")].map((t) => /dl-col-(\S+)/.exec(t.className)?.[1]).filter(Boolean), 差: 格们.map((c) => {
          const 格右 = c.getBoundingClientRect().right, 钮 = [...c.querySelectorAll("button")].map((b) => b.getBoundingClientRect().right - 格右);
          const 截 = [c, ...c.querySelectorAll<HTMLElement>("*")].some((e) => getComputedStyle(e).display !== "inline" && !e.closest(".sr-only, svg, button") && e.scrollWidth > e.clientWidth + 1);
          return { 钮: Math.round(Math.max(-99, ...钮)), 截, 宽: Math.round(c.getBoundingClientRect().width), 左: getComputedStyle(c).paddingLeft, 文: c.innerText };
        }) };
      }, 藏.length > 1 ? "action" : "lastFollowAt");
      console.log("T-0909 藏", w, 公海, 藏.length, JSON.stringify(量.差.slice(0, 2)));
      // 1280 藏了两列后全放得下（级别列最窄 68）：不用挪，操作照旧钉在右边，不许横滚
      if (藏.length > 1 && w === 1280) { expect(量.头[1]).toBe("phone"); expect(量.头.at(-1)).toBe("action"); expect(量.横滚).toBeLessThanOrEqual(1); }
      else expect(量.头[1]).toBe(藏.length > 1 ? "action" : "lastFollowAt");
      expect(量.差.filter((x) => x.钮 > 0 || (藏.length === 1 && x.截))).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

// T-1097（U399）：1024（左栏收成 64）三态开关都不横滚、列数不多于 1366；收掉的列在「列」里能勾回来
for (const 三态 of [true, false]) it(`T-1097 1024 三态${三态 ? "开" : "关"}：列数不多于 1366、表格不内部横滚、收起的列能勾回来`, async () => {
  const 量 = async (w: number) => {
    const errors: string[] = [], page = await 新列表页(w, errors);
    await page.addStyleTag({ content: `#root{margin-left:${w > 1120 ? 192 : 64}px;padding:22px 26px}` });
    await page.evaluate(() => Object.assign(window, { __多行: 60 }));
    await 开列表(page, { 三态 }); await 等排版定(page);
    return { page, errors, ...(await page.evaluate(() => {
      const 框 = document.querySelector(".ant-table-content") as HTMLElement;
      const 头 = [...框.querySelectorAll<HTMLElement>("thead th")].filter((t) => t.getClientRects().length);
      return { 横滚: 框.scrollWidth - 框.clientWidth, 页横滚: document.documentElement.scrollWidth - innerWidth, 框宽: 框.clientWidth, 头: 头.map((t) => `${t.innerText.trim()}:${Math.round(t.getBoundingClientRect().width)}`) };
    })) };
  };
  const 大 = await 量(1366); await 大.page.close();
  const 小 = await 量(1024);
  try {
    console.log("T-1097 客户", 三态, "1366", JSON.stringify([大.横滚, 大.头]), "1024", JSON.stringify([小.横滚, 小.框宽, 小.头]));
    expect(小.头.length, "1024 列数").toBeLessThanOrEqual(大.头.length);
    expect(小.横滚, "1024 表格内部横滚").toBeLessThanOrEqual(1);
    expect(小.页横滚).toBeLessThanOrEqual(0);
    await 小.page.getByRole("button", { name: "选择要显示的列" }).click();
    await 小.page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-checkbox-wrapper", { hasText: "国家" }).click();
    await 小.page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>(".ant-table-content thead th")].some((t) => t.innerText.trim() === "国家" && t.getClientRects().length));
    expect(小.errors).toEqual([]);
  } finally { await 小.page.close(); }
});

// T-1097 收尾：窄屏自动收起的列不写进存档——只存人自己勾掉 / 勾回的那几列，换到宽屏照宽屏默认出
const 列头 = (page: import("playwright").Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".ant-table-content thead th")]
  .filter((t) => t.getClientRects().length).map((t) => [...t.classList].find((c) => c.startsWith("dl-col-"))?.slice(7) ?? "").filter(Boolean));
for (const 勾上 of [false, true]) it(`T-1097 1024 勾${勾上 ? "回" : "掉"}一列 → 1440 ${勾上 ? "仍在，其余照宽屏默认" : "只少这一列"}`, async () => {
  const errors: string[] = [], 名 = 勾上 ? "级别" : "国家", 键 = 勾上 ? "level" : "addrCountry";
  const page = await 新列表页(1440, errors);
  const 开 = async (w: number) => { await page.setViewportSize({ width: w, height: 900 }); await page.reload(); await 开列表(page, { 三态: true }); await 等排版定(page); };
  const 点 = async () => {
    await page.getByRole("button", { name: "选择要显示的列" }).click();
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").getByRole("checkbox", { name: 名, exact: true }).click();
    await page.getByRole("button", { name: "选择要显示的列" }).click();
  };
  try {
    await 开(1440); const 宽默认 = await 列头(page);
    await 开(1024); const 窄默认 = await 列头(page);
    expect(窄默认).not.toContain("level");
    expect(窄默认).not.toContain("addrCountry");
    // 勾回：点一次级别；勾掉：国家在 1024 默认收着，先勾回来再勾掉
    await 点(); await expect.poll(() => 列头(page)).toContain(键);
    if (!勾上) { await 点(); await expect.poll(() => 列头(page)).not.toContain(键); }
    const 动后 = await 列头(page);
    expect(动后.filter((k) => k !== 键).sort(), "别的列照窄屏默认，不因为动过一次就冒出来（次序可因放不下而重排）").toEqual([...窄默认].sort());
    await 开(1024); expect(await 列头(page), "刷新后一样").toEqual(动后);
    await 开(1440);
    expect(await 列头(page)).toEqual(勾上 ? 宽默认 : 宽默认.filter((k) => k !== 键));
    expect(await 存的列(page)).toEqual(["~手选", 勾上 ? 键 : `-${键}`]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 390])("%i 宽 有在途删除申请的行：名字旁写「已申请删除」、悬停写全；别的行没有，星标还在，不横滚", async (w) => {
  const errors: string[] = [];
  const page = await 新列表页(w, errors);
  try {
    await page.evaluate(() => { (window as unknown as { __待删: boolean }).__待删 = true; });
    await 开列表(page, {});
    const 标 = page.getByText("已申请删除", { exact: true }).filter({ visible: true });
    await 标.first().waitFor();
    expect(await 标.count()).toBe(1);
    await 标.hover();
    const 泡 = page.getByRole("tooltip");
    await 泡.waitFor();
    expect(await 泡.innerText()).toBe("已申请删除，等系统管理员处理");
    await page.mouse.move(0, 0);
    const 盒 = (await 标.boundingBox())!;
    expect(盒.width).toBeGreaterThan(40);
    expect(盒.x + 盒.width).toBeLessThanOrEqual(w);
    expect(await page.locator(".cust-star").filter({ visible: true }).count()).toBe(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("UI-1226 丑二：1440 客户列表多出来的宽给「最近跟进」，放得下「今天 03:19 · 电话沟通…」、表格不横滚", async () => {
  const page = await 开页(1440, () => { (window as unknown as { __一句: Record<string, string> }).__一句 = { c1: "电话沟通后约了下周线上演示，对方想先看同行业的用法" }; });
  try {
    // 真页面 1440 的表框宽 1208（侧栏和页边距之后）
    await page.addStyleTag({ content: "#root{margin-left:212px;padding:0 10px}" });
    await page.waitForTimeout(500);
    const 量 = await page.locator(".follow-cell").first().evaluate((e) => {
      const 尺 = document.createElement("span"); 尺.style.whiteSpace = "nowrap"; 尺.textContent = "今天 03:19 · 电话沟通…"; e.parentElement!.appendChild(尺);
      const 要 = 尺.getBoundingClientRect().width; 尺.remove();
      const 框 = e.closest(".ant-table-content")!;
      return { 字号: getComputedStyle(e).fontSize, 字体: getComputedStyle(e).fontFamily.slice(0, 40), 有: e.clientWidth, 要, 内容: 框.scrollWidth, 容器: 框.clientWidth };
    });
    console.log("[丑二] 最近跟进", JSON.stringify(量));
    expect(量.有 + 1).toBeGreaterThanOrEqual(量.要); // clientWidth 取整，差不到 1 像素不算放不下
    expect(量.内容).toBeLessThanOrEqual(量.容器);
  } finally { await page.close(); }
});

it("截断格子悬停只叠一个浮字：浮层出来时格内和链上都没有原生 title（T-1313）", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.route("http://cust-tip.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://cust-tip.test"); await page.addStyleTag({ content: 读全局样式() });
    await page.addStyleTag({ content: "#root{margin-left:220px;padding:22px 26px}" });
    await page.evaluate(() => Object.assign(window, { __浮: true, __自定行: [{ name: "某某超长贸易进出口有限公司".repeat(6), phone: "+86 138-0013-8000 转 1234567890 分机 0987654321", addrCountry: "阿拉伯联合酋长国".repeat(4) }] }));
    await page.addScriptTag({ content: 包 });
    await page.locator("tr.ant-table-row").first().waitFor();
    const 格 = await page.evaluate(() => [...document.querySelectorAll("tr.ant-table-row td")].flatMap((td, i) => {
      const el = [td, ...td.querySelectorAll("*")].find((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).textOverflow === "ellipsis" && x.getClientRects().length);
      return el ? [i] : [];
    }));
    expect(格.length).toBeGreaterThanOrEqual(2);
    const 叠了: string[] = [];
    for (const i of 格) {
      const td = page.locator("tr.ant-table-row td").nth(i);
      await page.mouse.move(2, 2);
      await td.hover({ position: { x: 14, y: (await td.boundingBox())!.height / 2 } });
      await expect.poll(() => page.locator("#trunc-tip.is-on").count(), { message: `第 ${i} 格出浮层` }).toBe(1);
      const 剩 = await td.evaluate((el) => [...[el, ...el.querySelectorAll("*")].filter((x) => !x.matches("button")), el.parentElement!].filter((x) => x.getAttribute("title")).map((x) => `${x.tagName}.${x.className}`));
      if (剩.length) 叠了.push(`第 ${i} 格：${剩.join(",")}`);
    }
    console.log(`[T-1313 截断格子 ${格.length} 个] ${叠了.join("；")}`);
    expect(叠了).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「当前节点」「客户状态」四个字不被截、末字不被圆角切角（T-1625：Windows 雅黑字面大，最明显）", async () => {
  for (const w of [1280, 1366, 1536, 1920]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.route("http://cust-cols.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
      await page.goto("http://cust-cols.test"); await 开列表(page, { 三态: true });
      await page.locator("tr.ant-table-row").first().waitFor(); await 等排版定(page);
      const 量 = await page.evaluate(() => ["projectNode", "custStatus"].map((k) => {
        const e = document.querySelector(`td.dl-col-${k} .ant-tag`) as HTMLElement | null;
        if (!e) return { k, 有: false, 截: false, 圆: 0, 尾: 9 };
        e.textContent = "潜客培育";
        const g = document.createRange(); g.selectNodeContents(e); const s = getComputedStyle(e);
        return { k, 有: true, 截: e.scrollWidth > e.clientWidth, 圆: parseFloat(s.borderTopRightRadius), 尾: Math.round(e.getBoundingClientRect().right - g.getBoundingClientRect().right) };
      }));
      expect(量.find((x) => x.k === "projectNode")!.有, `宽 ${w}`).toBe(true);
      for (const x of 量) expect(x, `宽 ${w}`).toMatchObject({ 截: false, 圆: 0 });
      for (const x of 量) expect(x.尾, `宽 ${w} ${x.k} 字尾留一点`).toBeGreaterThanOrEqual(1);
    } finally { await page.close(); }
  }
});
