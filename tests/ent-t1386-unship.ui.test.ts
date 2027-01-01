/** T-1386 「撤回已发货」的页面入口：给不给按钮只认服务端的 可撤；点完出撤销条；连点只发一次 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 记 = (名: string, 回: string) => `export const ${名}=async(...a)=>{(window.__调||=[]).push(['${名}',...a]);await new Promise(r=>setTimeout(r,200));return ${回}};`;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){window.__刷新&&window.__刷新()},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/shipment-actions$/, 记("点已发货动作", "{ok:true}") + 记("撤销已发货动作", "window.__回||{ok:true}") + 记("客户退回动作", "{ok:true}") + 记("改备货状态动作", "window.__回||{ok:true}")
    + "const f=async()=>({ok:true});export const 改完再提动作=f,撤销备好动作=f,货已备好动作=f,安排发车动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,撤销已签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,放行摆数动作=f,放行发货动作=f;");
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import ShipList from '@/packs/finance/ui/shipping/ShipList';
    import ShipmentCard from '@/packs/finance/ui/projects/id/finance/ShipmentCard';
    import {切换视图Provider} from '@/components/ViewAsContext';
    const {页,可撤,退,备=true,看=false}=window.__景;
    const 备货项=[{value:'未生产',label:'未生产'},{value:'生产中',label:'生产中'}];
    function 备货页(){const [值,set值]=useState('未生产');window.__刷新=()=>{const c=(window.__调||[]).at(-1);if(c&&!window.__回)set值(c[2]);};
      return <切换视图Provider value={看}><ShipList 备={备} 运={false} 备货项={备货项} 行们={[{...行('c','待备货',false),备货:值}]}/></切换视图Provider>;}
    const 行=(id,status,可)=>({id,版本:'v',status,客户:'编造客户'+id,负责人:id==='b'?null:'编造销售',content:'编造货',期望日:null,method:'自提',address:null,receiverName:null,receiverPhone:null,到车:null,trackingNo:null,arrangeNote:null,可撤:可,批:id==='b'?2:null});
    const 单=(id,seq,status)=>({id,seq,status,版本:'v',content:'编造货',method:'自提',可撤:可撤&&status==='已发货',已请代办:false,可记退回:!!退&&status==='已发货',退回原因:退?.原因??null});
    createRoot(document.getElementById('root')).render(<App>{页==='备货'?<备货页/>:页==='待办'
      ?<ShipList 备={false} 运 行们={[行('a','已安排',false),行('b','已发货',可撤)]}/>
      :<ShipmentCard projectId='p' 数据={{单们:[单('o',1,'已发货'),单('n',2,'已安排')],当前:'n',能:{签收:true},开通前:null,摆数:null,先取消才能标:false,追款人们:[],默认追款人:'',默认币:'CNY'}}/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(页: "待办" | "卡" | "备货", 可撤: boolean, 退?: { 原因: string | null }, 身份: { 备?: boolean; 看?: boolean } = {}) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/");
  await page.evaluate((v) => { (window as unknown as { __景: unknown }).__景 = v; }, { 页, 可撤, 退, ...身份 });
  await page.addScriptTag({ content: bundle });
  await page.getByText("编造货").first().waitFor();
  return page;
}
const 调 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
const 撤钮 = (page: Page) => page.getByRole("button", { name: /撤回.*已发货/ });

describe.each(["待办", "卡"] as const)("撤回已发货按钮（%s）", (页) => {
  it("服务端说不能撤：不出按钮", async () => {
    const page = await 开(页, false);
    expect(await 撤钮(page).count()).toBe(0);
    await page.close();
  });
  it("能撤：出按钮，连点只发一次", async () => {
    const page = await 开(页, true);
    // 同一项目几批并排时分得清（T-1655）：第 1 批不写
    if (页 === "待办") expect(await page.getByText("第 2 批").count()).toBe(1);
    // 每单写着是哪位销售的（T-1807）；没有负责人写「—」
    if (页 === "待办") { expect(await page.getByText("负责人 编造销售").count()).toBeGreaterThan(0); expect(await page.getByText("负责人 —").count()).toBe(1); }
    await 撤钮(page).dblclick();
    await page.waitForTimeout(500);
    expect((await 调(page)).map((x) => x.slice(0, 2))).toEqual([["撤销已发货动作", 页 === "待办" ? "b" : "o"]]);
    await page.close();
  });
});

describe("客户退回按钮", () => {
  it("非当前批也能记：复用原因框，带上那一批的 id", async () => {
    const page = await 开("卡", false, { 原因: null });
    await page.getByRole("button", { name: "第 1 批客户退回" }).click();
    await page.getByLabel("客户退回原因").fill("编造原因");
    await page.getByRole("button", { name: "确认客户退回" }).click();
    await page.waitForTimeout(500);
    expect(await 调(page)).toEqual([["客户退回动作", "p", "o", "编造原因"]]);
    await page.close();
  });
  it("已退回：显示原因、不给「已签收」，能去掉", async () => {
    const page = await 开("卡", false, { 原因: "编造原因" });
    await page.getByText("客户退回 · 编造原因").first().waitFor();
    expect(await page.getByRole("button", { name: /批已签收/ }).count()).toBe(0);
    await page.getByRole("button", { name: "去掉第 1 批退回" }).click();
    await page.waitForTimeout(500);
    expect(await 调(page)).toEqual([["客户退回动作", "p", "o", null]]);
    await page.close();
  });
});

describe("点「已发货」之后", () => {
  it("出撤销条，点撤销撤的是这一张；带回的那句话看得到", async () => {
    const page = await 开("待办", false);
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: true, 提示: "应收日改过或已收过款，没有动，请看一眼" }; });
    await page.getByRole("button", { name: "已发货", exact: true }).click();
    await page.locator(".undo-bar").getByRole("button", { name: /撤\s*销/ }).click();
    await page.locator(".undo-bar").getByText("应收日改过或已收过款").waitFor();
    expect((await 调(page)).map((x) => x.slice(0, 2))).toEqual([["点已发货动作", "a"], ["撤销已发货动作", "a"]]);
    await page.close();
  });
});

describe("发货待办的备货状态（T-1756）", () => {
  const 下拉 = (page: Page) => page.getByRole("combobox", { name: "备货状态" });
  const 行内 = (page: Page) => page.locator(".slist-row .ant-select").innerText();
  async function 改成生产中(page: Page) {
    await 下拉(page).click();
    await page.locator(".ant-select-dropdown").getByTitle("生产中", { exact: true }).click();
    await page.waitForTimeout(500);
  }

  it("备货确认人改状态：动作收到单号和值，行里显示新状态", async () => {
    const page = await 开("备货", false);
    await 改成生产中(page);
    expect(await 调(page)).toEqual([["改备货状态动作", "c", "生产中"]]);
    expect(await 行内(page)).toContain("生产中");
    await page.close();
  });
  it("动作失败：写出原因，显示退回原来的状态", async () => {
    const page = await 开("备货", false);
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "编造的失败原因" }; });
    await 改成生产中(page);
    await page.getByRole("alert").getByText("编造的失败原因").waitFor();
    expect(await 行内(page)).toContain("未生产");
    expect(await 行内(page)).not.toContain("生产中");
    await page.close();
  });
  it("不在备货名单里的人：只显示文字，没有下拉和按钮", async () => {
    const page = await 开("备货", false, undefined, { 备: false });
    await page.getByText("待备货 · ").waitFor();
    expect(await 下拉(page).count()).toBe(0);
    expect(await page.getByRole("button").count()).toBe(0);
    await page.close();
  });
  it("看别人视角：备货状态只是一行字", async () => {
    const page = await 开("备货", false, undefined, { 看: true });
    await page.getByText("备货状态 未生产").waitFor();
    expect(await 下拉(page).count()).toBe(0);
    expect(await page.getByRole("button").count()).toBe(0);
    await page.close();
  });
});
