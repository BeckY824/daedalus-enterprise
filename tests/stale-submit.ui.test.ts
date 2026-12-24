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
  stub(/customers\/pool-actions$/, 动作);
  stub(/(^|\/)proof-actions$/, `${引发}export const 列凭证Action=(...a)=>发('/list',...a),删凭证Action=async()=>({ok:true}),退回凭证Action=删凭证Action;`);
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts", `${引发}export const 读通知动静=()=>发('/bell'),读我的通知=()=>发('/bell');`));
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", ""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import View from '@/app/(app)/pool/approvals/ReleaseApprovalView';import UpdateBanner from '@/components/UpdateBanner';import {发} from '@/app/(app)/customers/pool-actions';
      import {useFormDraft} from '@/components/FormDraft';import NoticeBell from '@/components/NoticeBell';import {ProofFiles} from '@/app/(app)/projects/[id]/ProofFiles';
      const 行们=[{id:'r1',userId:'u1',申请人:'申请人甲',kind:'customer',targetId:'t1',名称:'编造客户一',代退:false,reason:'客户要求',createdAt:'2000-01-02T03:04:05.000Z',day:'2000-01-02'}];
      function 无稿(){const [v,s]=React.useState('');return <div><textarea aria-label="备注" value={v} onChange={e=>s(e.target.value)}/><input type="password" aria-label="口令"/><button onClick={()=>{发('/act',v).catch(()=>{})}}>存备注</button><button onClick={async()=>{await new Promise(r=>setTimeout(r,2500));发('/act',{备注:v}).catch(()=>{})}}>慢存备注</button><button onClick={()=>{发('/act','r1').catch(()=>{})}}>不带字的动作</button></div>}
      function 有附件(){const [v,s]=React.useState('');const [n,z]=React.useState(0);const 稿=useFormDraft({键:'编造沟通:p1',值:{v},带回:(x)=>{if(x.v!==undefined)s(x.v)},附件数:n});return <div>{稿.提示}<textarea aria-label="沟通内容" value={v} onChange={e=>s(e.target.value)}/><input type="file" aria-label="附件" onChange={e=>z(e.target.files.length)}/><button onClick={()=>{发('/act',{content:v}).catch(()=>{})}}>存沟通</button></div>}
      function 边打边查(){const [v,s]=React.useState('');return <input aria-label="边打边查" value={v} onChange={e=>{s(e.target.value);发('/act',e.target.value).catch(()=>{})}}/>}
      window.__轮询=()=>发('/poll').catch(()=>{});
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><UpdateBanner 载入时="build-A"/><View 行们={行们} 上限={20}/><无稿/><有附件/><边打边查/><NoticeBell/><ProofFiles 挂={{paymentId:'pay1'}} projectId="p1" 数={0} 能传/></App></ConfigProvider>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 回应 = "旧版本" | "旧版本400" | "成" | "业务错" | "500" | "409没头" | "断网" | "登录过期" | "权限不足";
async function 开(怎么回: { 现: 回应; 铃旧?: boolean; 传败?: boolean }, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const 数 = { 交: 0, 载入: 0, 传: 0 };
  await page.route("http://src.test/**", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/login") return r.fulfill({ contentType: "text/html", body: "登录" });
    if (u.pathname === "/api/version") return r.fulfill({ contentType: "application/json", body: '{"id":"build-A"}' });
    if (r.request().method() !== "POST") { 数.载入++; return r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }); }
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
    expect(await 条(page).innerText()).toContain("系统刚更新了，刷新一下再继续");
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

it("通知铃：刚点过按钮、自动问那一下撞上，只走原横幅；点开铃铛也是", async () => {
  for (const 点开 of [false, true]) {
    const 回: { 现: 回应; 铃旧?: boolean } = { 现: "成" };
    const { page } = await 开(回);
    try {
      await page.getByRole("button", { name: "不带字的动作" }).click();
      回.铃旧 = true;
      // 切回标签页和每分钟那次走的是同一个「问」
      if (点开) await page.getByRole("button", { name: /^通知/ }).first().click();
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
    expect(await 条(page).locator(".update-bar-text").innerText()).toBe("系统刚更新过，刚才那一下可能已经存上了，刷新后先看一眼");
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
