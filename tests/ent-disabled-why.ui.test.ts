/**
 * T-0456 灰按钮说明为什么点不了：灰按钮悬停 / 触屏点一下 / 键盘 Tab 到，都弹一句浅色说明；能点了就不弹、不占 Tab。
 * 真浏览器点真组件，数据编造。列表批量条见 ent-mobile-batch-transfer，客户详情转让框见 ent-cust-transfer-auto，推节点见 ent-project-detail。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Locator, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "why-off", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/customers\/pool-actions$/, "export const 批准放回=async()=>({ok:true,批了:1,没成:[]}),驳回放回=async()=>({ok:true});");
  stub(/^\.\.\/payment-actions$|^(?:\.\.\/\.\.\/payment-actions|@\/app\/\(app\)\/projects\/payment-actions)$/, "export const 手填回款汇率=async()=>({ok:true}),重取回款汇率=async()=>({ok:true,取到:true});");
  stub(/^\.\/pick$/, "export const 搜客户=async()=>[];");
  stub(/^\.\/link-actions$/, "export const 关联客户=async()=>({ok:true}),改关联说明=关联客户,取消关联=关联客户;");
  stub(/^\.\/contract-actions$/, "export const 建合同Action=async()=>({ok:true}),改合同Action=建合同Action,作废合同Action=建合同Action;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,Button,ConfigProvider,Input,Popover} from 'antd';import zhCN from 'antd/locale/zh_CN';
      import {ThunderboltOutlined} from '@ant-design/icons';import AiCost from '@/components/AiCost';import {WhyOff} from '@/components/SchemeC';import Consequence from '@/components/ConsequenceDialog';
      import Transfer from '@/app/(app)/customers/TransferDialog';import Approvals from '@/app/(app)/pool/approvals/ReleaseApprovalView';
      import Linked from '@/app/(app)/customers/[id]/LinkedCustomers';import {PayFxLine} from '@/app/(app)/projects/[id]/PaymentFx';
      import {ProjectContractsCard as Contracts} from '@/app/(app)/projects/[id]/ProjectContractsCard';
      const 申请={id:'r1',userId:'u1',申请人:'申请人甲',kind:'customer',targetId:'t1',名称:'客户甲',reason:'客户要求',createdAt:'2000-01-02T03:04:05.000Z',day:'2000-01-02'};
      function 壳(){const [灰,set灰]=useState(true);return <div onClick={()=>{window.__行=(window.__行??0)+1}} style={{padding:80}}>
        <button id='前'>前</button><WhyOff why={灰?'先选一位，才能点':null} testid='壳'><Button disabled={灰} onClick={()=>{window.__点=1}}>动作</Button></WhyOff><button id='后' onClick={()=>set灰(!灰)}>后</button><i id='空'>空处</i></div>}
      function 存完(){const [灰,set灰]=useState(true);return <div style={{padding:80}}><WhyOff why={灰?'还没改动':null} testid='壳'><Button disabled={灰}>动作</Button></WhyOff><button id='变' onClick={()=>set灰((v)=>!v)}>变</button></div>}
      function 弹层(){const [灰,set灰]=useState(false);const [开,set开]=useState(true);return <div style={{padding:'20px 80px 300px'}}>
        <WhyOff why={灰?'等复核，先不能推':null} testid='壳' on点灰={()=>{window.__拦=(window.__拦??0)+1}}>
          <Popover open={开} trigger='click' placement='bottomLeft' content={<div><Input.TextArea aria-label='补填'/><Button onClick={()=>set开(false)}>取消</Button></div>}><Button disabled={灰}>完成节点</Button></Popover>
        </WhyOff><button id='变灰' onClick={()=>set灰(true)}>变灰</button></div>}
      // 和 RecordView 速记框那一条同样的层次、类名
      function 速记(){const [灰,set灰]=useState(true);return <div className='rec-composer' style={{margin:'0 16px'}}><div className='rec-composer-bar'><span className='rec-composer-hint'>「AI 解析」会把它整理成沟通记录并留存原文；「直接记」原样存为一条记录</span>
        <WhyOff why={灰&&'先写至少 5 个字'}><Button size='small' icon={<ThunderboltOutlined/>} disabled={灰}>AI 解析<AiCost/></Button></WhyOff><WhyOff why={灰&&'先写内容，才能记'}><Button size='small' disabled={灰}>直接记</Button></WhyOff></div><button id='后' onClick={()=>set灰(false)}>后</button></div>}
      const 景={
        弹层:()=><弹层/>,速记:()=><速记/>,
        合同:()=><Contracts 数据={{projectId:'p1',合同们:[],合计:[],能写:true,结算已确认:false,项目格:{数:null,币:null}}}/>,
        壳:()=><壳/>,
        存完:()=><存完/>,
        飞书行:()=><table className='fi-table'><tbody><tr><td>发</td><td>时</td><td><WhyOff why='先选客户'><Button disabled>写入</Button></WhyOff><Button>标为已看</Button><Button>忽略</Button></td></tr></tbody></table>,
        后果:()=><Consequence open 题='退回公海？' 后果={[{标:'之后',话:'谁都能领'}]} 原因={{选项:['联系不上','其他'],叫:'退回原因'}} 须知='我知道了' 是='退回公海' 做={()=>{}} onClose={()=>{}}/>,
        转让:()=><Transfer open 题='把 2 位客户转给' 人们={[{value:'u2',label:'小张'}]} 原因选项={['工作量调整','其他']} 自己='me' 做={()=>{}} onClose={()=>{}}/>,
        审批:()=><Approvals 行们={[申请]} 上限={20} 记录={[]}/>,
        关联:()=><Linked customerId='a' 关联们={[]} 只读={false} 起手/>,
        关联着:()=><div style={{width:230,margin:40}}><Linked customerId='a' 关联们={[{id:'l1',otherId:'b',otherName:'编的某某大学附属实验中心',note:'同集团',看得到:true}]} 只读={false}/></div>,
        汇率:()=><PayFxLine x={{id:'p1',currency:'USD',amount:1,fxRate:null,paidAt:'2000-01-02'}} 能改/>,
      };
      window.__go=(n)=>{const C=景[n];createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><C/></App></ConfigProvider>)};
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: string, width = 1280, 触屏 = false) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, ...(触屏 ? { hasTouch: true, isMobile: true } : {}) });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://why-off.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width'><div id='root'></div>" }));
  await page.goto("http://why-off.test"); await page.addStyleTag({ content: 读全局样式() + fs.readFileSync(path.resolve("src/app/(app)/projects/[id]/contract-card.css"), "utf8") + fs.readFileSync(path.resolve("src/app/(app)/feishu-inbox/feishu-inbox.css"), "utf8") }); await page.addScriptTag({ content: 包 });
  await page.evaluate((n) => (window as unknown as { __go: (n: string) => void }).__go(n), 景);
  return { page, errors, 关: () => ctx.close() };
}
const 浮层 = (page: Page, 话: string | RegExp) => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").filter({ hasText: 话 });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** 灰按钮外面那层：按钮确实灰着，三种办法里挑键盘焦点读一遍，返回浮层里的字 */
async function 灰着说(page: Page, 钮: Locator, 话: string | RegExp) {
  expect(await 钮.isDisabled()).toBe(true);
  await 钮.locator("xpath=..").focus();
  await 浮层(page, 话).first().waitFor();
}

it("悬停、键盘 Tab 都弹说明，浮层是浅色；移开 / 失焦收起", async () => {
  const { page, errors, 关 } = await 开("壳");
  try {
    await page.getByTestId("壳").hover();
    await 浮层(page, "先选一位，才能点").waitFor();
    const 底 = await page.locator(".ant-tooltip").first().evaluate((el) => [...el.querySelectorAll("*")].map((e) => getComputedStyle(e).backgroundColor).filter((c) => c !== "rgba(0, 0, 0, 0)"));
    for (const c of 底) expect(Math.min(...c.match(/[\d.]+/g)!.slice(0, 3).map(Number)), `浮层底色 ${c}`).toBeGreaterThan(200);
    await page.mouse.move(2, 2);
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    await page.locator("#前").focus();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-description"))).toBe("先选一位，才能点");
    await 浮层(page, "先选一位，才能点").waitFor();
    await page.keyboard.press("Enter");
    expect(await 浮层(page, "先选一位，才能点").count()).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __行?: number }).__行 ?? 0)).toBe(0);
    await page.keyboard.press("Tab");
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("390 触屏点一下弹出并停住、不带动外面那一行；点别处收起；能点了不弹、不占 Tab，按钮照常收点击", async () => {
  const { page, errors, 关 } = await 开("壳", 390, true);
  try {
    await page.getByTestId("壳").tap();
    await 浮层(page, "先选一位，才能点").waitFor();
    await page.waitForTimeout(500); // 手指抬起后的「移开」过了还在
    expect(await 浮层(page, "先选一位，才能点").count()).toBe(1);
    expect(await 不横滚(page)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __行?: number }).__行 ?? 0)).toBe(0);
    await page.locator("#空").tap();
    await expect.poll(() => 浮层(page, "先选一位").count()).toBe(0);
    await page.locator("#后").tap();
    expect(await page.getByTestId("壳").getAttribute("tabindex")).toBeNull();
    await page.getByRole("button", { name: /动\s*作/ }).tap();
    expect(await page.evaluate(() => (window as unknown as { __点?: number }).__点)).toBe(1);
    expect(await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

for (const 宽 of [1280, 390]) {
  it(`${宽} 后果框：没选原因、选「其他」没写、须知没勾，确认键各说各的；齐了能点`, async () => {
    const { page, errors, 关 } = await 开("后果", 宽);
    try {
      const 框 = page.getByRole("dialog"); const 钮 = 框.getByRole("button", { name: "退回公海" });
      await 灰着说(page, 钮, "退回原因要选");
      await 框.getByRole("radio", { name: "其他" }).click();
      await 灰着说(page, 钮, "退回选了「其他」，要写明原因");
      await 框.getByRole("radio", { name: "联系不上" }).click();
      await 灰着说(page, 钮, "先勾上「我知道了」");
      expect(await 不横滚(page)).toBe(true);
      await 框.getByRole("checkbox").check();
      expect(await 钮.isEnabled()).toBe(true);
      expect(await 钮.locator("xpath=..").getAttribute("tabindex")).toBeNull();
      expect(errors).toEqual([]);
    } finally { await 关(); }
  });
}

it("批量转让框：没选人说先选接手人；选了「其他」没写说要写明", async () => {
  const { page, errors, 关 } = await 开("转让");
  try {
    const 框 = page.getByRole("dialog"); const 钮 = 框.locator(".csq-foot .ant-btn-primary");
    await 灰着说(page, 钮, "先选接手人");
    await 框.getByRole("combobox", { name: "转给谁" }).click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: "小张" }).click();
    await 框.getByRole("radio", { name: "其他" }).click();
    await 灰着说(page, 钮, "转让选了「其他」，要写明原因");
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("放回公海审批：一条没勾，批准选中 / 驳回选中说先勾选", async () => {
  const { page, 关 } = await 开("审批", 390);
  try {
    await 灰着说(page, page.getByRole("button", { name: /批准选中/ }), "先勾选要批的申请");
    await 灰着说(page, page.getByRole("button", { name: "驳回选中" }), "先勾选要批的申请");
    expect(await 不横滚(page)).toBe(true);
  } finally { await 关(); }
});

it("关联客户没挑人、改汇率没填齐：各说缺什么（汇率和服务端同一句）", async () => {
  const 甲 = await 开("关联");
  try { await 灰着说(甲.page, 甲.page.getByRole("button", { name: /^关\s*联$/ }), "先挑一位要关联的客户"); } finally { await 甲.关(); }
  const 乙 = await 开("汇率");
  try {
    await 乙.page.getByRole("button", { name: "补汇率" }).click();
    const 钮 = 乙.page.getByRole("button", { name: "保存汇率" });
    await 灰着说(乙.page, 钮, "汇率要填 1 单位外币折多少人民币");
    await 乙.page.getByRole("spinbutton").fill("7.1");
    await 灰着说(乙.page, 钮, "手填汇率要写原因");
  } finally { await 乙.关(); }
});

it.each([1440, 390])("关联行问「解除？」：问句落在名字下面，不盖名字、铅笔收起，确认键写「解除」（%ipx）", async (w) => {
  const { page, errors, 关 } = await 开("关联着", w, w === 390);
  try {
    const 行 = page.locator(".rec-mini-2"), 名 = 行.locator(".rec-mini-n"), 问 = 行.locator(".inlc-ask");
    await 行.waitFor();
    if (w > 390) await 行.hover();
    const 高 = () => 行.evaluate((el) => el.getBoundingClientRect().height);
    const 平时高 = await 高();
    // 点完下一帧就看：垃圾桶不留残影
    expect(await page.getByRole("button", { name: /^解除和/ }).evaluate((b: HTMLButtonElement) => new Promise((r) => { const 壳 = b.closest(".inlc")!; b.click(); requestAnimationFrame(() => r([...壳.querySelectorAll(".inlc-btn")].every((x) => getComputedStyle(x).display === "none"))); }))).toBe(true);
    await 问.getByRole("button", { name: "解除" }).waitFor();
    const 量 = async () => { const a = (await 名.boundingBox())!, b = (await 问.boundingBox())!, c = (await 行.boundingBox())!; return b.y >= a.y + a.height - 1 && b.y + b.height <= c.y + c.height + 1 && b.x >= c.x && b.x + b.width <= c.x + c.width + 1; };
    await expect.poll(量, { timeout: 10_000 }).toBe(true);
    expect((await 名.boundingBox())!.width).toBeGreaterThan(150);
    expect(await 行.getByRole("button", { name: /^改和/ }).isVisible()).toBe(false);
    // 收起一步到位：点完下一帧就是原来的行高
    const 收后高 = await 问.getByRole("button", { name: "取消" }).evaluate((b: HTMLButtonElement) => new Promise<number>((r) => { const el = b.closest(".rec-mini-2")!; b.click(); requestAnimationFrame(() => r(el.getBoundingClientRect().height)); }));
    expect(Math.abs(收后高 - 平时高)).toBeLessThan(1);
    await expect.poll(() => 行.getByRole("button", { name: /^改和/ }).isVisible(), { timeout: 10_000 }).toBe(true);
    // 再点开还问得出来
    await page.getByRole("button", { name: /^解除和/ }).click({ force: true });
    await 问.getByRole("button", { name: "解除" }).waitFor();
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("外壳里的弹层开着时按钮变灰：框里空格、回车照常打得进，点框里不弹说明、不记拦截，键盘按得动「取消」；外壳自己照旧", async () => {
  const { page, errors, 关 } = await 开("弹层");
  try {
    const 框 = page.getByRole("textbox", { name: "补填" });
    const 拦 = () => page.evaluate(() => (window as unknown as { __拦?: number }).__拦 ?? 0);
    await 框.waitFor();
    await page.locator("#变灰").click();
    expect(await page.getByRole("button", { name: "完成节点" }).isDisabled()).toBe(true);
    await 框.click();
    await page.keyboard.type("甲 乙");
    await page.keyboard.press("Enter");
    await page.keyboard.type("丙");
    expect(await 框.inputValue()).toBe("甲 乙\n丙");
    await page.waitForTimeout(400); // 悬停说明有延时，等过了再看
    expect(await 浮层(page, "等复核").count()).toBe(0);
    expect(await 拦()).toBe(0);
    await page.getByTestId("壳").click();
    await 浮层(page, "等复核，先不能推").waitFor();
    expect(await 拦()).toBe(1);
    await page.getByRole("button", { name: /取\s*消/ }).focus();
    await page.keyboard.press("Enter");
    await 框.waitFor({ state: "hidden" });
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it.each([390, 360])("%i 速记框：折到第二行的按钮靠右（390 只折「直接记」，360 两颗都折），灰着、能点都一样", async (屏) => {
  const { page, 关 } = await 开("速记", 屏, true);
  try {
    const 量 = () => page.evaluate(() => {
      const 条 = document.querySelector(".rec-composer-bar")!.getBoundingClientRect(), 话 = document.querySelector(".rec-composer-hint")!.getBoundingClientRect();
      const 钮 = [...document.querySelectorAll(".rec-composer-bar .ant-btn")].map((e) => e.getBoundingClientRect());
      return { 折行: 钮.map((k) => k.top >= 话.bottom - 0.5), 右差: Math.abs(条.right - 钮[1].right) };
    });
    for (const 灰 of [true, false]) {
      if (!灰) await page.locator("#后").tap();
      const r = await 量();
      expect(r.折行).toEqual([屏 === 360, true]);
      expect(r.右差, 灰 ? "灰着" : "能点").toBeLessThan(1);
    }
  } finally { await 关(); }
});

it("390 合同卡新建：「保存」占满一行，和「取消」同宽", async () => {
  const { page, 关 } = await 开("合同", 390, true);
  try {
    await page.getByRole("button", { name: "新增合同" }).tap();
    const 宽 = await page.getByTestId("contract-form").evaluate((el) => {
      const 行 = el.querySelector(".pc-form-row:last-child")!;
      return { 行: 行.getBoundingClientRect().width, 钮: [...行.querySelectorAll(".ant-btn")].map((b) => b.getBoundingClientRect().width) };
    });
    expect(宽.钮).toHaveLength(2);
    for (const w of 宽.钮) expect(Math.abs(w - 宽.行)).toBeLessThan(1);
    expect(await 不横滚(page)).toBe(true);
  } finally { await 关(); }
});

it.each([390, 1280])("%i 合同卡金额认不出：原因写在金额格下面，不盖别的格、合同号点得进（T-0983）", async (屏) => {
  const { page, 关 } = await 开("合同", 屏, 屏 === 390);
  try {
    await page.getByRole("button", { name: "新增合同" }).click();
    await page.getByLabel("合同金额").fill("约5万");
    await page.getByTestId("contract-form").locator(".fm-err").waitFor({ timeout: 3000 });
    const 量 = await page.getByTestId("contract-form").evaluate((el) => {
      const 框 = (e: Element) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; };
      const 行 = el.querySelectorAll(".pc-form-row")[1];
      return { 因: 框(el.querySelector(".fm-err")!), 金额: 框(el.querySelector(".amt-cell .ant-input-number")!), 邻: [...el.querySelectorAll(".ant-input, .ant-select, .ant-input-number, .ant-btn")].map(框), 币: 框(行.querySelector(".ant-select")!) };
    });
    console.log("T-0983", 屏, JSON.stringify(量));
    expect(量.因.y).toBeGreaterThanOrEqual(量.金额.b);
    for (const k of 量.邻) expect(量.因.x >= k.r || 量.因.r <= k.x || 量.因.y >= k.b || 量.因.b <= k.y, JSON.stringify(k)).toBe(true);
    expect(await page.locator(".ant-tooltip:not(.ant-tooltip-hidden)", { hasText: "认不出" }).count()).toBe(0);
    await page.getByLabel("合同号").click({ timeout: 2000 });
  } finally { await 关(); }
});

it("说明开着时按钮变成能点，之后又变灰（存完）：不自己弹；移开再停上去才弹", async () => {
  const { page, errors, 关 } = await 开("存完");
  const 变 = () => page.locator("#变").evaluate((el) => (el as HTMLButtonElement).click()); // 不动鼠标
  try {
    await page.getByTestId("壳").hover();
    await 浮层(page, "还没改动").waitFor();
    await 变();
    await expect.poll(() => 浮层(page, "还没改动").count()).toBe(0);
    await 变();
    expect(await page.getByRole("button", { name: /动\s*作/ }).isDisabled()).toBe(true);
    await page.waitForTimeout(400);
    expect(await 浮层(page, "还没改动").count()).toBe(0);
    await page.mouse.move(2, 2);
    await page.getByTestId("壳").hover();
    await 浮层(page, "还没改动").waitFor();
    expect(errors).toEqual([]);
  } finally { await 关(); }
});

it("390 飞书消息行：灰着的「写入」和另两颗一起撑满一行，按钮占满自己那一格", async () => {
  const { page, 关 } = await 开("飞书行", 390, true);
  try {
    const 量 = await page.locator("td:last-child").evaluate((td) => {
      const 右 = (el: Element) => el.getBoundingClientRect().right, 壳 = td.querySelector(".why-off")!, 宽 = (el: Element) => el.getBoundingClientRect().width;
      return { 剩: 右(td) - Math.max(...[...td.children].map(右)), 壳: 宽(壳), 钮: 宽(壳.querySelector(".ant-btn")!), 已看: 宽(td.children[1]), 忽略: 宽(td.children[2]) };
    });
    expect(Math.abs(量.剩)).toBeLessThan(1);
    expect(Math.abs(量.壳 - 量.钮)).toBeLessThan(1);
    expect(量.壳).toBeGreaterThan(量.忽略 - 1);
    expect(await 不横滚(page)).toBe(true);
  } finally { await 关(); }
});
