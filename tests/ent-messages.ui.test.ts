/**
 * 消息中心整页（app/(app)/messages/MessagesView.tsx，12-26）。
 * 挂真的页面组件，外面照壳摆一条左栏；服务端动作在浏览器里打桩（分类、现况用 lib/enterprise 里的真件）。
 * 原通知抽屉（ent-notice-bell）的规则类用例也在这里（豁免、驳回、挂靠旧文案、展开全文、看别人、晚到的未读数、全部已读、空）。
 * 带环境变量 MSG_SHOT 目录时拍 1440 / 390 × 玻璃 / 深色四张（看图用）。
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-messages", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};const 器={push:记,replace:记,refresh(){window.__刷=(window.__刷||0)+1}};export const useRouter=()=>器;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/notice-actions$/, 补全动作桩("src/app/(app)/notice-actions.ts", `
    import { 消息类别们, 通知类别 } from '@/lib/enterprise/notice-category';
    // 现判在服务端（notice-live.ts），不打进浏览器包：桩里只把带现判字段的判成要办
    const 消息现况们=async(_me,行们)=>Object.fromEntries(行们.map(r=>[r.id,{态:r.放弃项目||r.驳回客户||(r.静音项目&&!r.已静音)?'要办':'只看'}]));
    import { 静音不算要办 } from '@/lib/enterprise/notice-category';
    import { 通知显示 } from '@/lib/enterprise/notice-display';
    const 记=(x)=>{(window.__调||(window.__调=[])).push(x)};
    const 未=()=>window.__行.filter(r=>!r.read).length;
    export const 读消息页=async(问={})=>{
      记('页:'+JSON.stringify(问));
      // 闸：整页重拉那一份按点的那一刻算好、压住不回（晚到的旧结果）
      const 闸=!问.之后&&window.__闸;
      const 全=window.__行.map(r=>通知显示({...r}));
      const 现况={...静音不算要办(全,await 消息现况们({id:'me'},全)),...(window.__现况||{})};
      const 要办=全.filter(r=>现况[r.id].态==='要办');
      const 看=['要处理','未读','全部',...消息类别们].find(x=>x===问.看)||(要办.length?'要处理':'全部');
      const 条=30*Math.max(1,问.页数||1);
      const 类=消息类别们.find(c=>c===看);
      let 们=看==='要处理'?[]:全.filter(r=>(!类||通知类别(r.kind)===类)&&(看!=='未读'||!r.read));
      if(问.之后) 们=们.slice(们.findIndex(r=>r.id===问.之后)+1);
      const 数=[];for(const r of 全){let n=数.find(x=>x.kind===r.kind);if(!n)数.push(n={kind:r.kind,总:0,未读:0});n.总++;if(!r.read)n.未读++;}
      const 果={看,行们:们.slice(0,条),要办,现况,还有:们.length>条,数};
      if(闸) await 闸;
      return 果;
    };
    export const 读通知动静=async()=>({未读:未(),最新:0});
    export const 读未读通知数=async()=>未();
    export const 标已读=async(id)=>{记('标:'+id);window.__行=window.__行.map(r=>r.id===id?{...r,read:true}:r);return 未()};
    export const 全部标已读=async()=>{记('全部');window.__行=window.__行.map(r=>({...r,read:true}));return 0};
    export const 不再提醒点评进展=async(p)=>{记('静音:'+p);window.__行=window.__行.map(r=>r.静音项目===p?{...r,已静音:true}:r);return {ok:true}};
    export const 驳回恢复申请=async(...a)=>{记('驳回:'+a.join('|'));if(window.__走网) await fetch('/act',{method:'POST',headers:{'next-action':'x'}});return window.__驳回回||{ok:true}};
  `));
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/app/(app)/projects/[id]/giveup-actions.ts", "export const 放弃线索Action=async(...a)=>{(window.__放弃||(window.__放弃=[])).push(a);return window.__放弃回||{ok:true,接手人:'乙'}};"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import AntdConfig from '@/components/AntdConfig';
    import NoticeBell from '@/components/NoticeBell';
    import { 切换视图Provider } from '@/components/ViewAsContext';
    import MessagesView from '@/app/(app)/messages/MessagesView';
    import { 读消息页 } from '@/app/(app)/notice-actions';
    import { 装取数记录 } from '@/lib/page-fresh';
    window.__装=装取数记录;
    window.__画=async(o)=>{
      window.__行=o.行们;
      const 首=await 读消息页({看:o.看});
      // 晚到（11-26）：layout 不等未读数，初始未读是个 Promise，测试里手动 __给(n) 让它到
      const 初=o.晚?new Promise(r=>{window.__给=r}):o.行们.filter(r=>!r.read).length;
      window.__调=[];
      if(o.闸着) window.__闸=new Promise(f=>{window.__放=f});
      window.__根&&window.__根.unmount();
      (window.__根=createRoot(document.getElementById('root'))).render(<AntdConfig><App><切换视图Provider value={!!o.视图中}><div className="shell">
        {o.width>=768 && <nav className="rail" aria-label="主导航"><div className="rail-top"/><div className="rail-nav"><NoticeBell 初始未读={初}/></div></nav>}
        <main className="main app-content" style={{padding:o.width>=768?'var(--main-pad, 22px 26px)':'12px',flex:1,minWidth:0}}><MessagesView 首={首}/></main>
      </div></切换视图Provider></App></AntdConfig>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 注入的时钟：固定在很远的一天中午，素材按它往前推 */
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(Date.UTC(2000, 4, 15, 4, 0));
const 此刻 = Date.now();
const 前 = (分: number) => new Date(此刻 - 分 * 60_000).toISOString();
type 行 = { id: string; kind: string; title: string; body: string; link: string | null; read: boolean; createdAt: string; 放弃项目?: string; 驳回客户?: string; 静音项目?: string };
const 铃 = (page: Page) => page.locator(".notice-bell");
const 放弃们 = (page: Page) => page.evaluate(() => (window as unknown as { __放弃?: unknown[][] }).__放弃);
const 去过 = (page: Page) => page.evaluate(() => (window as unknown as { __去?: string[] }).__去 ?? []);
const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心";
const 一行 = (id: string, kind: string, 分: number, title: string, body = "", 更多: Partial<行> = {}): 行 => ({ id, kind, title, body, link: `/customers/${id}`, read: false, createdAt: 前(分), ...更多 });

/** 40 条：要办 2（另一条只能「不再提醒」，不算要办）、今天跟进提醒 8、昨天跟进提醒 5、其余各类（重复与合并一条都没有 = 空类） */
function 素材(): 行[] {
  const 们: 行[] = [
    一行("g1", "自动分配", 5, "自动分配给你一条新线索：示例客户甲", "市场同事点的自动分配，轮到了你。请在 30 分钟内跟进。", { 放弃项目: "p1" }),
    一行("r1", "申请恢复", 30, "示例同事申请恢复无效客户：示例客户乙", "理由：客户重新来询价，希望恢复。", { 驳回客户: "c2" }),
    一行("m1", "点评进展", 50, "你点评过的项目有进展：示例项目丙", "新记了一条跟进。", { 静音项目: "p3" }),
    一行("L1", "卡点", 70, `把卡点指给了你：${长}${长}`, `项目「示例二期」· 技术：${长}${长}${长}${长}`),
    一行("a1", "分配", 100, "给你分了一位新客户", "示例客户丁刚分到你名下。", { read: true }),
  ];
  for (let i = 0; i < 8; i++) 们.push(一行(`f${i}`, i % 2 ? "跟进逾期" : "跟进到期", 110 + i, `跟进${i % 2 ? "逾期" : "到期"}：示例客户 ${i + 1}`, "约好回访的时间到了。", { read: i > 5 }));
  for (let i = 0; i < 5; i++) 们.push(一行(`y${i}`, "跟进逾期", 24 * 60 + i, `跟进逾期：示例项目 ${i + 1}`, "超过约定时间还没记跟进。", { read: true }));
  const 别 = ["回收", "将回收", "项目邀请", "交接", "提成", "改价", "设置", "扫库检测"];
  for (let i = 0; 们.length < 40; i++) {
    const k = 别[i % 别.length];
    们.push(一行(`o${i}`, k, (i < 4 ? 24 * 60 + 60 : 3 * 24 * 60) + i, `${k}通知 ${i + 1}：示例事项`, i % 3 ? "一段说明文字，讲清这件事和接下来要做什么。" : "", { read: i % 2 === 0 }));
  }
  return 们;
}

type 项 = { width?: number; 看?: string; 视图中?: boolean; 行们?: 行[]; 晚?: boolean; 闸着?: boolean; /** 不预先把各段都打开，看默认收起 */ 默认段?: boolean; 现在?: number };
async function 打开(o: 项 = {}): Promise<{ page: Page; errors: string[] }> {
  const width = o.width ?? 1440;
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date(o.现在 ?? 此刻));
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ent.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><html><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><body style='margin:0'><div id='root'></div></body></html>" }));
  await page.goto("http://ent.test/messages");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  // 别的用例看的是行本身，三段都记成开着；分段的默认另有用例
  if (!o.默认段) await page.evaluate(() => localStorage.setItem("crm:msg-folds", JSON.stringify({ 今天: true, 本周: true, 更早: true })));
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => Promise<void> }).__画(x), { ...o, width, 行们: o.行们 ?? 素材() });
  await page.locator(".msg-page").waitFor();
  return { page, errors };
}

async function 拍(page: Page, 名: string) {
  if (!process.env.MSG_SHOT) return;
  await page.screenshot({ path: `${process.env.MSG_SHOT}/${名}-玻璃.png` });
  const 标 = await page.addStyleTag({ content: 读样式文件("antd-dark.css") + 读样式文件("dark.css") });
  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${process.env.MSG_SHOT}/${名}-深色.png` });
  await page.evaluate(() => document.documentElement.removeAttribute("data-mode"));
  await 标.evaluate((e) => (e as Element).remove());
}

for (const width of [1440, 390]) {
  it(`出图 ${width}：全部`, async () => {
    const { page, errors } = await 打开({ width, 看: "全部" });
    await page.locator(".msg-row").first().waitFor();
    await 拍(page, String(width));
    if (process.env.MSG_SHOT) {
      await page.screenshot({ path: `${process.env.MSG_SHOT}/查-${width}-整页.png`, fullPage: true });
      const e = await 打开({ width, 行们: [] });
      await 拍(e.page, `查-${width}-空`);
      await e.page.close();
    }
    expect(errors).toEqual([]);
    await page.close();
  });
}

type W = { __行: 行[]; __调: string[]; __现况?: Record<string, { 态: string; 话?: string }>; __去?: string[]; __画: (o: unknown) => Promise<void> };
const 调 = (page: Page) => page.evaluate(() => (window as unknown as W).__调);
const 栏 = (page: Page, 名: string) => page.locator(".msg-cats button", { hasText: new RegExp(`^${名}`) });
const 标题们 = (page: Page) => page.locator(".msg-list .msg-title").allInnerTexts();
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

it("默认停在哪：有要处理的停「要处理」，没有停「全部」；分类只摆有东西的，红数是要处理条数，别的是未读数", async () => {
  const { page, errors } = await 打开();
  expect(await 栏(page, "要处理").getAttribute("aria-current")).toBe("page");
  expect((await 标题们(page)).length).toBe(2);
  expect(await 栏(page, "要处理").locator(".msg-n.is-danger").innerText()).toBe("2");
  const 全 = 素材();
  expect(await 栏(page, "未读").locator(".msg-n").innerText()).toBe(String(全.filter((r) => !r.read).length));
  expect(await 栏(page, "跟进提醒").locator(".msg-n").innerText()).toBe("6");
  expect(await page.locator(".msg-cats button").allInnerTexts()).not.toContain("重复与合并");
  expect(await page.locator(".msg-cats").innerText()).not.toContain("重复与合并");
  expect(errors).toEqual([]); await page.close();
  const 无 = await 打开({ 行们: 素材().slice(4) });
  expect(await 栏(无.page, "全部").getAttribute("aria-current")).toBe("page");
  expect(await 无.page.getByTestId("msg-todo").count()).toBe(0);
  await 栏(无.page, "要处理").click();
  await expect.poll(() => 无.page.locator(".msg-empty").innerText()).toBe("没有要处理的消息");
  await 无.page.close();
});

it("要处理的在最上；同一天的跟进提醒收成一行，点开每条照旧能点，再点收起；收起不改已读；选了「跟进提醒」不收", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  expect((await page.locator(".msg-list section").first().getAttribute("data-testid"))).toBe("msg-todo");
  const 汇 = page.locator(".msg-sum");
  expect(await 汇.allInnerTexts().then((x) => x.map((t) => t.replace(/\s+/g, " ").trim()))).toEqual(["今天有 8 条跟进提醒 展开", "昨天有 5 条跟进提醒 展开"]);
  expect(await page.locator('[data-nid="f0"]').count()).toBe(0);
  await 汇.first().locator("button").click();
  expect(await 汇.first().locator("button").getAttribute("aria-expanded")).toBe("true");
  expect(await page.locator('[data-nid^="f"]').count()).toBe(8);
  expect((await 调(page)).filter((x) => x.startsWith("标"))).toEqual([]);
  await page.locator('[data-nid="f1"] .msg-hit').click();
  await expect.poll(() => 调(page)).toContain("标:f1");
  expect(await page.evaluate(() => (window as unknown as W).__去)).toEqual(["/customers/f1"]);
  await 汇.first().locator("button").click();
  expect(await page.locator('[data-nid="f1"]').count()).toBe(0);
  await 栏(page, "跟进提醒").click();
  await expect.poll(() => page.locator('[data-nid^="f"], [data-nid^="y"]').count()).toBe(13);
  expect(await page.locator(".msg-sum").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("再看 30 条：不重不漏，看完钮收掉", async () => {
  const 行们 = Array.from({ length: 70 }, (_, i) => 一行(`n${i}`, "回收", i + 1, `第 ${i} 条`));
  const { page, errors } = await 打开({ 行们 });
  const ids = () => page.locator(".msg-row").evaluateAll((es) => es.map((e) => e.getAttribute("data-nid")));
  for (const 数 of [30, 60, 70]) {
    await expect.poll(() => ids().then((x) => x.length)).toBe(数);
    if (数 < 70) await page.getByRole("button", { name: "再看 30 条" }).click();
  }
  expect(await ids()).toEqual(行们.map((r) => r.id));
  expect(await page.getByRole("button", { name: "再看 30 条" }).count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("办完当场换成结果话，要处理的红数减一，首页等跟着刷；本页不自己发数据失效事件", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  await page.evaluate(() => window.addEventListener("crm:data-stale", () => { (window as unknown as { __发?: number }).__发 = 1; }));
  await page.getByTestId("notice-reject-restore").click();
  await page.getByRole("button", { name: "驳回申请" }).click();
  await page.getByTestId("notice-reject-done").waitFor();
  expect(await page.getByTestId("notice-reject-restore").count()).toBe(0);
  await expect.poll(() => 栏(page, "要处理").locator(".msg-n").innerText()).toBe("1");
  expect(await page.evaluate(() => (window as unknown as { __刷?: number }).__刷)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __发?: number }).__发)).toBeUndefined();
  // [E-599 二] 不改理由、直接交：提交的是默认理由
  expect((await 调(page)).filter((x) => x.startsWith("驳回"))).toEqual(["驳回:c2|该客户已核实为无效，不予恢复|r1"]);
  expect(errors).toEqual([]); await page.close();
});

it("只能「不再提醒」的行不算要处理：留在按天的清单里，是一句蓝字；点了当场换成结果话", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  expect(await page.getByTestId("msg-todo").locator('[data-nid="m1"]').count()).toBe(0);
  const 钮 = page.locator('[data-nid="m1"]').getByTestId("notice-mute-project");
  expect(await 钮.getAttribute("class")).toContain("ant-btn-link");
  await 钮.click();
  await page.getByTestId("notice-mute-done").waitFor();
  expect(await 钮.count()).toBe(0);
  expect(await 栏(page, "要处理").locator(".msg-n").innerText()).toBe("2");
  expect(errors).toEqual([]); await page.close();
});

it("电脑上行内钮 28～32 高；时间同一条右边线；图标、标题、时间同一中线；清单铺满纸宽", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  const 高 = await page.locator(".msg-act .ant-btn").evaluateAll((es) => es.map((e) => e.getBoundingClientRect().height));
  expect(高.length).toBe(3);
  for (const h of 高) expect(h).toBe(28);
  // 危险钮只红字，描边和别的一样淡
  const 边 = await page.locator(".msg-act .ant-btn:not(.msg-mute)").evaluateAll((es) => [...new Set(es.map((e) => getComputedStyle(e).borderTopColor))]);
  expect(边).toHaveLength(1);
  const 右 = await page.locator(".msg-when").evaluateAll((es) => [...new Set(es.map((e) => Math.round(e.getBoundingClientRect().right)))]);
  expect(右).toHaveLength(1);
  const 偏详 = await page.locator(".msg-row").evaluateAll((es) => es.slice(0, 30).map((e) => [".kit-row-ic", ".msg-title", ".msg-when"].map((s) => { const r = e.querySelector(s)!.getBoundingClientRect(); return `${s}:${r.top}/${r.height}`; }).join(" ")));
  const 偏 = await page.locator(".msg-row").evaluateAll((es) => es.map((e) => {
    const 中 = (s: string) => { const r = e.querySelector(s)!.getBoundingClientRect(); return r.top + Math.min(r.height, 24) / 2; };
    return Math.max(Math.abs(中(".kit-row-ic") - 中(".msg-title")), Math.abs(中(".msg-when") - 中(".msg-title")));
  }));
  expect(Math.max(...偏), 偏详.join("\n")).toBeLessThanOrEqual(1);
  const 缝 = await page.locator(".msg-paper").evaluate((p) => { const a = p.getBoundingClientRect(), b = p.querySelector(".kit-rows")!.getBoundingClientRect(); return [b.left - a.left, a.right - b.right]; });
  expect(Math.abs(缝[0] - 缝[1])).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]); await page.close();
});

it("别处办完：收到数据失效事件静默重拉，要处理少一条、行上出结果话，展开和滚动位置不动", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  await page.locator(".msg-sum button").first().click();
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__行 = w.__行.map((r) => (r.id === "g1" ? { ...r, 放弃项目: undefined, read: true } : r));
    w.__现况 = { g1: { 态: "已办", 话: "已豁免" } };
    window.dispatchEvent(new Event("crm:data-stale"));
  });
  await expect.poll(() => 栏(page, "要处理").locator(".msg-n").innerText()).toBe("1");
  // 办结话写在原来钮的位置（原来在时间旁）
  expect(await page.locator('[data-nid="g1"] .msg-done').innerText()).toBe("已豁免");
  expect(await page.locator('[data-nid="g1"] [data-testid="notice-giveup"]').count()).toBe(0);
  expect(await page.locator(".msg-sum button").first().getAttribute("aria-expanded")).toBe("true");
  expect(await page.evaluate(() => window.scrollY)).toBe(300);
  expect(errors).toEqual([]); await page.close();
});

for (const width of [390, 1440]) {
  it(`${width}：别处办完 / 本页办完，结果话写在原来钮的位置，这一行不变高、下一条不挪`, async () => {
    const { page, errors } = await 打开({ width, 看: "要处理" });
    const 量 = async () => [(await page.locator('[data-nid="g1"]').boundingBox())!.height, (await page.locator('[data-nid="r1"]').boundingBox())!.height];
    const 原 = await 量();
    // 本页办：驳回
    await page.getByTestId("notice-reject-restore").click();
    await page.getByRole("button", { name: "驳回申请" }).click();
    await page.getByTestId("notice-reject-done").waitFor();
    expect((await 量())[1]).toBe(原[1]);
    // 别处办：服务端不再给放弃字段、现况转已办；「要处理」里这一行会收走，换到「全部」的按天清单里看
    await 栏(page, "全部").click();
    await page.locator('[data-nid="g1"] [data-testid="notice-giveup"]').waitFor();
    const 前高 = (await 量())[0];
    await page.evaluate(() => {
      const w = window as unknown as W;
      w.__行 = w.__行.map((r) => (r.id === "g1" ? { ...r, 放弃项目: undefined, read: true } : r));
      w.__现况 = { g1: { 态: "已办", 话: "已豁免，转给了示例同事" } };
      window.dispatchEvent(new Event("crm:data-stale"));
    });
    await page.locator('[data-nid="g1"] [data-testid="notice-done"]').waitFor();
    expect((await 量())[0]).toBe(前高);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  });
}

type 窗 = { __调: string[]; __闸?: Promise<void>; __放?: () => void; __走网?: boolean; __装: () => void };
const 拉过 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__调.filter((x) => x.startsWith("页:")));

it("办一个动作（服务端动作回包说改过数据）：消息只重拉一次", async () => {
  const { page, errors } = await 打开({ 看: "要处理" });
  await page.route("http://ent.test/act", (r) => r.fulfill({ headers: { "x-action-revalidated": "1" }, body: "" }));
  await page.waitForTimeout(300); // 进页那次静默重拉先过去
  await page.evaluate(() => { const w = window as unknown as 窗; w.__装(); w.__走网 = true; w.__调 = []; });
  await page.getByTestId("notice-reject-restore").click();
  await page.getByRole("button", { name: "驳回申请" }).click();
  await page.getByTestId("notice-reject-done").waitFor();
  await expect.poll(async () => (await 拉过(page)).length).toBe(1);
  await page.waitForTimeout(500);
  expect(await 拉过(page)).toHaveLength(1);
  expect(errors).toEqual([]); await page.close();
});

it("重拉晚到：路上点了「再看 30 条」，按新页数重拉，刚翻出的行不被收走", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  await page.waitForTimeout(300);
  const 行们 = page.locator(".msg-row[data-nid]");
  const 首屏 = await 行们.count();
  await page.evaluate(() => {
    const w = window as unknown as 窗;
    w.__调 = [];
    w.__闸 = new Promise<void>((r) => { w.__放 = r; });
    window.dispatchEvent(new Event("crm:data-stale"));
  });
  await expect.poll(async () => (await 拉过(page)).length).toBe(1);
  await page.getByText("再看 30 条").click();
  await expect.poll(() => page.getByText("再看 30 条").count()).toBe(0);
  const 翻后 = await 行们.count();
  expect(翻后).toBeGreaterThan(首屏);
  await page.evaluate(() => { const w = window as unknown as 窗; w.__闸 = undefined; w.__放!(); });
  await expect.poll(async () => (await 拉过(page)).at(-1)).toContain('"页数":2');
  await page.waitForTimeout(300);
  expect(await 行们.count()).toBe(翻后);
  expect(errors).toEqual([]); await page.close();
});

it("点进去再回来：分类、展开、滚动位置还在", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  await page.locator(".msg-sum button").first().click();
  await page.locator('[data-nid="f3"] .msg-hit').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 250));
  await page.locator('[data-nid="f3"] .msg-hit').evaluate((e) => (e as HTMLElement).click());
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    const w = window as unknown as W;
    return w.__画({ 行们: w.__行, 看: "全部", width: 1440 });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(250);
  expect(await page.locator(".msg-sum button").first().getAttribute("aria-expanded")).toBe("true");
  expect(errors).toEqual([]); await page.close();
});

it("看别人时只看不动手：没有豁免 / 驳回 / 静音 / 全部已读，点一条不标已读、照样能去", async () => {
  const { page, errors } = await 打开({ 看: "全部", 视图中: true });
  for (const id of ["notice-giveup", "notice-reject-restore", "notice-mute-project"]) expect(await page.getByTestId(id).count()).toBe(0);
  expect(await page.getByRole("button", { name: "全部已读" }).count()).toBe(0);
  await page.locator('[data-nid="L1"] .msg-hit').click();
  expect(await page.evaluate(() => (window as unknown as W).__去)).toEqual(["/customers/L1"]);
  expect((await 调(page)).filter((x) => x.startsWith("标"))).toEqual([]);
  expect(errors).toEqual([]); await page.close();
});

for (const width of [375, 390, 1024, 1280, 1440]) {
  it(`${width}：不横滚${width < 768 ? "，钮和行都不矮于 44" : "，时间整段露出、页头一行"}`, async () => {
    const { page, errors } = await 打开({ width, 看: "全部" });
    expect(await 不横滚(page)).toBe(true);
    // 超长标题不把时间挤掉、不折行
    const 时 = await page.locator(".msg-when").evaluateAll((es) => es.filter((e) => { const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.height > 26 || r.right > innerWidth; }).length);
    expect(时).toBe(0);
    expect((await page.locator(".msg-bar").boundingBox())!.height).toBeLessThanOrEqual(48);
    if (width < 768) {
      const 矮 = await page.locator(".msg-page button, .msg-row").evaluateAll((es) => es
        // 标题那颗的热区由 ::after 铺满整行，量行
        // 行内钮看得见的只有 32，热区另量
        .filter((e) => !e.classList.contains("msg-hit") && !e.closest(".msg-act") && e.getClientRects().length > 0)
        .map((e) => ({ 字: (e.textContent || "").slice(0, 12), 高: e.getBoundingClientRect().height })).filter((x) => x.高 < 44));
      expect(矮).toEqual([]);
      for (const 钮 of await page.locator(".msg-act .ant-btn").all()) {
        await 钮.scrollIntoViewIfNeeded();
        expect(await 钮.evaluate((e) => {
          const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          // 中心上下各 21 仍点在这颗上 = 热区够 44
          return { 高: r.height, 中: [-21, 21].every((d) => e.contains(document.elementFromPoint(x, y + d))) };
        })).toEqual({ 高: 32, 中: true });
      }
    }
    await page.locator(".msg-sum button").first().click();
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  });
}

it("点一条：标已读、左栏红数减一、跳到链接；已读的再点不再标、照样去", async () => {
  const { page, errors } = await 打开({ 行们: [一行("n1", "卡点", 1, "指给你的卡点"), 一行("n2", "交接", 2, "确认接手了 3 位客户", "", { read: true })] });
  expect(await 铃(page).getAttribute("aria-label")).toBe("消息，1 条未读");
  expect(await page.locator('[data-nid="n1"] .msg-hit').getAttribute("aria-label")).toBe("未读，指给你的卡点");
  await page.locator('[data-nid="n1"] .msg-hit').click();
  await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息");
  await page.locator('[data-nid="n2"] .msg-hit').click();
  expect(await 去过(page)).toEqual(["/customers/n1", "/customers/n2"]);
  expect((await 调(page)).filter((x) => x.startsWith("标"))).toEqual(["标:n1"]);
  expect(errors).toEqual([]); await page.close();
});

it("全部已读：红数没了、按钮变灰、蓝点没了（未读才有蓝点）", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  const 点色 = (id: string) => page.locator(`[data-nid="${id}"] .msg-dot`).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await 点色("L1")).not.toBe("rgba(0, 0, 0, 0)");
  expect(await 点色("a1")).toBe("rgba(0, 0, 0, 0)");
  const 全 = page.getByRole("button", { name: "全部已读" });
  await 全.click();
  await expect.poll(() => page.locator(".msg-row.unread").count()).toBe(0);
  await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息");
  expect(await page.locator(".notice-count").count()).toBe(0);
  expect(await 全.isDisabled()).toBe(true);
  // 减弱动效下仍有 0.01ms 的过渡（10-feel.css），颜色下一帧才落定
  await expect.poll(() => 点色("L1")).toBe("rgba(0, 0, 0, 0)");
  expect((await 调(page)).filter((x) => x === "全部")).toEqual(["全部"]);
  expect(errors).toEqual([]); await page.close();
});

it("一条消息都没有：写「还没有消息」，全部已读是灰的，左栏没有红数", async () => {
  const { page, errors } = await 打开({ 行们: [] });
  expect(await page.locator(".msg-empty").innerText()).toBe("还没有消息");
  expect(await page.getByRole("button", { name: "全部已读" }).isDisabled()).toBe(true);
  expect(await 铃(page).getAttribute("aria-label")).toBe("消息");
  expect(await page.locator(".notice-count").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("初始未读晚到（11-26 layout 不等这个数）：「消息」行先出、不带数；数到了只多出那个数，行不挪位置；之后在本页读一条照减", async () => {
  // 压住消息页自己那次重拉：它也会报未读数，先回来就看不到「没数时不带数」了
  const { page, errors } = await 打开({ 晚: true, 闸着: true, 行们: [一行("n1", "卡点", 1, "卡点一"), 一行("n2", "卡点", 2, "卡点二")] });
  expect(await 铃(page).getAttribute("aria-label")).toBe("消息");
  expect(await page.locator(".notice-count").count()).toBe(0);
  const 原位 = await 铃(page).boundingBox();
  await page.evaluate(() => (window as unknown as { __给: (n: number) => void }).__给(2));
  await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，2 条未读");
  await page.evaluate(() => { const w = window as unknown as 窗; w.__闸 = undefined; w.__放!(); });
  expect(await 铃(page).boundingBox()).toEqual(原位);
  await page.locator('[data-nid="n1"] .msg-hit').click();
  await expect.poll(() => 铃(page).getAttribute("aria-label")).toBe("消息，1 条未读");
  expect(errors).toEqual([]); await page.close();
});

for (const width of [1440, 390]) {
  it(`[11-21] ${width}：此刻能放弃的那条多一颗「豁免」，原地弹框（标已读、不跳页），交了换成结果话、留在消息页刷一次；放弃不了的没有这颗`, async () => {
    const { page, errors } = await 打开({ width, 行们: [
      一行("g1", "自动分配", 0, "自动分配给你一条新线索：甲", "", { link: "/projects/p9?giveup=1", 放弃项目: "p9" }),
      一行("g2", "超时未跟进", 5, "超时未跟进：华东二期", "接手已满 1 小时还没记有效沟通", { link: "/projects/p8?giveup=1" }),
    ], 看: "全部" });
    const 键 = page.getByTestId("notice-giveup");
    expect(await 键.count()).toBe(1);
    expect((await 键.innerText()).replace(/\s/g, "")).toBe("豁免");
    await 键.click();
    const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
    await 框.waitFor();
    expect(await 去过(page)).toEqual([]);
    await expect.poll(() => 调(page)).toContain("标:g1");
    await expect.poll(async () => { const b = (await 框.boundingBox())!; return b.x >= 0 && b.x + b.width <= width; }).toBe(true);
    await 框.getByText("忙不过来", { exact: true }).click();
    await 框.getByRole("button", { name: "确认豁免" }).click();
    await page.getByTestId("notice-giveup-done").waitFor();
    expect(await page.getByTestId("notice-giveup-done").innerText()).toBe("已豁免，转给了 乙");
    expect(await 键.count()).toBe(0);
    expect(await 放弃们(page)).toEqual([["p9", "忙不过来", ""]]);
    // [11-21 审查] 人停在消息页、不在那个项目上：不跳项目列表，只刷新
    expect(await 去过(page)).toEqual([]);
    expect(await page.evaluate(() => (window as unknown as { __刷?: number }).__刷)).toBe(1);
    // 点条目本身：去不带参数的地址
    await page.locator('[data-nid="g2"] .msg-hit').click();
    expect(await 去过(page)).toEqual(["/projects/p8"]);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  });
}

it("[11-21] 放弃没成：错误写在框里，按钮还在；「去判无效」去项目页", async () => {
  const { page, errors } = await 打开({ width: 390, 看: "全部", 行们: [一行("g1", "分配", 0, "分配给你一条新线索：华东", "", { link: "/projects/p9?giveup=1", 放弃项目: "p9", read: true })] });
  await page.evaluate(() => { (window as unknown as { __放弃回: unknown }).__放弃回 = { ok: false, error: "这条转不出去：本线其他人都不能接" }; });
  await page.getByTestId("notice-giveup").click();
  const 框 = page.getByRole("dialog", { name: "豁免这条线索" });
  await 框.getByText("外出", { exact: true }).click();
  await 框.getByRole("button", { name: "确认豁免" }).click();
  await 框.getByTestId("proj-giveup-error").waitFor();
  expect(await 框.getByTestId("proj-giveup-error").innerText()).toContain("转不出去");
  await 框.getByTestId("proj-giveup-to-invalid").click();
  expect(await 去过(page)).toEqual(["/projects/p9"]);
  expect(await page.getByTestId("notice-giveup").count()).toBe(1);
  expect(errors).toEqual([]); await page.close();
});

const 申请 = (id: string, 谁: string, 客: string, 分: number, 更多: Partial<行> = {}) => 一行(id, "申请恢复", 分, `${谁} 申请恢复无效客户：甲`, "", { link: `/customers/${客}`, 驳回客户: 客, ...更多 });

for (const width of [1440, 390]) {
  it(`[E-599 二] ${width}：有 驳回客户 才有「驳回」键；理由预选可改、必填；没成写在框里；交了换成已驳回`, async () => {
    const { page, errors } = await 打开({ width, 看: "全部", 行们: [申请("r1", "小销", "c1", 0), 申请("r2", "小另", "c2", 1, { 驳回客户: undefined })] });
    const 键 = page.getByTestId("notice-reject-restore");
    expect(await 键.count()).toBe(1);
    await 键.click();
    const 框 = page.getByRole("dialog", { name: "驳回这条恢复申请" });
    await 框.waitFor();
    await expect.poll(async () => { const b = (await 框.boundingBox())!; return b.x >= 0 && b.x + b.width <= width; }).toBe(true);
    expect(await 框.getByRole("radio", { name: "该客户已核实为无效，不予恢复" }).getAttribute("aria-checked")).toBe("true");
    await 框.getByRole("radio", { name: "其他" }).click();
    expect(await 框.getByRole("button", { name: "驳回申请" }).isDisabled()).toBe(true);
    await 框.getByPlaceholder("具体是什么（必填）").fill("资料对不上");
    await page.evaluate(() => { (window as unknown as { __驳回回: unknown }).__驳回回 = { ok: false, error: "这个客户已经恢复了，不能再驳回申请" }; });
    await 框.getByRole("button", { name: "驳回申请" }).click();
    await 框.getByRole("alert").waitFor();
    expect(await 框.getByRole("alert").innerText()).toContain("已经恢复了");
    await page.evaluate(() => { Reflect.deleteProperty(window, "__驳回回"); });
    await 框.getByRole("button", { name: "驳回申请" }).click();
    await page.getByTestId("notice-reject-done").waitFor();
    expect(await 键.count()).toBe(0);
    expect((await 调(page)).filter((x) => x.startsWith("驳回"))).toEqual(["驳回:c1|其他：资料对不上|r1", "驳回:c1|其他：资料对不上|r1"]);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]); await page.close();
  });
}

it("[T-0856] 驳回过一次后，同一客户又来新申请：新的那条有「驳回」键、不显示上次的「已驳回」", async () => {
  const { page, errors } = await 打开({ 看: "全部", 行们: [申请("r1", "小销", "c1", 5, { read: true }), 申请("r0", "小另", "c1", 6, { read: true })] });
  await page.getByTestId("notice-reject-restore").first().click();
  await page.getByRole("dialog", { name: "驳回这条恢复申请" }).getByRole("button", { name: "驳回申请" }).click();
  // 驳回按客户办结：当时在场的两条都换成已驳回
  await expect.poll(() => page.getByTestId("notice-reject-done").count()).toBe(2);
  await page.evaluate((x) => {
    const w = window as unknown as W;
    w.__行 = [x, ...w.__行.map((r) => ({ ...r, 驳回客户: undefined }))];
    window.dispatchEvent(new Event("crm:data-stale"));
  }, 申请("r2", "小另", "c1", 0));
  await expect.poll(() => page.locator(".msg-row").count()).toBe(3);
  await expect.poll(() => page.getByTestId("notice-reject-restore").count()).toBe(1);
  expect(await page.locator('[data-nid="r2"] [data-testid="notice-reject-restore"]').count()).toBe(1);
  expect(await page.locator('[data-nid="r2"] [data-testid="notice-reject-done"]').count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("[12-06] 库里残留的「挂靠」kind 和旧文案：整页不出现「挂靠」，归在「重复与合并」；非挂靠种类正文里的「挂靠」原样显示", async () => {
  const { page, errors } = await 打开({ 看: "全部", 行们: [
    一行("g1", "挂靠", 60 * 24 * 3, "挂靠申请的审批人已停用，转给你审批：客户「甲」", "李四 申请挂靠 张三 负责的这位客户，原审批人已停用。到「挂靠申请」里批准或拒绝", { link: "/projects/attach" }),
    一行("g2", "挂靠", 5, "查看申请已批准：客户「乙」", "张三 批准了。客户负责人不变", { link: "/projects/attach", read: true }),
  ] });
  expect(await page.locator("body").innerText()).toContain("申请查看 张三 负责的这位客户");
  expect(await page.locator("body").innerHTML()).not.toContain("挂靠");
  expect(await 栏(page, "重复与合并").count()).toBe(1);
  await page.close();
  const 别 = await 打开({ 看: "全部", 行们: [一行("n1", "跟进到期", 5, "资质挂靠客户待跟进", "客户在问车辆挂靠的事")] });
  const 页 = await 别.page.locator(".msg-list").innerText();
  expect(页).toContain("资质挂靠客户待跟进");
  expect(页).toContain("车辆挂靠的事");
  expect([...errors, ...别.errors]).toEqual([]); await 别.page.close();
});

for (const width of [1024, 1280]) {
  it(`${width}：「展开全文」按真被截断才给：放得下的不给（含超 50 字但两行放得下的）、放不下的给；窄一点放不下了重量就出现（1216A-75）`, async () => {
    const { page, errors } = await 打开({ width, 看: "全部", 行们: [
      一行("S", "卡点", 2, "放得下", "order 2024 follow up customer sample shipped via express today"),
      一行("M", "卡点", 3, "放不下", "展会上又聊了一次，客户想先看样机再定。".repeat(20)),
    ] });
    const 有展开 = () => page.locator(".msg-row").evaluateAll((l) => l.map((x) => !!x.querySelector(".msg-more")));
    await expect.poll(有展开).toEqual([false, true]);
    expect(await page.locator(".msg-body").first().evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    await page.addStyleTag({ content: ".msg-text { max-width: 150px !important; }" });
    await expect.poll(有展开).toEqual([true, true]);
    expect(errors).toEqual([]); await page.close();
  });
}

for (const width of [390, 1024, 1280, 1366]) {
  it(`${width}：正文 1200 字只两行，「展开全文」原地看全文、不跳页不标已读；短的不给展开（11-03 B6-6）`, async () => {
    const 千字 = "展会上又聊了一次，客户想先看样机再定。".repeat(64).slice(0, 1200);
    const { page, errors } = await 打开({ width, 看: "全部", 行们: [一行("L", "撞号", 3, `同号又录了一次：${长}`, 千字), 一行("s", "卡点", 4, "短的", "一句话")] });
    const 正文 = page.locator(".msg-body").first();
    const 行高 = await 正文.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.6);
    expect((await 正文.boundingBox())!.height).toBeLessThanOrEqual(行高 * 2 + 2);
    expect(await page.getByRole("button", { name: "展开全文" }).count()).toBe(1);
    await page.getByRole("button", { name: "展开全文" }).click();
    const 全 = page.locator(".msg-body.full");
    await 全.waitFor();
    expect((await 全.innerText()).length).toBe(1200);
    expect((await 全.boundingBox())!.height).toBeGreaterThan(行高 * 3);
    expect(await 去过(page)).toEqual([]);
    expect((await 调(page)).filter((x) => x.startsWith("标"))).toEqual([]);
    expect(await 不横滚(page)).toBe(true);
    const 收 = page.getByRole("button", { name: "收起" });
    expect(await 收.getAttribute("aria-expanded")).toBe("true");
    await 收.click();
    await expect.poll(() => 全.count()).toBe(0);
    expect(errors).toEqual([]); await page.close();
  });
}

it("深色：消息标题是浅色字", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  await page.addStyleTag({ content: 读样式文件("antd-dark.css") + 读样式文件("dark.css") });
  await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  await expect.poll(() => page.locator('[data-nid="L1"] .msg-title').evaluate((e) => { const [r, g, b] = getComputedStyle(e).color.match(/\d+/g)!.map(Number); return (r * 299 + g * 587 + b * 114) / 1000; })).toBeGreaterThan(180);
  expect(errors).toEqual([]); await page.close();
});

const 天 = 24 * 60;
/** 此刻是周一；往后两天是周三，才分得出「本周」 */
const 周三 = 此刻 + 2 * 天 * 60_000;
const 段行 = (id: string, 几天前: number, 更多: Partial<行> = {}): 行 => 一行(id, "分配", 几天前 * 天 - 2 * 天 + 10, `给你分了一位新客户 ${id}`, "示例正文。", 更多);
const 段头们 = (page: Page) => page.locator(".msg-seg-h").evaluateAll((es) => es.map((e) => `${e.querySelector(".msg-seg-t")!.textContent} ${e.querySelector(".msg-seg-n")!.textContent} ${e.getAttribute("aria-expanded") === "true" ? "开" : "收"}`));

it("按 今天 / 本周 / 更早 分段（周一起算）：更早默认收起；收没收起记得住；空段不摆", async () => {
  const 行们 = [段行("t1", 0), 段行("w1", 1), 段行("w2", 2), 段行("e1", 3), 段行("e2", 9)];
  const { page, errors } = await 打开({ 看: "全部", 行们, 默认段: true, 现在: 周三 });
  expect(await 段头们(page)).toEqual(["今天 1 开", "本周 2 开", "更早 2 收"]);
  expect(await page.locator('[data-nid="e1"]').count()).toBe(0);
  await page.getByRole("button", { name: /^更早/ }).click();
  await page.getByRole("button", { name: /^本周/ }).click();
  expect(await page.locator('[data-nid="e1"]').count()).toBe(1);
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => Promise<void> }).__画(x), { 看: "全部", width: 1440, 行们 });
  await expect.poll(() => 段头们(page)).toEqual(["今天 1 开", "本周 2 收", "更早 2 开"]);
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => Promise<void> }).__画(x), { 看: "全部", width: 1440, 行们: [段行("t1", 0)] });
  await expect.poll(() => 段头们(page)).toEqual(["今天 1 开"]);
  expect(errors).toEqual([]); await page.close();
});

it("更早里有要处理的就展开；「要处理」只有一段也摆段头", async () => {
  const 行们 = [段行("g9", 9, { 放弃项目: "p9" }), 段行("e1", 3)];
  const { page, errors } = await 打开({ 看: "要处理", 行们, 默认段: true, 现在: 周三 });
  expect(await 段头们(page)).toEqual(["更早 1 开"]);
  await 栏(page, "线索分配").count();
  await 栏(page, "协作交接").count();
  await page.locator(".msg-cats button", { hasText: /^未读/ }).click();
  await expect.poll(() => 段头们(page)).toEqual(["更早 2 开"]);
  expect(errors).toEqual([]); await page.close();
});

it("版式：分类项照导航项高 40、离栏边 10、字再缩 12；标题和图标左对齐；段卡内条缩 8、条内上下 12、条间 4、段间 16", async () => {
  const { page, errors } = await 打开({ 看: "全部", 行们: [段行("t1", 0), 段行("t2", 0), 段行("w1", 1)], 现在: 周三 });
  const 量 = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const css = (s: string) => getComputedStyle(document.querySelector(s)!);
    const 栏 = r(".msg-side"), 项 = r(".msg-cats .set-nav-i.on"), 卡 = [...document.querySelectorAll(".msg-seg")].map((e) => e.getBoundingClientRect());
    const 条 = [...document.querySelector(".msg-seg .kit-rows")!.children].map((e) => e.getBoundingClientRect());
    const 纸 = r(".msg-paper");
    return {
      项左: 项.left - 栏.left, 项右: 栏.right - 项.right, 项高: 项.height, 项内: css(".msg-cats .set-nav-i.on").paddingLeft, 题左: r(".msg-side h1").left - 栏.left,
      条左: 条[0].left - 卡[0].left, 条右: 卡[0].right - 条[0].right, 条内: css(".msg-row").paddingTop, 条缝: 条[1].top - 条[0].bottom,
      段缝: 卡[1].top - 卡[0].bottom, 纸左: 卡[0].left - 纸.left, 纸右: 纸.right - 卡[0].right, 组名: document.querySelector(".msg-cats .rail-fav-h")!.textContent,
    };
  });
  expect(量).toEqual({ 项左: 10, 项右: 10, 项高: 40, 项内: "12px", 题左: 22, 条左: 9, 条右: 9, 条内: "12px", 条缝: 4, 段缝: 16, 纸左: 16, 纸右: 16, 组名: "按类型" });
  expect(errors).toEqual([]); await page.close();
});

it("分类栏照左侧导航：图标左边线、字左边线各一条直线，数字右边线一条；要处理是红底圆标", async () => {
  const { page, errors } = await 打开({ 看: "全部" });
  const 量 = await page.evaluate(() => {
    const 项 = [...document.querySelectorAll<HTMLElement>(".msg-cats .set-nav-i")];
    const 一条 = (s: string, 边: "left" | "right") => { const v = 项.flatMap((e) => { const x = e.querySelector(s); return x ? [x.getBoundingClientRect()[边] - e.getBoundingClientRect().left] : []; }); return Math.max(...v) - Math.min(...v) <= 1; };
    const 红 = getComputedStyle(document.querySelector(".msg-cats .msg-n.is-danger")!);
    const 字 = getComputedStyle(项[1].querySelector("span:not(.anticon)")!);
    return { 图标齐: 项.every((e) => e.querySelector(".anticon")) && 一条(".anticon", "left"), 字齐: 一条("span:not(.anticon, .msg-n)", "left"), 数齐: 一条(".msg-n", "right"), 红底: 红.backgroundColor !== "rgba(0, 0, 0, 0)", 字号: 字.fontSize };
  });
  expect(量).toEqual({ 图标齐: true, 字齐: true, 数齐: true, 红底: true, 字号: "15px" });
  expect(errors).toEqual([]); await page.close();
});
