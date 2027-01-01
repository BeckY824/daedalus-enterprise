/**
 * U362 浮条「存」的几条：一起存、没存上、存完再放弃、带回草稿、单独保存的卡。真浏览器里点；姓名全是编的，不依赖日期
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 包: string;
const 入口 = `import React, {useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
  import SaveBar, {浮条在, DirtyMark} from '@/components/settings/SaveBar';
  import {清没存} from '@/lib/settings-dirty';
  import Skill from '@/packs/coach/ui/settings/SkillScoreCard';
  import {业务角色} from '@/lib/role-policy';
  import Roles from '@/app/(app)/settings/seg/BlockerRoles';import Defaults from '@/app/(app)/settings/seg/BlockerDefaults';
  import Biz from '@/app/(app)/settings/BusinessSettingsTab';import {DEFAULT_BUSINESS} from '@/lib/business-config';
  import Feishu from '@/packs/feishu/ui/settings/FeishuConnectCard';
  import Ai from '@/app/(app)/settings/AiSettingsTab';import {PROVIDERS} from '@/lib/providers';
  import Recycle from '@/app/(app)/settings/RecycleTab';import {默认三态规则} from '@/lib/project-core/org-rules';
  const 挂 = (内) => { const 根 = createRoot(document.getElementById('root')); 根.render(<App><浮条在.Provider value>{内}<SaveBar/></浮条在.Provider></App>); return 根; };
  const 各页 = {
    打分() { // 假服务端：权重共用一个版本号，交来的版本对不上就拒
      const w={cognition:20,expertise:20,relationship:20,negotiation:20,execution:20};
      const 参与方={上级评:true,自评:false,上级比例:70};
      const srv=window.__srv={版本:1,公司:w,按人:{}};
      const 概况=()=>({能改:true,开:true,开过:true,存档:{版本:srv.版本,公司:srv.公司,按人:{...srv.按人}},参与方,比例:{上级:70,自评:30},现月:'',待权重:null,待比例:null,候选:[{id:'p1',名:'周宁',单独一套:false}],参与基准:{参与方,比例待:null}});
      const 写=(版,改)=>{if(版!==srv.版本)return {ok:false,error:'别人刚改过'};改();srv.版本++;return {ok:true,概况:概况()}};
      window.__act=async(n,...a)=>{
        if(n==='读打分设置')return 概况();
        if(n==='设打分公司权重'){if(window.__gate)await window.__gate;return 写(a[1],()=>{srv.公司=a[0]})}
        if(n==='设打分个人权重')return 写(a[2],()=>{srv.按人[a[0]]=a[1]});
        return {ok:true};
      };
      挂(<Skill/>);
    },
    两卡() { // 存成后不刷新：传进卡里的值一直是开页时那份
      const 开关={启用:Object.fromEntries(业务角色.map((r)=>[r,false])),范围:{}},默认={默认类型:'甲',默认影响:'乙'};
      const 存=async(f)=>{if(window.__gate)await window.__gate;return window.__fail?{ok:false,error:'编的失败'}:f()};
      挂(<><Roles 开关={开关} 挡={null} 忙={false} 存={存}/><div style={{height:3000}}/><Defaults 默认={默认} 挡={null} 忙={false} 存={存}/></>);
    },
    简介() {
      const 画 = () => 挂(<Biz value={DEFAULT_BUSINESS} 企业版/>);
      let 根 = 画();
      window.__重开=()=>{根.unmount();根=画()};
      // 同「放弃并离开」：放弃和卸掉这一段在同一拍里
      window.__弃并重开=()=>{清没存();window.__重开()};
    },
    飞书() {
      window.__act=(n)=>n==='测试飞书连接动作'?{ok:true,结果:{步们:[{名:'编的步',通过:true,话:'通过'}],多维表格:{表们:[],对上:{}}}}:{ok:true};
      挂(<Feishu 草稿={{}} 初始={{ok:true,主表们:[],概况:{appToken:'',选:{}}}}/>);
    },
    AI() {
      const p=PROVIDERS[0];
      挂(<Ai llm={{source:'ui',baseUrl:p.baseUrl,model:p.models[0].id,keyMasked:'编的',options:[]}} usage={[]}/>);
    },
    回收() { // 客户回收关着；存成后不刷新
      挂(<Recycle 部分="回收" value={{三态:{...默认三态规则,开:false},挡:null,占位词:[]}}/>);
    },
    卡里写了() { // 两张卡没存上、原因卡里都写着
      const 卡=(k)=><div className="ant-card" key={k}><DirtyMark k={k} n={1} 动作={{名:k,存:()=>({ok:false,error:'编的原因'+k}),弃:()=>{}}}/>编的原因{k}</div>;
      挂(<>{['甲','乙'].slice(0,window.__张).map(卡)}</>);
    },
    页尾() { // 同设置页的外框：电脑上正文自己滚，手机整页滚
      createRoot(document.getElementById('root')).render(<App><div style={{containerType:'inline-size'}}><div className="set set-frame"><div className="set-top"/><nav className="set-nav"/><div className="set-body">
        <div style={{height:2000}}/><button type="button" data-testid="last">最后一个控件</button>
        <DirtyMark k="编的卡" n={1} 动作={{名:'编的卡',存:()=>({ok:true}),弃:()=>{}}}/><SaveBar/>
      </div></div></div></App>);
    },
  };
  window.__render=(名)=>各页[名]();`;

beforeAll(async () => {
  [包, browser] = await Promise.all([打包(入口), chromium.launch()]);
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 走(名: string, 做: (page: Page) => Promise<void>, 宽 = 1366) {
  const { page, errors } = await 开页(browser, 包, 名, 宽);
  try {
    await 做(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}
const 条 = (page: Page) => page.getByTestId("set-savebar");
const 点保存 = (page: Page) => page.locator('[data-testid="set-savebar-save"][data-state="闲"]').click();
const 权重格 = (page: Page, 名: string) => page.getByLabel(`${名}权重`, { exact: true });

/** 公司、个人各改一套（合计仍是 100） */
async function 改两套(page: Page) {
  await 权重格(page, "公司认知力").fill("30");
  await 权重格(page, "公司专业力").fill("10");
  await page.getByLabel("选一个人").click();
  await page.locator(".ant-select-item-option").first().click();
  await 权重格(page, "个人认知力").fill("25");
  await 权重格(page, "个人专业力").fill("15");
  await 条(page).getByText("有 2 处没保存").waitFor();
}
const 服务端 = (page: Page) => page.evaluate(() => (window as unknown as { __srv: { 版本: number; 公司: Record<string, number>; 按人: Record<string, Record<string, number>> } }).__srv);

it("打分公司、个人两处一起存：都存上，不误报别人改过", () => 走("打分", async (page) => {
  await 改两套(page);
  await 点保存(page);
  await 条(page).waitFor({ state: "detached" });
  const s = await 服务端(page);
  expect([s.版本, s.公司.cognition, s.按人.p1.cognition]).toEqual([3, 30, 25]);
}), 60_000);

it("版本真被别人涨过：两处都报、草稿留着", () => 走("打分", async (page) => {
  await 改两套(page);
  await page.evaluate(() => { (window as unknown as { __srv: { 版本: number } }).__srv.版本 = 9; });
  await 点保存(page);
  await 条(page).getByText("能力打分 · 公司默认权重：别人刚改过").waitFor();
  await 条(page).getByText("能力打分 · 个人权重：别人刚改过").waitFor();
  await 条(page).getByText("有 2 处没保存").waitFor();
}), 60_000);

it("存的途中又改：后面那张交最新的值，正在存的那张仍算没保存", () => 走("打分", async (page) => {
  await 改两套(page);
  await page.evaluate(() => { const w = window as unknown as { __gate: Promise<void>; __放: () => void }; w.__gate = new Promise((ok) => { w.__放 = ok; }); });
  await 点保存(page);
  await page.waitForFunction(() => (window as unknown as { __calls: [string][] }).__calls.some((c) => c[0] === "设打分公司权重"));
  await 权重格(page, "公司认知力").fill("40");
  await 权重格(page, "个人认知力").fill("35");
  await 权重格(page, "个人专业力").fill("5");
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  await 条(page).getByText("有 1 处没保存").waitFor();
  const s = await 服务端(page);
  expect([s.公司.cognition, s.按人.p1.cognition]).toEqual([30, 35]);
  expect(await 权重格(page, "公司认知力").inputValue()).toBe("40");
}), 60_000);

async function 改两卡(page: Page) {
  await page.getByRole("switch").first().click();
  await page.locator('[data-set-id="project.block_impact"]').click();
  await page.locator(".ant-select-item-option").first().click();
  await 条(page).getByText("有 2 处没保存").waitFor();
}

it("两张都没存上：各写一行卡名和原因，点了滚到那张卡", () => 走("两卡", async (page) => {
  await 改两卡(page);
  await page.evaluate(() => { (window as unknown as { __fail: boolean }).__fail = true; });
  await page.evaluate(() => window.scrollTo(0, 0));
  await 点保存(page);
  const 行 = page.getByTestId("set-savebar-fail").locator("li");
  await 行.nth(1).waitFor();
  expect(await 行.allInnerTexts()).toEqual(["卡点：谁能用：编的失败", "卡点默认值：编的失败"]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await 行.nth(1).getByRole("button").click();
  await page.locator(".ant-card.set-hit", { hasText: "卡点默认值" }).waitFor();
  await page.waitForFunction(() => window.scrollY > 1000);
}), 60_000);

for (const [张, 话] of [[1, "没存上，去看"], [2, "2 张没存上，去看"]] as const) it(`卡里写了原因、${张} 张没存上：浮条写「${话}」、读屏会播`, async () => {
  const { page, errors } = await 开页(browser, 包, "卡里写了", 1366, "", (p) => p.addInitScript((n) => { (window as unknown as { __张: number }).__张 = n; }, 张));
  try {
    await 点保存(page);
    await page.getByRole("alert").getByRole("button", { name: 话, exact: true }).waitFor();
    expect(await page.getByTestId("set-savebar-fail").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 60_000);

it("存的途中改回原样、又没存上：浮条照样写着卡名和原因，点过才收", () => 走("两卡", async (page) => {
  const 开 = page.getByRole("switch").first();
  await 开.click();
  await page.evaluate(() => { const w = window as unknown as { __fail: boolean; __gate: Promise<void>; __放: () => void }; w.__fail = true; w.__gate = new Promise((ok) => { w.__放 = ok; }); });
  await 点保存(page);
  await 开.click(); // 改回去：这张卡不再算没保存
  await page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  const 行 = page.getByTestId("set-savebar-fail").getByRole("button", { name: "卡点：谁能用：编的失败" });
  await 行.waitFor();
  expect(await 条(page).getByText("都存好了").count()).toBe(0);
  await 行.click();
  await 条(page).waitFor({ state: "detached" });
}), 60_000);

it("存成后页面还没刷新：再改再放弃，回到刚存的值", () => 走("两卡", async (page) => {
  const 开 = page.getByRole("switch").first();
  await 开.click();
  await 点保存(page);
  await 条(page).waitFor({ state: "detached" });
  await 开.click();
  await page.getByTestId("set-savebar-drop").click();
  await 条(page).waitFor({ state: "detached" });
  expect(await 开.getAttribute("aria-checked")).toBe("true");
}), 60_000);

it("业务简介带回上次没存的草稿：浮条在、能存", () => 走("简介", async (page) => {
  const 框 = page.locator('[data-set-id="business.intro"]');
  await 框.fill("编的简介，还没存");
  await page.waitForFunction(() => Object.values(localStorage).some((v) => v.includes("编的简介")));
  await page.evaluate(() => (window as unknown as { __重开: () => void }).__重开());
  await page.getByText("已带回", { exact: false }).waitFor();
  await 条(page).getByText("有 1 处没保存").waitFor();
  await 点保存(page);
  await page.waitForFunction(() => (window as unknown as { __calls?: [string, { brief?: string }[]][] }).__calls?.some((c) => c[0] === "saveBusinessSettings" && c[1][0].brief === "编的简介，还没存"));
}), 60_000);

it("业务简介存成后接着打字：后打的字留草稿，重开能带回（T-1897）", () => 走("简介", async (page) => {
  const 框 = page.locator('[data-set-id="business.intro"]');
  const 草稿里有 = (字: string) => page.evaluate((x) => Object.values(localStorage).some((v) => v.includes(x)), 字);
  await 框.fill("编的简介，先存一版");
  await page.waitForFunction(() => Object.values(localStorage).some((v) => v.includes("先存一版")));
  await 点保存(page);
  await 条(page).waitFor({ state: "detached" });
  await page.getByText("已暂存草稿").waitFor({ state: "detached" });
  expect(await 草稿里有("先存一版")).toBe(false); // 没再打字就没有草稿
  await 框.fill("编的简介，存完又补一句");
  await page.getByText("已暂存草稿").waitFor();
  expect(await 草稿里有("又补一句")).toBe(true);
  await page.evaluate(() => (window as unknown as { __重开: () => void }).__重开());
  await page.getByText("已带回", { exact: false }).waitFor();
  expect(await 框.inputValue()).toBe("编的简介，存完又补一句");
}), 60_000);

it("飞书连接「测试并保存」存成后，不再算没存", () => 走("飞书", async (page) => {
  await page.getByLabel("多维表格链接").fill("https://example.test/base/abc");
  await 条(page).getByText("有 1 处要在卡上单独保存").waitFor();
  await page.getByTestId("feishu-test").click();
  await 条(page).waitFor({ state: "detached" });
  expect((await 调用们(page)).map((c) => c[0])).toContain("设飞书表");
}), 60_000);

it("只换 AI 服务商也算改动", () => 走("AI", async (page) => {
  await page.locator('[data-set-id="ai.provider"]').click();
  await page.locator(".ant-select-item-option").nth(1).click();
  await 条(page).getByText("有 1 处要在卡上单独保存").waitFor();
  // 外层大容器也带着同一个 key（焦点落在卡外时会标上去）：点那行仍闪真正的那张卡，不是大容器
  await page.evaluate(() => { document.querySelector('[data-own-save="ai-llm"]')!.parentElement!.dataset.dirtyKey = "ai-llm"; });
  await 条(page).getByText("有 1 处要在卡上单独保存").click();
  await page.waitForFunction(() => document.querySelector(".set-hit") !== null);
  expect(await page.locator(".set-hit").getAttribute("data-own-save")).toBe("ai-llm");
}), 60_000);

it("放弃后马上离开再回来：简介是存好的值，不带回、不计数", () => 走("简介", async (page) => {
  const 框 = page.locator('[data-set-id="business.intro"]');
  const 原 = await 框.inputValue();
  await 框.fill("编的简介，要放弃");
  await page.waitForFunction(() => Object.values(localStorage).some((v) => v.includes("编的简介")));
  await page.evaluate(() => (window as unknown as { __弃并重开: () => void }).__弃并重开());
  await 框.waitFor();
  await page.waitForTimeout(200);
  expect(await 框.inputValue()).toBe(原);
  expect(await 条(page).count()).toBe(0);
  expect(await page.getByText("已带回", { exact: false }).count()).toBe(0);
}), 60_000);

it("回收天数存成后页面还没刷新：卡上的放弃回到刚存的值", () => 走("回收", async (page) => {
  const 格 = page.getByLabel("内贸客户进入沉睡待定的天数");
  await 格.fill("63");
  await 点保存(page);
  await 条(page).waitFor({ state: "detached" });
  await 格.fill("70");
  await page.locator('[data-set-id="recycle.act.recycletab1"]').click();
  await 条(page).waitFor({ state: "detached" });
  expect(await 格.inputValue()).toBe("63");
}), 60_000);

for (const 宽 of [1366, 390]) {
  it(`${宽} 宽：浮条在，滚到底最后一个控件不被盖住`, () => 走("页尾", async (page) => {
    await 条(page).waitFor();
    await page.waitForFunction(() => (document.querySelector<HTMLElement>(".set-savebar-room")?.offsetHeight ?? 0) > 0);
    const 量 = await page.evaluate(() => {
      for (const e of [document.querySelector(".set-body")!, document.scrollingElement!]) e.scrollTop = e.scrollHeight;
      const 钮 = document.querySelector('[data-testid="last"]')!, r = 钮.getBoundingClientRect();
      return { 点到: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === 钮, 底: r.bottom, 条顶: document.querySelector(".set-savebar")!.getBoundingClientRect().top };
    });
    expect(量.点到).toBe(true);
    expect(量.底).toBeLessThanOrEqual(量.条顶);
  }, 宽), 60_000);
}
