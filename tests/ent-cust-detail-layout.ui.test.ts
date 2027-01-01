import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";
/* 11-01 用户：「客户详情页的整体设计要像项目详情页靠齐……客户详情页各个模块都要分开，和项目详情页一致。
   你看待办板块你就和沟通记录放一起了。另外模块的收起和新增都参考项目详情页的设计。」
   企业版项目模式客户页：每个模块一张卡、包 ProjectFold（卡头最右一颗收起钮），新增按钮摆在卡头 extra（标题 + 计数在左、按钮在右、收起钮最右）；
   待办单独一张卡，不在沟通记录卡里。照 ent-customer-detail-scroll 的渲染法，关联客户、客户背调用真组件（只桩掉服务端动作） */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "customer-modules", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 全称那格用真的 InlineField（能点着改、一行省略都是它画的），别的格照旧用假的。路径带 .tsx，不撞这条 filter
  stub(/(^|\/)InlineField$/, "import Real from '@/app/(app)/customers/[id]/InlineField.tsx';export default function Inline(p){return p.field==='name'?<Real {...p}/>:<div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>\"/customers/x\";");
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|NewProjectEntry|ResearchRun|ResearchPerson|EntResearchCard)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/research\/ResearchEntry$/, "export const useResearchEntry=()=>false;");
  stub(/research-actions$/, "export const 最近背调=async()=>null,背调价目=async()=>({可用:false,原因:'桩'});");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  stub(/^\.\/useContactRemoval$/, "import {Button} from 'antd';export const useContactRemoval=()=>({});export const ContactRemoveInline=({c})=>window.__老?<><Button type='text' size='small' aria-label={'移出联系人 '+c.name}>移出</Button><Button type='text' size='small' danger aria-label={'删除联系人 '+c.name}>删</Button></>:null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const patchCustomer=async()=>({ok:true});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true,followUpId:'f1'});"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 读同客户上一条=async()=>({ok:true,复制:false});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=toggleTask,deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const root=createRoot(document.getElementById('root'));
    const 长='超长联系人名字'.repeat(4);
    const contacts=Array.from({length:6},(_,i)=>({id:'c'+i,name:i?'联系人'+i:长,position:'采购',phone:'+86 138-0013-80'+String(i).padStart(2,'0'),email:'buyer'+i+'@example.com',wechat:'wx_'+i,isPrimary:!i,remark:null,updatedAt:'2026-01-01T00:00:00.000Z'}));
    const tasks=Array.from({length:14},(_,i)=>({id:'t'+i,title:'待办事项'+i,dueAt:'2026-11-0'+(1+i%9)+'T02:00:00.000Z',done:false}));
    const followUps=Array.from({length:30},(_,i)=>({id:'f'+i,type:'PHONE',title:'沟通'+i,content:'谈了交期和价格，'.repeat(3),status:'已完成',duration:null,occurredAt:'2026-10-'+String(30-(i%28)).padStart(2,'0')+'T02:00:00.000Z',dueAt:null,participants:null,sourceText:null,ownerName:'QA',contactName:null,contactPosition:null,contactId:null,opportunityId:null,updatedAt:'2026-10-20T02:00:00.000Z',项目:{id:'p1',名:'项目一'}}));
    const 项目们=[{id:'p1',name:'项目一'+'很长的项目名字'.repeat(3),phase:'进行中',node:'报价',result:null,pooledAt:null,amount:120000,currency:'CNY'},{id:'p2',name:'项目二',phase:'进行中',node:'打样',result:null,pooledAt:null,amount:0,currency:'CNY'}];
    const 参与项目们=[{projectId:'p9',名:'别家的项目',主:false,身份:['终端客户']}];
    const 关联们=[{id:'l1',otherId:'b',otherName:'关联的另一位客户',看得到:true,note:'同一集团',createdAt:'2026-10-01T00:00:00.000Z'}];
    const 项目={跟进去处:[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:'2026-11-03T02:00:00.000Z',下一步文字:'寄样品'}],待办计划:[],followUps};
    const 名单=<aside className='pane pane-roster'><div className='pane-h'><span className='pane-t'>客户</span></div><div className='pane-rows'>{Array.from({length:40},(_,i)=><div key={i} style={{height:40}}>客户{i}</div>)}</div></aside>;
    window.__render=(ai)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className='shell'><nav className='rail' aria-label='主导航'/>{名单}<main className='main app-content' style={{padding:'22px 26px'}}><div><Record customer={{id:'a',extra:null,name:'客户A'+'某某超长贸易进出口有限公司'.repeat(5),shortName:'超长的简称'.repeat(8),customerNo:123456,phone:'13800138000',school:'某某学校',grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',signedAmount:0,updatedAt:'2000-01-01T02:00:00.000Z'}} contacts={contacts} contracts={window.__签约??[]} opportunities={[]} tasks={tasks} plan={null} users={[]} channels={[]} aiEnabled={ai} followUpsHasMore={false} 项目们={window.__老?null:项目们} 参与项目们={参与项目们} 关联们={关联们} 旺旺们={[]} {...项目}/></div></main></div></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, height = 800, ai = false, 触 = false, 老版: unknown[] | null = null) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: 触, isMobile: 触 }); page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("http://cust-modules.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><style>body{margin:0}</style><div id='root'></div>" }));
  await page.goto("http://cust-modules.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(v => { Object.assign(window, v ? { __老: true, __签约: v } : {}); }, 老版);
  await page.evaluate(a => (window as unknown as { __render: (ai: boolean) => void }).__render(a), ai);
  await page.locator(老版 ? ".rec-mini-acts" : ".rec-contact").first().waitFor();
  return { page, errors };
}

/** 页上各模块：收起钮上的名字、所在栏、外框 */
const 模块们 = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".rec-page .proj-fold")].map(f => {
  const r = f.getBoundingClientRect();
  const 栏 = f.closest(".rec > *");
  return {
    名: (f.querySelector(":scope > .proj-fold-btn, :scope > .ant-card > .ant-card-head .split-caret")?.getAttribute("aria-label") ?? "").replace(/^(收起|展开)/, ""),
    栏: 栏?.classList.contains("rec-col") ? "中" : 栏?.classList.contains("rec-right") ? "右" : "左",
    左: r.left, 右: r.right, 上: r.top, 下: r.bottom,
  };
}));

const 宽们 = [1024, 1280, 1366];
const 该有 = ["客户资料", "客户联系人", "项目", "参与的项目", "关联组织", "沟通记录", "待办"];

it("1024 / 1280 / 1366：每个模块各一张卡、都有收起钮；待办单独一张卡，不在沟通记录卡里", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      const 有 = await 模块们(page);
      expect(有.map(m => m.名), `${w}`).toEqual(expect.arrayContaining(该有));
      // 每层壳里正好一张卡、一颗收起钮
      expect(await page.evaluate(() => [...document.querySelectorAll(".rec-page .proj-fold")].every(f => f.querySelectorAll(":scope > .ant-card").length === 1 && f.querySelectorAll(":scope > .proj-fold-btn, :scope > .ant-card > .ant-card-head .split-caret").length === 1)), `${w}`).toBe(true);
      const 待办 = page.locator(".proj-fold", { has: page.getByRole("button", { name: "收起待办" }) });
      const 沟通 = page.locator(".proj-fold", { has: page.getByRole("button", { name: "收起沟通记录" }) });
      // 待办和沟通记录是两张卡，互不包含
      expect(await 沟通.locator(".proj-fold").count(), `${w}`).toBe(0);
      expect(await 沟通.getByRole("button", { name: /新建待办/ }).count(), `${w}`).toBe(0);
      expect(await 待办.getByRole("button", { name: /新建待办/ }).count(), `${w}`).toBe(1);
      expect(await 待办.locator(".rec-task").count(), `${w}`).toBeGreaterThan(10);
      // 待办摆在沟通记录下方、同一栏
      const 中 = 有.filter(m => m.栏 === "中").map(m => m.名);
      expect(中, `${w}`).toEqual(["沟通记录", "待办"]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("1024 / 1280 / 1366：卡头标题 + 计数在左，新增按钮在右，收起钮在最右，互不压；计数照项目详情写（n）", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      const 头们 = await page.evaluate(() => [...document.querySelectorAll(".rec-page .proj-fold")].map(f => {
        const 卡 = f.querySelector(":scope > .ant-card")!;
        const 题 = 卡.querySelector(":scope > .ant-card-head .ant-card-head-title");
        const 加 = 卡.querySelector(":scope > .ant-card-head .ant-card-extra");
        const 钮 = f.querySelector(":scope > .proj-fold-btn, :scope > .ant-card > .ant-card-head .split-caret")!.getBoundingClientRect();
        const 头 = 卡.querySelector(":scope > .ant-card-head")!.getBoundingClientRect();
        const r = (e: Element | null) => e && e.getBoundingClientRect();
        return { 连: f.classList.contains("has-split"), 名: f.querySelector(":scope > .proj-fold-btn, :scope > .ant-card > .ant-card-head .split-caret")!.getAttribute("aria-label"), 题字: 题?.textContent ?? "", 题: r(题), 加: r(加), 钮: { l: 钮.left, r: 钮.right, t: 钮.top, b: 钮.bottom }, 头: { l: 头.left, r: 头.right, t: 头.top, b: 头.bottom }, 题截: 题 ? 题.scrollWidth > 题.clientWidth + 1 : false };
      }));
      for (const h of 头们) {
        // 收起钮在卡头里、最右
        expect(h.钮.t, `${w} ${h.名}`).toBeGreaterThanOrEqual(h.头.t);
        expect(h.钮.b, `${w} ${h.名}`).toBeLessThanOrEqual(h.头.b + 1);
        expect(h.钮.r, `${w} ${h.名}`).toBeLessThanOrEqual(h.头.r);
        if (h.连) {
          // 连体：收起并进卡头那颗连体按钮的右半，标题在它左边
          expect(h.题!.right, `${w} ${h.名} 标题在连体钮左边`).toBeLessThanOrEqual(h.加!.left + 1);
        } else if (h.加) {
          expect(h.加.right, `${w} ${h.名} 新增钮在收起钮左边`).toBeLessThanOrEqual(h.钮.l + 1);
          expect(h.题!.right, `${w} ${h.名} 标题在新增钮左边`).toBeLessThanOrEqual(h.加.left + 1);
        } else {
          expect(h.题!.right, `${w} ${h.名}`).toBeLessThanOrEqual(h.钮.l + 1);
        }
        expect(h.题截, `${w} ${h.名} 标题不截字`).toBe(false);
      }
      const 题 = Object.fromEntries(头们.map(h => [h.名!.replace(/^收起/, ""), h.题字]));
      expect(题["客户联系人"]).toBe("客户联系人（6）");
      expect(题["项目"]).toBe("项目（2）");
      expect(题["关联组织"]).toBe("关联组织（1）");
      expect(题["待办"]).toMatch(/^待办（15）$/);
      expect(题["沟通记录"]).toBe("沟通记录（30）");
      // 新增按钮跟项目详情一样摆在卡头：沟通记录「新建沟通」、待办「新建待办」、关联客户「关联」
      const 卡头钮 = (名: string, 钮: RegExp) => page.locator(".proj-fold", { has: page.getByRole("button", { name: `收起${名}` }) }).locator(".ant-card-head .ant-card-extra").getByRole("button", { name: 钮 }).count();
      expect(await 卡头钮("沟通记录", /新建沟通/), `${w}`).toBe(1);
      expect(await 卡头钮("待办", /新建待办/), `${w}`).toBe(1);
      expect(await 卡头钮("关联组织", /关联/), `${w}`).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("1024 / 1280 / 1366：点收起只藏卡身、留卡头，再点又摊开；每个模块都能收", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      const 名们 = (await 模块们(page)).map(m => m.名);
      for (const 名 of 名们) {
        const 壳 = page.locator(".proj-fold", { has: page.getByRole("button", { name: `收起${名}` }) });
        const 身 = 壳.locator(":scope > .ant-card > .ant-card-body");
        const 头 = 壳.locator(":scope > .ant-card > .ant-card-head");
        expect(await 身.isVisible(), `${w} ${名}`).toBe(true);
        const 开高 = (await 壳.boundingBox())!.height;
        await 壳.getByRole("button", { name: `收起${名}` }).click();
        const 收 = page.locator(".proj-fold", { has: page.getByRole("button", { name: `展开${名}` }) });
        // dt.fold（PR7b）：收起有一段高度过渡，收完才藏
        await expect.poll(() => 收.locator(":scope > .ant-card > .ant-card-body").isVisible(), { message: `${w} ${名}` }).toBe(false);
        expect(await 收.locator(":scope > .ant-card > .ant-card-head").isVisible(), `${w} ${名}`).toBe(true);
        expect((await 收.boundingBox())!.height, `${w} ${名}`).toBeLessThan(开高);
        await 收.getByRole("button", { name: `展开${名}` }).click();
        expect(await 头.isVisible(), `${w} ${名}`).toBe(true);
        await expect.poll(() => 身.isVisible(), { message: `${w} ${名}` }).toBe(true);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("1024 / 1280 / 1366：不横滚、卡不出栏、模块互不重叠", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${w}`).toBeLessThanOrEqual(0);
      // 各栏里没东西横着溢出
      expect(await page.evaluate(() => [...document.querySelectorAll(".rec > *, .rec-page .proj-fold .ant-card-head, .rec-page .proj-fold .ant-card-body")].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className)), `${w}`).toEqual([]);
      const 有 = await 模块们(page);
      const 栏框 = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".rec > *")].map(e => { const r = e.getBoundingClientRect(); return [e.classList.contains("rec-col") ? "中" : e.classList.contains("rec-right") ? "右" : "左", { 左: r.left, 右: r.right }]; })));
      for (const m of 有) {
        expect(m.左, `${w} ${m.名}`).toBeGreaterThanOrEqual(栏框[m.栏].左 - 1);
        expect(m.右, `${w} ${m.名}`).toBeLessThanOrEqual(栏框[m.栏].右 + 1);
      }
      for (let i = 0; i < 有.length; i++) for (let j = i + 1; j < 有.length; j++) {
        const [a, c] = [有[i], 有[j]];
        const 叠 = Math.min(a.右, c.右) - Math.max(a.左, c.左) > 1 && Math.min(a.下, c.下) - Math.max(a.上, c.上) > 1;
        expect(叠, `${w} ${a.名} × ${c.名}`).toBe(false);
      }
      // 同一栏的模块上下排开、不叠，也不许「贴死」：白卡之间留缝 ≥ 8（12-08 起同首页 --shell-card-gap）。
      // 11-23 D-2 方案 A「不画卡、靠线分开」删了，左栏中栏都是白卡
      for (const 栏 of ["左", "中"]) {
        const 列 = 有.filter(m => m.栏 === 栏).sort((a, c) => a.上 - c.上);
        for (let i = 1; i < 列.length; i++) {
          const 名 = `${w} ${列[i - 1].名} → ${列[i].名}`, 缝 = 列[i].上 - 列[i - 1].下;
          expect(缝, 名).toBeGreaterThanOrEqual(-0.5);
          expect(缝, `${名} 卡与卡的缝`).toBeGreaterThanOrEqual(8);
        }
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// 客户编号（11-17 客户抬头 PR-1）：页头副标题最前面写编号，超长客户名、超长简称时副标题一行省略、编号照样看得全，页面不横滚
it("1024 / 1280 / 1366：页头副标题编号打头、一行；超长名字和简称不把编号挤掉、不横滚", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      const 副 = await page.evaluate(() => {
        const el = document.querySelector(".rec-head-sub") as HTMLElement;
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        // 编号那几个字的右边界：在副标题框里
        const t = el.firstChild as Text, rg = document.createRange(); rg.setStart(t, 0); rg.setEnd(t, "NO.123456".length);
        return { 字: el.innerText, 高: r.height, 行高: parseFloat(cs.lineHeight) || 20, 省略: cs.textOverflow, 号右: rg.getBoundingClientRect().right, 框右: r.right };
      });
      expect(副.字.startsWith("NO.123456 · 超长的简称"), `${w}`).toBe(true);
      expect(副.高, `${w} 一行`).toBeLessThanOrEqual(副.行高 * 1.5);
      expect(副.省略, `${w}`).toBe("ellipsis");
      expect(副.号右, `${w} 编号看得全`).toBeLessThanOrEqual(副.框右 + 0.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${w}`).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// 资料卡（11-17 客户抬头 PR-1b）：第一行全称（能点着改）、第二行简称，「公司」格不摆；超长全称一行省略（悬停看全是全站 TruncTip），左栏不横滚
it("1024 / 1280 / 1366：资料卡第一行全称、第二行简称、没有公司格；超长全称在自己那列折行、看得全、不出格", async () => {
  for (const w of 宽们) {
    const { page, errors } = await open(w);
    try {
      const 卡 = await page.evaluate(() => {
        const 栏 = document.querySelector("aside.rec-rail") as HTMLElement;
        const 格们 = [...栏.querySelectorAll<HTMLElement>(".rec-field")];
        const 名 = 格们[0], 名值 = 名.querySelector<HTMLElement>(".rec-field-v")!;
        return {
          前两格: 格们.slice(0, 2).map((x) => x.dataset.field), 名键: 名.querySelector(".rec-field-k")!.textContent, 名字: 名值.textContent,
          省略: getComputedStyle(名值).textOverflow, 一行: getComputedStyle(名值).whiteSpace, 截了: 名值.scrollWidth > 名值.clientWidth,
          格不出栏: 名.getBoundingClientRect().right <= 栏.getBoundingClientRect().right + 0.5, 栏不横滚: 栏.scrollWidth <= 栏.clientWidth + 1,
          有公司: !!栏.querySelector("[data-field=school]"),
          能点: 名.getAttribute("role") === "button" && 名.getAttribute("aria-label") === "编辑全称",
        };
      });
      expect(卡.前两格, `${w}`).toEqual(["name", "shortName"]);
      expect(卡.名键).toBe("全称");
      // 全称就地改（员工反馈）：整格是可点的按钮，不再是只看
      expect(卡.能点, `${w}`).toBe(true);
      expect(卡.名字).toMatch(/^客户A某某超长贸易进出口有限公司/);
      expect({ 省略: 卡.省略, 一行: 卡.一行, 截了: 卡.截了, 格不出栏: 卡.格不出栏, 栏不横滚: 卡.栏不横滚, 有公司: 卡.有公司 }, `${w}`)
        .toEqual({ 省略: "ellipsis", 一行: "normal", 截了: false, 格不出栏: true, 栏不横滚: true, 有公司: false });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${w}`).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("开了 AI：客户背调也是一张能收的卡；没背调过不挂「无」小标签（D3 · M5-a），内容左右 16", async () => {
  const { page, errors } = await open(1366, 800, true);
  try {
    const 名们 = (await 模块们(page)).map(m => m.名);
    expect(名们).toContain("客户背调");
    const 壳 = page.locator(".proj-fold", { has: page.getByRole("button", { name: "收起客户背调" }) });
    expect(await 壳.locator(".ant-card-head-title").textContent()).toBe("客户背调");
    expect(await 壳.locator(".rec-research-tag").count()).toBe(0);
    expect(await 壳.locator(".rec-mod > .ant-card-body").evaluate(el => getComputedStyle(el).paddingLeft)).toBe("16px");
    expect(await 壳.locator(".rec-research-body").count()).toBe(1);
    expect(await page.locator(".ant-modal").filter({ hasText: "客户背调" }).count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* T-1097（U395）：390 宽客户页的钮、分段、页签，点得中的范围（盒子 ∪ ::after）宽高都 ≥40；只放大可点区域，不撑行、不改字号 */
it("T-1097 390：客户页点击区都 ≥40，行高和字号不变", async () => {
  const { page, errors } = await open(390, 844, false, true); // 规则只对手指（pointer: coarse）生效
  try {
    const 量 = await page.evaluate(() => {
      const L = [...document.querySelectorAll<HTMLElement>(".rec-page button, .rec-page a.ant-btn, .rec-page [role=button], .rec-page .ant-segmented-item, .rec-page .proj-tab")]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.right <= 391 && r.left >= 0 && !e.closest(".ant-table") && getComputedStyle(e).visibility !== "hidden"; });
      const 小: Record<string, number> = {};
      for (const e of L) {
        const r = e.getBoundingClientRect(), a = getComputedStyle(e, e.classList.contains("ant-segmented-item") ? "::before" : "::after"), 有 = a.content !== "none" && a.position === "absolute" && a.pointerEvents !== "none" && getComputedStyle(e).overflow === "visible"; // 自己裁掉的伪元素点不到，不算
        const w = Math.max(r.width, 有 ? parseFloat(a.width) || 0 : 0), h = Math.max(r.height, 有 ? parseFloat(a.height) || 0 : 0);
        if (h < 39.5 || w < 39.5) { const k = `${e.tagName} ${String(e.className).split(" ").filter((c) => !c.startsWith("css")).slice(0, 4).join(".")} <${e.parentElement?.className.toString().split(" ")[0]}> ${Math.round(w)}x${Math.round(h)} ${(e.getAttribute("aria-label") ?? e.textContent ?? "").slice(0, 8)} [${a.content} ${a.position} ${a.pointerEvents} ${getComputedStyle(e).overflow} ${a.width}x${a.height}]`; 小[k] = (小[k] ?? 0) + 1; }
      }
      return { 总: L.length, 小, 不足: Object.values(小).reduce((x, y) => x + y, 0), 页横滚: document.documentElement.scrollWidth - innerWidth };
    });
    console.log("T-1097 详情", JSON.stringify(量));
    expect(量.不足).toBe(0);
    expect(量.页横滚).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* T-1097 续：编辑和删除挨着的两颗钮，撑出来的可点范围不许盖住邻居——每颗在自己框内左、中、右点下去都得是自己（elementFromPoint） */
// 编辑＋删除挨着的行两种客户页都有：项目模式只剩「关联组织」；沟通记录、签约 / 订单那两处在不带项目区的客户页上
it.each([[360, false], [390, false], [360, true], [390, true]])("T-1097 %i（老版客户页 %s）：客户页每颗钮在自己框内点到的是自己，编辑和删除不互抢", async (w, 老) => {
  const 签约 = [{ id: "k1", amount: 128000, currency: "CNY", signedAt: "2000-10-01T02:00:00.000Z", updatedAt: "2000-10-01T02:00:00.000Z", remark: null }];
  const { page, errors } = await open(w, 844, false, true, 老 ? 签约 : null);
  try {
    const 量 = await page.evaluate(() => {
      const L = [...document.querySelectorAll<HTMLElement>(".rec-page button, .rec-page a.ant-btn")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.right <= innerWidth + 1 && r.left >= 0 && !e.closest(".ant-table") && getComputedStyle(e).visibility !== "hidden"; });
      const 抢: string[] = [];
      const 名 = (e: Element | null) => e ? `${e.getAttribute("aria-label") ?? e.textContent?.slice(0, 12) ?? ""}<${String(e.className).split(" ")[0]}>` : "无";
      for (const e of L) {
        e.scrollIntoView({ block: "center", inline: "nearest" });
        const r = e.getBoundingClientRect();
        for (const x of [r.left + 2, r.left + r.width / 2, r.right - 2]) {
          const h = document.elementFromPoint(x, r.top + r.height / 2);
          if (h !== e && !e.contains(h)) { 抢.push(`${名(e)} @${Math.round(x - r.left)}/${Math.round(r.width)} → ${名(h?.closest("button, a") ?? h)}`); break; }
        }
      }
      const 组 = [...document.querySelectorAll<HTMLElement>(".rec-page :is(.rec-tl-acts, .rec-mini-acts)")].map((g) => {
        const 钮 = [...g.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
        const 行 = g.closest(".rec-tl-item, .rec-mini, .rec-contact")!;
        return { 处: g.closest(".rec-tl-item") ? "沟通记录" : 行.querySelector(".rec-mini-amt") ? "签约" : 行.matches(".rec-contact") ? "联系人" : "关联组织", 颗: 钮.length, 间: 钮.length > 1 ? 钮[1].left - 钮[0].right : null, 同行: 钮.length > 1 && Math.abs(钮[1].top - 钮[0].top) < 2, 出行: Math.round(Math.max(0, ...钮.map((b) => b.right - 行.getBoundingClientRect().right))), 名宽: Math.round(行.querySelector(".rec-mini-n")?.getBoundingClientRect().width ?? -1) };
      });
      return { 抢, 组, 页横滚: document.documentElement.scrollWidth - innerWidth };
    });
    console.log("T-1097 互抢", w, JSON.stringify({ ...量, 组: [...new Map(量.组.map((g) => [g.处, g])).values()] }));
    for (const 处 of 老 ? ["沟通记录", "签约"] : ["关联组织"]) expect(量.组.some((g) => g.处 === 处 && g.颗 === 2 && g.同行), `${处}要有挨着的两颗`).toBe(true);
    // 不带项目区的客户页企业版线上不出现（项目模式常开），只守编辑和删除不互抢；其余按项目模式的页面验
    if (老) { expect(量.抢.filter((x) => /编辑|删除|移出/.test(x))).toEqual([]); expect(errors).toEqual([]); return; }
    expect(量.抢).toEqual([]);
    expect(量.组.filter((g) => g.出行 > 0)).toEqual([]);
    for (const g of 量.组) if (g.名宽 >= 0) expect(g.名宽, `${g.处} 名字没被挤成几个字`).toBeGreaterThanOrEqual(80);
    expect(量.页横滚).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
