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
import { 读全局样式 } from "./css-read";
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
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "const 写=async()=>{if(window.__断网)throw new TypeError('Failed to fetch');return window.__挡?{ok:false,error:window.__挡}:{ok:true}};export const toggleTask=写,completePlan=写;export const 沟通可选项目=async()=>({ok:true,项目们:null,能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 记项目沟通Action=async()=>({ok:true});"));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataShell from '@/packs/board/ui/overview/DataShell';
    import BoardTodos from '@/packs/board/ui/overview/BoardTodos';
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
    const 同组=(xs,开)=>开?xs.map((x)=>({...x,customerId:'c0',customerName:'同一客户',projectName:'同一项目',去:'/projects/p0'})):xs;
    const 列行=(前,n,开)=>同组(行(n),开).map((x,i)=>({...x,key:前+':'+i,时间:前==='later'&&i===n-1?null:x.时间,projectLevel:i%2?'S':null}));
    window.__画=(o)=>{
      const n=o.行数??8;
      const 计数=o.计数??{overdue:3,today:2,week:1,all:45};
      const 数=o.看板?undefined:{计数, 总数:o.总数??n, 页:o.页??1, 行:行(n).map((x,i)=>o.公海&&i<2?{...x,客户在公海:true,ownerId:'me'}:x)};
      const 看板=o.看板?{计数, 列:{
        overdue:{总数:o.看板.overdue??10,行:列行('overdue',Math.min(8,o.看板.overdue??10),o.同组)},
        today:{总数:o.看板.today??0,行:列行('today',Math.min(8,o.看板.today??0),o.同组)},
        later:{总数:o.看板.later??3,行:列行('later',Math.min(8,o.看板.later??3),o.同组)},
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
  await page.addStyleTag({ content: 读全局样式() });
  await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") }); // 和 overview/page.tsx 一样
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator(".btodo-strip").waitFor();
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
  // 用户 12-25 一轮审看：四张卡改成公用数字条（UI-1226-戊二）
  const 卡 = page.locator(".btodo-strip .kit-metric");
  expect(await 卡.locator(".kit-metric-k").allInnerTexts()).toEqual(["逾期", "今天到期", "本周到期", "全部待办"]);
  expect(await 卡.locator(".kit-metric-v").allInnerTexts()).toEqual(["3", "2", "1", "45"]);
  expect(await 卡.nth(0).getAttribute("data-tone")).toBe("逾期");
  expect(await 卡.nth(3).locator(".kit-metric-v").getAttribute("aria-pressed")).toBe("true");
  expect(await 卡.nth(0).locator(".kit-metric-v").getAttribute("aria-pressed")).toBe("false");
  // 11-02：「全部 / 任务 / 跟进计划」和「去计划页」删了，这张表就是任务
  expect(await page.locator('[aria-label="待办类型"]').count()).toBe(0);
  // 全部待办才有「看板 / 列表」；没给看板 = 列表
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("列表");
  expect(await page.getByRole("link", { name: "去计划页" }).count()).toBe(0);
  expect(await page.locator(".btodo thead th").allInnerTexts()).toEqual(["", "到期", "内容", "客户", "负责人", "状态", "操作"]);
  const t = await page.locator(".btodo tbody").innerText();
  for (const s of ["华东二期产线改造项目", "没定日期", "逾期", "今天", "之后"]) expect(t).toContain(s);
  expect(t).not.toContain("跟进计划");
  // 8 条一页放得下，不摆分页
  expect(await page.locator(".ant-pagination").count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
});

it("逾期是 0：不红", async () => {
  const { page } = await 打开({ 计数: { overdue: 0, today: 2, week: 1, all: 3 } });
  expect(await page.locator(".btodo-strip .kit-metric").nth(0).getAttribute("data-tone")).toBe("淡");
  await page.close();
});

it("点卡换 f=、回到第一页，旧链接带的 kind= 顺手去掉；选中的卡再点不动", async () => {
  const { page } = await 打开({ 卡: "week" }, 1280, "/overview?ownerId=u1&f=week&kind=plan&p=2");
  expect(await page.locator(".btodo-strip .kit-metric-v").nth(2).getAttribute("aria-pressed")).toBe("true");
  // 现状主题卡头带计数（R-B R1）
  expect((await page.locator(".btodo-head .section-title").innerText()).replace(/\s+/g, "")).toBe("本周到期（1）");
  await page.locator(".btodo-strip .kit-metric-v").nth(2).click();
  expect(await 去了(page)).toEqual([]);
  await page.locator(".btodo-strip .kit-metric-v").nth(0).click();
  // T-0246：筛了某张卡，「看板 / 列表」胶囊照摆，停在「列表」
  expect(await page.locator(".btodo-lay").count()).toBe(1);
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("列表");
  expect(await 去了(page)).toEqual(["/overview?ownerId=u1&f=overdue"]);
  await page.close();
});

it("T-0246：筛着逾期 / 本周时「看板 / 列表」胶囊还在；点看板 = 回全部待办的看板（去掉 f、kind、p，ownerId 照带）；点列表不动", async () => {
  const { page } = await 打开({ 卡: "overdue" }, 1280, "/overview?ownerId=u1&f=overdue&kind=plan&p=2");
  expect(await page.locator(".btodo-lay .ant-segmented-item").allInnerTexts()).toEqual(["看板", "列表"]);
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("列表");
  await page.locator(".btodo-lay .ant-segmented-item", { hasText: "列表" }).click();
  expect(await 去了(page)).toEqual([]);
  await page.locator(".btodo-lay .ant-segmented-item", { hasText: "看板" }).click();
  expect(await 去了(page)).toEqual(["/overview?ownerId=u1"]);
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
  const ys = await page.locator(".btodo-strip .kit-metric").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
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
  const r = await page.locator(".btodo-strip .kit-metric").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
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
  await page.locator(".btodo-strip .kit-metric-v").nth(1).hover();
  expect(await page.locator(".btodo-strip .kit-metric-v").nth(1).evaluate((e) => getComputedStyle(e).transform)).toBe("none");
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
  expect(await page.locator(".btodo-col-overdue .kit-row").count()).toBe(8);
  expect(await page.locator(".btodo-col-later .kit-row").count()).toBe(3);
  expect((await page.locator(".btodo-col-today .btodo-col-empty").innerText()).trim()).toBe("今天没有到期的");
  expect(await page.locator(".btodo-lay .ant-segmented-item-selected").innerText()).toBe("看板");
  // 清单行（用户 12-25 一轮审看）：项目名链去项目页、级别彩色字母、逾几天；没有表
  const 卡 = page.locator(".btodo-col-overdue .kit-row").nth(1);
  expect(await 卡.locator(".cust-level").innerText()).toBe("S");
  expect(await 卡.locator(".kit-row-meta a").getAttribute("href")).toBe("/projects/p1");
  expect(await 卡.locator(".btodo-k-over").innerText()).toMatch(/逾 \d+ 天$/);
  expect(await page.locator(".btodo thead").count()).toBe(0);
  // 只有超出 8 条的那列有「看全部」
  expect(await page.locator(".btodo-col-more").allInnerTexts()).toEqual([expect.stringMatching(/^看全部 10 条\s*$/)]);
  expect(await page.locator(".btodo-col-more .anticon-right").count()).toBe(1);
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
  // 数字条也挂 btodo-list（UI-1226 我们的样子 §2），这里点名取清单那一块
  expect(await page.locator('section[aria-label="待办列表"]').innerText()).toContain("没有待办");
  expect(await page.locator(".btodo-col").count()).toBe(0);
  await page.close();
});

it("回收提醒：开了按节点一条横条 + 总数 + 去看；没开写一行说明；没要回收的 / 不给不摆", async () => {
  const { page } = await 打开({ 看板: {}, 回收: 回收开 });
  const 块 = page.locator('section[aria-label="回收提醒"]');
  expect(await 块.locator(".btodo-recycle-sum").innerText()).toBe("3 天内回公海的项目 5 个");
  expect(await 块.locator(".btodo-rc-k").allInnerTexts()).toEqual(["潜客培育 · 7 天没跟进收回", "某个名字特别长特别长特别长特别长的节点 · 15 天没跟进收回", "痛点挖掘 · 7 天没跟进收回"]);
  expect(await 块.locator(".btodo-rc-v").allInnerTexts()).toEqual(["4", "1", "0"]);
  expect(await 块.getByRole("link", { name: "去看", exact: true }).getAttribute("href")).toBe("/projects?f=due-soon");
  await page.close();
  // 组织规则没开超时回收：留一行淡字说明没开（UI-1226 审查乙）
  const 没开 = await 打开({ 看板: {}, 回收: { 开: false, 条: [], 总数: 0 } });
  expect(await 没开.page.locator(".btodo-recycle .btodo-recycle-off").innerText()).toBe("组织规则里没开超时回收，项目不会因为没跟进自动回公海。");
  await 没开.page.close();
  // 开了但一个都没有 = 不摆；被「客户回收」接管时照实说
  for (const 回收 of [{ 开: true, 条: [], 总数: 0 }, { ...回收开, 总数: 0 }]) {
    const 关 = await 打开({ 看板: {}, 回收 });
    expect(await 关.page.locator(".btodo-recycle").count()).toBe(0);
    await 关.page.close();
  }
  const 管 = await 打开({ 看板: {}, 回收: { 开: false, 条: [], 总数: 0, 接管: true } });
  const 话 = await 管.page.locator(".btodo-recycle").innerText();
  expect(话).toContain("超时回收开着，但被「客户回收」接管");
  expect(话).not.toContain("没开超时回收");
  await 管.page.close();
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
  for (const sel of [".btodo-col-list .kit-row-title", ".btodo-rc-k"]) {
    const r = await page.locator(sel).first().evaluate((e) => {
      const s = getComputedStyle(e); const p = e.closest(".kit-row, .btodo-rc-row")!.getBoundingClientRect(); const b = e.getBoundingClientRect();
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
      // 看板走公用清单行：全文不用原生 title，悬停出统一浮层（同跟进计划，c09f6e44cf）；列表表格照旧 title
      if (布局 === "list") expect(长?.title).toContain("接手带来");
      else if (宽 >= 768) {
        await page.locator(".btodo-carry", { hasText: "的原负责人" }).first().hover();
        await page.getByRole("tooltip").filter({ hasText: /从 .*的原负责人.* 接手带来/ }).waitFor();
      }
      expect(长?.高).toBeLessThan(30);
      expect(长?.省略).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
      await page.close();
    }
  });
}

// ---- UI-1208f D1 守卫 ----
for (const 宽 of [1280, 1024, 390]) {
  it(`【严重】列表行无固定高度，同一行内容不叠不溢出；有负责人、状态、去跟进（宽 ${宽}）`, async () => {
    const { page, errors } = await 打开({ 行数: 6 }, 宽);
    await page.locator(".btodo tbody tr.btodo-row").first().waitFor();
    const 行们 = await page.locator(".btodo tbody tr.btodo-row").evaluateAll((trs) => trs.map((tr) => {
      const r = tr.getBoundingClientRect();
      const 固定高 = [tr, ...tr.querySelectorAll("td")].some((e) => { const s = (e as HTMLElement).style; return s.height !== "" || s.lineHeight !== ""; });
      const 小行高 = [...tr.querySelectorAll("td, td *")].some((e) => { const s = getComputedStyle(e); const lh = parseFloat(s.lineHeight); const fs = parseFloat(s.fontSize); return !Number.isNaN(lh) && lh / fs < 1.4 - 0.01 && e.children.length === 0 && (e.textContent ?? "").trim() !== ""; });
      // 同一行里单元格内的内容框不越出本行上下沿
      const 越出 = [...tr.querySelectorAll("td > *")].some((e) => { const b = e.getBoundingClientRect(); return b.height > 0 && (b.top < r.top - 1 || b.bottom > r.bottom + 1); });
      const 下一行 = tr.nextElementSibling?.getBoundingClientRect();
      return { 固定高, 小行高, 越出, 压下一行: 下一行 ? r.bottom > 下一行.top + 1 : false, 高: r.height, 末格: (tr.lastElementChild as HTMLElement).innerText.trim(), 状态: (tr.children[tr.children.length - 2] as HTMLElement).innerText.trim(), 负责人: (tr.children[tr.children.length - 3] as HTMLElement).innerText.trim() };
    }));
    expect(行们.length).toBe(6);
    for (const x of 行们) {
      expect(x.固定高).toBe(false); expect(x.小行高).toBe(false); expect(x.越出).toBe(false); expect(x.压下一行).toBe(false);
      expect(x.高).toBeGreaterThanOrEqual(32);
      expect(x.末格).toBe("去跟进"); expect(x.状态).not.toBe(""); expect(x.负责人).not.toBe("");
    }
    // 去跟进是真链接、直达已有的项目 / 客户路由
    expect(await page.locator(".btodo .btodo-go").first().getAttribute("href")).toMatch(/^\/projects\/p\d+$/);
    expect(errors).toEqual([]); await page.close();
  });
}

it("统计条：0 值浅灰（不只逾期）；选中那格整圈描边 + 浅光环，不再是底边色条", async () => {
  const { page } = await 打开({ 计数: { overdue: 0, today: 0, week: 2, all: 2 } });
  const 格 = page.locator(".btodo-strip .kit-metric");
  const 色们 = await 格.locator(".kit-metric-v").evaluateAll((es) => es.map((e) => getComputedStyle(e).color));
  expect(色们[0]).toBe(色们[1]);
  expect(色们[2]).not.toBe(色们[1]);
  expect(await 格.evaluateAll((es) => es.map((e) => e.getAttribute("data-tone")))).toEqual(["淡", "淡", null, null]);
  await page.close();
});

it("看板行：接手带来写在下一行；同一项目连着几条，每条都有名字和链接、后几条写淡；今天到期空列居中带对勾", async () => {
  // 用户 12-25 一轮审看：看板卡改公用清单行、去灰标签（UI-1226-戊二）
  const { page, errors } = await 打开({ 同组: true, 看板: { overdue: 4, today: 0, later: 3 } });
  expect(await page.locator(".btodo-col-list .kit-row-meta .btodo-carry").count()).toBeGreaterThan(0);
  const 链 = page.locator(".btodo-col-overdue .kit-row .kit-row-meta a");
  expect(await 链.evaluateAll((es) => es.map((e) => [e.textContent, e.getAttribute("href")]))).toEqual(Array(4).fill(["同一项目", "/projects/p0"]));
  const 色 = await 链.evaluateAll((es) => es.map((e) => getComputedStyle(e).color));
  expect(色[1]).not.toBe(色[0]);
  expect(色[3]).toBe(色[1]);
  const 空 = page.locator(".btodo-col-today .btodo-col-empty");
  const 列框 = (await page.locator(".btodo-col-today").boundingBox())!; const 空框 = (await 空.boundingBox())!;
  expect(Math.abs((空框.x + 空框.width / 2) - (列框.x + 列框.width / 2))).toBeLessThan(2);
  expect(await 空.locator(".btodo-col-empty-ok .anticon-check").isVisible()).toBe(true);
  expect(errors).toEqual([]); await page.close();
});


it("J 数字条选中：只加粗、不画框不铺底；480 宽 2×2", async () => {
  const { page, errors } = await 打开();
  const 选 = page.locator(".btodo-strip .kit-metric[data-on]");
  expect(await 选.count()).toBe(1);
  const 样 = await 选.evaluate(e => { const c = getComputedStyle(e); return { 影: c.boxShadow, 键重: getComputedStyle(e.querySelector(".kit-metric-k")!).fontWeight }; });
  expect(样.影, "不画框（用户 12-25）").toBe("none");
  expect(样.键重).toBe("600");
  expect(errors).toEqual([]);
  await page.close();
  const 窄 = await 打开({}, 480);
  const 列数 = await 窄.page.locator(".btodo-strip .kit-metrics-l").evaluate(e => getComputedStyle(e).gridTemplateColumns.split(" ").length);
  expect(列数).toBe(2);
  await 窄.page.close();
});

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

// T-1281：断网点完成，勾退回、标题旁说是网络；服务端回了原因照写原因
for (const [名, 键, 值, 话] of [["断网", "__断网", true, "网络断了一下，没连上服务器，请检查网络后再试"], ["服务端回原因", "__挡", "只有负责人能完成", "只有负责人能完成"], ["成功", "__无", true, "已完成「第0条"]] as const) {
  it(`点完成（${名}）`, async () => {
    const { page, errors } = await 打开({ 行数: 4 });
    await page.evaluate(([k, v]) => { Reflect.set(window, k as string, v); }, [键, 值] as const);
    const 勾 = page.getByRole("checkbox", { name: /^完成「第0条/ });
    await 勾.click();
    await page.getByText(话).first().waitFor();
    if (名 !== "成功") await expect.poll(() => 勾.isChecked()).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  });
}
