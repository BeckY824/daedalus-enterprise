/** T-1386 「撤回已发货」的页面入口：给不给按钮只认服务端的 可撤；点完出撤销条；连点只发一次 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 记 = (名: string, 回: string) => `export const ${名}=async(...a)=>{(window.__调||=[]).push(['${名}',...a]);await new Promise(r=>setTimeout(r,window.__慢||200));return ${回}};`;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){window.__刷新&&window.__刷新()},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/shipment-actions$/, 记("点已发货动作", "{ok:true}") + 记("撤销已发货动作", "window.__回||{ok:true}") + 记("客户退回动作", "{ok:true}") + 记("改备货状态动作", "window.__回||{ok:true}") + 记("安排发车动作", "window.__回||{ok:true}")
    + "const f=async()=>({ok:true});export const 改完再提动作=f,撤销备好动作=f,货已备好动作=f,只存货动作=f,需要发货动作=f,改发货申请动作=f,再提发货动作=f,撤回发货动作=f,财务撤回放行动作=f,取消发货动作=f,请代办动作=f,填自提时间动作=f,签收动作=f,撤销已签收动作=f,开通前已发货动作=f,退回开通前已发货动作=f,放行摆数动作=f,放行发货动作=f;");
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
    function 发运页(){const [行值,set行值]=useState({...行('y',window.__景.首次?'已放行':'已安排',false),method:window.__景.自提?'自提':'叫车',trackingNo:'编造单号1'});
      window.__刷新=()=>{const c=(window.__调||[]).at(-1);if(c&&!window.__回)set行值(x=>({...x,status:'已安排',trackingNo:c[2].trackingNo,arrangeNote:c[2].note}));};
      return <切换视图Provider value={看}><ShipList 备={false} 运 行们={[行值]}/></切换视图Provider>;}
    createRoot(document.getElementById('root')).render(<App>{页==='发运'?<发运页/>:页==='备货'?<备货页/>:页==='待办'
      ?<ShipList 备={false} 运 行们={[行('a','已安排',false),行('b','已发货',可撤)]}/>
      :<ShipmentCard projectId='p' 数据={{单们:[单('o',1,'已发货'),单('n',2,'已安排')],当前:'n',能:{签收:true},开通前:null,摆数:null,先取消才能标:false,追款人们:[],默认追款人:'',默认币:'CNY'}}/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(页: "待办" | "卡" | "备货" | "发运", 可撤: boolean, 退?: { 原因: string | null }, 身份: { 备?: boolean; 看?: boolean; 首次?: boolean } = {}) {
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

describe("点「安排」存成了看得见（T-1896）", () => {
  const 安排钮 = (page: Page) => page.locator(".slist-acts .save-btn");
  const 备注 = (page: Page) => page.getByLabel("发运备注");
  const 存成 = async (page: Page) => {
    await page.locator('.save-btn[data-state="成了"]').getByText("已保存").waitFor();
    await page.locator('.save-btn[data-state="闲"]').waitFor();
    expect((await 安排钮(page).innerText()).replace(/\s/g, "")).toBe("安排");
  };
  const 不横滚 = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  it("已安排的改备注点「安排」：钮上出「已保存」再变回，填的是新值；390 宽不横滚", async () => {
    const page = await 开("发运", false);
    await page.setViewportSize({ width: 390, height: 800 });
    for (const f of ["src/app/styles/10-feel.css", "src/packs/finance/ui/shipping/ship-list.css"]) await page.addStyleTag({ path: path.resolve(f) });
    await 备注(page).fill("编造新备注");
    await 安排钮(page).click();
    await page.locator('.save-btn[data-state="成了"]').waitFor();
    await 不横滚(page);
    await 存成(page);
    await 不横滚(page);
    expect(await 备注(page).inputValue()).toBe("编造新备注");
    await page.close();
  });
  it("第一次安排：换成已安排，行里不多出提示", async () => {
    const page = await 开("发运", false, undefined, { 首次: true });
    await 安排钮(page).click();
    await 存成(page);
    await page.getByText("已安排 · ").waitFor();
    expect(await page.locator(".slist-row > [role=status], .slist-row > [role=alert]").count()).toBe(0);
    await page.close();
  });
  it("被拒：不出「已保存」，写原话、留着填的；再点一次存成才出", async () => {
    const page = await 开("发运", false);
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = { ok: false, error: "编造：别人已经安排过了", 安排版本: "编造版本" }; });
    await 备注(page).fill("编造新备注");
    await 安排钮(page).click();
    await page.getByRole("alert").getByText("编造：别人已经安排过了").waitFor();
    await page.getByRole("button", { name: "确认改成我填的" }).waitFor();
    expect(await page.getByText("已保存", { exact: true }).count()).toBe(0);
    expect(await page.getByRole("tooltip").count()).toBe(0);
    expect(await 备注(page).inputValue()).toBe("编造新备注");
    await page.evaluate(() => { (window as unknown as { __回: unknown }).__回 = undefined; });
    await 安排钮(page).click();
    await 存成(page);
    expect((await 调(page)).at(-1)?.[2]).toMatchObject({ note: "编造新备注", overwrite: true, 看过安排: "编造版本" });
    await page.close();
  });
  it("存的这会儿继续打的字：存成后还在，没动过的格用新值", async () => {
    const page = await 开("发运", false);
    await page.evaluate(() => { (window as unknown as { __慢: number }).__慢 = 1200; });
    await 备注(page).fill("编造新备注");
    await page.getByLabel("物流单号").fill("编造单号2");
    await 安排钮(page).click();
    await 备注(page).fill("编造新备注，又补一句");
    await page.locator('.save-btn[data-state="成了"]').waitFor();
    expect(await 备注(page).inputValue()).toBe("编造新备注，又补一句");
    expect(await page.getByLabel("物流单号").inputValue()).toBe("编造单号2");
    await page.close();
  });
  it("存的这会儿又打的字留在格里，本机草稿里也要有；之后再打的也要有", async () => {
    const page = await 开("发运", false);
    const 草稿们 = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes("发运安排")).map(([, v]) => v).join());
    await page.evaluate(() => { (window as unknown as { __慢: number }).__慢 = 1200; });
    await 备注(page).fill("编造新备注");
    await expect.poll(草稿们).toContain("编造新备注");
    await 安排钮(page).click();
    await 备注(page).fill("编造新备注，又补一句");
    await expect.poll(草稿们).toContain("又补一句");
    await page.locator('.save-btn[data-state="成了"]').waitFor();
    await page.waitForTimeout(300);
    const 一 = await 草稿们();
    await 备注(page).fill("编造新备注，又补一句，再补");
    await page.waitForTimeout(300);
    const 二 = await 草稿们();
    expect({ 格里: await 备注(page).inputValue(), 存成后: 一.includes("又补一句"), 再打后: 二.includes("再补") }).toEqual({ 格里: "编造新备注，又补一句，再补", 存成后: true, 再打后: true });
    await page.close();
  });
  it("什么都没改就点安排，之后打的字照样留草稿；全交上去了草稿就没了", async () => {
    const page = await 开("发运", false);
    const 草稿们 = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes("发运安排")).map(([, v]) => v).join());
    await 安排钮(page).click();
    await 存成(page);
    await 备注(page).fill("编造后打的");
    await expect.poll(草稿们).toContain("编造后打的");
    await 安排钮(page).click();
    await 存成(page);
    expect(await 草稿们()).not.toContain("编造后打的");
    await page.close();
  });
  const 刷新页 = async (page: Page) => {
    const 景 = await page.evaluate(() => (window as unknown as { __景: unknown }).__景);
    await page.reload();
    await page.evaluate((v) => { (window as unknown as { __景: unknown }).__景 = v; }, 景);
    await page.addScriptTag({ content: bundle });
    await page.locator(".draft-hint").waitFor();
  };
  it("带回草稿后存的那会儿又补打：存成后「已带回」收掉，补打的字还在、草稿也在", async () => {
    const page = await 开("发运", false);
    await 备注(page).fill("编造甲");
    await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("编造甲");
    await 刷新页(page);
    await page.evaluate(() => { (window as unknown as { __慢: number }).__慢 = 1000; });
    await 安排钮(page).click();
    await page.getByLabel("物流单号").fill("编造乙");
    await 存成(page);
    await expect.poll(() => page.locator(".draft-hint").count()).toBe(0);
    expect(await page.getByLabel("物流单号").inputValue()).toBe("编造乙");
    const 存着 = await page.evaluate(() => JSON.stringify(localStorage));
    expect([存着.includes("编造乙"), 存着.includes("编造甲")]).toEqual([true, false]);
    await page.close();
  });
  it("带回草稿后点清空：格子回到原样", async () => {
    const page = await 开("发运", false);
    const 原 = await 备注(page).inputValue();
    await 备注(page).fill("编造甲");
    await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("编造甲");
    await 刷新页(page);
    await page.locator(".draft-hint-clear").click();
    await expect.poll(() => 备注(page).inputValue()).toBe(原);
    await page.close();
  });
  it("叫车时留的草稿、后来改成自提：不带回，已发货照样点得动", async () => {
    const page = await 开("发运", false);
    await 备注(page).fill("编造甲");
    await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("编造甲");
    const 景 = await page.evaluate(() => (window as unknown as { __景: object }).__景);
    await page.reload();
    await page.evaluate((v) => { (window as unknown as { __景: unknown }).__景 = { ...v, 自提: true }; }, 景);
    await page.addScriptTag({ content: bundle });
    const 前 = (await 调(page)).length;
    await page.getByRole("button", { name: "已发货", exact: true }).first().click();
    await expect.poll(async () => (await 调(page)).length).toBeGreaterThan(前);
    expect(await page.locator(".draft-hint").count()).toBe(0);
    await page.close();
  });
  it("备注改了没点安排就点已发货：拦下说清，不发货、字还在", async () => {
    const page = await 开("发运", false);
    await 备注(page).fill("编造甲");
    const 前 = (await 调(page)).length;
    await page.getByRole("button", { name: "已发货", exact: true }).first().click();
    await page.getByText("请先填到车时间、点「安排」，再点「已发货」").waitFor();
    expect((await 调(page)).length).toBe(前);
    expect(await 备注(page).inputValue()).toBe("编造甲");
    await page.close();
  });
  it("看别人视角：只摆字，没有钮", async () => {
    const page = await 开("发运", false, undefined, { 看: true });
    await page.getByText("单号 编造单号1").waitFor();
    expect(await page.getByRole("button").count()).toBe(0);
    await page.close();
  });
});
