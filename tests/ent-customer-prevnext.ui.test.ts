/**
 * 客户详情「上一条 / 下一条」（E-332，customers/[id]/CustomerStep.tsx）：真组件 + globals.css，GET /api/customers/adjacent 换成 fetch 桩。
 * 钉的是：
 *   - 从客户列表点进来：「← 回到客户列表」那一行右端两颗箭头，链到相邻两位；问服务端时带的是记住的那张列表地址和这一位的页码
 *   - 第一条「上一条」灰着、最后一条「下一条」灰着（disabled，读屏念「已是第一条 / 已是最后一条」）
 *   - 点箭头记下换到的那位在第几页（到了那边、刷新都认）
 *   - 没有列表上下文（直接开链接）、服务端说不在那一页：不摆
 *   - 按箭头换了人、新结果没到：上一位的两颗留着灰着，反方向那颗先摆成上一位；新结果到了才换；连点只用最后一次（上一次 abort）
 *   - 服务端出错：收起，warn 一行（客户 id + 状态码）；abort 的不报
 *   - 游标的收尾（审查 A1 / A2，按真页面那样换人重挂）：到站后经直接链接回到路过的某位，相邻按当前这位重算；
 *     连点到一半离开详情、再开别的客户，不执行旧排队；换了登录人，排着的不走、游标作废
 *   - 手机 390：放得下、不横滚、点击区 36；并入提示同在这一行时箭头紧跟在它后面；电脑各档宽也不横滚
 * 顺序、可见范围的服务端那半见 tests/ent-customer-prevnext.test.ts
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "customer-prevnext", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,replace,scroll,onClick,...p}){return <a href={href} data-replace={replace?'1':undefined} onClick={e=>{e.preventDefault();onClick?.(e);window.__到?.(href)}} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(href){window.__到?.(href)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import BackToList from '@/components/BackToList';import CustomerStep from '@/app/(app)/customers/[id]/CustomerStep';
    import {记地址,记进入,设列表主人} from '@/lib/list-return';
    const w=window;
    // 换人：像点了 Link 那样改地址、报给 记进入，再换 customerId。
    // __重挂：像真页面那样按 customerId 重挂（RecordView key = 客户 id）；__离开(href) 卸掉详情去别的页，__开(href) 再开一位；__重开() 同一位原地重挂
    function 详情(){
      const [id,set]=React.useState(location.pathname.split('/').pop());
      const [在,set在]=React.useState(true);
      const [次,set次]=React.useState(0);
      React.useEffect(()=>{
        const 去=(href)=>{ history.replaceState(null,'',href); 记进入(href); };
        w.__到=(href)=>{ 去(href); set(href.split('/').pop()); };
        w.__离开=(href)=>{ 去(href); set在(false); };
        w.__开=(href)=>{ 去(href); set(href.split('/').pop()); set在(true); };
        w.__重开=()=>set次((n)=>n+1);
      },[]);
      return 在 ? <CustomerStep key={w.__重挂 ? id + ':' + 次 : undefined} customerId={id} /> : null;
    }
    w.__设主人 = 设列表主人;
    if (w.__主人) 设列表主人(w.__主人);
    if (w.__列表) 记地址('客户', w.__列表);
    if (w.__从) 记进入(w.__从);
    记进入(location.pathname);
    createRoot(document.getElementById('root')).render(
      <BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <div className="rec-page ui-v2">
          <div className="back-to-list-row">
            <BackToList />
            {w.__并入 && <span className="mrg-landed" data-testid="merged-note"><span className="mrg-landed-t">{w.__并入}</span></span>}
            <详情 />
          </div>
        </div>
      </BusinessProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 设 = { id?: string; 从?: string; 列表?: string; 邻?: unknown; 并入?: string; 宽?: number; 预存?: string; 错?: number; 手动?: boolean; 重挂?: boolean; 链长?: number; 主人?: string };
async function 开(设: 设): Promise<{ page: Page; errors: string[]; warns: string[] }> {
  const 宽 = 设.宽 ?? 1280;
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  const warns: string[] = []; page.on("console", (m) => { if (m.type() === "warning") warns.push(m.text()); });
  await page.route("http://step.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto(`http://step.test/customers/${设.id ?? "c2"}`);
  await page.evaluate((s) => {
    const w = window as unknown as Record<string, unknown>;
    w.__从 = s.从; w.__列表 = s.列表; w.__邻 = s.邻; w.__并入 = s.并入; w.__错 = s.错; w.__手动 = s.手动; w.__重挂 = s.重挂; w.__主人 = s.主人;
    // 链长：c1…cN 一条直链，平时按这位立刻回它的上下两位（不用 __邻）
    const 链 = (id: string) => { const i = Number(id.slice(1)), n = s.链长!; return { 上: i > 1 ? { id: `c${i - 1}`, page: 1 } : null, 下: i < n ? { id: `c${i + 1}`, page: 1 } : null }; };
    if (s.预存) sessionStorage.setItem("crm:list-return-nav:v1", s.预存);
    /*
      fetch 桩（GET /api/customers/adjacent）：__问 记 [{href, page}, id]；平时按 __邻 立刻回（__错 = 状态码就回那个错），
      __手动 时挂起放进 __待，测试自己 收(邻) / 看 弃了没有；abort 时照浏览器那样以 AbortError 拒掉
    */
    type 待 = { id: string; 收: (邻: unknown) => void; 弃: () => boolean };
    const 列 = (w.__待 = [] as 待[]);
    const 答 = (邻: unknown) => new Response(JSON.stringify(邻 ?? null), { status: 200, headers: { "content-type": "application/json" } });
    w.fetch = (url: string, init?: RequestInit) => {
      const q = new URL(url, location.href).searchParams;
      const id = q.get("id")!;
      ((w.__问 as unknown[][]) ||= []).push([{ href: q.get("href"), page: Number(q.get("page")) }, id]);
      if (w.__错) return Promise.resolve(new Response("x", { status: w.__错 as number }));
      if (!w.__手动) return Promise.resolve(答(s.链长 ? 链(id) : w.__邻));
      return new Promise((res, rej) => {
        init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
        列.push({ id, 收: (邻) => res(答(邻)), 弃: () => !!init?.signal?.aborted });
      });
    };
  }, 设);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ content: 宽 >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:12px 16px}" });
  await page.addScriptTag({ content: bundle });
  await page.locator("[data-testid=back-to-list]").waitFor();
  return { page, errors, warns };
}
const 中间 = { 上: { id: "c1", page: 2 }, 下: { id: "c3", page: 3 } };
const 横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

it("从客户列表（第 2 页、按等级排）进来：两颗箭头链到相邻两位；问的是那张列表地址和第 2 页；点「下一条」记下换到的那位在第 3 页", async () => {
  const { page, errors } = await 开({ 从: "/customers", 列表: "/customers?sort=level-desc&page=2", 邻: 中间 });
  const 上 = page.getByTestId("rec-step-prev"), 下 = page.getByTestId("rec-step-next");
  await 下.waitFor();
  expect(await 上.evaluate((a) => ({ tag: a.tagName, href: a.getAttribute("href"), 名: a.getAttribute("aria-label"), 换: a.getAttribute("data-replace") }))).toEqual({ tag: "A", href: "/customers/c1", 名: "上一条客户", 换: "1" });
  expect(await 下.getAttribute("href")).toBe("/customers/c3");
  expect(await page.evaluate(() => (window as unknown as { __问: unknown }).__问)).toEqual([[{ href: "/customers?sort=level-desc&page=2", page: 2 }, "c2"]]);
  await 下.click();
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("crm:list-return-nav:v1") ?? "{}"))).toEqual({ href: "/customers?sort=level-desc&page=2", 位: { c2: 2, c3: 3 } });
  // 「回到客户列表」还回原来那张列表（筛选、排序、页码不动）
  expect(await page.getByTestId("back-to-list").getAttribute("href")).toBe("/customers?sort=level-desc&page=2");
  expect(errors).toEqual([]);
  await page.close();
});

it("第一条：「上一条」灰着；最后一条：「下一条」灰着", async () => {
  for (const [邻, 灰, 亮, 话] of [[{ 上: null, 下: { id: "c3", page: 1 } }, "rec-step-prev", "rec-step-next", "已是第一条"], [{ 上: { id: "c1", page: 1 }, 下: null }, "rec-step-next", "rec-step-prev", "已是最后一条"]] as const) {
    const { page, errors } = await 开({ 从: "/customers", 列表: "/customers", 邻 });
    await page.getByTestId(亮).waitFor();
    const g = page.getByTestId(灰);
    expect(await g.evaluate((b) => ({ tag: b.tagName, 灰: (b as HTMLButtonElement).disabled, 名: b.getAttribute("aria-label") }))).toEqual({ tag: "BUTTON", 灰: true, 名: 话 });
    // 灰的那颗字色淡（--text-faint），和亮的那颗不一样
    const 色 = async (t: string) => page.getByTestId(t).evaluate((x) => getComputedStyle(x).color);
    expect(await 色(灰)).not.toBe(await 色(亮));
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("没有列表上下文（直接开链接、从别的页进来）：不摆箭头、不问服务端，记的来源清掉", async () => {
  for (const 从 of [undefined, "/projects/p1", "/pool"]) {
    const { page, errors } = await 开({ 从, 列表: "/customers?page=2", 邻: 中间, 预存: JSON.stringify({ href: "/customers?page=2", 位: { c9: 2 } }) });
    await page.waitForTimeout(200);
    expect(await page.getByTestId("rec-step").count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __问?: unknown }).__问 ?? null)).toBeNull();
    expect(await page.evaluate(() => sessionStorage.getItem("crm:list-return-nav:v1"))).toBe("");
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("按箭头换过来的（前一页是客户详情、记的里有这一位）：照样摆，问的是这一位记下的那一页", async () => {
  const { page, errors } = await 开({ id: "c3", 从: "/customers/c2", 邻: { 上: { id: "c2", page: 2 }, 下: null }, 预存: JSON.stringify({ href: "/customers?sort=level-desc&page=2", 位: { c2: 2, c3: 3 } }) });
  await page.getByTestId("rec-step-prev").waitFor();
  expect(await page.evaluate(() => (window as unknown as { __问: unknown }).__问)).toEqual([[{ href: "/customers?sort=level-desc&page=2", page: 3 }, "c3"]]);
  expect(await page.getByTestId("rec-step-next").isDisabled()).toBe(true);
  expect(errors).toEqual([]);
  await page.close();
});

it("服务端说这一位不在那一页（数据变了）：不摆", async () => {
  const { page, errors } = await 开({ 从: "/customers", 列表: "/customers", 邻: null });
  await page.waitForFunction(() => ((window as unknown as { __问?: unknown[] }).__问 ?? []).length > 0);
  await page.waitForTimeout(100);
  expect(await page.getByTestId("rec-step").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

type 窗 = { __待: { id: string; 收: (邻: unknown) => void; 弃: () => boolean }[]; __问: unknown[]; __手动?: boolean };
const 挂起 = (page: Page) => page.evaluate(() => { (window as unknown as 窗).__手动 = true; });
const 收 = (page: Page, i: number, 邻: unknown) => page.evaluate(([i, 邻]) => (window as unknown as 窗).__待[i as number].收(邻), [i, 邻] as const);
const 颗 = (page: Page, t: string) => page.getByTestId(t).evaluate((x) => ({ tag: x.tagName, href: x.getAttribute("href"), 灰: (x as HTMLButtonElement).disabled === true, 等: x.getAttribute("aria-busy") }));

it("按「下一条」换了人、新结果没到：两颗不消失；「上一条」先摆成上一位，「下一条」标忙等；新结果到了才换", async () => {
  const { page, errors, warns } = await 开({ 从: "/customers", 列表: "/customers?page=2", 邻: 中间 });
  await page.getByTestId("rec-step-next").waitFor();
  await 挂起(page);
  await page.getByTestId("rec-step-next").click();
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c3");
  expect(await 颗(page, "rec-step-prev")).toEqual({ tag: "A", href: "/customers/c2", 灰: false, 等: null });
  // 等结果的那颗不灰、不换元素（还是 A，点了排队），只标 aria-busy
  expect(await 颗(page, "rec-step-next")).toEqual({ tag: "A", href: "/customers/c3", 灰: false, 等: "true" });
  // 问的是 c3、它记下的第 3 页
  expect((await page.evaluate(() => (window as unknown as 窗).__问))[1]).toEqual([{ href: "/customers?page=2", page: 3 }, "c3"]);
  await 收(page, 0, { 上: { id: "c2", page: 2 }, 下: { id: "c4", page: 3 } });
  await page.waitForFunction(() => document.querySelector("[data-testid=rec-step-next]")?.getAttribute("href") === "/customers/c4");
  expect(await 颗(page, "rec-step-next")).toEqual({ tag: "A", href: "/customers/c4", 灰: false, 等: null });
  expect(await 颗(page, "rec-step-prev")).toEqual({ tag: "A", href: "/customers/c2", 灰: false, 等: null });
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

it("快速连点两次（下一条、再点先摆出来的上一条回去）：前一次 abort，只用最后一次的结果；abort 不报 warn", async () => {
  const { page, errors, warns } = await 开({ 从: "/customers", 列表: "/customers?page=2", 邻: 中间 });
  await page.getByTestId("rec-step-next").waitFor();
  await 挂起(page);
  await page.getByTestId("rec-step-next").click();
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  await page.getByTestId("rec-step-prev").click();
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 2);
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c2");
  expect(await page.evaluate(() => (window as unknown as 窗).__待.map((x) => [x.id, x.弃()]))).toEqual([["c3", true], ["c2", false]]);
  const 最后 = { 上: { id: "c1", page: 2 }, 下: { id: "c9", page: 2 } };
  await 收(page, 1, 最后);
  // 被弃的那次就算晚到也不用（桩里早已 AbortError 拒掉，这里再收一次也不该改什么）
  await 收(page, 0, { 上: { id: "c2", page: 2 }, 下: { id: "c4", page: 3 } });
  await page.waitForFunction(() => document.querySelector("[data-testid=rec-step-next]")?.getAttribute("href") === "/customers/c9");
  await page.waitForTimeout(100);
  expect(await 颗(page, "rec-step-prev")).toEqual({ tag: "A", href: "/customers/c1", 灰: false, 等: null });
  expect(await 颗(page, "rec-step-next")).toEqual({ tag: "A", href: "/customers/c9", 灰: false, 等: null });
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

const 长链 = (n: number) => (id: string) => { const i = Number(id.slice(1)); return { 上: i > 1 ? { id: `c${i - 1}`, page: 1 } : null, 下: i < n ? { id: `c${i + 1}`, page: 1 } : null }; };

it("连点 5 次「下一条」（相邻慢慢回来）：不丢点击，落在第 6 位；两颗按钮全程在 DOM、同一个元素；地址、请求只认最后一位", async () => {
  const { page, errors, warns } = await 开({ 从: "/customers", 列表: "/customers", 手动: true, id: "c1" });
  // 每位的相邻都挂起，测试自己一位一位放
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  const 链 = 长链(20);
  await page.evaluate(([f]) => (window as unknown as 窗).__待[0].收(JSON.parse(f as string)), [JSON.stringify(链("c1"))]);
  await page.getByTestId("rec-step-next").waitFor();
  // 钉住「下一条」那颗：之后不许被换掉（第 1 位的「上一条」是到头灰着的，换成能点的是该有的变化）
  await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__元素 = [document.querySelector("[data-testid=rec-step-next]")]; });
  for (let i = 0; i < 5; i++) { await page.getByTestId("rec-step-next").click(); await page.waitForTimeout(30); }
  // 相邻一位一位回来，每次回来之间两颗都得在
  for (let k = 0; k < 5; k++) {
    await page.waitForFunction((n) => (window as unknown as 窗).__待.length === n, k + 2);
    const 现 = await page.evaluate(() => ({ 在: !!document.querySelector("[data-testid=rec-step-prev]") && !!document.querySelector("[data-testid=rec-step-next]"), 同: ((window as unknown as Record<string, unknown[]>).__元素).every((e) => (e as Element).isConnected) }));
    expect(现).toEqual({ 在: true, 同: true });
    const id = await page.evaluate((n) => (window as unknown as 窗).__待[n].id, k + 1);
    await page.evaluate(([n, f]) => (window as unknown as 窗).__待[n as number].收(JSON.parse(f as string)), [k + 1, JSON.stringify(链(id))] as const);
  }
  await page.waitForFunction(() => location.pathname === "/customers/c6");
  await page.waitForFunction(() => document.querySelector("[data-testid=rec-step-next]")?.getAttribute("href") === "/customers/c7");
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c6");
  expect(await page.evaluate(() => (window as unknown as 窗).__问.map((x) => (x as [unknown, string])[1]))).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
  expect(await page.evaluate(() => ((window as unknown as Record<string, unknown[]>).__元素).every((e) => (e as Element).isConnected))).toBe(true);
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

it("来源地址 page=999（其实只有 3 页）：回到客户列表的字和链接都夹到第 3 页；记的列表地址也跟着改", async () => {
  const { page, errors } = await 开({ 从: "/customers", 列表: "/customers?sort=level-desc&page=999", 邻: { 上: { id: "c1", page: 3 }, 下: null, 页: 3 } });
  await page.getByTestId("rec-step-prev").waitFor();
  await page.waitForFunction(() => document.querySelector("[data-testid=back-to-list]")?.getAttribute("href")?.endsWith("page=3"));
  const 回 = page.getByTestId("back-to-list");
  expect(await 回.getAttribute("href")).toBe("/customers?sort=level-desc&page=3");
  expect(await 回.getAttribute("aria-label")).toBe("回到客户列表（第 3 页）");
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("crm:list-return-nav:v1") ?? "{}"))).toEqual({ href: "/customers?sort=level-desc&page=3", 位: { c2: 3 } });
  expect(errors).toEqual([]);
  await page.close();
});

it("服务端出错：收起、warn 一行（客户 id + 状态码，不带客户名）", async () => {
  const { page, errors, warns } = await 开({ 从: "/customers", 列表: "/customers", 错: 500 });
  await page.waitForFunction(() => ((window as unknown as { __问?: unknown[] }).__问 ?? []).length > 0);
  await page.waitForTimeout(150);
  expect(await page.getByTestId("rec-step").count()).toBe(0);
  expect(warns).toHaveLength(1);
  expect(warns[0]).toContain("customerId=c2");
  expect(warns[0]).toContain("status=500");
  expect(errors).toEqual([]);
  await page.close();
});

it("手机 390：长返回字 + 并入提示 + 两颗箭头一行放下、不横滚；箭头在屏内右端、点击区 36、那一行不长高", async () => {
  const { page, errors } = await 开({ 宽: 390, 从: "/customers", 列表: "/customers?keyword=" + "很长的关键词".repeat(6) + "&page=12", 邻: 中间, 并入: "NO.10001「某某超长名字的客户公司」已并入这位客户" });
  await page.getByTestId("rec-step-next").waitFor();
  expect(await 横滚(page)).toBe(false);
  const 量 = await page.evaluate(() => {
    const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    return { 行: r(".back-to-list-row"), 上: r("[data-testid=rec-step-prev]"), 下: r("[data-testid=rec-step-next]"), 并: r("[data-testid=merged-note]"), 宽: document.documentElement.clientWidth };
  });
  expect(量.下.right).toBeLessThanOrEqual(量.宽 - 16 + 0.5);
  expect(量.上.width).toBe(36);
  expect(量.下.height).toBe(36);
  expect(量.行.height).toBeLessThanOrEqual(24);
  // 并入提示在箭头左边，两颗箭头紧挨着它
  expect(量.并.right).toBeLessThanOrEqual(量.上.left);
  expect(量.上.left - 量.并.right).toBeLessThan(16);
  expect(errors).toEqual([]);
  await page.close();
});

it("电脑各档宽：箭头 24、靠这一行右端、不横滚", async () => {
  for (const 宽 of [768, 1024, 1199, 1200, 1280, 1440, 1536]) {
    const { page, errors } = await 开({ 宽, 从: "/customers", 列表: "/customers?page=3", 邻: 中间 });
    await page.getByTestId("rec-step-next").waitFor();
    expect(await 横滚(page), `${宽}`).toBe(false);
    const 量 = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      return { 行: r(".back-to-list-row"), 下: r("[data-testid=rec-step-next]") };
    });
    expect(量.下.width, `${宽}`).toBe(24);
    expect(Math.abs(量.行.right - 量.下.right), `${宽}`).toBeLessThan(1);
    expect(errors).toEqual([]);
    await page.close();
  }
});

type 换 = { __到: (h: string) => void; __离开: (h: string) => void; __开: (h: string) => void; __重开: () => void; __设主人: (id: string) => void };
const 换 = (page: Page, 怎么: "__到" | "__离开" | "__开", href: string) => page.evaluate(([k, h]) => (window as unknown as 换)[k as "__到"](h), [怎么, href] as const);
const 问过 = (page: Page) => page.evaluate(() => ((window as unknown as 窗).__问 ?? []).map((x) => (x as [unknown, string])[1]));
const 指向 = (page: Page, t: string, href: string) => page.waitForFunction(([t, h]) => document.querySelector(`[data-testid=${t}]`)?.getAttribute("href") === h, [t, href] as const);

it("A1：按「下一条」到 c2、c3 都到站，再经直接链接（所属客户、搜索）回 c1：相邻按 c1 重算，不沿用 c3 的游标", async () => {
  const { page, errors, warns } = await 开({ id: "c1", 从: "/customers", 列表: "/customers", 链长: 9, 重挂: true });
  await 指向(page, "rec-step-next", "/customers/c2");
  await page.getByTestId("rec-step-next").click();
  await 指向(page, "rec-step-next", "/customers/c3");
  await page.getByTestId("rec-step-next").click();
  await 指向(page, "rec-step-next", "/customers/c4");
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c3");
  // 在 c3 的详情里点一个指向 c1 的普通链接（前一页是客户详情、c1 是来时路过的）
  await 换(page, "__到", "/customers/c1");
  await page.waitForFunction(() => document.querySelector("[data-testid=rec-step-prev]")?.tagName === "BUTTON");
  expect(await 颗(page, "rec-step-prev")).toEqual({ tag: "BUTTON", href: null, 灰: true, 等: null });
  expect(await 颗(page, "rec-step-next")).toEqual({ tag: "A", href: "/customers/c2", 灰: false, 等: null });
  expect(await 问过(page)).toEqual(["c1", "c2", "c3", "c1"]);
  // 回到 c1 以后再按「下一条」：按 c1 走到 c2，不是 c3 的下一位
  await page.getByTestId("rec-step-next").click();
  await 指向(page, "rec-step-next", "/customers/c3");
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c2");
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

it("A2：连点两下（第二下在排队）随即离开详情，之后从列表开 c9：不执行旧排队、不跳到旧邻居；在途请求已 abort", async () => {
  const { page, errors, warns } = await 开({ id: "c1", 从: "/customers", 列表: "/customers", 手动: true, 重挂: true });
  const 链 = 长链(20);
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  await 收(page, 0, 链("c1"));
  await 指向(page, "rec-step-next", "/customers/c2");
  await page.getByTestId("rec-step-next").click();
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 2);
  await page.getByTestId("rec-step-next").click();
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c2");
  // 点「回到客户列表」：详情卸掉
  await 换(page, "__离开", "/customers");
  await page.waitForFunction(() => !document.querySelector("[data-testid=rec-step]"));
  await page.waitForFunction(() => (window as unknown as 窗).__待[1].弃());
  // 就算 c2 的相邻晚到也不用
  await 收(page, 1, 链("c2"));
  await page.waitForTimeout(50);
  await 换(page, "__开", "/customers/c9");
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 3);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c9");
  expect(await 问过(page)).toEqual(["c1", "c2", "c9"]);
  await 收(page, 2, 链("c9"));
  await 指向(page, "rec-step-next", "/customers/c10");
  expect(await 颗(page, "rec-step-prev")).toEqual({ tag: "A", href: "/customers/c8", 灰: false, 等: null });
  // 来源没被旧游标改写：c9 记的是第 1 页，没有 c3
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem("crm:list-return-nav:v1") ?? "{}")).位).toEqual({ c9: 1 });
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

it("A2：换了登录人，上一个人排着的点击不走、游标作废（重挂也不再摆上一个人的箭头）", async () => {
  const { page, errors, warns } = await 开({ id: "c1", 从: "/customers", 列表: "/customers", 手动: true, 重挂: true, 主人: "u1" });
  const 链 = 长链(20);
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  await 收(page, 0, 链("c1"));
  await 指向(page, "rec-step-next", "/customers/c2");
  await page.getByTestId("rec-step-next").click();
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 2);
  await page.getByTestId("rec-step-next").click();
  await page.evaluate(() => (window as unknown as 换).__设主人("u2"));
  await 收(page, 1, 链("c2"));
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c2");
  expect(await 问过(page)).toEqual(["c1", "c2"]);
  expect(await page.getByTestId("rec-step").count()).toBe(0);
  // 同一位原地重挂（前一页是客户详情、这位在路径里）：也不认上一个人的游标
  await page.evaluate(() => (window as unknown as 换).__重开());
  await page.waitForTimeout(100);
  expect(await page.getByTestId("rec-step").count()).toBe(0);
  expect(await 问过(page)).toEqual(["c1", "c2"]);
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});

it("按真页面那样重挂：连点 5 次落到第 6 位，不丢点击", async () => {
  const { page, errors, warns } = await 开({ id: "c1", 从: "/customers", 列表: "/customers", 手动: true, 重挂: true });
  const 链 = 长链(20);
  await page.waitForFunction(() => (window as unknown as 窗).__待.length === 1);
  await 收(page, 0, 链("c1"));
  await 指向(page, "rec-step-next", "/customers/c2");
  for (let i = 0; i < 5; i++) { await page.getByTestId("rec-step-next").click(); await page.waitForTimeout(30); }
  for (let k = 0; k < 5; k++) {
    await page.waitForFunction((n) => (window as unknown as 窗).__待.length === n, k + 2);
    expect(await page.evaluate(() => !!document.querySelector("[data-testid=rec-step-prev]") && !!document.querySelector("[data-testid=rec-step-next]"))).toBe(true);
    const id = await page.evaluate((n) => (window as unknown as 窗).__待[n].id, k + 1);
    await 收(page, k + 1, 链(id));
  }
  await 指向(page, "rec-step-next", "/customers/c7");
  expect(await page.evaluate(() => location.pathname)).toBe("/customers/c6");
  expect(await 问过(page)).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
  expect(errors).toEqual([]);
  expect(warns).toEqual([]);
  await page.close();
});
