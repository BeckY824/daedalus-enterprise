import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
/* 11-03 「完成节点」框一窗填完：真浏览器量 1024 / 1280 / 1366 不溢出、超高能滚；部分失败留窗且已填的不丢；存齐才推进；服务端自动推过不再手动推 */
let browser: Browser, bundle: string;
const plugin: Plugin = { name: "fill-required-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新&&window.__刷新()},push(){},prefetch(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", `
    const 记=(名,项,改)=>{(window.__存||=[]).push([名,改]);if(window.__抛)throw new Error('unexpected response');const 错=(window.__错||{})[项];if(错)return{ok:false,error:错};return{ok:true,...(window.__自动推到?{自动推到:window.__自动推到}:{}),...(window.__原约?{原约:window.__原约}:{})}};
    export const 编辑项目=async(id,全)=>{const {看到的,...净}=全;(window.__项看到的||=[]).push(看到的);const 改=看到的&&Object.keys(看到的).join()===Object.keys(净).join()?净:{...全,看到的对不上:true};return 记('项目',Object.keys(改)[0],改)},改项目画像Action=async(id,改)=>记('画像',Object.keys(改)[0],改),勾项目交付=async(id,项)=>记('交付',项,项),补填项目底价=async(id,数,币,看到的)=>{(window.__底价币||=[]).push(币);(window.__底价看到的||=[]).push(看到的??null);return 记('底价','底价',数)};`));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Modal} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {ProjectFillRequired} from '@/app/(app)/projects/[id]/ProjectFillRequired';
    const 选项=['选项一','选项二'];
    const 画像={项们:[{键:'budgetLevel',名:'预算能力',多选:false,选项},{键:'demandStatus',名:'需求',多选:false,选项},{键:'productNeeds',名:'需求类型',多选:true,选项},{键:'priceSense',名:'价格感知',多选:false,选项}],值:{budgetLevel:null,demandStatus:'暂未确认',productNeeds:[],priceSense:null}};
    const 基={id:'p1',name:'项目'+'长'.repeat(40),amount:0,currency:'USD',customer:{id:'c1'},contact:null,expectedDealAt:null,channelId:null,渠道们:[{id:'ch1',name:'渠道一',attr:null,platform:null,active:true}],level:null,
      所在地:{addrCountry:null,addrProvince:null,addrCity:null,addrDistrict:null,location:null},成交钱:{dealDemand:'暂无',contractAmount:null,contractCurrency:null,depositAmount:null,depositCurrency:null},项目新字段:{painPoints:null,contractStatus:'起草中'},画像,
      备货物流:{备货状态:null,物流状态:{值:null,选项:['待发货','运输中','已签收']},物流单号:null},
      balanceSettled:false,acceptancePassed:false,能记沟通:true,项目附件:{},回款们:[],线索验证:{},只能看字段:[]};
    const 草稿留着={current:{}};
    function 壳({还差,能就地改=true,联系人们=[],能推进=true,p:改项}){
      const [缺,set缺]=useState(还差);const [开,set开]=useState(true);
      /* router.refresh：测试脚本定刷新后还差剩什么；没定就按存过的算全齐 */
      window.__刷新=()=>{React.startTransition(()=>set缺(window.__刷新后还差??[]));};
      const p={...基,...改项,必填:{配了:还差,还差:缺,...(改项?.缺联系方式?{缺联系方式:改项.缺联系方式}:{}),...(改项?.底价?{底价:改项.底价}:{})}};
      window.__重开=()=>set开(true);
      if(!开)return <div id='关了'>框关了</div>;
      return <Modal open title='完成节点' footer={null} width={520} onCancel={()=>set开(false)}><ProjectFillRequired p={p} 联系人们={联系人们} 能就地改={能就地改} 改不了话='只有项目负责人能改，其他人只能看' 现在在='线索 · 潜客培育' 能推进={能推进} 完成到字='下一节点：线索验证'
        忙={false} on完成={()=>{window.__推=(window.__推||0)+1;set开(false)}} on关={()=>set开(false)} on去={(x)=>{window.__去=x;set开(false)}} on清约={(x)=>{(window.__清约||=[]).push(x)}} 读草稿={()=>草稿留着.current[p.id]} 留草稿={(d)=>{草稿留着.current[p.id]=d}}/></Modal>;
    }
    const root=createRoot(document.getElementById('root'));
    window.__开=(x)=>root.render(<ConfigProvider locale={zhCN}><App><壳 key={window.__k=(window.__k||0)+1} {...x}/></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = Record<string, unknown> & { __开: (x: unknown) => void };
const 现在 = 1_949_767_200_000; // 浏览器钟钉死
async function 开(x: Record<string, unknown>, width = 1366, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(现在);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://proj.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(a => (window as unknown as W).__开(a), x);
  await page.getByText("完成节点").first().waitFor();
  return { page, errors };
}
const 窗口变量 = <T,>(page: Page, 名: string) => page.evaluate(n => (window as unknown as Record<string, unknown>)[n], 名) as Promise<T>;
const 主按钮 = (page: Page) => page.getByRole("button", { name: "保存并完成节点" });
async function 选(page: Page, 名: string, 项: string) {
  await page.locator(`[data-required="${名}"]`).getByRole("combobox").click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").getByTitle(项, { exact: true }).click();
}
/** 框里每个元素都不出框、框不出视口、页面不横向滚 */
async function 量溢出(page: Page) {
  return page.evaluate(() => {
    const 框 = document.querySelector(".ant-modal-container, .ant-modal-content")!.getBoundingClientRect();
    const 出框 = [...document.querySelectorAll(".ant-modal-body *")].filter(e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && !e.closest(".ant-select-dropdown") && (r.right > 框.right + 1 || r.left < 框.left - 1);
    }).map(e => `${e.tagName}.${(e.getAttribute("class") ?? "").slice(0, 40)}`);
    const 单 = document.querySelector(".proj-miss-list");
    return { 出框, 框宽: 框.width, 页面横滚: document.documentElement.scrollWidth > innerWidth, 单横滚: 单 ? 单.scrollWidth > 单.clientWidth + 1 : false, 单纵滚: 单 ? 单.scrollHeight > 单.clientHeight : false };
  });
}

describe("完成节点框：一窗填完", () => {
  const 一堆 = ["金额", "合同金额", "定金金额", "预计成交日期", "需求描述", "痛点标注", "合同已生效", "项目名称", "项目级别", "项目来源", "项目所在地", "主联系人", "需求", "需求类型", "预算能力", "价格感知", "验收通过", "尾款结清", "备货状态", "物流状态", "物流单号", "合同附件", "回款", "下一步时间", "线索验证结果", "来源"];

  it.each([1024, 1280, 1366])("%i 宽：全部控件 + 长名字长值不溢出，超高能滚", async (w) => {
    const 长 = "很长的联系人名字".repeat(10);
    const { page, errors } = await 开({ 还差: 一堆, 联系人们: [{ id: "k1", name: 长, position: "职位".repeat(20) }] }, w, 700);
    await page.getByRole("textbox", { name: "项目名称" }).fill("长".repeat(60));
    await 选(page, "主联系人", `${长} · ${"职位".repeat(20)}`);
    const 量 = await 量溢出(page);
    expect(量.出框).toEqual([]);
    expect(量.页面横滚).toBe(false);
    expect(量.单横滚).toBe(false);
    expect(量.单纵滚).toBe(true);
    // 列表滚到底，最后一行、按钮都够得着
    await page.locator(".proj-miss-list").evaluate(e => { e.scrollTop = e.scrollHeight; });
    await expect.poll(() => page.locator(`[data-required="${[...一堆].pop()}"]`).isVisible()).toBe(true);
    const 取消 = page.getByRole("button", { name: /取\s*消/ });
    await 取消.scrollIntoViewIfNeeded();
    const 位 = (await 取消.boundingBox())!;
    expect(位.y + 位.height).toBeLessThanOrEqual(700);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("底价（T-0610）：负责人在框里就能填，填 0 不算（E-1540 第 4 条）；和换了币种的金额一起填时按新币种", async () => {
    const { page, errors } = await 开({ 还差: ["底价", "金额"], p: { 底价: { 能填: true, 话: "" } } }, 390, 800);
    const 格 = page.getByRole("spinbutton", { name: "底价", exact: true });
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await page.getByRole("spinbutton", { name: "预计成交金额", exact: true }).fill("100");
    await 格.fill("0");
    await page.getByText("要大于 0").first().waitFor();
    expect(await 主按钮(page).isDisabled()).toBe(true);
    await 格.fill("50");
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(false);
    expect((await 量溢出(page)).出框).toEqual([]);
    await 主按钮(page).click();
    await expect.poll(() => 窗口变量<number>(page, "__推")).toBe(1);
    expect(await 窗口变量<unknown[]>(page, "__存")).toEqual([["项目", expect.objectContaining({ amount: 100 })], ["底价", 50]]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("底价（T-0696）：订单阶段负责人本人填，按结算币种填（不跟合同金额走），存的时候带上看到的结算币种和底价", async () => {
    const { page, errors } = await 开({ 还差: ["底价", "合同金额"], p: { phase: "订单", currency: "CNY", 结算: { 订单: true, 币种: "USD" }, 底价: { 能填: true, 话: "" } } });
    const 格 = page.getByRole("spinbutton", { name: "底价", exact: true });
    expect(await 格.getAttribute("placeholder")).toBe("按 USD 填");
    await 格.fill("5000");
    await page.getByRole("button", { name: "先保存已填的" }).click();
    await expect.poll(() => 窗口变量(page, "__底价币")).toEqual(["USD"]);
    expect(await 窗口变量(page, "__底价看到的")).toEqual([{ 结算币种: "USD", 底价: null, 底价币种: null }]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  /* 底价按提示的币种填，库里按项目（成交）币种记：跟着的那格金额没真的存上，就不能存底价 */
  describe("底价的币种和存进去的一致", () => {
    const 底价格 = (page: Page) => page.getByRole("spinbutton", { name: "底价", exact: true });
    const 金额格 = (page: Page, 名 = "预计成交金额") => page.getByRole("spinbutton", { name: 名, exact: true });
    const 换币 = async (page: Page, 币: string, 名 = "预计成交金额") => {
      await page.getByRole("combobox", { name: `${名}币种` }).click();
      await page.getByRole("combobox", { name: `${名}币种` }).fill(币);
      await 选到(page, page.getByRole("combobox", { name: `${名}币种` }), 币);
      await expect.poll(() => 底价格(page).getAttribute("placeholder")).toBe(`按 ${币} 填`);
    };
    const 底价行 = (page: Page) => page.locator('[data-required="底价"]');
    const 开底价 = (p: Record<string, unknown> = {}, 还差 = ["底价", "金额"]) => 开({ 还差, p: { currency: "CNY", 底价: { 能填: true, 话: "" }, ...p } });

    it.each([["认不出", "abc"], ["留空", ""]])("选了外币、金额%s：底价不存，说清原因，填的还在", async (_名, 字) => {
      const { page } = await 开底价();
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__刷新后还差 = ["底价", "金额"]; });
      await 换币(page, "USD");
      if (字) await 金额格(page).fill(字);
      await 底价格(page).fill("5000");
      await page.getByRole("button", { name: "先保存已填的" }).click();
      await expect.poll(() => 底价行(page).getByRole("alert").innerText()).toBe("预计成交金额没存上，底价先没存；改好金额再一起保存");
      expect(await 窗口变量(page, "__底价币")).toBeUndefined();
      expect(await 窗口变量(page, "__存")).toBeUndefined();
      expect((await 底价格(page).inputValue()).replace(/,/g, "")).toMatch(/^5000/);
      await page.close();
    }, 60_000);

    it("选了外币、金额存成功：底价照存，带上那个币种", async () => {
      const { page } = await 开底价();
      await 换币(page, "USD");
      await 金额格(page).fill("9000");
      await 底价格(page).fill("5000");
      await 主按钮(page).click();
      await expect.poll(() => 窗口变量(page, "__推")).toBe(1);
      expect(await 窗口变量(page, "__存")).toEqual([["项目", { amount: 9000, currency: "USD" }], ["底价", 5000]]);
      expect(await 窗口变量(page, "__底价币")).toEqual(["USD"]);
      await page.close();
    }, 60_000);

    it("没换币种、金额留空：底价照旧能先存", async () => {
      const { page } = await 开底价();
      await 底价格(page).fill("5000");
      await page.getByRole("button", { name: "先保存已填的" }).click();
      await expect.poll(() => 窗口变量(page, "__存")).toEqual([["底价", 5000]]);
      expect(await 窗口变量(page, "__底价币")).toEqual(["CNY"]);
      await page.close();
    }, 60_000);

    it("订单阶段底价按合同币种记：提示合同币种；同框填合同金额的先存合同金额再存底价", async () => {
      const 有合同 = await 开底价({ phase: "订单", 成交钱: { dealDemand: null, contractAmount: 100, contractCurrency: "USD", depositAmount: null, depositCurrency: null } }, ["底价"]);
      expect(await 底价格(有合同.page).getAttribute("placeholder")).toBe("按 USD 填");
      await 有合同.page.close();
      const { page } = await 开底价({ phase: "订单" }, ["底价", "合同金额"]);
      await 换币(page, "USD", "合同金额");
      await 金额格(page, "合同金额").fill("9000");
      await 底价格(page).fill("5000");
      await 主按钮(page).click();
      await expect.poll(() => 窗口变量(page, "__推")).toBe(1);
      expect(await 窗口变量(page, "__存")).toEqual([["项目", { contractAmount: 9000, contractCurrency: "USD" }], ["底价", 5000]]);
      expect(await 窗口变量(page, "__底价币")).toEqual(["USD"]);
      await page.close();
    }, 60_000);

    const 主键确认 = (page: Page, 币: string) => 底价行(page).getByRole("button", { name: `按 ${币} 确认` });
    const 换币话 = "这个数是按 CNY 填的，现在按 USD 记，请核对";

    it("先填底价再换币种：不静默存，确认后才存 USD", async () => {
      const { page } = await 开底价();
      await 底价格(page).fill("5000");
      await expect.poll(() => 底价行(page).innerText()).toContain("按 CNY 记");
      await 换币(page, "USD");
      await 金额格(page).fill("9000");
      await expect.poll(() => 底价行(page).innerText()).toContain(换币话);
      expect(await 主按钮(page).isDisabled()).toBe(true);
      expect((await 量溢出(page)).出框).toEqual([]);
      await 主键确认(page, "USD").click();
      await expect.poll(() => 底价行(page).innerText()).toContain("按 USD 记");
      expect(await 底价行(page).innerText()).not.toContain(换币话);
      await 主按钮(page).click();
      await expect.poll(() => 窗口变量(page, "__推")).toBe(1);
      expect(await 窗口变量(page, "__存")).toEqual([["项目", { amount: 9000, currency: "USD" }], ["底价", 5000]]);
      expect(await 窗口变量(page, "__底价币")).toEqual(["USD"]);
      await page.close();
    }, 60_000);

    it("换币种后没确认：先保存只存金额，底价不存；重填一遍也算核对过", async () => {
      const { page } = await 开底价();
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__刷新后还差 = ["底价"]; });
      await 底价格(page).fill("5000");
      await 换币(page, "USD");
      await 金额格(page).fill("9000");
      await page.getByRole("button", { name: "先保存已填的" }).click();
      await expect.poll(() => 窗口变量(page, "__存")).toEqual([["项目", { amount: 9000, currency: "USD" }]]);
      await expect.poll(() => page.getByRole("status").filter({ hasText: "已保存" }).count()).toBe(1);
      expect(await 窗口变量(page, "__存")).toEqual([["项目", { amount: 9000, currency: "USD" }]]);
      expect(await 窗口变量(page, "__底价币")).toBeUndefined();
      await page.close();
      const 二 = (await 开底价()).page;
      await 底价格(二).fill("5000");
      await 换币(二, "USD");
      await 金额格(二).fill("9000");
      await 底价格(二).fill("700");
      await 主按钮(二).click();
      await expect.poll(() => 窗口变量(二, "__底价币")).toEqual(["USD"]);
      await 二.close();
    }, 60_000);

    it("确认 USD 后再改 EUR 要重新确认；没确认就换回原来的币种，提示消失", async () => {
      const { page } = await 开底价();
      const 核对 = () => 底价行(page).getByText("请核对").count();
      await 底价格(page).fill("5000");
      await 金额格(page).fill("9000");
      await 换币(page, "USD");
      await expect.poll(核对).toBe(1);
      // 没确认就换回 CNY：和填的时候一样，不用核对
      await 换币(page, "CNY");
      await expect.poll(核对).toBe(0);
      await expect.poll(() => 主按钮(page).isDisabled()).toBe(false);
      await 换币(page, "USD");
      await 主键确认(page, "USD").click();
      await expect.poll(核对).toBe(0);
      await 换币(page, "EUR");
      await expect.poll(() => 底价行(page).innerText()).toContain("这个数是按 USD 填的，现在按 EUR 记，请核对");
      expect(await 主按钮(page).isDisabled()).toBe(true);
      await 换币(page, "USD");
      await expect.poll(核对).toBe(0);
      expect(await 窗口变量(page, "__存")).toBeUndefined();
      await page.close();
    }, 60_000);

    it("关框、项目币种变了再开：同样要确认", async () => {
      const { page } = await 开底价({}, ["底价"]);
      await 底价格(page).fill("5000");
      await page.getByRole("button", { name: /取\s*消/ }).click();
      await page.locator("#关了").waitFor();
      await page.evaluate(() => (window as unknown as W).__开({ 还差: ["底价"], p: { currency: "USD", 底价: { 能填: true, 话: "" } } }));
      await expect.poll(() => 底价行(page).innerText()).toContain(换币话);
      expect(await 主按钮(page).isDisabled()).toBe(true);
      await 主键确认(page, "USD").click();
      await 主按钮(page).click();
      await expect.poll(() => 窗口变量(page, "__底价币")).toEqual(["USD"]);
      await page.close();
    }, 60_000);

    it("14 位超大底价：说超过上限，不存", async () => {
      const { page } = await 开底价({}, ["底价", "痛点标注"]);
      await 底价格(page).fill("99999999999999");
      await page.getByRole("textbox", { name: "痛点标注" }).fill("交期紧");
      await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
      await page.getByRole("button", { name: "先保存已填的" }).click();
      await expect.poll(() => 窗口变量(page, "__存")).toEqual([["项目", { painPoints: "交期紧" }]]);
      expect(await 窗口变量(page, "__底价币")).toBeUndefined();
      await page.close();
    }, 60_000);
  });

  it("底价填不了的人：没有输入框，写明找谁填，主按钮不亮", async () => {
    const { page } = await 开({ 还差: ["底价"], 能就地改: false, p: { 底价: { 能填: false, 话: "底价由项目负责人「乙」填，请先找 TA 填好" } } }, 390, 800);
    await expect.poll(() => page.getByText("底价由项目负责人「乙」填，请先找 TA 填好").count()).toBe(1);
    expect(await page.getByRole("spinbutton").count()).toBe(0);
    expect(await page.getByRole("button", { name: "保存并完成节点" }).count()).toBe(0);
    await page.close();
  }, 60_000);

  it("全填好才亮，点一次存齐并推进；占位值、0 不算", async () => {
    const { page, errors } = await 开({ 还差: ["金额", "需求描述", "预算能力"] });
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    // 库里的占位值不带进格子，也说一句
    await expect.poll(() => page.getByText("现在是「暂无」，不算填了").count()).toBe(1);
    await page.getByRole("spinbutton", { name: "金额" }).fill("0");
    await page.getByRole("textbox", { name: "需求描述" }).fill("-");
    await expect.poll(() => page.getByText("要大于 0").count()).toBe(1);
    await expect.poll(() => page.getByText("「-」是占位值，不算填了").count()).toBe(1);
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await page.getByRole("spinbutton", { name: "金额" }).fill("100");
    await page.getByRole("textbox", { name: "需求描述" }).fill("要十台");
    await 选(page, "预算能力", "选项一");
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    const 存了 = await 窗口变量<unknown[]>(page, "__存");
    expect(存了).toHaveLength(3);
    expect(存了).toEqual(expect.arrayContaining([["项目", { amount: 100, currency: "USD" }], ["项目", { dealDemand: "要十台" }], ["画像", { budgetLevel: "选项一" }]]));
    expect(await 窗口变量(page, "__推")).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("金额框认「万」（11-20，components/AmountInput）：「12.5万」存 125000；「5万5」不截成 50000，说认不出、主按钮灰着", async () => {
    const { page, errors } = await 开({ 还差: ["金额"] });
    await page.getByRole("spinbutton", { name: "金额" }).fill("5万5");
    await expect.poll(() => page.getByText("金额认不出，请重填").count()).toBe(1);
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await page.getByRole("spinbutton", { name: "金额" }).fill("12.5万");
    await expect.poll(() => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").innerText()).toBe("「12.5万」= 125,000");
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(false);
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量<unknown[]>(page, "__存")).toEqual([["项目", { amount: 125000, currency: "USD" }]]);
    // 带上的是打开时的旧值，不是刚填的
    expect(await 窗口变量(page, "__项看到的")).toEqual([{ amount: 0, currency: "USD" }]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it.each([[390, 760], [1024, 700]])("备货状态、物流状态、物流单号（客户 11-19）：%i 宽就地填，选了任一项就算，存到各自的列再推进；不溢出", async (w, h) => {
    const { page, errors } = await 开({ 还差: ["备货状态", "物流状态", "物流单号"] }, w, h);
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await 选(page, "备货状态", "未生产");
    await 选(page, "物流状态", "运输中");
    await page.getByRole("textbox", { name: "物流单号" }).fill("暂无");
    await expect.poll(() => page.getByText("「暂无」是占位值，不算填了").count()).toBe(1);
    await page.getByRole("textbox", { name: "物流单号" }).fill(" SF1234567890".repeat(6));
    const 量 = await 量溢出(page);
    expect(量.出框).toEqual([]);
    expect(量.页面横滚).toBe(false);
    expect(量.单横滚).toBe(false);
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    // 物流单号先存（11-26）：选了「运输中」服务端要单号已经在，同一批里先存状态会被拦
    expect(await 窗口变量(page, "__存")).toEqual([
      ["项目", { trackingNo: "SF1234567890".repeat(6).replace(/SF/g, " SF").trim() }],
      ["项目", { stockStatus: "未生产" }],
      ["项目", { logisticsStatus: "运输中" }],
    ]);
    expect(await 窗口变量(page, "__推")).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("节点只配了物流状态、没配物流单号（审查 11-25）：选「运输中」而项目上单号空着，带出单号格一起填，单号先存；选别的、单号已有不带", async () => {
    const { page, errors } = await 开({ 还差: ["物流状态"] });
    const 单号行 = page.locator('[data-required="物流单号"]');
    expect(await 单号行.count()).toBe(0);
    await 选(page, "物流状态", "运输中");
    await 单号行.waitFor();
    expect(await 单号行.innerText()).toContain("物流状态选了「运输中」，物流单号要一起填上才存得了");
    // 单号没填：主按钮灰着，写还差单号（不然点下去服务端拒存，框里又没有单号格）
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    expect(await page.locator(".proj-fill-foot").innerText()).toContain("还没填好：物流单号");
    // 改选别的：单号格收回去，能直接推
    await 选(page, "物流状态", "待发货");
    await expect.poll(() => 单号行.count()).toBe(0);
    await expect.poll(() => 主按钮(page).isEnabled()).toBe(true);
    await 选(page, "物流状态", "运输中");
    await 单号行.getByRole("textbox", { name: "物流单号" }).fill("SF100");
    await expect.poll(() => 主按钮(page).isEnabled()).toBe(true);
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__存")).toEqual([["项目", { trackingNo: "SF100" }], ["项目", { logisticsStatus: "运输中" }]]);
    expect(await 窗口变量(page, "__推")).toBe(1);
    expect(errors).toEqual([]);
    await page.close();
    // 项目上已经有单号：不带；字典里「运输中」改了名（运输中 给了新名）也认
    const 二 = await 开({ 还差: ["物流状态"], p: { 备货物流: { 备货状态: null, 物流状态: { 值: null, 选项: ["待发货", "在途"] }, 物流单号: null, 运输中: ["在途", "运输中"] } } });
    await 选(二.page, "物流状态", "在途");
    await 二.page.locator('[data-required="物流单号"]').waitFor();
    await 二.page.close();
    const 三 = await 开({ 还差: ["物流状态"], p: { 备货物流: { 备货状态: null, 物流状态: { 值: null, 选项: ["待发货", "运输中"] }, 物流单号: "SF9" } } });
    await 选(三.page, "物流状态", "运输中");
    await expect.poll(() => 主按钮(三.page).isEnabled()).toBe(true);
    expect(await 三.page.locator('[data-required="物流单号"]').count()).toBe(0);
    await 三.page.close();
  }, 60_000);

  it("部分失败：留窗、写哪项错、已填的不丢、只重试失败项，存齐才推进", async () => {
    const { page } = await 开({ 还差: ["金额", "预算能力"] });
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__错 = { amount: "金额超过上限了" }; w.__刷新后还差 = ["金额"]; });
    await page.getByRole("spinbutton", { name: "金额" }).fill("999");
    await 选(page, "预算能力", "选项二");
    await 主按钮(page).click();
    await page.getByRole("alert").filter({ hasText: "金额超过上限了" }).waitFor();
    expect(await 窗口变量(page, "__推")).toBeUndefined();
    expect(await page.getByRole("spinbutton", { name: "金额" }).inputValue()).toMatch(/999/);
    await page.locator('[data-required="预算能力"]').getByText("已存上").waitFor();
    // 重试只存失败的
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__错 = {}; w.__刷新后还差 = []; w.__存 = []; });
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__存")).toEqual([["项目", { amount: 999, currency: "USD" }]]);
    expect(await 窗口变量(page, "__推")).toBe(1);
    await page.close();
  }, 60_000);

  it("登录失效：写明先复制写好的字、给复制钮，不刷新页面、格里的字不丢（T-1113）", async () => {
    const { page } = await 开({ 还差: ["需求描述"] });
    await page.route("**/api/page-version**", (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
    await page.evaluate(() => { const w = window as unknown as Record<string, unknown>; w.__抛 = true; w.__刷新后还差 = []; });
    const 格 = page.getByRole("textbox", { name: "需求描述" });
    await 格.fill("要两套滑梯");
    await 主按钮(page).click();
    await expect.poll(() => page.locator('[data-required="需求描述"]').getByRole("alert").innerText()).toContain("登录已失效，先复制写好的字，再重新登录");
    expect(await page.getByTestId("login-expired-copy").count()).toBe(1);
    expect(await 格.inputValue()).toBe("要两套滑梯");
    expect(await 窗口变量(page, "__推")).toBeUndefined();
    await page.close();
  }, 60_000);

  it("服务端已经自动推进：关窗，不再手动推", async () => {
    const { page } = await 开({ 还差: ["金额"] });
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__自动推到 = ["线索验证"]; });
    await page.getByRole("spinbutton", { name: "金额" }).fill("5");
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__推")).toBeUndefined();
    await page.close();
  }, 60_000);

  // 页面 = 打开框时页面上的约（几天后）；服务端 = 这次推进真正清掉的那份（推前.下一步时间）。话只认服务端的
  it.each([
    ["页面开着时同事改了约：说改后的日子", true, 7, 9],
    ["页面打开时没约、后来才约的：出提示", true, null, 9],
    ["页面和服务端一致：框关掉后出一句，写最后到的那格", true, 7, 7],
    ["页面打开时有约、后来别处取消了：不出", true, 7, null],
    ["原约已经过去：不出", true, null, -2],
    ["约只有日期（库里是北京零点）：只说日期", true, 7, 7, true],
    ["不是企业版不清约：不出", false, 7, 7],
  ] as const)("框里自动推进（T-1315）%s", async (_, 企业版, 页面, 服务端, 只日期?: boolean) => {
    const 那天 = (几天: number) => {
      const t = new Date(现在 + 几天 * 86_400_000);
      const 日 = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
      return { 日, 叫: `${t.getFullYear() === new Date(现在).getFullYear() ? "" : `${t.getFullYear()} 年 `}${t.getMonth() + 1} 月 ${t.getDate()} 日${只日期 ? "" : " 10:00"}` };
    };
    const { page } = await 开({ 还差: ["金额"], p: { 企业版, ...(页面 === null ? {} : { nextStepAt: 那天(页面).日, nextStepShow: `${那天(页面).日} 10:00` }) } });
    // 北京 10:00；只有日期的是北京零点（前一天 16:00Z）
    await page.evaluate((原约) => Object.assign(window, { __自动推到: ["线索验证", "需求确认"], __原约: 原约 }), 服务端 === null ? null : 只日期 ? new Date(`${那天(服务端).日}T00:00:00+08:00`).toISOString() : `${那天(服务端).日}T02:00:00.000Z`);
    await page.getByRole("spinbutton", { name: "金额" }).fill("5");
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    const 出 = 企业版 && 服务端 !== null && 服务端 > 0;
    expect(await 窗口变量(page, "__清约")).toEqual(出 ? [`已推进到 需求确认；原来约的 ${那天(服务端).叫} 已清掉，记得再约`] : undefined);
    await page.close();
  }, 60_000);

  it("补了但没推进（还差别的）：不出清约那句", async () => {
    const 明年 = `${new Date(现在).getFullYear() + 1}-01-01 10:00`;
    const { page } = await 开({ 还差: ["金额", "合同附件"], p: { 企业版: true, nextStepShow: 明年 } });
    await page.getByRole("spinbutton", { name: "金额" }).fill("5");
    await page.getByRole("button", { name: "先保存已填的" }).click();
    await expect.poll(async () => (await 窗口变量<unknown[]>(page, "__存"))?.length).toBe(1);
    await page.keyboard.press("Escape");
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__清约")).toBeUndefined();
    await page.close();
  }, 60_000);

  it("存完系统里还差（别人同时改了）：留窗说清楚，不推", async () => {
    const { page } = await 开({ 还差: ["金额"] });
    await page.evaluate(() => { (window as unknown as Record<string, unknown>).__刷新后还差 = ["金额"]; });
    await page.getByRole("spinbutton", { name: "金额" }).fill("5");
    await 主按钮(page).click();
    await page.getByText(/系统里还差：/).waitFor();
    expect(await 窗口变量(page, "__推")).toBeUndefined();
    await page.close();
  }, 60_000);

  it("T-1597：需求类型和打的字，关了再开、整页重来都带回；停用的选项不带回；所在地说清选到省", async () => {
    const { page, errors } = await 开({ 还差: ["需求类型", "痛点标注", "项目所在地"] });
    const 再来 = async (改项?: object) => {
      await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      await page.evaluate(a => (window as unknown as W).__开(a), { 还差: ["需求类型", "痛点标注", "项目所在地"], p: 改项 });
      await page.locator('[data-required="需求类型"]').waitFor();
    };
    const 类型行 = page.locator('[data-required="需求类型"]'), 痛点格 = page.locator('[data-required="痛点标注"] textarea, [data-required="痛点标注"] input').first();
    expect(await page.locator(".proj-fill-foot").innerText()).toContain("（选到省就行，国外的换国家）");
    await 选(page, "需求类型", "选项一");
    await page.keyboard.press("Escape").catch(() => {});
    if (!(await 类型行.count())) await page.evaluate(() => (window as unknown as { __重开: () => void }).__重开());
    await 痛点格.fill("编造的痛点");
    // 关了框在同一页再开、什么都没改：本机那份不能清掉
    await page.locator(".ant-modal-close").click();
    await page.locator("#关了").waitFor();
    await page.evaluate(() => (window as unknown as { __重开: () => void }).__重开());
    await 类型行.waitFor();
    await 再来();
    await expect.poll(() => 类型行.innerText()).toContain("选项一");
    expect(await 痛点格.inputValue()).toBe("编造的痛点");
    // 选项停用了：那一项不带回，字照样带回
    const 新画像 = { 项们: [{ 键: "productNeeds", 名: "需求类型", 多选: true, 选项: ["选项二"] }], 值: { productNeeds: [] } };
    await 再来({ 画像: 新画像 });
    await expect.poll(() => 痛点格.inputValue()).toBe("编造的痛点");
    expect(await 类型行.innerText()).not.toContain("选项一");
    // 「清空」回到没填的样子，再来也没有
    await page.locator(".draft-hint-clear").click();
    await expect.poll(() => 痛点格.inputValue()).toBe("");
    await 再来();
    expect(await 痛点格.inputValue()).toBe("");
    expect(await 类型行.innerText()).not.toContain("选项一");
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("T-1647：省、市、区县打了没存，整页重来还在；清空后不再带回", async () => {
    const { page, errors } = await 开({ 还差: ["痛点标注", "项目所在地"] });
    const 行 = page.locator('[data-required="项目所在地"]');
    const 格们 = () => 行.locator("input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join("|"));
    await 行.waitFor();
    const 字格 = 行.locator('input:not([role="combobox"]):not([readonly])');
    const 下拉 = 行.locator('input[role="combobox"]');
    const 几 = await 字格.count();
    if (几) await 字格.first().fill("编造省");
    else { await 下拉.nth(1).click(); await page.keyboard.type("浙江"); await page.keyboard.press("Enter"); }
    const 前 = `${await 行.innerText()}#${await 格们()}`;
    expect(前).toMatch(/编造省|浙江/);
    const 再来 = async () => {
      await page.goto("http://proj.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      await page.evaluate((a) => (window as unknown as W).__开(a), { 还差: ["痛点标注", "项目所在地"] });
      await 行.waitFor();
    };
    await 再来();
    await expect.poll(async () => `${await 行.innerText()}#${await 格们()}`).toMatch(/编造省|浙江/);
    await page.locator(".draft-hint-clear").click();
    await 再来();
    expect(`${await 行.innerText()}#${await 格们()}`).not.toMatch(/编造省|浙江/);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("窗外项：不摆控件、不给一键完成，给入口；已填的可以先存，回来草稿还在", async () => {
    const { page } = await 开({ 还差: ["金额", "合同附件", "回款", "下一步时间", "线索验证结果", "来源"] });
    await page.getByRole("spinbutton", { name: "金额" }).fill("88");
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await expect.poll(() => page.getByText(/这里填不了，处理完才能完成节点/).count()).toBe(1);
    await expect.poll(() => page.getByRole("button", { name: "先保存已填的" }).count()).toBe(1);
    await expect.poll(() => page.getByRole("link", { name: "去客户页" }).getAttribute("href")).toBe("/customers/c1");
    // T-1123：这个框项目页和看板都用，说「这一页」两处都成立
    await expect.poll(() => page.getByText(/要离开这一页先保存/).count()).toBe(1);
    await page.locator('[data-required="合同附件"]').getByRole("button", { name: "去项目附件" }).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__去")).toBe("附件");
    await page.evaluate(() => (window as unknown as { __重开: () => void }).__重开());
    await page.getByRole("spinbutton", { name: "金额" }).waitFor();
    expect(await page.getByRole("spinbutton", { name: "金额" }).inputValue()).toMatch(/88/);
    await page.close();
  }, 60_000);

  it("全员统一必须填齐（客户 11-19 定稿）：谁都没有「仍要推进」、不写「可以先推」；只填了一部分只能先保存，不推", async () => {
    const a = await 开({ 还差: ["金额", "预算能力"] });
    await expect.poll(() => a.page.getByText("还差这些必填，补齐了才能完成这个节点").count()).toBe(1);
    expect(await a.page.getByRole("button", { name: "仍要推进" }).count()).toBe(0);
    expect(await a.page.getByText(/可以先推/).count()).toBe(0);
    await a.page.getByRole("spinbutton", { name: "金额" }).fill("7");
    await expect.poll(() => 主按钮(a.page).isDisabled()).toBe(true);
    await a.page.evaluate(() => { (window as unknown as Record<string, unknown>).__刷新后还差 = ["预算能力"]; });
    await a.page.getByRole("button", { name: "先保存已填的" }).click();
    await expect.poll(() => 窗口变量(a.page, "__存")).toEqual([["项目", { amount: 7, currency: "USD" }]]);
    expect(await 窗口变量(a.page, "__推")).toBeUndefined();
    await a.page.close();
    // 改不了内容的人：不摆控件、写原因，也没有推的按钮
    const b = await 开({ 还差: ["金额"], 能就地改: false });
    await expect.poll(() => b.page.getByText("只有项目负责人能改，其他人只能看").count()).toBe(1);
    expect(await b.page.getByRole("spinbutton", { name: "金额" }).count()).toBe(0);
    expect(await b.page.getByRole("button", { name: /仍要推进|保存并完成节点/ }).count()).toBe(0);
    await b.page.close();
  }, 60_000);

  it.each([[390, 760], [1024, 700], [1280, 800], [1366, 900]])("已备货 / 已签收（客户 11-19 定稿）：%i 宽，选了别的项当场说要选哪项，选对才亮；改名的按现名；不溢出", async (w, h) => {
    const { page, errors } = await 开({ 还差: ["已备货", "已签收"], p: { 备货物流: { 备货状态: "生产中", 物流状态: { 值: null, 选项: ["待发货", "运输中", "已送达"] }, 物流单号: null, 已签收: { 名们: ["已送达", "已签收"], 现名: "已送达", 能选: true } } } }, w, h);
    await expect.poll(() => page.getByText("要选「已备货」才算填上").count()).toBe(1);
    await 选(page, "已签收", "运输中");
    await expect.poll(() => page.getByText("要选「已送达」才算填上").count()).toBe(1);
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    await 选(page, "已备货", "已备货");
    await 选(page, "已签收", "已送达");
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(false);
    const 量 = await 量溢出(page);
    expect(量.出框).toEqual([]);
    expect(量.页面横滚).toBe(false);
    expect(量.单横滚).toBe(false);
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__存")).toEqual([["项目", { stockStatus: "已备货" }], ["项目", { logisticsStatus: "已送达" }]]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("390 宽、「已备货」手上点不了（T-1414）：下拉里灰着点不动，旁边写现在该谁办，不溢出", async () => {
    const 话 = "要负责人先点「撤回」，再点「再提」";
    const { page, errors } = await 开({ 还差: ["已备货"], p: { 备货物流: { 备货状态: null, 备货选项: [{ value: "生产中", label: "生产中" }, { value: "已备货", label: "已备货", disabled: true }], 备货去哪: 话, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null } } }, 390, 760);
    await page.locator(".stock-where", { hasText: 话 }).waitFor();
    await page.getByRole("combobox", { name: "已备货" }).click();
    const 项 = page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "已备货" });
    await 项.waitFor();
    expect(await 项.getAttribute("class")).toContain("ant-select-item-option-disabled");
    await page.keyboard.press("Escape");
    const 量 = await 量溢出(page);
    expect(量.出框).toEqual([]);
    expect(量.页面横滚).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("同一列宽严两项都缺（老配置备货状态 + 已备货一起配了）：只摆判得严的那一行，存一次", async () => {
    const { page, errors } = await 开({ 还差: ["备货状态", "已备货", "物流状态", "已签收"] });
    await expect.poll(() => page.locator(".proj-miss-list > li").evaluateAll((es) => es.map((e) => e.getAttribute("data-required")))).toEqual(["已备货", "已签收"]);
    await 选(page, "已备货", "已备货");
    await 选(page, "已签收", "已签收");
    await 主按钮(page).click();
    await page.locator("#关了").waitFor();
    expect(await 窗口变量(page, "__存")).toEqual([["项目", { stockStatus: "已备货" }], ["项目", { logisticsStatus: "已签收" }]]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("已签收那一项停用了、项目上又没存着：不摆下拉，写清请管理员去设置里启用", async () => {
    const { page } = await 开({ 还差: ["已签收"], p: { 备货物流: { 备货状态: null, 物流状态: { 值: null, 选项: ["待发货", "运输中"] }, 物流单号: null, 已签收: { 名们: ["已签收"], 现名: "已签收", 能选: false } } } });
    await expect.poll(() => page.getByText("物流状态字典里的「已签收」停用了，选不上；请管理员在设置里启用").count()).toBe(1);
    expect(await page.locator('[data-required="已签收"]').getByRole("combobox").count()).toBe(0);
    await page.close();
  }, 60_000);

  it("字段权限只读：那一格不摆控件", async () => {
    const { page } = await 开({ 还差: ["金额", "预算能力"], p: { 只能看字段: ["商机金额"] } });
    await expect.poll(() => page.getByRole("spinbutton", { name: "金额" }).count()).toBe(0);
    await expect.poll(() => page.getByRole("combobox", { name: "预算能力" }).count()).toBe(1);
    await page.close();
  }, 60_000);

  const 备货下拉项 = ["未生产", "生产中", "已备货"].map((x) => ({ value: x, label: x }));
  it("负责人改不了备货状态（T-1756）：只显示现在的值、写明由谁改，没有下拉；别的必填照样能存", async () => {
    const 话 = "备货状态归生产管理（编造的指路话）";
    const { page, errors } = await 开({ 还差: ["已备货", "物流单号"], p: { 备货物流: { 备货状态: "生产中", 备货选项: 备货下拉项, 备货只看: { 话 }, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null } } });
    const 备货行 = page.locator('[data-required="已备货"]');
    await 备货行.locator(".stock-where", { hasText: 话 }).waitFor();
    expect(await 备货行.innerText()).toContain("生产中");
    expect(await 备货行.getByRole("combobox").count()).toBe(0);
    // 这一格他改不了：不叫他去选
    expect(await 备货行.innerText()).not.toContain("才算填上");
    await page.getByRole("textbox", { name: "物流单号" }).fill("SF100");
    // 备货这一项没到「已备货」，节点完不成；别的照样先存，备货状态不跟着交
    expect(await 主按钮(page).isDisabled()).toBe(true);
    await page.getByRole("button", { name: "先保存已填的" }).click();
    await expect.poll(() => 窗口变量(page, "__存")).toEqual([["项目", { trackingNo: "SF100" }]]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("带回旧草稿、草稿里选过「已备货」、现在只看（T-1756）：丢掉草稿里的备货，主按钮灰着", async () => {
    const 货 = { 备货状态: "生产中", 备货选项: 备货下拉项, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null };
    const { page, errors } = await 开({ 还差: ["已备货"], p: { id: "p旧稿", 备货物流: 货 } });
    await 选(page, "已备货", "已备货");
    expect(await 主按钮(page).isDisabled()).toBe(false);
    await page.evaluate((a) => (window as unknown as W).__开(a), { 还差: ["已备货"], p: { id: "p旧稿", 备货物流: { ...货, 备货只看: { 话: "编造的指路话" } } } });
    const 备货行 = page.locator('[data-required="已备货"]');
    await 备货行.locator(".stock-where").waitFor();
    await expect.poll(() => 主按钮(page).isDisabled()).toBe(true);
    expect(await 备货行.innerText()).toContain("生产中");
    expect(await page.getByRole("button", { name: "先保存已填的" }).count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("发过货、还没到「已备货」的单（T-1756）：负责人下拉里别的项灰着，只能选「已备货」", async () => {
    const 选项 = 备货下拉项.map((o) => (o.value === "已备货" ? o : { ...o, disabled: true }));
    const { page, errors } = await 开({ 还差: ["已备货"], p: { 备货物流: { 备货状态: "生产中", 备货选项: 选项, 备货只能补: true, 物流状态: { 值: null, 选项: ["待发货"] }, 物流单号: null } } });
    await page.getByRole("combobox", { name: "已备货" }).click();
    const 项 = (名: string) => page.locator(".ant-select-dropdown:visible").getByTitle(名, { exact: true });
    await 项("已备货").waitFor();
    // 「不填」选了会被拒：灰着，也没有清空的叉
    expect(await 项("—").getAttribute("class")).toContain("ant-select-item-option-disabled");
    expect(await page.locator('[data-required="已备货"] .ant-select-clear').count()).toBe(0);
    for (const 名 of ["未生产", "生产中"]) expect(await 项(名).getAttribute("class")).toContain("ant-select-item-option-disabled");
    await 项("已备货").click();
    await 主按钮(page).click();
    await expect.poll(() => 窗口变量(page, "__存")).toEqual([["项目", { stockStatus: "已备货" }]]);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});

describe("完成节点框：所属联系人缺联系方式时说清原因", () => {
  const 人 = [{ id: "k1", name: "联系人戊", position: null }, { id: "k2", name: "李四", position: null }];
  const 缺 = { contact: { id: "k1", name: "联系人戊", position: null }, 缺联系方式: { id: "k1", name: "联系人戊" } };

  it("有联系人但没联系方式：写出是哪位、要什么，给去客户页的入口", async () => {
    const { page, errors } = await 开({ 还差: ["主联系人"], 联系人们: 人, p: 缺 });
    const 提示 = page.locator('[data-required="主联系人"] [data-contact-hint]');
    await expect.poll(() => 提示.count()).toBe(1);
    const 字 = (await 提示.innerText()).replace(/\s+/g, " ");
    expect(字).toContain("所属联系人要至少有一条联系方式（比如手机、座机、微信）");
    expect(字).toContain("联系人戊");
    expect(await 提示.locator("a[data-contact-fix]").getAttribute("href")).toBe("/customers/c1");
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  it("服务端没带缺联系方式：这条提示消失", async () => {
    const { page } = await 开({ 还差: ["主联系人"], 联系人们: 人, p: 缺 });
    await page.locator('[data-required="主联系人"] [data-contact-hint]').waitFor();
    await 选(page, "主联系人", "李四");
    await expect.poll(() => page.locator("[data-contact-hint]").count()).toBe(0);
    await page.close();
    const 补上 = await 开({ 还差: ["主联系人"], 联系人们: 人, p: { contact: 缺.contact } });
    await expect.poll(() => 补上.page.locator('[data-required="主联系人"]').count()).toBe(1);
    expect(await 补上.page.locator("[data-contact-hint]").count()).toBe(0);
    await 补上.page.close();
  }, 60_000);

  it("联系人没留名字：说「请给这位联系人补一条」，不出「—」", async () => {
    const { page } = await 开({ 还差: ["主联系人"], 联系人们: [{ id: "k1", name: "", position: null }], p: { contact: { id: "k1", name: "", position: null }, 缺联系方式: { id: "k1", name: null } } });
    const 提示 = page.locator('[data-required="主联系人"] [data-contact-hint]');
    await expect.poll(() => 提示.count()).toBe(1);
    const 字 = (await 提示.innerText()).replace(/\s+/g, " ");
    expect(字).toContain("请给这位联系人补一条");
    expect(字).not.toContain("—");
    expect(await 提示.locator(".proj-fill-contact-name").count()).toBe(0);
    await page.close();
  }, 60_000);

  it("没有联系人：原提示不变", async () => {
    const { page } = await 开({ 还差: ["主联系人"], 联系人们: [] });
    await expect.poll(() => page.getByText("这位客户还没有联系人，先到客户页加一位").count()).toBe(1);
    expect(await page.locator("[data-contact-hint]").count()).toBe(0);
    await page.close();
  }, 60_000);

  it("390 宽、名字很长：不溢出，名字一行省略号", async () => {
    const 长 = "很长的联系人名字".repeat(10);
    const { page, errors } = await 开({ 还差: ["主联系人"], 联系人们: [{ id: "k1", name: 长, position: null }], p: { contact: { id: "k1", name: 长, position: null }, 缺联系方式: { id: "k1", name: 长 } } }, 390, 800);
    await page.locator("[data-contact-hint]").waitFor();
    const r = await 量溢出(page);
    expect(r.出框).toEqual([]);
    expect(r.页面横滚).toBe(false);
    expect(await page.locator(".proj-fill-contact-name").evaluate((e) => e.scrollWidth > e.clientWidth && getComputedStyle(e).textOverflow === "ellipsis")).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});
