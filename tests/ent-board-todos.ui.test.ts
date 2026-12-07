/**
 * 企业版复盘页「待办」页签的界面（P15，10-29 用户定：复盘页改成「待办 | 数据」两个页签）。
 *
 *   四张指标卡：逾期 / 今天到期 / 本周到期 / 全部待办，显示条数；逾期不是 0 才红；卡就是筛选，选中的那张 aria-pressed、点了换地址 f=
 *   列表上方：11-02 起不再分类型、不摆「去计划页」，全部待办时只有「看板 / 列表」
 *   列：勾、到期、内容、客户（带项目名）、负责人、状态；多于 20 条才有分页、点第 2 页换地址 p=2
 *   空：「没有待办」
 *   Windows 1024 / 1280 / 1366 + 超长客户名：页面不横向溢出；手机 375：四张卡 2×2
 *   减弱动态：页签下划线、内容淡入淡出都不走过渡
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-board-todos", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customers\/\[id\]\/actions$/, 补全动作桩("src/app/(app)/customers/[id]/actions.ts", "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/app/(app)/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/app/(app)/overview/DataShell';
    import BoardTodos from '@/app/(app)/overview/BoardTodos';
    import {BusinessProvider} from '@/lib/business-client';
    import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心';
    const 组们=['逾期','逾期','今天','本周','以后'];
    const 行=(n)=>Array.from({length:n},(_,i)=>({
      key:(i%2?'plan:':'task:')+i, kind:i%2?'plan':'task', id:String(i), 时间:i===n-1?null:'2026-10-'+String(20+(i%9)).padStart(2,'0')+'T09:00:00.000Z', 明确钟点:true,
      内容:'第'+i+'条：'+长+'的方案回访和报价确认', customerId:'c'+i, customerName:长+i, projectName:i%3?'华东二期产线改造项目'+长:null,
      ownerId:'u1', ownerName:'很长很长的负责人名字', 组:组们[i%5], 去:'/projects/p'+i,
      ...(i===1?{接手自:长+'的原负责人'}:i===2?{接手自:'乙'}:{}),
    }));
    const 列行=(前,n)=>行(n).map((x,i)=>({...x,key:前+':'+i,时间:前==='later'&&i===n-1?null:x.时间,projectLevel:i%2?'S':null}));
    window.__画=(o)=>{
      const n=o.行数??8;
      const 计数=o.计数??{overdue:3,today:2,week:1,all:45};
      const 数=o.看板?undefined:{计数, 总数:o.总数??n, 页:o.页??1, 行:行(n).map((x,i)=>o.公海&&i<2?{...x,客户在公海:true,ownerId:'me'}:x)};
      const 看板=o.看板?{计数, 列:{
        overdue:{总数:o.看板.overdue??10,行:列行('overdue',Math.min(8,o.看板.overdue??10))},
        today:{总数:o.看板.today??0,行:列行('today',Math.min(8,o.看板.today??0))},
        later:{总数:o.看板.later??3,行:列行('later',Math.min(8,o.看板.later??3))},
      }}:undefined;
      createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <DataShell view="现在" 项目 页签="todo" 选人={{选项:[{value:'u1',label:长},{value:'me',label:'我自己'}],当前:o.当前??'',我:o.我}}>
          <BoardTodos 数={数} 看板={看板} 布局={o.布局} 回收={o.回收} 卡={o.卡??'all'}  只看自己={false} 看全员={true} 我id={o.公海?'me':undefined} 我是系统管理员={!!o.管理员}/>
        </DataShell>
      </BusinessProvider></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(o: Record<string, unknown> = {}, width = 1280, 地址 = "/overview", 减弱 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 减弱 ? "reduce" : "no-preference" }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${地址}`);
  await page.addStyleTag({ path: path.resolve("src/app/globals.css") });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".btodo-cards").waitFor();
  return { page, errors };
}
const 去了 = (page: Page) => page.evaluate(() => (window as unknown as { __去?: string[] }).__去 ?? []);

it("四张卡 + 列；没有类型分段和去计划页；逾期有数是红的；页签在、待办选中", async () => {
  const { page, errors } = await 打开();
  // U-复盘-01（10-31）：四个页签，「待办」改叫「任务」、默认停在它
  expect(await page.getByRole("tab").allInnerTexts()).toEqual(["任务", "卡点", "沟通", "数据"]);
  expect(await page.getByRole("tab", { name: "任务" }).getAttribute("aria-selected")).toBe("true");
  // R-A（11-22）：人员选择器并进页签行右侧（不再单占一行在页签上面）
  expect(await page.locator(".data-shell-bar-who:not(.data-shell-who-inline)").count()).toBe(0);
  const 人 = await page.locator(".data-shell-who-inline").boundingBox();
  const 签 = await page.getByRole("tab", { name: "任务" }).boundingBox();
  expect(人!.x).toBeGreaterThan(签!.x + 签!.width);
  expect(Math.abs((人!.y + 人!.height / 2) - (签!.y + 签!.height / 2))).toBeLessThan(12);
  const 卡 = page.locator(".btodo-card");
  expect(await 卡.locator(".home-card-k").allInnerTexts()).toEqual(["逾期", "今天到期", "本周到期", "全部待办"]);
  expect(await 卡.locator(".home-card-v").allInnerTexts()).toEqual(["3", "2", "1", "45"]);
  expect(await 卡.nth(0).getAttribute("class")).toContain("home-card-warn");
  expect(await 卡.nth(3).getAttribute("aria-pressed")).toBe("true");
  expect(await 卡.nth(0).getAttribute("aria-pressed")).toBe("false");
  // 11-02：「全部 / 任务 / 跟进计划」和「去计划页」删了，这张表就是任务
  expect(await page.locator('[aria-label="待办类型"]').count()).toBe(0);
  // 全部待办才有「看板 / 列表」；没给看板 = 列表
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("列表");
  expect(await page.getByRole("link", { name: "去计划页" }).count()).toBe(0);
  expect(await page.locator(".btodo thead th").allInnerTexts()).toEqual(["", "到期", "内容", "客户", "负责人", "状态"]);
  const t = await page.locator(".btodo tbody").innerText();
  for (const s of ["华东二期产线改造项目", "没定日期", "逾期", "今天", "之后"]) expect(t).toContain(s);
  expect(t).not.toContain("跟进计划");
  // 8 条一页放得下，不摆分页
  expect(await page.locator(".ant-pagination").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("逾期是 0：不红", async () => {
  const { page } = await 打开({ 计数: { overdue: 0, today: 2, week: 1, all: 3 } });
  expect(await page.locator(".btodo-card").nth(0).getAttribute("class")).not.toContain("home-card-warn");
  await page.close();
});

it("点卡换 f=、回到第一页，旧链接带的 kind= 顺手去掉；选中的卡再点不动", async () => {
  const { page } = await 打开({ 卡: "week" }, 1280, "/overview?ownerId=u1&f=week&kind=plan&p=2");
  expect(await page.locator(".btodo-card").nth(2).getAttribute("aria-pressed")).toBe("true");
  // 现状主题卡头带计数（R-B R1）
  expect((await page.locator(".btodo-head .section-title").innerText()).replace(/\s+/g, "")).toBe("本周到期（1）");
  await page.locator(".btodo-card").nth(2).click();
  expect(await 去了(page)).toEqual([]);
  await page.locator(".btodo-card").nth(0).click();
  // 本周卡不摆「看板 / 列表」
  expect(await page.locator(".btodo-lay").count()).toBe(0);
  expect(await 去了(page)).toEqual(["/overview?ownerId=u1&f=overdue"]);
  await page.close();
});

it("多于 20 条：分页，点第 2 页换 p=2", async () => {
  const { page } = await 打开({ 行数: 20, 总数: 45 });
  expect(await page.locator(".ant-pagination").innerText()).toContain("共 45 条");
  await page.locator(".ant-pagination-item-2").click();
  expect(await 去了(page)).toEqual(["/overview?p=2"]);
  await page.close();
});

it("空：没有待办", async () => {
  const { page } = await 打开({ 行数: 0, 计数: { overdue: 0, today: 0, week: 0, all: 0 } });
  expect(await page.locator(".btodo").innerText()).toContain("没有待办");
  await page.close();
});

it.each([1024, 1280, 1366])("Windows %ipx + 超长客户名、项目名：页面不横向溢出，卡一行四张", async (w) => {
  const { page } = await 打开({ 行数: 20, 总数: 45 }, w);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const ys = await page.locator(".btodo-card").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size).toBe(1);
  // 客户那一格是截断的、不撑开
  const 格 = page.locator(".btodo tbody tr.btodo-row td").nth(4);
  const box = await 格.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(w);
  await page.close();
});

it("手机 375：四张卡 2×2，页面不横向溢出", async () => {
  const { page } = await 打开({}, 375);
  await page.waitForTimeout(200);
  const r = await page.locator(".btodo-card").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
  expect(r[0][1]).toBe(r[1][1]);
  expect(r[2][1]).toBeGreaterThan(r[0][1]);
  expect(r[2][0]).toBe(r[0][0]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.close();
});

it("减弱动态：页签下划线和内容区都不走过渡；卡悬停不抬起", async () => {
  const { page } = await 打开({}, 1280, "/overview", true);
  const 时长 = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).transitionProperty + "|" + getComputedStyle(e).transitionDuration);
  expect(await 时长(".data-shell-tabs .ant-tabs-ink-bar")).toMatch(/^(none|all)\|0s$/);
  expect(await 时长(".data-shell-body")).toMatch(/^(none|all)\|0s$/);
  await page.locator(".btodo-card").nth(1).hover();
  expect(await page.locator(".btodo-card").nth(1).evaluate((e) => getComputedStyle(e).transform)).toBe("none");
  await page.close();
});

const 回收开 = { 开: true, 总数: 5, 条: [
  { 阶段: "线索", 节点: "潜客培育", 天数: 7, 数: 4 },
  { 阶段: "线索", 节点: "某个名字特别长特别长特别长特别长的节点", 天数: 15, 数: 1 },
  { 阶段: "商机", 节点: "痛点挖掘", 天数: 7, 数: 0 },
] };

it("看板：三列 已逾期 / 今天到期 / 待跟进，列头总数、卡片、空列提示；超过 8 条有「看全部」去列表", async () => {
  const { page, errors } = await 打开({ 看板: { overdue: 10, today: 0, later: 3 } });
  expect(await page.locator(".btodo-col-h b").allInnerTexts()).toEqual(["已逾期", "今天到期", "待跟进"]);
  expect(await page.locator(".btodo-col-n").allInnerTexts()).toEqual(["10", "0", "3"]);
  expect(await page.locator(".btodo-col-overdue .btodo-k").count()).toBe(8);
  expect(await page.locator(".btodo-col-later .btodo-k").count()).toBe(3);
  expect(await page.locator(".btodo-col-today .btodo-col-empty").innerText()).toBe("今天没有到期的");
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("看板");
  // 卡片：项目名 + 级别、去跟进；没有表
  const 卡 = page.locator(".btodo-col-overdue .btodo-k").nth(1);
  expect(await 卡.locator(".cust-level").innerText()).toBe("S");
  expect(await 卡.locator(".btodo-k-go").getAttribute("href")).toBe("/projects/p1");
  expect(await 卡.locator(".btodo-k-over").innerText()).toMatch(/^逾 \d+ 天$/);
  expect(await page.locator(".btodo thead").count()).toBe(0);
  // 只有超出 8 条的那列有「看全部」
  expect(await page.locator(".btodo-col-more").allInnerTexts()).toEqual(["看全部 10 条 ›"]);
  await page.locator(".btodo-col-more").click();
  expect(await 去了(page)).toEqual(["/overview?f=overdue&lay=list"]);
  expect(errors).toEqual([]); await page.close();
});

it("看板 / 列表切换：点列表写 lay=list，点看板去掉 lay；ownerId 照带、回第一页", async () => {
  const { page } = await 打开({ 看板: {} }, 1280, "/overview?ownerId=u1");
  await page.locator(".btodo-lay .ant-segmented-item", { hasText: "列表" }).click();
  expect(await 去了(page)).toEqual(["/overview?ownerId=u1&lay=list"]);
  await page.close();
  const b = await 打开({ 布局: "list" }, 1280, "/overview?ownerId=u1&lay=list&p=2");
  await b.page.locator(".btodo-lay .ant-segmented-item", { hasText: "看板" }).click();
  expect(await 去了(b.page)).toEqual(["/overview?ownerId=u1"]);
  await b.page.close();
});

it("看板一条都没有：整块「没有待办」，不摆三列", async () => {
  const { page } = await 打开({ 看板: { overdue: 0, today: 0, later: 0 }, 计数: { overdue: 0, today: 0, week: 0, all: 0 } });
  expect(await page.locator(".btodo-list").first().innerText()).toContain("没有待办");
  expect(await page.locator(".btodo-col").count()).toBe(0);
  await page.close();
});

it("回收提醒：开了按节点一条横条 + 总数 + 去看；没开 / 没设天数各一句话；不给不摆", async () => {
  const { page } = await 打开({ 看板: {}, 回收: 回收开 });
  const 块 = page.locator('section[aria-label="回收提醒"]');
  expect(await 块.locator(".btodo-recycle-sum").innerText()).toBe("3 天内回公海 5 个");
  expect(await 块.locator(".btodo-rc-k").allInnerTexts()).toEqual(["潜客培育 · 7 天没跟进收回", "某个名字特别长特别长特别长特别长的节点 · 15 天没跟进收回", "痛点挖掘 · 7 天没跟进收回"]);
  expect(await 块.locator(".btodo-rc-v").allInnerTexts()).toEqual(["4", "1", "0"]);
  expect(await 块.getByRole("link", { name: "去看 ›" }).getAttribute("href")).toBe("/projects?f=due-soon");
  await page.close();
  const 关 = await 打开({ 看板: {}, 回收: { 开: false, 条: [], 总数: 0 } });
  expect(await 关.page.locator(".btodo-recycle").innerText()).toContain("组织规则里没开超时回收");
  expect(await 关.page.locator(".btodo-recycle-sum").count()).toBe(0);
  await 关.page.close();
  const 空 = await 打开({ 看板: {}, 回收: { 开: true, 条: [], 总数: 0 } });
  expect(await 空.page.locator(".btodo-recycle").innerText()).toContain("线索、商机的节点都没设回收天数。");
  await 空.page.close();
  const 无 = await 打开({ 看板: {} });
  expect(await 无.page.locator(".btodo-recycle").count()).toBe(0);
  await 无.page.close();
});

it("我的 / 团队：只是选人下拉的快捷键——我的 = ownerId=自己，团队 = 去掉 ownerId，都回第一页；没给「我」不摆", async () => {
  const { page } = await 打开({ 看板: {}, 我: "me", 当前: "u1" }, 1280, "/overview?ownerId=u1&p=3&f=overdue");
  const 段 = page.locator('.data-shell-scope');
  expect(await 段.locator(".ant-segmented-item").allInnerTexts()).toEqual(expect.arrayContaining(["我的", "团队"]));
  await 段.locator(".ant-segmented-item", { hasText: "我的" }).click();
  await 段.locator(".ant-segmented-item", { hasText: "团队" }).click();
  expect(await 去了(page)).toEqual(["/overview?ownerId=me&f=overdue", "/overview?f=overdue"]);
  await page.close();
  const 无 = await 打开({ 看板: {} });
  expect(await 无.page.locator(".data-shell-scope").count()).toBe(0);
  await 无.page.close();
});

it.each([1024, 1280])("看板 + 回收提醒 + 我的/团队 %ipx：不横向溢出，三列一行，长名字单行省略", async (w) => {
  const { page } = await 打开({ 看板: { overdue: 10, today: 2, later: 3 }, 回收: 回收开, 我: "me" }, w);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const ys = await page.locator(".btodo-col").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(ys).size).toBe(1);
  // 卡上的项目名、内容、回收条节点名：单行、省略、不撑出卡
  for (const sel of [".btodo-k-proj", ".btodo-k-t", ".btodo-rc-k"]) {
    const r = await page.locator(sel).first().evaluate((e) => {
      const s = getComputedStyle(e); const p = e.closest(".btodo-k, .btodo-rc-row")!.getBoundingClientRect(); const b = e.getBoundingClientRect();
      return { ws: s.whiteSpace, to: s.textOverflow, 出: b.right > p.right + 1, 高: b.height };
    });
    expect(r.ws, sel).toBe("nowrap");
    expect(r.to, sel).toBe("ellipsis");
    expect(r.出, sel).toBe(false);
  }
  // 顶上那一行（选人 + 我的/团队）不折行
  const 行 = await page.locator(".data-shell-bar-who").evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top)));
  expect(new Set(行).size).toBe(1);
  await page.close();
});

for (const 宽 of [1280, 375]) {
  it(`搬来的待办 / 计划带「从 某某 接手带来」小标（列表、看板各一份）；宽 ${宽}：长客户名 + 长原负责人名一行省略、不撑出横向滚动（E-597 四.3）`, async () => {
    for (const 布局 of ["list", "board"]) {
      const 参 = 布局 === "board" ? { 布局, 看板: { overdue: 4, today: 3, later: 3 } } : { 布局 };
      const { page, errors } = await 打开(参, 宽);
      await page.locator(".btodo-carry").first().waitFor();
      const 标们 = await page.locator(".btodo-carry").evaluateAll((es) => es.map((e) => ({ 字: (e as HTMLElement).innerText, title: e.getAttribute("title"), 高: e.getBoundingClientRect().height, 省略: e.scrollWidth > e.clientWidth })));
      expect(标们.some((x) => x.字 === "从 乙 接手带来")).toBe(true);
      const 长 = 标们.find((x) => x.字.includes("的原负责人"));
      expect(长?.title).toContain("接手带来");
      expect(长?.高).toBeLessThan(30);
      expect(长?.省略).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
      await page.close();
    }
  });
}

it("P-公海-36 公海客户上自己名下的待办：行首没有勾（服务端一律先领取再改）；别的行照旧有勾", async () => {
  const { page, errors } = await 打开({ 公海: true, 行数: 6 });
  expect(await page.getByRole("checkbox").count()).toBe(4);
  expect(await page.getByRole("checkbox", { name: /^完成「第0条/ }).count()).toBe(0);
  expect(await page.getByRole("checkbox", { name: /^完成「第1条/ }).count()).toBe(0);
  expect(await page.getByRole("checkbox", { name: /^完成「第2条/ }).count()).toBe(1);
  expect(errors).toEqual([]);
  await page.close();
});

it("系统管理员在公海客户上也不给勾（别人名下、自己名下都一样）；别的行照旧有勾", async () => {
  const { page, errors } = await 打开({ 公海: true, 管理员: true, 行数: 6 });
  expect(await page.getByRole("checkbox").count()).toBe(4);
  expect(await page.getByRole("checkbox", { name: /^完成「第0条/ }).count()).toBe(0);
  expect(await page.getByRole("checkbox", { name: /^完成「第1条/ }).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});
