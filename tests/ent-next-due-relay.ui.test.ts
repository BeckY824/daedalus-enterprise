import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";
/* T-1073「填完一位，接着填下一位」：客户页「我待跟的」点记沟通 → 记录页表单 → 存 / 先不填 / 关。
   记录页、表单、记沟通钮、列表回位（ListMemory）都是真的；路由、服务端动作是桩，due-next 由 page.route 假答 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "next-due-boundaries", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/(^|\/)InlineField$/, "export default function Inline(p){return <div className='rec-field' data-field={p.field}>{p.label}: {p.value}</div>}");
  stub(/^next\/navigation$/, `import{useSyncExternalStore as U}from'react';
    const 听=new Set();const 报=()=>听.forEach(f=>f());const 订=f=>{听.add(f);return()=>听.delete(f)};
    const 走=(法,h)=>{window.__去.push(h);history[法](null,'',h);window.scrollTo(0,0);报()};
    window.addEventListener('popstate',报);
    const R={refresh(){},push:h=>走('pushState',h),replace:h=>走('replaceState',h)};
    export const useRouter=()=>R;
    export const usePathname=()=>U(订,()=>location.pathname);
    export const useSearchParams=()=>new URLSearchParams(U(订,()=>location.search));`);
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/(^|\/)(TaskForm|PlanForm|ContactForm|ContractForm|CustomerForm|OpportunityForm|AiPanel|StarButton|CustomerPick|LinkedCustomers|NewProjectEntry)$/, "export default function Empty(){return null}");
  // 联系人组头和行经 ContactLinks 摆（D3 · 方案 A 的「⋯」在它里面）：桩照样把头和行摆出来，只是不给菜单
  stub(/(^|\/)ContactLinks$/, "export default function L(p){return <>{p.头?.(null)}{p.children}</>}");
  stub(/^\.\/useContactRemoval$/, "export const useContactRemoval=()=>({});export const ContactRemoveInline=()=>null;");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no AI'});");
  stub(/pool-claim-actions$|(^|\/)pool-actions$/, "export const 放进公海=async()=>({ok:false}),领取=放进公海,撤销公海=放进公海,退回原因选项=async()=>[];");
  stub(/(^|\/)tri-state-actions$/, "export const 三态继续持有=async()=>({ok:false,error:\"\"}),三态暂缓回收=三态继续持有,三态让同事结束项目=三态继续持有;");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const 转走项目预览of=async()=>(window.__预览??{项目数:0,项目:[]});export const deleteContract=async()=>({ok:false}),删签约前清点=async()=>({退回商机:[]}),assignSalesOwner=async()=>({ok:false}),撤销改负责人=async()=>({ok:false}),patchCustomerRegion=async()=>({ok:true});"));
  stub(/^\.\/useCustomerResearch$/, "export function CustomerResearchCard(){return null} export function CustomerResearchTag(){return null}");
  stub(/^\.\/EntResearchCard$/, "export default function EntResearchCard(){return null}");
  stub(/follow-history-actions$/, "export const loadFollowHistory=async()=>({ok:true,rows:[],hasMore:false}),readFollowHistoryRow=async()=>({ok:true,row:null}),loadCustomerFeed=async()=>({ok:true,rows:[],hasMore:false}),readCustomerFeedRow=async()=>({ok:true,row:null});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>(window.__须知??{ok:true,能记:false}),记项目沟通Action=async(id,x)=>{window.__项目存={id,...x};return{ok:true,followUpId:'f1',自动推到:window.__推到}};"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `
    export const 读同客户上一条=async()=>({ok:true,复制:false});export const 客户删除预检=async()=>({ok:true}),删除前清点=async()=>({}),deleteCustomers=async()=>({ok:false});
    export const toggleTask=async()=>({ok:true}),deleteTask=toggleTask,deletePlan=toggleTask,completePlan=toggleTask,撤销记一笔=toggleTask,沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true}),saveFollowUp=async(...a)=>{window.__存.push(a);return window.__存失败?{ok:false,error:'这次没存上'}:{ok:true,id:'f9'}},deleteFollowUp=toggleTask;
    export const 转走项目预览of=async()=>({项目数:0,项目:[]});
  
    export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'p1'});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Record from '@/app/(app)/customers/[id]/RecordView';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {带记沟通} from '@/app/(app)/customers/DueFollow';import {ListMemory} from '@/components/ListReturn';import {usePathname} from 'next/navigation';
    window.__去=[];window.__存=[];
    const 行们=Array.from({length:60},(_,i)=>({id:'c'+i,name:'客户'+i}));
    const 列=带记沟通([{key:'action',render:()=>null}],r=>r.name)[0];
    const 名单=<main style={{padding:12}}><table><tbody className='ant-table-tbody'>{行们.map((r,i)=><tr className='ant-table-row' key={r.id} style={{height:48}}><td>{r.name}</td><td>{列.render(undefined,r,i)}</td></tr>)}</tbody></table></main>;
    const 页=(id)=><Record key={id} customer={{id,extra:null,name:'客户'+id.slice(1),phone:'13800138000',school:null,grade:null,major:null,followStatus:'跟进中',decisionStatus:'了解中',expectedSignAt:null,lastFollowAt:null,remark:null,referrerCustomerId:null,channelId:null,channelOwnerId:null,salesOwnerId:'qa',salesOwnerName:'QA',createdAt:'2000-01-01T00:00:00.000Z',updatedAt:'2000-01-01T00:00:00.000Z'}} contacts={[]} contracts={[]} opportunities={[]} tasks={[]} plan={null} users={[]} channels={[]} aiEnabled={false} followUps={[]} followUpsHasMore={false} 项目们={[]} 旺旺们={[]} 跟进去处={[{id:'p1',名:'项目一',主:true,结束:false,说明:null,下一步:null}]} 待办计划={[]}/>;
    const 根=()=>{const p=usePathname();return <><ListMemory/>{p==='/customers'?名单:页(p.split('/')[2])}<nav className='m-bottom-nav' aria-label='底栏'>底栏</nav></>};
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><div className='shell has-bottom-nav'><根/></div></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" } as never)).outputFiles![0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 宽们 = [["电脑", 1280, 800], ["手机 375", 375, 700]] as const;
const 列表址 = "/customers?scope=due";
/** 队 = 「我待跟的」整张名单；记过的下一次就不在「还到期」里了（照服务端：记了沟通就不算待跟） */
async function open(宽: number, 高: number, 队 = ["c20", "c21", "c22", "c23"]) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://next-due.test/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname !== "/api/customers/due-next") return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" });
    const 记过 = u.searchParams.has("href") ? [] : await page.evaluate(() => (window as unknown as { __存: unknown[] }).__存.length ? (window as unknown as { __记过: string[] }).__记过 : []);
    return r.fulfill({ json: { ids: 队.filter((x) => !记过.includes(x)) } });
  });
  await page.goto("http://next-due.test" + 列表址);
  await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => Object.assign(window, { __记过: [] }));
  await page.locator("tr.ant-table-row").first().waitFor();
  return { page, errors };
}
const 地址 = (page: Page) => page.evaluate(() => location.pathname + location.search);
const 去过 = (page: Page) => page.evaluate(() => (window as unknown as { __去: string[] }).__去);
const 框 = (page: Page) => page.locator(".ant-modal:visible").filter({ has: page.getByRole("button", { name: /^保\s*存$/ }) });
/** 滚到名单中段，点那一位的「记沟通」；返回点之前的滚动位置 */
async function 从列表记(page: Page, id: string) {
  const 钮 = page.getByRole("button", { name: `记沟通 客户${id.slice(1)}`, exact: true });
  await page.evaluate(() => window.scrollTo(0, 800));
  await page.waitForTimeout(250); // ListMemory 隔 150ms 记一次滚动位置
  const y = await page.evaluate(() => window.scrollY);
  await 钮.click();
  await 开着(page, id);
  return y;
}
/** 这一位的记录页开着、表单弹出来了 */
async function 开着(page: Page, id: string) {
  await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(`/customers/${id}`); // 保存钮摆完「已保存」才回调，默认 1 秒不够
  await expect.poll(() => page.locator(".rec-head").innerText()).toContain(`客户${id.slice(1)}`);
  await 框(page).waitFor();
}
async function 填并存(page: Page, id: string) {
  await 框(page).locator("textarea").first().fill("电话聊了报价和交期，对方下周回复确认数量和付款方式");
  await page.evaluate((x) => (window as unknown as { __记过: string[] }).__记过.push(x), id);
  await 框(page).getByRole("button", { name: /^保\s*存$/ }).click();
}
/** 底部三颗钮都在屏内、点得到（没被底栏之类盖住） */
async function 底钮不挡(page: Page) {
  for (const 名 of [/^取\s*消$/, "先不填，下一位", /^保\s*存$/]) {
    const 钮 = 框(page).getByRole("button", { name: 名 });
    await 钮.scrollIntoViewIfNeeded();
    expect(await 钮.evaluate((e) => {
      const r = e.getBoundingClientRect(), 点 = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && !!点 && e.contains(点);
    }), String(名)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

for (const [端, 宽, 高] of 宽们) {
  it(`${端}：存完打开下一位；先不填到下一位；最后一位存完提示「都跟完了」回列表`, async () => {
    const { page, errors } = await open(宽, 高, ["c20", "c21", "c22"]);
    try {
      await 从列表记(page, "c20");
      await 底钮不挡(page);
      await 填并存(page, "c20");
      await 开着(page, "c21");
      await 框(page).getByRole("button", { name: "先不填，下一位" }).click();
      await 开着(page, "c22");
      await page.evaluate(() => (window as unknown as { __记过: string[] }).__记过.push("c21")); // c21 当作别处记过了：走到头没有漏的
      await 填并存(page, "c22");
      await page.getByText("都跟完了").waitFor();
      await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(列表址);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：中途关掉回列表原来的滚动位置`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      const y = await 从列表记(page, "c20");
      expect(y).toBeGreaterThan(300);
      await 填并存(page, "c20");
      await 开着(page, "c21");
      await 框(page).getByRole("button", { name: /^取\s*消$/ }).click();
      await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(列表址);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：存失败不跳走、字还在`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      await 从列表记(page, "c20");
      await page.evaluate(() => Object.assign(window, { __存失败: true }));
      await 填并存(page, "c20");
      await page.getByText("这次没存上").first().waitFor();
      await page.waitForTimeout(300);
      expect(await 地址(page)).toBe("/customers/c20");
      expect(await 框(page).locator("textarea").first().inputValue()).toContain("报价和交期");
      expect(await 去过(page)).toHaveLength(1); // 只有进来那一下
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：从别处进来（地址上没有 next=1）不接力`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      // 先走过一趟接力（sessionStorage 里留着名单），再从别处进另一位
      await 从列表记(page, "c20");
      await page.evaluate(() => { history.pushState(null, "", "/customers/c22?do=followup"); dispatchEvent(new PopStateEvent("popstate")); });
      await 开着(page, "c22");
      expect(await 框(page).getByRole("button", { name: "先不填，下一位" }).count()).toBe(0);
      await 填并存(page, "c22");
      await expect.poll(() => 框(page).count(), { timeout: 5000 }).toBe(0);
      await page.waitForTimeout(300);
      expect(await 地址(page)).toBe("/customers/c22");
      expect(await 去过(page)).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);
}

/* 取名单回得晚：人已经去别处就不跳；一直不回给个超时 */
const 慢 = async (page: Page, 是: (u: URL) => boolean, ms: number) => page.route("http://next-due.test/api/customers/due-next**", async (r) => {
  if (是(new URL(r.request().url()))) await new Promise((k) => setTimeout(k, ms));
  await r.fulfill({ json: { ids: ["c20", "c21", "c22", "c23"] } });
});
it("列表连点两位：先点的回包晚到，不把人从后点那位带走", async () => {
  const { page } = await open(1280, 800);
  try {
    let n = 0; await 慢(page, (u) => u.searchParams.has("href") && n++ === 0, 2500);
    await page.getByRole("button", { name: "记沟通 客户20", exact: true }).click();
    await page.getByRole("button", { name: "记沟通 客户23", exact: true }).click();
    await 开着(page, "c23");
    await 框(page).locator("textarea").first().fill("这是客户23的内容");
    await page.waitForTimeout(3500);
    expect(await 地址(page)).toBe("/customers/c23");
  } finally { await page.close(); }
}, 30_000);
it("存完等下一位时人已去别的客户：不被带走", async () => {
  const { page } = await open(1280, 800);
  try {
    let 到 = false; await 慢(page, (u) => { const x = !u.searchParams.has("href"); if (x) 到 = true; return x; }, 4000);
    await 从列表记(page, "c20"); await 填并存(page, "c20");
    await expect.poll(() => 到, { timeout: 6000 }).toBe(true);
    await page.goBack();
    await page.getByRole("button", { name: "记沟通 客户23", exact: true }).click();
    await 开着(page, "c23");
    await 框(page).locator("textarea").first().fill("这是客户23的内容");
    await page.waitForTimeout(4500);
    expect(await 地址(page)).toBe("/customers/c23");
  } finally { await page.close(); }
}, 30_000);

it("存完等下一位时点了侧栏、新页还没出来：回包到了不跳；等的时候写着正在打开下一位", async () => {
  const { page } = await open(1280, 800);
  try {
    let 到 = false; await 慢(page, (u) => { const x = !u.searchParams.has("href"); if (x) 到 = true; return x; }, 3000);
    await page.evaluate(() => { const b = document.createElement("button"); b.textContent = "慢侧栏"; b.style.cssText = "position:fixed;left:0;bottom:0;z-index:99999"; document.body.append(b); });
    await 从列表记(page, "c20"); await 填并存(page, "c20");
    await expect.poll(() => 到, { timeout: 6000 }).toBe(true);
    await page.getByText("正在打开下一位…").waitFor();
    await page.getByRole("button", { name: "慢侧栏" }).click();
    await page.getByText("没有打开下一位，你点了别的地方").waitFor();
    await page.waitForTimeout(3500);
    expect(await 地址(page)).toMatch(/^\/customers\/c20(\?|$)/);
    expect(await page.getByText("正在打开下一位…").count()).toBe(0);
  } finally { await page.close(); }
}, 30_000);
it("名单一直不回：列表点记沟通停在原地并说一句，之后还能再点；存完取下一位超时回名单并说一句", async () => {
  const { page, errors } = await open(1280, 800);
  try {
    let 卡 = true;
    await page.route("http://next-due.test/api/customers/due-next**", async (r) => {
      if (!卡) await r.fulfill({ json: { ids: ["c20", "c21"] } }); // 卡着的那次永远不答
    });
    await page.getByRole("button", { name: "记沟通 客户20", exact: true }).click();
    await page.getByText("名单取得太慢，再点一次记沟通").waitFor({ timeout: 12_000 });
    expect(await 地址(page)).toBe(列表址);
    卡 = false;
    await 从列表记(page, "c20");
    卡 = true;
    await 填并存(page, "c20");
    await page.getByText("下一位取得太慢，先回到名单").waitFor({ timeout: 12_000 });
    await expect.poll(() => 地址(page), { timeout: 5000 }).toBe(列表址);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 40_000);

/* 复核必改：双击发起的那颗钮不许把自己作废；点行 / 卡片 / 页签 / 下拉算点了别处（T-1080 修4） */
/** 在同一个屏幕位置连点两下（靠右三分之一处：钮要是没了，右邻的钮挪过来正好接住第二下） */
async function 连点(page: Page, 钮: ReturnType<Page["getByRole"]>) {
  await 钮.scrollIntoViewIfNeeded();
  const b = (await 钮.boundingBox())!, x = b.x + b.width * 0.7, y = b.y + b.height / 2;
  await page.mouse.click(x, y);
  await page.waitForTimeout(120);
  await page.mouse.click(x, y);
  return { x, y };
}
for (const [端, 宽, 高] of 宽们) {
  it(`${端}：列表「记沟通」双击照样打开这位`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      await 慢(page, (u) => u.searchParams.has("href"), 700);
      await 连点(page, page.getByRole("button", { name: "记沟通 客户20", exact: true }));
      await 开着(page, "c20");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：「先不填，下一位」双击：钮留在原位转圈、「取消」不挪过来，照样到下一位`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      await 从列表记(page, "c20");
      await 慢(page, (u) => !u.searchParams.has("href") && !u.searchParams.has("one"), 1500);
      const 钮 = 框(page).getByRole("button", { name: "先不填，下一位" });
      await page.waitForTimeout(300); // 弹框开场动画
      const 点 = await 连点(page, 钮);
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent, 点)).toContain("先不填，下一位");
      expect(await 框(page).locator("button.ant-btn-loading", { hasText: "先不填，下一位" }).count()).toBe(1);
      await 开着(page, "c21");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);

  it(`${端}：「保存」双击：只存一次，照样接到下一位`, async () => {
    const { page, errors } = await open(宽, 高);
    try {
      await 从列表记(page, "c20");
      await 框(page).locator("textarea").first().fill("电话聊了报价和交期，对方下周回复确认数量和付款方式");
      await page.evaluate(() => (window as unknown as { __记过: string[] }).__记过.push("c20"));
      await page.waitForTimeout(300);
      await 连点(page, 框(page).getByRole("button", { name: /^保\s*存$/ }));
      await 开着(page, "c21");
      expect(await page.evaluate(() => (window as unknown as { __存: unknown[] }).__存.length)).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);
}
it("列表「记沟通」上连按两下回车照样打开这位", async () => {
  const { page } = await open(1280, 800);
  try {
    await 慢(page, (u) => u.searchParams.has("href"), 700);
    await page.getByRole("button", { name: "记沟通 客户20", exact: true }).focus();
    await page.keyboard.press("Enter"); await page.waitForTimeout(120); await page.keyboard.press("Enter");
    await 开着(page, "c20");
  } finally { await page.close(); }
}, 30_000);

it("点「记沟通」后改点别人那一行 / 手机卡片 / 页签 / 下拉：回包到了不打开先点那位的框，轻轻说一句", async () => {
  const { page, errors } = await open(1280, 800);
  try {
    await 慢(page, (u) => u.searchParams.has("href"), 600);
    await page.evaluate(() => {
      const 盒 = document.createElement("div"); 盒.style.cssText = "position:fixed;left:0;bottom:0;z-index:99999;background:#fff;display:flex;gap:8px";
      盒.innerHTML = "<ul style='display:contents'><li class='dl-card' role='link'>卡片别人</li></ul><div role='tab'>别的页签</div><div role='option'>下拉一项</div><div class='ant-select'>下拉框</div><div class='ant-picker'>日期框</div><label>勾选字</label>";
      document.body.append(盒);
    });
    const 别处们 = [page.locator("tr.ant-table-row").nth(3).locator("td").first(), ...["卡片别人", "别的页签", "下拉一项", "下拉框", "日期框", "勾选字"].map((t) => page.getByText(t, { exact: true }))];
    for (const [i, 别处] of 别处们.entries()) {
      await page.getByRole("button", { name: "记沟通 客户20", exact: true }).click();
      await page.waitForTimeout(50);
      await 别处.click();
      await page.waitForTimeout(900);
      expect(await 地址(page), `第 ${i} 种别处`).toBe(列表址);
    }
    await page.getByText("没有打开记录页，你点了别的地方").first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 40_000);

it("断网：列表点记沟通、存完接下一位、先不填都留在原页并说一句；连上后「先不填」还能再点", async () => {
  const { page, errors } = await open(1280, 800);
  try {
    let 断 = true;
    await page.route("http://next-due.test/api/customers/due-next**", async (r) => {
      if (断) return r.abort("internetdisconnected");
      await r.fulfill({ json: { ids: ["c20", "c21", "c22"] } });
    });
    await page.getByRole("button", { name: "记沟通 客户20", exact: true }).click();
    await page.getByText("网络断了，没打开记录页").waitFor();
    expect(await 地址(page)).toBe(列表址);
    断 = false;
    await 从列表记(page, "c20");
    断 = true;
    const 钮 = 框(page).getByRole("button", { name: "先不填，下一位" });
    await 钮.click();
    await page.getByText("网络断了，没打开下一位").first().waitFor();
    await page.waitForTimeout(300);
    expect(await 地址(page)).toBe("/customers/c20");
    断 = false;
    await 钮.click();
    await 开着(page, "c21");
    断 = true;
    await 填并存(page, "c21");
    await expect.poll(() => 框(page).count(), { timeout: 5000 }).toBe(0);
    await page.waitForTimeout(600);
    expect(await 地址(page)).toBe("/customers/c21");
    await page.getByText("网络断了，没打开下一位").first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 40_000);

/* 框顶那一行：第几位 · 上次 · 原定。内容由 due-next?one= 给（看不看得到在服务端判，用例在 ent-due-why.test.ts） */
const 长话 = "上次 03-05：对方说预算要等下个季度批下来，先把阶梯报价和交期发给采购确认，再约技术负责人开一次线上会".repeat(2);
for (const [端, 宽, 高] of 宽们) {
  it(`${端}：框顶写第几位，长了省略、点开看全文；下一位换内容；没有沟通照实写`, async () => {
    const { page, errors } = await open(宽, 高, ["c20", "c21", "c22"]);
    try {
      await page.route("http://next-due.test/api/customers/due-next?one=**", (r) => {
        const id = new URL(r.request().url()).searchParams.get("one");
        return r.fulfill({ json: { 抬头: id === "c20" ? { 原定: "回访报价", 上次: 长话 } : id === "c21" ? { 原定: "", 上次: "还没有沟通记录" } : { 原定: "寄样", 上次: "接手后还没有沟通" } } });
      });
      await 从列表记(page, "c20");
      const 行 = 框(page).locator(".due-head");
      await 行.getByText("第 1 / 3 位").waitFor();
      await 行.getByText("原定：回访报价").waitFor();
      const 截了 = () => 行.locator(".due-head-last").evaluate((e) => e.scrollWidth > e.clientWidth);
      const 高度 = () => 行.evaluate((e) => e.getBoundingClientRect().height);
      expect(await 截了()).toBe(true);
      const 收着高 = await 高度();
      expect(收着高).toBeLessThanOrEqual(34);
      await 行.click();
      expect(await 行.getAttribute("aria-expanded")).toBe("true");
      expect(await 截了()).toBe(false);
      expect(await 高度()).toBeGreaterThan(收着高);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await 框(page).getByRole("button", { name: "先不填，下一位" }).click();
      await 开着(page, "c21");
      await 行.getByText("还没有沟通记录").waitFor();
      expect((await 行.innerText()).replace(/\s+/g, "")).toBe("第2/3位·还没有沟通记录");
      expect(await 行.getAttribute("aria-expanded")).toBe("false");
      await 框(page).getByRole("button", { name: "先不填，下一位" }).click();
      await 开着(page, "c22");
      await 行.getByText("接手后还没有沟通").waitFor();
      expect((await 行.innerText()).replace(/\s+/g, "")).toBe("第3/3位·接手后还没有沟通·原定：寄样");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30_000);
}
