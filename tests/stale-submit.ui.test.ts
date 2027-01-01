/**
 * T-1024：换了新版、没刷新的旧标签页提交（真浏览器 + 真 fetch，服务端回应用 page.route 桩）。
 * 服务端认不出动作 = Next 回 409 / 400 + 头 x-nextjs-action-not-found: 1（依据见 src/lib/stale-submit.ts）。
 * 拿「放回公海审批 · 驳回」做样：它自己 .catch 掉原错、只说「没办成，网络可能断了」，正是漏提示的那种表单。
 * 「备注」那一格没接草稿，用来看「刷新后带不回，先复制」。数据编造。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { 有新版本话 } from "@/lib/stale-deploy";
import { 补全动作桩 } from "./helpers/action-stubs";
import { chromium, type Browser, type Page } from "playwright";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
/** 同 Next 客户端：走 window.fetch 发 POST，看到那个头就抛 UnrecognizedActionError */
const 动作 = `import {UnrecognizedActionError as E} from 'next/dist/client/components/unrecognized-action-error';
  export const 发=async(p='/act',...参)=>{const r=await fetch(p,{method:'POST',headers:{'next-action':'7f00'},body:JSON.stringify(参)});
    if(r.headers.get('x-nextjs-action-not-found')==='1')throw new E('Server Action "7f00" was not found on the server. ');
    if(!(r.headers.get('content-type')||'').includes('json'))throw new Error('An unexpected response was received from the server.');return r.json()};
  export const 批准放回=async()=>({ok:true,批了:1,没成:[]}),驳回放回=(...a)=>发('/act',...a);`;
const 引发 = "import {发} from '@/app/(app)/customers/pool-actions';";
const plugin: Plugin = { name: "stale-submit", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/pool-claim-actions$|customers\/pool-actions$/, 动作 + "export const 领取=async()=>({ok:true,updated:1});");
  stub(/(^|\/)proof-actions$/, `${引发}export const 列凭证Action=(...a)=>发('/list',...a),删凭证Action=async()=>({ok:true}),退回凭证Action=删凭证Action,记手续费Action=删凭证Action;`);
  stub(/notice-actions$/, 补全动作桩("src/actions/notice-actions.ts", `${引发}export const 读通知动静=()=>发('/bell'),读我的通知=()=>发('/bell'),读消息页=(...a)=>发('/bell',...a).then(()=>window.__消息数据),标已读=async()=>0,全部标已读=async()=>0,不再提醒点评进展=async()=>({ok:true}),驳回恢复申请=async()=>({ok:true});`));
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import View from '@/app/(app)/pool/approvals/ReleaseApprovalView';import UpdateBanner from '@/components/UpdateBanner';import {发} from '@/app/(app)/customers/pool-actions';
      import {useFormDraft} from '@/components/FormDraft';import NoticeBell from '@/components/NoticeBell';import {ProofFiles} from '@/packs/finance/ui/projects/id/ProofFiles';import MessagesView from '@/app/(app)/messages/MessagesView';
      window.__消息数据={看:'全部',行们:[],要办:[],现况:{},还有:false,数:[]};
      const 行们=[{id:'r1',userId:'u1',申请人:'申请人甲',kind:'customer',targetId:'t1',名称:'编造客户一',代退:false,reason:'客户要求',createdAt:'2000-01-02T03:04:05.000Z',day:'2000-01-02'}];
      function 无稿(){const [v,s]=React.useState('');return <div><textarea aria-label="备注" value={v} onChange={e=>s(e.target.value)}/><input type="password" aria-label="口令"/><button onClick={()=>{发('/act',v).catch(()=>{})}}>存备注</button><button onClick={async()=>{await new Promise(r=>setTimeout(r,2500));发('/act',{备注:v}).catch(()=>{})}}>慢存备注</button><button onClick={()=>{发('/act','r1').catch(()=>{})}}>不带字的动作</button></div>}
      function 有附件(){const [v,s]=React.useState('');const [n,z]=React.useState(0);const 稿=useFormDraft({键:'编造沟通:p1',值:{v},带回:(x)=>{if(x.v!==undefined)s(x.v)},附件数:n});return <div>{稿.提示}<textarea aria-label="沟通内容" value={v} onChange={e=>s(e.target.value)}/><input type="file" aria-label="附件" onChange={e=>z(e.target.files.length)}/><button onClick={()=>{发('/act',{content:v}).catch(()=>{})}}>存沟通</button></div>}
      function 边打边查(){const [v,s]=React.useState('');return <input aria-label="边打边查" value={v} onChange={e=>{s(e.target.value);发('/act',e.target.value).catch(()=>{})}}/>}
      window.__轮询=()=>发('/poll').catch(()=>{});
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><UpdateBanner 载入时="build-A"/><View 行们={行们} 上限={20}/><无稿/><有附件/><边打边查/><NoticeBell/>{window.__带消息页&&<MessagesView 首={window.__消息数据}/>}<ProofFiles 挂={{paymentId:'pay1'}} projectId="p1" 数={0} 能传/></App></ConfigProvider>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 回应 = "旧版本" | "旧版本400" | "成" | "业务错" | "500" | "409没头" | "断网" | "登录过期" | "权限不足";
async function 开(怎么回: { 现: 回应; 铃旧?: boolean; 传败?: boolean; 带消息页?: boolean }, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const 数 = { 交: 0, 载入: 0, 传: 0 };
  await page.route("http://src.test/**", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/login") return r.fulfill({ contentType: "text/html", body: "登录" });
    if (u.pathname === "/api/version") return r.fulfill({ contentType: "application/json", body: '{"id":"build-A"}' });
    if (r.request().method() !== "POST") { 数.载入++; return r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><div id='root'></div>${怎么回.带消息页 ? "<script>window.__带消息页=true</script>" : ""}` }); }
    if (u.pathname === "/bell" && !怎么回.铃旧) return r.fulfill({ contentType: "application/json", body: '{"未读":0,"最新":0,"行们":[]}' });
    if (u.pathname === "/api/proof-attachments") { 数.传++; return r.fulfill({ status: 怎么回.传败 ? 500 : 200, contentType: "application/json", body: 怎么回.传败 ? '{"error":"服务器没接住"}' : '{"ok":true}' }); }
    if (u.pathname === "/act") 数.交++;
    const 没有 = (status: number) => r.fulfill({ status, contentType: "text/plain", headers: { "x-nextjs-action-not-found": "1" }, body: "Server action not found." });
    if (u.pathname === "/bell") return 没有(409);
    switch (怎么回.现) {
      case "旧版本": return 没有(409);
      case "旧版本400": return 没有(400);
      case "成": return r.fulfill({ contentType: "application/json", body: '{"ok":true}' });
      case "业务错": return r.fulfill({ contentType: "application/json", body: '{"ok":false,"error":"这条已被别人处理"}' });
      case "权限不足": return r.fulfill({ status: 403, contentType: "application/json", body: '{"ok":false,"error":"没有权限"}' });
      case "500": return r.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" });
      case "409没头": return r.fulfill({ status: 409, contentType: "text/plain", body: "conflict" });
      case "断网": return r.abort("internetdisconnected");
      case "登录过期": return r.fulfill({ status: 303, headers: { location: "http://src.test/login" } });
    }
  });
  await page.goto("http://src.test/");
  await 装(page);
  return { page, 数 };
}
async function 装(page: Page) {
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))));
}
const 框 = (page: Page) => page.getByRole("dialog");
async function 填驳回(page: Page, 字: string) {
  await page.locator(".ant-table-tbody").getByRole("button", { name: /^驳\s*回$/ }).click();
  await 框(page).getByLabel("驳回理由").fill(字);
}
const 交驳回 = (page: Page) => 框(page).getByRole("button", { name: /^驳\s*回$/ }).click();
const 条 = (page: Page) => page.getByTestId("update-bar");

it.each([["旧版本", 1280], ["旧版本400", 1280], ["旧版本", 1024], ["旧版本", 390]] as const)("%s %ipx：表单吞了原错也出提示；框和字都在、不重发、不自动刷新；人刷新后重开带回，再交才成", async (回, 宽) => {
  const 怎么回: { 现: 回应 } = { 现: 回 };
  const { page, 数 } = await 开(怎么回, 宽);
  try {
    await 填驳回(page, "理由写了一大段");
    await 交驳回(page);
    await 条(page).waitFor();
    expect(await 条(page).locator(".update-bar-text").innerText()).toBe("系统刚更新过，刷新后再提交，填的内容会留着");
    expect(await 条(page).getAttribute("role")).toBe("alert");
    // 整句看得全、不出屏，弹窗开着「刷新」也点得中
    expect(await page.locator(".update-bar-text").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    const 钮 = (await 条(page).getByRole("button", { name: "刷新" }).boundingBox())!;
    expect(钮.x + 钮.width).toBeLessThanOrEqual(宽);
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent, [钮.x + 钮.width / 2, 钮.y + 钮.height / 2])).toBe("刷新");
    expect(await 框(page).getByLabel("驳回理由").inputValue()).toBe("理由写了一大段");
    await page.waitForTimeout(500);
    expect(数).toEqual({ 交: 1, 载入: 1, 传: 0 });

    怎么回.现 = "成";
    await Promise.all([page.waitForEvent("load"), 条(page).getByRole("button", { name: "刷新" }).click()]);
    await 装(page);
    expect(数.交).toBe(1);
    await page.locator(".ant-table-tbody").getByRole("button", { name: /^驳\s*回$/ }).click();
    await expect.poll(() => 框(page).getByLabel("驳回理由").inputValue()).toBe("理由写了一大段");
    await 框(page).getByText("已带回上次没提交的内容").waitFor();
    await 交驳回(page);
    await expect.poll(() => 框(page).count()).toBe(0);
    expect(数.交).toBe(2);
    expect(await 条(page).count()).toBe(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("daedalus:草稿:")))).toEqual([]);
  } finally { await page.close(); }
});

it.each(["业务错", "权限不足", "500", "409没头", "断网", "登录过期"] as const)("%s：不当成旧页面，不出刷新提示，框和字照旧", async (现) => {
  const { page, 数 } = await 开({ 现 });
  try {
    await 填驳回(page, "理由");
    await 交驳回(page);
    await page.getByText(现 === "业务错" ? "这条已被别人处理" : 现 === "权限不足" ? "没有权限" : "没办成，网络可能断了，再点一次").waitFor();
    await page.waitForTimeout(200);
    expect(await 条(page).count()).toBe(0);
    expect(await 框(page).getByLabel("驳回理由").inputValue()).toBe("理由");
    expect(数.交).toBe(1);
  } finally { await page.close(); }
});

it("没接草稿的格：说清几格带不回、能复制，口令框不算；接着改会重算，清空就不再说", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (s: string) => { (window as unknown as { __剪: string }).__剪 = s; } } }); });
    await page.getByLabel("备注").fill("没地方存的话");
    await page.getByLabel("口令").fill("abc-编造");
    await page.getByRole("button", { name: "存备注", exact: true }).click();
    await expect.poll(() => 条(page).innerText()).toContain("有 1 格刷新后带不回，先复制");
    await 条(page).getByRole("button", { name: "复制" }).click();
    await 条(page).getByRole("button", { name: "已复制" }).waitFor();
    expect(await page.evaluate(() => (window as unknown as { __剪: string }).__剪)).toBe("没地方存的话");
    await page.getByLabel("备注").fill("");
    await expect.poll(() => 条(page).innerText()).toContain("填的内容会留着");
  } finally { await page.close(); }
});

it("后台自己发的请求撞上：只亮平时那条横幅，不说「再提交」", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.evaluate(() => (window as unknown as { __轮询: () => Promise<void> }).__轮询());
    await 条(page).waitFor();
    expect(await 条(page).getAttribute("role")).toBe("status");
    expect(await 条(page).innerText()).toContain(有新版本话);
  } finally { await page.close(); }
});

it("人点的提交撞上之后：放到后台再久也不自己刷新；后台请求撞上的照旧会悄悄换", async () => {
  for (const 人 of [true, false]) {
    const { page, 数 } = await 开({ 现: "旧版本" });
    try {
      if (人) await page.getByRole("button", { name: "存备注", exact: true }).click();
      else await page.evaluate(() => (window as unknown as { __轮询: () => Promise<void> }).__轮询());
      await 条(page).waitFor();
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
        const 原 = Date.now; Date.now = () => 原() + 60_000;
      });
      await page.waitForTimeout(6_000);
      expect(数.载入).toBe(人 ? 1 : 2);
    } finally { await page.close(); }
  }
}, 30_000);

const 文件 = { name: "编造.png", mimeType: "image/png", buffer: Buffer.from("x") };
async function 是原横幅(page: Page) {
  await 条(page).waitFor();
  expect(await 条(page).getAttribute("role")).toBe("status");
  expect(await 条(page).locator(".update-bar-text").innerText()).toBe(有新版本话);
}
/** 整句看得全、整条在屏内 */
async function 看得全(page: Page, 宽: number) {
  const b = (await 条(page).boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(宽);
  expect(await page.locator(".update-bar-text").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
}

it.each([1280, 390])("带附件 %ipx：说文字会留着、附件要重新选；刷新后字带回、附件确实没留住", async (宽) => {
  const { page } = await 开({ 现: "旧版本" }, 宽);
  try {
    await page.getByLabel("沟通内容").fill("聊了一大段");
    await page.getByLabel("附件", { exact: true }).setInputFiles(文件);
    await page.getByRole("button", { name: "存沟通" }).click();
    await 条(page).waitFor();
    expect(await 条(page).locator(".update-bar-text").innerText()).toBe("系统刚更新过，刷新后再提交，文字会留着，附件要重新选");
    await 看得全(page, 宽);
    await Promise.all([page.waitForEvent("load"), 条(page).getByRole("button", { name: "刷新" }).click()]);
    await 装(page);
    await page.getByText("已带回上次没提交的内容（附件没留住，要重新选）").waitFor();
    expect(await page.getByLabel("沟通内容").inputValue()).toBe("聊了一大段");
  } finally { await page.close(); }
});

it("只挂附件没写字（没有草稿）：也说附件要重新选", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.getByLabel("附件", { exact: true }).setInputFiles(文件);
    await page.getByRole("button", { name: "存沟通" }).click();
    await expect.poll(() => 条(page).innerText()).toContain("附件");
    expect(await 条(page).innerText()).toContain("要重新选");
    expect(await 条(page).innerText()).not.toContain("填的内容会留着");
  } finally { await page.close(); }
});

it("凭证「重试」：已传上、只是接着读列表撞上，只走原横幅，不叫人再提交", async () => {
  const 回: { 现: 回应; 传败?: boolean } = { 现: "旧版本", 传败: true };
  const { page, 数 } = await 开(回);
  try {
    await page.getByTestId("proof-file-input").setInputFiles(文件);
    const 重试 = page.getByTestId("proof-error").getByRole("button", { name: /重\s*试/ });
    await 重试.waitFor();
    回.传败 = false;
    await 重试.click();
    await page.getByText("已传上，列表没刷新").waitFor();
    await 是原横幅(page);
    expect(数.传).toBe(2);
  } finally { await page.close(); }
});

it("通知铃：刚点过按钮、自动问那一下撞上，只走原横幅；进消息页点分类读列表也是", async () => {
  for (const 点开 of [false, true]) {
    // 12-26：点铃铛是去消息页，读列表的动作在那一页上（读消息页）
    const 回: { 现: 回应; 铃旧?: boolean; 带消息页?: boolean } = { 现: "成", 带消息页: 点开 };
    const { page } = await 开(回);
    try {
      await page.getByRole("button", { name: "不带字的动作" }).click();
      回.铃旧 = true;
      // 切回标签页和每分钟那次走的是同一个「问」
      if (点开) await page.locator(".msg-cats button", { hasText: /^未读/ }).click();
      else await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await 是原横幅(page);
    } finally { await page.close(); }
  }
});

it.each([1280, 390])("认不准是不是提交 %ipx：叫人刷新后先看一眼，不说「再提交」；没存住的字照样能复制", async (宽) => {
  const { page } = await 开({ 现: "旧版本" }, 宽);
  try {
    await page.getByRole("button", { name: "不带字的动作" }).click();
    await 条(page).waitFor();
    expect(await 条(page).getAttribute("role")).toBe("alert");
    expect(await 条(page).locator(".update-bar-text").innerText()).toBe("系统刚更新过，刚才那一下不一定办成了，刷新后先看一眼");
    await 看得全(page, 宽);
    await page.getByLabel("备注", { exact: true }).fill("没地方存的话");
    await page.getByLabel("附件", { exact: true }).setInputFiles(文件);
    await 条(page).getByRole("button", { name: "复制" }).waitFor();
    expect(await 条(page).innerText()).toContain("先复制");
    expect(await 条(page).innerText()).not.toContain("再提交");
    await 看得全(page, 宽);
  } finally { await page.close(); }
});

it("边打边查撞上（没人点提交）：只走原横幅", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.getByLabel("边打边查").pressSequentially("编造");
    await 是原横幅(page);
  } finally { await page.close(); }
});

it("点完过了几秒才发出去的提交：照样认得，没存住的字提醒复制", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.getByLabel("备注", { exact: true }).fill("没地方存的话");
    await page.getByRole("button", { name: "慢存备注" }).click();
    await expect.poll(() => 条(page).innerText(), { timeout: 5000 }).toContain("刷新后再提交；有 1 格刷新后带不回，先复制");
  } finally { await page.close(); }
});

// ── 真表单：新建项目向导、查重领取框（挑附件走共用的那块） ──
let 真包: string;
const 真表单桩: Plugin = { name: "stale-real-forms", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新??0)+1},push(u){(window.__跳=window.__跳??[]).push(u)},replace(u){(window.__跳=window.__跳??[]).push(u)}});export const usePathname=()=>'/customers/a';");
  stub(/^next\/link$/, "export default function L({href,children,prefetch,...p}){return <a href={href} {...p}>{children}</a>}");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  // 新客户那条路的动作：这里一条都不该走到，走到就记下来
  stub(/board-fill-action$|\/project-actions$|project-create-actions$|project-followup-actions$|^\.\.\/actions$/, "export const 建档向导=async(x)=>{(window.__调||=[]).push(['建档向导',x]);return {ok:true,customerId:'c1',projectId:'p1'}};export const 建档只建客户=async(x)=>{(window.__调||=[]).push(['建档只建客户',x]);return {ok:true,customerId:'c2',projectId:null}};export const 补填项目底价=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/customer-check-actions$|customers\/actions$/, "export const checkDuplicate=async()=>null;export const 推荐人候选=async()=>[];");
  stub(/(^|\/)number-actions$/, "export const 确认重复咨询=async()=>({ok:true,提示:'已记下'});export const 向导查号码=(...a)=>查号码(...a);export const 向导查客户名=(...a)=>查客户名(...a);export const 查号码=async(t,v)=>{(window.__调||=[]).push(['查号码',t,v]);return {ok:true,状态:'首次录入',提示:'首次录入',值:v,归属地:null}};export const 查客户名=async(n)=>{(window.__调||=[]).push(['查客户名',n]);return {ok:true,撞:null}};export const 申请挂靠=async()=>({ok:true});export const 从回收站捞回=async()=>({ok:true});export const 申请恢复无效号码的客户=async()=>({ok:true,提示:''});export const 恢复无效并重查=async()=>({ok:true,提示:'',查:{}});");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts", "export const 查重领取框数据=async()=>({ok:true,新建线索项目:false,联系人们:[],渠道们:[],客户名:'测试客户乙'});export const 查重领取复制上一条=async()=>null;export const 查重领取=async(...a)=>{const r=await fetch('/act',{method:'POST',headers:{'next-action':'7f00'},body:JSON.stringify(a)});if(r.headers.get('x-nextjs-action-not-found')==='1')throw new Error('Server Action 7f00 was not found on the server. ');return {ok:true,提示:'领好了'}};"));
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async(w)=>{(window.__调||=[]).push(['搜客户',w]);return []};");
  stub(/customer-project-actions$|customers\/\[id\]\/board-fill-action$|\/project-actions$/, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async(x)=>{const r=await fetch('/act',{method:'POST',headers:{'next-action':'7f00'},body:JSON.stringify([x])});if(r.headers.get('x-nextjs-action-not-found')==='1')throw new Error('Server Action 7f00 was not found on the server. ');return {ok:true,projectId:'np1'}};export const 新项目分配数据=async()=>({分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:0,是销售:false,客户业务线:'内贸',...(window.__后售?{客户有交付结清:true}:{})});export const 建项目带走的项目=async(...a)=>{(window.__预览=window.__预览??[]).push(a);if(window.__预览失败)throw new Error('断网');return window.__带走??{项目数:0,项目:[]}};export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/same-number-actions$/, "export const 同号协同录入=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  真包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {建档弹窗} from '@/app/(app)/projects/new/ProjectWizard';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';import UpdateBanner from '@/components/UpdateBanner';import 领取键 from '@/components/customer/DedupeClaimKey';
    const 数据=()=>({users:[{id:'u1',name:'我自己',email:'a'},{id:'u2',name:'客户负责人乙',email:'b'}],要下一步:false,企业:{渠道们:[],节点们:['潜客培育','线索验证'],分配方式们:[{i:0,名:'指定分配'},{i:1,名:'自动分配'}],默认分配方式:window.__默认分配??0,是销售:!!window.__销售,客户只给自己:false}});
    function 页(){
      const [开,set开]=React.useState(true);
      if(window.__领)return <领取键 类型="手机" 值="编造号码一" 客户id="c9"/>;
      return <><div data-testid="还在客户页">客户页</div><建档弹窗 open={开} 标题="新增项目" 数据={数据()} onClose={()=>set开(false)}
        老客户={{id:'a',name:'测试客户甲有限公司',附注:null}}
        预选={{项目名:'测试客户甲',默认负责人:'u2',联系人们:[{id:'k0',name:'王次要',isPrimary:false},{id:'k1',name:'李主要',isPrimary:true}]}}/></>;
    }
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'u1',name:'我自己'}}><UpdateBanner 载入时="build-A"/><页/></我Provider></BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env.CRM_ENTERPRISE": '"1"' }, plugins: [真表单桩], logLevel: "silent" })).outputFiles[0].text;
}, 120_000);
async function 开真(设: Record<string, unknown> = {}, w = 1024): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: w, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://real.test/**", r => r.request().method() === "POST" ? r.fulfill({ status: 409, contentType: "text/plain", headers: { "x-nextjs-action-not-found": "1" }, body: "Server action not found." }) : new URL(r.request().url()).pathname === "/api/version" ? r.fulfill({ contentType: "application/json", body: '{"id":"build-A"}' }) : r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://real.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => { localStorage.clear(); Object.assign(window, s); }, 设);
  await page.addScriptTag({ content: 真包 });
  await 就绪(page);
  return page;
}
const 就绪 = async (page: Page) => {
  if (await page.evaluate(() => !!(window as unknown as { __领?: boolean }).__领)) await page.getByTestId("dedupe-claim").waitFor();
  else await page.getByRole("dialog").getByText("首条沟通").first().waitFor();
};

it.each([["新建项目向导", false], ["查重领取框", true]] as const)("%s 带附件撞上换版：顶上说附件要重新选；刷新后字带回、带回那句也说", async (_名, 领) => {
  const page = await 开真({ __销售: true, __领: 领 });
  const 打开领取 = async () => { if (领) await page.getByTestId("dedupe-claim").click(); };
  const 内容 = () => page.getByRole("dialog").getByLabel("沟通内容");
  try {
    await 打开领取();
    await 内容().fill("第一次电话，聊了需求");
    await page.getByRole("dialog").locator('input[type="file"]').first().setInputFiles(文件);
    await page.getByRole("dialog").getByText("编造.png").first().waitFor();
    await (领 ? page.getByRole("dialog").getByRole("button", { name: /领取并/ }) : page.getByRole("dialog").locator(".cr-foot button.ant-btn-primary")).click();
    await 条(page).waitFor();
    expect(await 条(page).locator(".update-bar-text").innerText()).toBe("系统刚更新过，刷新后再提交，文字会留着，附件要重新选");
    await Promise.all([page.waitForEvent("load"), 条(page).getByRole("button", { name: "刷新" }).click()]);
    // 领取框的开关记在 window 上，刷新后要重设
    await page.evaluate((s) => Object.assign(window, s), { __销售: true, __领: 领 });
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: 真包 });
    await 就绪(page);
    await 打开领取();
    await expect.poll(() => 内容().inputValue()).toBe("第一次电话，聊了需求");
    await page.getByText("已带回上次没提交的内容（附件没留住，要重新选）").waitFor();
    expect(await page.getByText("编造.png").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it("提交撞上之后紧跟着一个读请求撞上：仍说「再提交」，不盖成「先看一眼」", async () => {
  const { page } = await 开({ 现: "旧版本" });
  try {
    await page.getByLabel("备注", { exact: true }).fill("一句话");
    await page.getByRole("button", { name: "存备注", exact: true }).click();
    await expect.poll(() => 条(page).innerText()).toContain("再提交");
    await page.getByRole("button", { name: "不带字的动作" }).click();
    await page.waitForTimeout(500);
    expect(await 条(page).innerText()).toContain("再提交");
    expect(await 条(page).innerText()).not.toContain("先看一眼");
  } finally { await page.close(); }
});
