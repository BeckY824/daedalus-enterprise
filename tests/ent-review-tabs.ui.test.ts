/**
 * 企业版复盘页 11-01 版式融合：卡点 / 沟通页签、数据页签「现在」最上面那几块的界面。
 *
 *   卡点：11-01 卡点页签换成卡点 v2 三栏看板（待接受 / 处理中 / 已解决，见 BoardBlockers），这里只量三栏摆得出、筛选写地址、窄屏不溢出
 *   沟通：方式下拉写 m=、时间分段写 t=（自定义再摆日期段，写 tf= tt=）、时间线卡片（发起 / 附件 / 编号有才摆）、点一条去项目页、空态、旁边「还没沟通过的项目」和它的空态
 *   数据：六格 KPI（3 天内回公海没开 = —）、卡点摘要（R-B）、超时预警和两种空
 *   Windows 1024：不横向溢出、长名字单行省略
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-review-tabs", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "const 记=(u)=>{(window.__去||(window.__去=[])).push(u)};export const useRouter=()=>({push:记,refresh(){},replace:记});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/blocker-actions$/, "const f=async()=>({ok:true});export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f;");
  stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import BoardBlockers from '@/packs/board/ui/overview/BoardBlockers';
    import BoardTalks from '@/packs/board/ui/overview/BoardTalks';
    import {复盘概况排, 复盘提醒排} from '@/packs/board/ui/overview/ReviewSummary';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域销售中心';
    const 前天=new Date(Date.now()-2*86400000).toISOString(), 后天=new Date(Date.now()+2*86400000).toISOString();
    const 卡=(i,status)=>({id:'b'+i,code:'BLK-20261101-0'+i,title:'报价卡住'+长,projectId:'p'+i,项目:'华东二期产线改造项目'+长,followUpId:'f'+i,phase:'订单',type:'重要卡点',impact:'可能丢单',
      原因们:[{id:'r1',name:'价格'+长,status:'启用'}],description:'第'+i+'个卡点：'+长,status,发布人:'很长很长的发布人名字',resourceRequest:null,solution:null,result:null,
      resolvedAt:status==='已解决'?后天:null,createdAt:前天,流转:[],认领:status==='待接受'?[]:[{名字:'认领人'+长,done:status==='已解决',note:null,doneAt:null,是我:false}],
      进度:{完成:status==='已解决'?1:0,共:status==='待接受'?0:1},能:{认领:status==='待接受',完成:false,最后一个:false,删:false}});
    const 栏={待接受:[卡(0,'待接受'),卡(1,'待接受')],处理中:[卡(2,'处理中')],已解决:[卡(3,'已解决')]};
    const 统计={未解决:3,已解决:1,按影响:[{名:'可能丢单',数:3}],按原因:[{id:'r1',名:'价格'+长,状态:'启用',数:3},{id:'r2',名:'前台新加的',状态:'待审核',数:1}]};
    const 沟通=(n)=>Array.from({length:n},(_,i)=>({
      id:'f'+i, 时间:'2026-10-2'+(i%9)+'T09:00:00.000Z', projectId:'p'+i, 项目:'华东二期产线改造项目'+长, 节点:'潜客培育', 客户:长+i, 方式:'线下拜访',
      标题:'第'+i+'次回访', 内容:i===0?'第0次回访':'聊了'+长+'的方案和报价', 负责人:'记录人'+i, 发起:i===1?'客户主动':null, 编号:i===1?'FUL0001':null, 附件:i===1?3:0,
    }));
    const 缺行=(n)=>Array.from({length:n},(_,i)=>({id:'q'+i,名:'没沟通的项目'+i+长,客户:长,节点:'潜客培育',负责人:'小'+i,建于:'2026-10-20T09:00:00.000Z'}));
    window.__画=(o)=>{
      let 里;
      if(o.页==='block'){
        里=<BoardBlockers 开 全部={o.全部??true} 栏={o.多?{...栏,待接受:Array.from({length:o.多},(_,i)=>卡(10+i,'待接受'))}:栏} 已解决共={1} 统计={统计} 项目们={[{id:'p0',name:'华东二期产线改造项目'+长}]} 原因们={[{id:'r1',name:'价格',status:'启用'}]} 筛={o.筛??{}}/>;
      } else if(o.页==='talk'){
        const n=o.行数??4;
        里=<BoardTalks 数={{总数:o.总数??n,页:1,行:沟通(n)}} 段={o.段??'all'} 区间={o.区间} 方式={o.方式??''} 只看自己={false} 缺={o.缺==null?undefined:{总数:o.缺,行:缺行(Math.min(5,o.缺))}}/>;
      } else {
        const 概={在跟:12,逾期任务:3,未解决卡点:0,已回款:123456,待回款:7890,外币项目:o.外币??0,将回公海:o.将回公海===undefined?2:o.将回公海,回收接管:o.接管};
        const 预警=Array.from({length:o.预警??2},(_,i)=>({id:'w'+i,名:'要回公海的项目'+i+长,节点:'潜客培育',负责人:'小'+i,回收日:'2026-11-0'+(i+2)}));
        里=<><复盘概况排 数={概} 本位币="CNY"/><复盘提醒排 分布={o.分布??{总数:0,按主体:[],按状态:[]}} 预警={预警} 将回公海={概.将回公海} 回收接管={概.回收接管}/></>;
      }
      createRoot(document.getElementById('root')).render(<App><main style={{padding:16}}>{里}</main></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(o: Record<string, unknown>, width = 1280, 地址 = "/overview"): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://ent.test${地址}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __画: (o: unknown) => void }).__画(x), o);
  await page.locator("main > *").first().waitFor();
  return { page, errors };
}
const 去了 = (page: Page) => page.evaluate(() => (window as unknown as { __去?: string[] }).__去 ?? []);
const 不溢出 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** 这些元素：单行、省略号、不超出所在卡片 */
async function 单行省略(page: Page, sel: string, 卡: string) {
  const r = await page.locator(sel).first().evaluate((e, 卡) => {
    const s = getComputedStyle(e); const p = e.closest(卡)!.getBoundingClientRect(); const b = e.getBoundingClientRect();
    return { ws: s.whiteSpace, to: s.textOverflow, 出: b.right > p.right + 1 };
  }, 卡);
  expect(r, sel).toEqual({ ws: "nowrap", to: "ellipsis", 出: false });
}

const 分布 = { 总数: 9, 按主体: [{ 主体: "客户", 数: 5 }, { 主体: "某个特别长特别长特别长特别长特别长的阻碍主体", 数: 3 }, { 主体: "没填", 数: 1 }], 按状态: [{ 状态: "待接受", 数: 4 }, { 状态: "处理中", 数: 5 }] };

it("卡点（R-A）：筛选条 / 概况卡 / 三栏各一块；点原因行写 br=、回第一页、ownerId 照带；范围三档", async () => {
  const { page, errors } = await 打开({ 页: "block" }, 1280, "/overview?tab=block&ownerId=u1&p=2");
  expect(await page.locator(".rbk-col").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))).toEqual(["待接受的卡点", "处理中的卡点", "已解决的卡点"]);
  // 预览包 C · P3-2：三栏等宽（没卡点的栏不再缩成 200，有卡点的栏不再占到一半多）
  const 栏宽 = await page.locator(".rbk-col").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(栏宽.length).toBe(3);
  expect(Math.max(...栏宽) - Math.min(...栏宽), `栏宽 ${栏宽}`).toBeLessThanOrEqual(1);
  // 栏头写「待接受（2）」，不再用状态胶囊
  expect((await page.locator(".rbk-col .rbk-card-t").allInnerTexts()).map((t) => t.replace(/\s+/g, ""))).toEqual(["待接受（2）", "处理中（1）", "已解决（1）"]);
  const 概况 = page.locator('section[aria-label="卡点概况"]');
  expect(await 概况.innerText()).toMatch(/3\s*未解决[\s\S]*1\s*已解决/);
  expect(await 概况.innerText()).toContain("按当前筛选");
  // 筛选不在概况卡里
  expect(await 概况.locator(".ant-select").count()).toBe(0);
  const 待接受栏 = page.locator('.rbk-col[aria-label="待接受的卡点"]');
  expect(await 待接受栏.innerText()).toContain("BLK-20261101-00");
  expect(await 待接受栏.innerText()).toContain("BLK-20261101-01");
  expect(await 待接受栏.getByRole("button", { name: /^认\s*领$/ }).count()).toBe(2);
  // 分栏里不再重复状态、待接受不写「还没人认领」；认领是描边钮，不是成排蓝实底
  expect(await 待接受栏.innerText()).not.toContain("还没人认领");
  expect(await 待接受栏.locator(".ant-btn-primary").count()).toBe(0);
  expect(await page.getByLabel("看哪些卡点").locator(".ant-segmented-item").allInnerTexts()).toEqual(["全部", "只看自己", "我认领的"]);
  // 待审核：名称后小橙标，不是整行橙色胶囊
  expect(await 概况.locator(".rbk-flag.is-warn").innerText()).toBe("待审核");
  await 概况.locator(".rbk-bar-row.is-btn").first().click();
  expect(await 去了(page)).toEqual(["/overview?tab=block&ownerId=u1&br=r1"]);
  // 「去审核 ›」只给能管的（系统管理员）：这里没给
  expect(await page.getByRole("link", { name: /去审核/ }).count()).toBe(0);
  expect(errors).toEqual([]); await page.close();
  const 己 = await 打开({ 页: "block", 全部: false });
  expect(await 己.page.getByLabel("看哪些卡点").locator(".ant-segmented-item").allInnerTexts()).toEqual(["全部", "我认领的"]);
  await 己.page.close();
});

it("卡点：换范围一次写好 bo / bm（另一个清掉）；有筛才出「重置」", async () => {
  const { page } = await 打开({ 页: "block", 筛: { 只看自己: true } }, 1280, "/overview?tab=block&bo=1");
  expect(await page.getByLabel("看哪些卡点").locator(".ant-segmented-item-selected").innerText()).toBe("只看自己");
  expect(await page.getByRole("button", { name: /^重\s*置$/ }).count()).toBe(1);
  await page.getByLabel("看哪些卡点").locator(".ant-segmented-item", { hasText: "我认领的" }).click();
  expect(await 去了(page)).toEqual(["/overview?tab=block&bm=1"]);
  await page.close();
  const 无 = await 打开({ 页: "block" }, 1280, "/overview?tab=block");
  expect(await 无.page.getByRole("button", { name: /^重\s*置$/ }).count()).toBe(0);
  // 下拉写选中值「全部原因」，不靠占位字
  expect(await 无.page.locator(".rbk-sels .ant-select-content").allInnerTexts()).toEqual(["全部原因", "全部类型", "全部影响", "全部项目"]);
  await 无.page.close();
});

it("沟通：时间线卡片；发起 / 附件 / 编号有才摆；标题和内容一样只摆一次；点一条去项目页", async () => {
  const { page, errors } = await 打开({ 页: "talk", 缺: 7 });
  expect(await page.locator("ol.rtalk-tl > li.rtalk-i").count()).toBe(4);
  const 二 = page.locator(".rtalk-k").nth(1);
  // R-B：末行一行灰字「方式 · 发起 · 附件 · 记录人」，编号悬停看
  expect(await 二.locator(".rtalk-foot").innerText()).toBe("线下拜访 · 客户主动 · 附件 3 个 · 记录人1");
  expect(await 二.locator(".rtalk-foot").getAttribute("title")).toBe("编号 FUL0001");
  expect(await page.locator(".rtalk-k").nth(2).locator(".rtalk-foot").innerText()).toBe("线下拜访 · 记录人2");
  expect(await page.locator(".rtalk-k").first().locator(".rtalk-t").innerText()).toBe("第0次回访");
  await 二.click();
  expect(await 去了(page)).toEqual(["/projects/p1"]);
  // 旁边：还没沟通过的项目，5 个 + 看全部
  const 旁 = page.locator('aside[aria-label="还没沟通过的项目"]');
  expect(await 旁.locator(".rtalk-miss li").count()).toBe(5);
  expect(await 旁.locator(".rtalk-miss a").first().getAttribute("href")).toBe("/projects/q0");
  expect(await 旁.getByRole("link", { name: "看全部 7 个" }).getAttribute("href")).toBe("/projects?f=no-follow");
  expect(errors).toEqual([]); await page.close();
});

it("沟通：方式下拉写 m=、选「全部方式」去掉 m；时间分段写 t=；都回第一页、ownerId 照带", async () => {
  const { page } = await 打开({ 页: "talk", 方式: "VISIT", 段: "30" }, 1280, "/overview?tab=talk&ownerId=u1&t=30&m=VISIT&p=2");
  expect(await page.locator(".rtalk-m .ant-select-content").innerText()).toBe("线下拜访");
  await page.locator(".rtalk-m").click();
  await page.locator(".ant-select-item-option", { hasText: "微信沟通" }).click();
  await page.locator(".rtalk-m").click();
  await page.locator(".ant-select-item-option", { hasText: "全部方式" }).click();
  await page.locator('[aria-label="时间范围"] .ant-segmented-item').first().click();
  expect(await 去了(page)).toEqual([
    "/overview?tab=talk&ownerId=u1&t=30&m=WECHAT",
    "/overview?tab=talk&ownerId=u1&t=30",
    // 连着点：接着上一步没落定的地址往下改（T-1765 pending-params），刚去掉的方式不会又带回来
    expect.stringMatching(/^\/overview\?tab=talk&ownerId=u1&t=\d+$/),
  ]);
  await page.close();
});

it("沟通 · 自定义：日期段摆在分段后面、回显两头；挑一段写 t=custom&tf&tt、回第一页；换回别的段 tf / tt 一起去掉", async () => {
  const 区间 = { from: "2026-10-01", to: "2026-10-31" };
  const { page, errors } = await 打开({ 页: "talk", 段: "custom", 区间 }, 1280, "/overview?tab=talk&ownerId=u1&t=custom&tf=2026-10-01&tt=2026-10-31&p=2");
  expect(await page.locator('[aria-label="时间范围"] .ant-segmented-item-selected').innerText()).toBe("自定义");
  // R-B：时间段在卡外筛选条
  const 框 = page.locator(".rtalk-bar .custom-range input");
  expect(await 框.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(["2026-10-01", "2026-10-31"]);
  // 没有清空按钮
  expect(await page.locator(".rtalk-bar .custom-range .ant-picker-clear").count()).toBe(0);
  await 框.first().click();
  await 框.first().fill("2026-09-01");
  await 框.first().press("Enter");
  await 框.last().fill("2026-09-30");
  await 框.last().press("Enter");
  await page.waitForTimeout(100);
  await page.locator('[aria-label="时间范围"] .ant-segmented-item').first().click();
  expect(await 去了(page)).toEqual([
    "/overview?tab=talk&ownerId=u1&t=custom&tf=2026-09-01&tt=2026-09-30",
    "/overview?tab=talk&ownerId=u1&t=7",
  ]);
  expect(errors).toEqual([]); await page.close();
  // 别的段不摆日期段
  const 别 = await 打开({ 页: "talk", 段: "30" });
  expect(await 别.page.locator(".custom-range").count()).toBe(0);
  await 别.page.close();
});

it("沟通：没记录 → 「没有沟通记录」；筛过时提示选全部；缺沟通是 0 → 不占一列（用户 12-25 一轮审看：复盘沟通页右栏没内容时左边铺满）；不给缺不摆旁栏", async () => {
  const { page } = await 打开({ 页: "talk", 行数: 0, 方式: "VISIT", 缺: 0 });
  expect(await page.locator(".btodo-list").first().innerText()).toMatch(/没有沟通记录[\s\S]*时间、方式都选「全部」看看/);
  expect(await page.locator(".rtalk-side").count()).toBe(0);
  expect(await page.locator(".rtalk-wrap.rtalk-has-side").count()).toBe(0);
  await page.close();
  const 无 = await 打开({ 页: "talk" });
  expect(await 无.page.locator(".rtalk-side").count()).toBe(0);
  await 无.page.close();
});

it("数据 · 现在：六格 KPI、链接、逾期有数标红；卡点摘要 + 超时预警", async () => {
  const { page, errors } = await 打开({ 页: "data", 分布 });
  // UI-1226 戊三（用户 12-25 一轮审看）：十个数字收成公用数字条
  const 格 = page.locator('ul[aria-label="现在手上"] .kit-metric');
  expect(await 格.locator(".kit-metric-k").allInnerTexts()).toEqual(["在跟项目", "逾期任务", "未解决卡点", "已回款", "待回款", "3 天内回公海的项目"]);
  const 值 = await 格.locator(".kit-metric-v").allInnerTexts();
  expect(值[0]).toBe("12"); expect(值[1]).toBe("3"); expect(值[5]).toBe("2");
  // R-B（D39）：金额窄格缩写，全值在悬停
  expect(值[3]).toMatch(/12\.3 万/);
  expect(await 格.nth(1).locator("a").getAttribute("href")).toBe("/overview?tab=todo&f=overdue");
  expect(await 格.nth(5).locator("a").getAttribute("href")).toBe("/projects?f=due-soon");
  expect(await 格.nth(1).getAttribute("data-tone")).toBe("逾期");
  expect(await 格.nth(2).getAttribute("data-tone")).not.toBe("逾期");
  expect((await page.locator('.rkpi-pair section[aria-label="卡点"] .rkpi-blk-sum').innerText()).replace(/\s+/g, "")).toBe("未解决卡点9条·原因前三：客户5、某个特别长特别长特别长特别长特别长的阻碍主体3、没填1");
  const 警 = page.locator(".rkpi-warn li");
  expect(await 警.count()).toBe(2);
  expect(await 警.first().innerText()).toMatch(/要回公海的项目0[\s\S]*潜客培育 · 小0[\s\S]*2026-11-02 收回/);
  expect(await page.getByRole("link", { name: "看全部 2 个" }).getAttribute("href")).toBe("/projects?f=due-soon");
  expect(errors).toEqual([]); await page.close();
});

it("数据 · 现在：超时回收开着但被客户回收接管 → 照实说，不说没开", async () => {
  const { page } = await 打开({ 页: "data", 将回公海: null, 接管: true, 预警: 0 });
  const 话 = await page.locator('section[aria-label="超时预警"]').innerText();
  expect(话).toContain("超时回收开着，但被「客户回收」接管");
  expect(话).not.toContain("没开超时回收");
  await page.close();
});

it("数据 · 现在：超时回收没开 → 那格「—」、预警写一句话；开了没项目 → 空态；没卡点 → 空态", async () => {
  const { page } = await 打开({ 页: "data", 将回公海: null, 预警: 0 });
  const 值 = await page.locator(".kit-metric-v").allInnerTexts();
  expect(值[5]).toBe("—");
  expect(await page.locator('.kit-metric').nth(5).locator("a").count()).toBe(0);
  expect(await page.locator('section[aria-label="超时预警"]').innerText()).toContain("组织规则里没开超时回收");
  expect(await page.locator('section[aria-label="卡点"]').innerText()).toContain("没有未解决的卡点");
  await page.close();
  const 空 = await 打开({ 页: "data", 将回公海: 0, 预警: 0 });
  expect(await 空.page.locator('section[aria-label="超时预警"]').innerText()).toContain("3 天内没有要回公海的项目");
  expect(await 空.page.locator('section[aria-label="超时预警"] a').count()).toBe(0);
  await 空.page.close();
});

it.each([1024, 1366])("Windows %ipx + 超长名字：三个页签都不横向溢出，沟通 / 数据的长名字单行省略", async (w) => {
  const 块 = await 打开({ 页: "block" }, w);
  await 块.page.waitForTimeout(150);
  expect(await 不溢出(块.page)).toBe(true);
  await 块.page.close();
  const 谈 = await 打开({ 页: "talk", 缺: 3 }, w);
  await 谈.page.waitForTimeout(150);
  expect(await 不溢出(谈.page)).toBe(true);
  await 单行省略(谈.page, ".rtalk-t", ".rtalk-k");
  await 单行省略(谈.page, ".rtalk-miss-n", ".rtalk-side");
  // R-B：时间分段在卡外筛选条，一行
  const ys = await 谈.page.locator(".rtalk-bar").first().evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)));
  expect(new Set(ys).size).toBe(1);
  await 谈.page.close();
  // 选了自定义：分段、日期段还是同一行，不溢出（在卡外筛选条，R-B）
  const 自 = await 打开({ 页: "talk", 缺: 3, 段: "custom", 区间: { from: "2026-10-01", to: "2026-11-04" } }, w);
  await 自.page.waitForTimeout(150);
  expect(await 不溢出(自.page)).toBe(true);
  const 自ys = await 自.page.locator(".rtalk-bar").first().evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)));
  expect(自ys).toHaveLength(2);
  expect(new Set(自ys).size).toBe(1);
  await 自.page.close();
  const 数 = await 打开({ 页: "data", 分布, 外币: 2 }, w);
  await 数.page.waitForTimeout(150);
  expect(await 不溢出(数.page)).toBe(true);
  const kpi = await 数.page.locator(".kit-metric").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(kpi).size).toBeLessThanOrEqual(2);
  await 单行省略(数.page, ".rkpi-warn-n", ".rkpi-warn-a");
  await 数.page.close();
});

it("卡点 D2：待接受栏首屏 8 条 + 展开其余；空栏与有卡栏等高、空态居中；项目名单行整字省略", async () => {
  const { page, errors } = await 打开({ 页: "block", 多: 11 }, 1280, "/overview?tab=block");
  const 栏 = page.locator('.rbk-col[aria-label="待接受的卡点"]');
  expect(await 栏.locator("article.bk-card").count()).toBe(8);
  expect((await 栏.locator(".rbk-card-t").innerText()).replace(/\s+/g, "")).toBe("待接受（11）");
  const 展开 = 栏.getByRole("button", { name: /展开其余 3 条/ });
  expect(await 展开.count()).toBe(1);
  await 展开.click();
  expect(await 栏.locator("article.bk-card").count()).toBe(11);
  // 项目名：单行省略号；全文由全局 TruncTip 悬停显示（不挂原生 title，scheme-c-guard）
  const 名 = await 栏.locator(".bk-proj").first().evaluate((e) => ({ ws: getComputedStyle(e).whiteSpace, to: getComputedStyle(e).textOverflow, t: e.getAttribute("title") ?? "", 全: e.textContent ?? "" }));
  expect(名.ws).toBe("nowrap"); expect(名.to).toBe("ellipsis"); expect(名.全.length).toBeGreaterThan(10);
  expect(errors).toEqual([]); await page.close();
  // 空栏：三栏等高，空态在栏内水平居中
  const 空 = await 打开({ 页: "block", 多: 3 }, 1280, "/overview?tab=block");
  const 高 = await 空.page.locator(".rbk-col").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(Math.max(...高) - Math.min(...高), `栏高 ${高}`).toBeLessThanOrEqual(1);
  await 空.page.close();
});

it("卡点 D2：bv=list 出只读列表（有认领钮、没有三栏）；点「列表」写 bv=list、点回「看板」去掉", async () => {
  const { page, errors } = await 打开({ 页: "block" }, 1280, "/overview?tab=block&bv=list");
  expect(await page.locator(".rbk-col").count()).toBe(0);
  const 表 = page.getByRole("table", { name: "卡点列表" });
  expect(await 表.locator("tbody tr").count()).toBe(4);
  expect(await 表.locator("thead th").allInnerTexts()).toEqual(["项目 / 客户", "状态", "级别与影响", "阻碍原因", "发布人", "已开天数", "操作"]);
  expect(await 表.getByRole("button", { name: /^认\s*领$/ }).count()).toBe(2);
  expect(await page.getByLabel("卡点视图").locator(".ant-segmented-item-selected").innerText()).toBe("列表");
  expect(await 不溢出(page)).toBe(true);
  await page.getByLabel("卡点视图").locator(".ant-segmented-item", { hasText: "看板" }).click();
  expect(await 去了(page)).toEqual(["/overview?tab=block"]);
  expect(errors).toEqual([]); await page.close();
  const 板 = await 打开({ 页: "block" }, 1280, "/overview?tab=block");
  await 板.page.getByLabel("卡点视图").locator(".ant-segmented-item", { hasText: "列表" }).click();
  expect(await 去了(板.page)).toEqual(["/overview?tab=block&bv=list"]);
  await 板.page.close();
  // 窄屏：整页不横滚（列表在自己的容器里滚）
  for (const w of [390, 768, 1024, 1199]) {
    const 窄 = await 打开({ 页: "block" }, w, "/overview?tab=block&bv=list");
    expect(await 不溢出(窄.page), `宽 ${w} 整页横滚`).toBe(true);
    await 窄.page.close();
  }
});

/* 下拉全站一个样：复盘页的下拉和客户、公海列表筛选行同一套（1px --input-line 边、--r-ctl、高 32、同悬停和聚焦） */
for (const 暗 of [false, true]) it(`卡点四个、沟通方式下拉带边框，悬停、聚焦同列表筛选行（${暗 ? "深色" : "玻璃"}）`, async () => {
  for (const [页, 选, 个数, 名] of [["block", ".rbk-sels .ant-select", 4, "blockers"], ["talk", ".rtalk-m.ant-select", 1, "talks"]] as const) {
    const { page, errors } = await 打开({ 页 }, 1440, `/overview?tab=${页}`);
    await page.addStyleTag({ path: path.resolve("src/packs/board/ui/overview/review-cards.css") });
    if (暗) { await page.addStyleTag({ content: 读样式文件("dark.css") + 读样式文件("antd-dark.css") }); await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark")); }
    const 变量 = (css: string) => page.evaluate((v) => { const d = document.createElement("i"); d.style.cssText = `border:1px solid;${v}`; document.body.append(d); const c = getComputedStyle(d); const r = [c.borderTopColor, c.borderTopLeftRadius]; d.remove(); return r; }, css);
    const [线] = await 变量("border-color:var(--input-line)"), [悬] = await 变量("border-color:var(--text-muted)"), [主] = await 变量("border-color:var(--brand)"), [, 圆] = await 变量("border-radius:var(--r-ctl)");
    const 框 = page.locator(选);
    await 框.first().waitFor();
    await page.waitForTimeout(400);
    expect(await 框.count()).toBe(个数);
    for (let i = 0; i < 个数; i++) {
      const s = await 框.nth(i).evaluate((el) => { const c = getComputedStyle(el); return { 高: el.getBoundingClientRect().height, 边: c.borderTopWidth, 色: c.borderTopColor, 圆角: c.borderTopLeftRadius }; });
      expect(s, `${页} ${i}`).toEqual({ 高: 32, 边: "1px", 色: 线, 圆角: 圆 });
    }
    if (process.env.LA_SHOT) await page.screenshot({ path: `${process.env.LA_SHOT}/review-${名}-1440-${暗 ? "dark" : "frost"}.png` });
    await 框.first().hover();
    await expect.poll(() => 框.first().evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(悬);
    await 框.first().click();
    await expect.poll(() => 框.first().evaluate((el) => getComputedStyle(el).borderTopColor)).toBe(主);
    expect(errors).toEqual([]); await page.close();
  }
});
