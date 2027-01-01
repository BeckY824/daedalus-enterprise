/**
 * 复盘页「页头不跳」（前端改版逐块确认 ov.layout）。
 * 设计语言 R-A（11-22）起，「我的 / 团队」+ 人员下拉并进页签那一行的右端（四个页签共用）；
 * 卡点页签不跟人员选择（page.tsx 卡点分支注释），右端空着——行高跟页签走，切页签时页签的顶不挪。
 * 390：右端收成「看谁 ▾」，点开底部面板。
 * Windows 1024 / 1280 / 1366：页签顶不挪、不横向溢出。
 */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-review-head-steady", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  // 换地址：记下来、改地址栏、按新地址重画一遍（真应用里是服务端带着新的「选」回来）
  stub(/^next\/navigation$/, "let 钟;const 到=(u)=>{history.replaceState(null,'',u);window.__重画()};const 去=(u)=>{(window.__地址||(window.__地址=[])).push(u);clearTimeout(钟);if(window.__慢)钟=setTimeout(()=>到(u),window.__慢);else 到(u)};export const useRouter=()=>({push:去,refresh(){},replace:去,prefetch(u){(window.__预取||(window.__预取=[])).push(u)}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import {usePendingParams} from '@/components/overview/pending-params';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    // 各页签里的筛选都走这个钩子（BoardTodos、BoardTalks、BoardTopics、BoardEffTalk、BoardBlockers）
    const 页内筛=()=>{const {起,换}=usePendingParams();return <button onClick={()=>{const q=起();q.set('f','today');换(q)}}>页内筛今天</button>};
    const 选项=[{value:'u2',label:'某某超长名字的华东区域销售管理'},{value:'u3',label:'Alexandria-Konstantinopoulou-华东华南两大区域渠道拓展专员'}];
    const 团队=[{value:'d1',label:'某某一组'},{value:'d2',label:'某某二组'}];
    const 业务线=[{value:'intl',label:'外贸'},{value:'dom',label:'内贸'}];
    window.__画=(页签,当前='',多=0)=>{const root=createRoot(document.getElementById('root'));
      const 全=[{value:'u9',label:'某某'},...选项,...Array.from({length:多},(_,i)=>({value:'m'+i,label:'编造成员'+(i+1)}))];
      window.__重画=()=>{const q=new URLSearchParams(location.search);const 列=(k)=>(q.get(k)||'').split(',').filter(Boolean);
        const 有=q.has('ownerId')||q.has('team')||q.has('line');
        root.render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
          <DataShell view="现在" 项目 选人={{选项:全,团队,业务线,当前:有?'':当前,我:'u1',选:有?{人:列('ownerId'),队:列('team'),线:列('line')}:undefined}} 页签={页签}><div>内容<页内筛/></div></DataShell>
        </BusinessProvider></App>)};
      window.__重画()};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(页签: string, width = 1024, 当前 = "", 多 = 0): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 700 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/overview");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") }); // 和 overview/page.tsx 一样
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([t, d, n]) => (window as unknown as { __画: (t: string, d: string, n: number) => void }).__画(t, d, n), [页签, 当前, 多] as const);
  await page.getByRole("tab", { name: "卡点" }).waitFor();
  return { page, errors };
}

const 地址参数 = (page: Page) => page.evaluate(() => {
  const q = new URLSearchParams(location.search);
  return { ownerId: q.get("ownerId"), team: q.get("team"), line: q.get("line") };
});
const 换过 = (page: Page) => page.evaluate(() => (window as unknown as { __地址?: string[] }).__地址?.length ?? 0);

it("卡点页签：页签行右端不出人员选择（卡点按角色定能看谁）", async () => {
  const { page, errors } = await 打开("block");
  expect(await page.getByRole("combobox", { name: "看谁的" }).count()).toBe(0);
  expect(await page.getByRole("radio", { name: "我的" }).count()).toBe(0);
  expect(await page.locator(".data-shell-bar-who.is-na").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("任务页签：人员选择在页签同一行右端，能点", async () => {
  const { page, errors } = await 打开("todo", 1280);
  const 下拉 = page.getByRole("combobox", { name: "看谁的" });
  expect(await 下拉.isDisabled()).toBe(false);
  expect(await page.getByRole("radio", { name: "我的" }).isDisabled()).toBe(false);
  const 签 = (await page.getByRole("tab", { name: "卡点" }).boundingBox())!;
  const 人 = (await page.locator(".data-shell-who-inline").boundingBox())!;
  // 同一行：人员控件的竖向中线落在页签那一格里，在页签右边
  expect(人.y + 人.height / 2).toBeGreaterThan(签.y);
  expect(人.y + 人.height / 2).toBeLessThan(签.y + 签.height);
  expect(人.x).toBeGreaterThan(签.x + 签.width);
  expect(errors).toEqual([]);
  await page.close();
});

it("1024 / 1280 / 1366：四个页签的页签顶线一样高，不横向溢出", async () => {
  for (const w of [1024, 1280, 1366]) {
    const tops: number[] = [];
    for (const t of ["todo", "block", "talk", "data"]) {
      const { page } = await 打开(t, w);
      tops.push(await page.getByRole("tab", { name: "卡点" }).evaluate((el) => Math.round(el.getBoundingClientRect().top)));
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.close();
    }
    expect(new Set(tops).size, `${w} 宽 ${tops.join(",")}`).toBe(1);
  }
});

it("390：右端收成「看谁」钮，点开底部面板里有我的 / 团队和三组勾选（不套下拉）；切卡点页签顶不挪", async () => {
  const { page, errors } = await 打开("todo", 390);
  expect(await page.locator(".data-shell-who-inline").isVisible()).toBe(false);
  const 钮 = page.locator(".data-shell-who-btn");
  expect(await 钮.isVisible()).toBe(true);
  const b = (await 钮.boundingBox())!;
  expect(b.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const 顶1 = await page.getByRole("tab", { name: "卡点" }).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await 钮.click();
  const 抽 = page.locator(".data-shell-who-sheet");
  await 抽.getByRole("listbox", { name: "看谁" }).waitFor();
  for (const 名 of ["业务线", "团队", "成员"]) expect(await 抽.getByRole("group", { name: 名 }).count()).toBe(1);
  expect(await 抽.getByRole("combobox", { name: "看谁的" }).count()).toBe(0);
  expect(await 抽.getByRole("combobox", { name: "搜索成员、团队" }).evaluate((e) => e === document.activeElement)).toBe(false);
  expect(await page.locator(".data-shell-who-sheet").getByRole("radio", { name: "我的" }).count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
  const 卡点 = await 打开("block", 390);
  const 顶2 = await 卡点.page.getByRole("tab", { name: "卡点" }).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  expect(顶2).toBe(顶1);
  await 卡点.page.close();
});

it("390：选了长名字的人，四个页签都还在（「数据」没折进「⋯」）、「看谁」钮压在约 30vw；面板里勾人不收起、点我的 / 团队收起", async () => {
  const { page, errors } = await 打开("todo", 390, "u3");
  const 钮 = page.locator(".data-shell-who-btn");
  expect(await 钮.innerText()).toContain("Alexandria");
  expect((await 钮.boundingBox())!.width).toBeLessThanOrEqual(390 * 0.3 + 1);
  expect(await page.locator(".data-shell-tabs .ant-tabs-nav-more").evaluate((e) => getComputedStyle(e).visibility !== "hidden" && (e as HTMLElement).offsetWidth > 0).catch(() => false)).toBe(false);
  for (const 名 of ["任务", "卡点", "沟通", "数据"]) {
    const t = (await page.getByRole("tab", { name: 名 }).boundingBox())!;
    expect(t.x).toBeGreaterThanOrEqual(0);
    // 页头放不下时右边整组换行（UI-1226 页头一行，review-cards.css）：同一行要在钮左边，换了行则上下错开，都不许叠
    const b = (await 钮.boundingBox())!;
    expect(t.x + t.width <= b.x + 1 || t.y + t.height <= b.y + 1 || b.y + b.height <= t.y + 1, `${名} 和「看谁」钮重叠`).toBe(true);
    expect(t.x + t.width).toBeLessThanOrEqual(390);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // 面板里勾人（多选，T-1765）：勾了不收起
  await 钮.click();
  const 面板 = page.locator(".data-shell-who-sheet");
  const 开着 = () => 面板.first().isVisible().catch(() => false);
  await expect.poll(开着).toBe(true);
  const 项 = page.getByRole("option", { name: "某某超长名字" });
  await 项.click();
  await expect.poll(() => 项.getAttribute("aria-selected")).toBe("true");
  expect(await 开着()).toBe(true);
  // 团队快捷键：三样都清掉，面板收起
  await 面板.locator(".data-shell-scope").getByText("团队", { exact: true }).click();
  await expect.poll(开着).toBe(false);
  expect(await 地址参数(page)).toEqual({ ownerId: null, team: null, line: null });
  // 再打开按 Esc 也收
  await 钮.click();
  await expect.poll(开着).toBe(true);
  await 面板.getByRole("combobox", { name: "搜索成员、团队" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(开着).toBe(false);
  expect(errors).toEqual([]);
  await page.close();
});

it("g.tabswitch：鼠标停在页签上就预取那一页；同一个页签只预取一次", async () => {
  const { page, errors } = await 打开("todo");
  await page.getByRole("tab", { name: "沟通" }).hover();
  await page.getByRole("tab", { name: "数据" }).hover();
  await page.getByRole("tab", { name: "沟通" }).hover();
  const 预取 = await page.evaluate(() => (window as unknown as { __预取?: string[] }).__预取 ?? []);
  expect(预取.length).toBe(2);
  expect(预取[0]).toMatch(/^\/overview\?.*tab=/);
  expect(new Set(预取).size).toBe(2);
  expect(errors).toEqual([]);
  await page.close();
});

it("390 面板：每行不小于 44；最后一行和「清空」滚得到、点得到；勾了写进地址；我的快捷键只留自己", async () => {
  const { page, errors } = await 打开("todo", 390, "", 30);
  await page.locator(".data-shell-who-btn").click();
  const 抽 = page.locator(".data-shell-who-sheet");
  await 抽.getByRole("option").first().waitFor();
  const 高们 = await 抽.getByRole("option").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(Math.min(...高们)).toBeGreaterThanOrEqual(44);
  const 末 = 抽.getByRole("option", { name: "编造成员30" });
  await 末.click();
  await expect.poll(() => 末.getAttribute("aria-selected")).toBe("true");
  const 框 = (await 末.boundingBox())!;
  expect(框.y + 框.height).toBeLessThanOrEqual(700);
  await 抽.getByRole("option", { name: "外贸" }).click();
  await 抽.getByRole("option", { name: "某某一组" }).click();
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: "m29", team: "d1", line: "intl" });
  const 清 = 抽.getByRole("button", { name: /清\s*空/ });
  expect((await 清.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await 清.click();
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: null, team: null, line: null });
  await 抽.getByRole("option", { name: "外贸" }).click();
  await 抽.locator(".data-shell-scope").getByText("我的", { exact: true }).click();
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: "u1", team: null, line: null });
  expect(errors).toEqual([]);
  await page.close();
});

it("桌面下拉：多选、勾了不收、框里的字、地址只换一次、清空、团队快捷键", async () => {
  const { page, errors } = await 打开("todo", 1280, "", 30); // 名单长到要滚：悬停不许把列表滚走
  const 框 = page.locator(".data-shell-who-inline .data-shell-who");
  const 项 = (name: string) => page.getByRole("option", { name, exact: true });
  await 框.click();
  await 项("外贸").click();
  await 项("某某").click();
  await expect.poll(() => 框.innerText()).toBe("外贸、某某");
  await expect.poll(() => 换过(page)).toBe(1);
  expect(await 地址参数(page)).toEqual({ ownerId: "u9", team: null, line: "intl" });
  expect(await 项("某某").isVisible()).toBe(true);
  expect(await 项("某某").getAttribute("aria-selected")).toBe("true");
  await 项("某某一组").click();
  await expect.poll(() => 框.innerText()).toBe("外贸等 3 项");
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: "u9", team: "d1", line: "intl" });
  await page.getByRole("button", { name: /清\s*空/ }).click();
  await expect.poll(() => 框.innerText()).toBe("全部成员");
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: null, team: null, line: null });
  expect(await 项("外贸").isVisible()).toBe(true);
  await 项("内贸").click();
  await page.locator(".data-shell-who-inline .data-shell-scope").getByText("团队", { exact: true }).click();
  await expect.poll(() => 框.innerText()).toBe("全部成员");
  await expect.poll(() => 地址参数(page)).toEqual({ ownerId: null, team: null, line: null });
  expect(errors).toEqual([]);
  await page.close();
});

it("桌面下拉：搜索、上下键加回车勾选、Esc 收、点外面收、收起后搜索词清掉", async () => {
  const { page, errors } = await 打开("todo", 1280);
  const 框 = page.locator(".data-shell-who-inline .data-shell-who");
  const 搜 = page.getByRole("combobox", { name: "搜索成员、团队" });
  const 项 = (name: string) => page.getByRole("option", { name, exact: true });
  await 框.click();
  await 搜.fill("二组");
  await expect.poll(() => page.getByRole("option").count()).toBe(1);
  await 搜.fill("");
  await expect.poll(() => page.getByRole("option").count()).toBeGreaterThan(3);
  await 搜.press("ArrowDown");
  await 搜.press("ArrowDown");
  await 搜.press("ArrowUp");
  await 搜.press("Enter");
  await expect.poll(() => 项("内贸").getAttribute("aria-selected")).toBe("true");
  expect(await 搜.isVisible()).toBe(true);
  await 搜.fill("二组");
  await page.keyboard.press("Escape");
  await expect.poll(() => 搜.isVisible()).toBe(false);
  await 框.click();
  await expect.poll(() => 搜.isVisible()).toBe(true);
  expect(await 搜.inputValue()).toBe("");
  await page.mouse.click(10, 600);
  await expect.poll(() => 搜.isVisible()).toBe(false);
  expect(errors).toEqual([]);
  await page.close();
});

// 审一必改 1：新页要 2～3 秒才回来。替身改成延迟重画，后一次的地址要带着前一次的
const 末址 = (page: Page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(((window as unknown as { __地址?: string[] }).__地址 ?? []).at(-1)?.split("?")[1] ?? "")));
const 放慢 = (page: Page) => page.evaluate(() => { (window as unknown as { __慢?: number }).__慢 = 60_000; });

it("新页没回来就换页签：刚勾的还在", async () => {
  const { page, errors } = await 打开("todo", 1280);
  await 放慢(page);
  await page.getByRole("combobox", { name: "看谁的" }).click();
  await page.getByRole("option", { name: "外贸" }).click();
  await expect.poll(() => 换过(page)).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "沟通" }).click();
  await expect.poll(() => 换过(page)).toBe(2);
  expect(await 末址(page)).toMatchObject({ tab: "talk", line: "intl" });
  expect(errors).toEqual([]);
  await page.close();
});

it("新页没回来就勾人：刚换的页签还在", async () => {
  const { page, errors } = await 打开("todo", 1280);
  await 放慢(page);
  await page.getByRole("tab", { name: "沟通" }).click();
  await expect.poll(() => 换过(page)).toBe(1);
  await page.getByRole("combobox", { name: "看谁的" }).click();
  await page.getByRole("option", { name: "外贸" }).click();
  await expect.poll(() => 换过(page)).toBe(2);
  expect(await 末址(page)).toMatchObject({ tab: "talk", line: "intl" });
  expect(errors).toEqual([]);
  await page.close();
});

it("新页没回来就点页签里的筛选：刚勾的还在；接着换页签也还在", async () => {
  const { page, errors } = await 打开("todo", 1280);
  await 放慢(page);
  await page.getByRole("combobox", { name: "看谁的" }).click();
  await page.getByRole("option", { name: "外贸" }).click();
  await expect.poll(() => 换过(page)).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "页内筛今天" }).click();
  await expect.poll(() => 换过(page)).toBe(2);
  expect(await 末址(page)).toMatchObject({ f: "today", line: "intl" });
  await page.getByRole("tab", { name: "沟通" }).click();
  await expect.poll(() => 换过(page)).toBe(3);
  expect(await 末址(page)).toMatchObject({ tab: "talk", line: "intl" });
  expect(errors).toEqual([]);
  await page.close();
});

it("新页到了以后再改：从到了的地址拼，不带回更早的", async () => {
  const { page, errors } = await 打开("todo", 1280);
  await page.getByRole("combobox", { name: "看谁的" }).click();
  await page.getByRole("option", { name: "外贸" }).click();
  await expect.poll(async () => (await 地址参数(page)).line).toBe("intl");
  await page.keyboard.press("Escape");
  // 后退到没勾的那一页
  await page.evaluate(() => { history.replaceState(null, "", "/overview"); (window as unknown as { __重画: () => void }).__重画(); });
  await page.getByRole("tab", { name: "沟通" }).click();
  await expect.poll(() => 换过(page)).toBe(2);
  expect(await 末址(page)).toEqual({ tab: "talk" });
  expect(errors).toEqual([]);
  await page.close();
});
