/**
 * 项目页顶上两块收件箱（原型 pr.invite / pr.verify，11-15，P-界面-40「一步完成、可撤销」）：
 *   拒绝邀请：这一条马上收起、计数跟着变，8 秒内点「撤销」= 服务端什么都没收到；8 秒后才真的交上去
 *   判有效：同样一步完成、可撤销；「补一句」不再等计时，开说明框，写完点确定才交（带说明）
 *   判无效：照旧先弹框确认
 * 用 Playwright 的假时钟拨 8 秒，不真等
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "inbox-undo", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 记 = "(n)=>async(...a)=>{(window.__calls||(window.__calls=[])).push([n,...a]);return window.__reply?window.__reply(n,...a):{ok:true}}";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/actions$/, `const r=${记};export const 回项目邀请=r('回邀请'),批项目入组申请=r('批入组申请'),市场复核Action=r('市场复核'),总管理终判Action=r('总管理终判'),线索代判Action=r('代判');export const 补填项目底价=async()=>({ok:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {切换视图Provider as VP} from '@/components/ViewAsContext';import InviteInbox from '@/app/(app)/projects/InviteInbox';import VerifyInbox from '@/app/(app)/projects/VerifyInbox';
    const 长='某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期';
    createRoot(document.getElementById('root')).render(<App><VP value={!!window.__viewAs}>
      <InviteInbox 邀请们={[
        {id:'m1',projectId:'p1',项目:'甲项目'+长,负责人:'组长甲',邀请人:'乙',角色:null,createdAt:'2026-11-14T01:00:00.000Z'},
        {id:'m2',projectId:'p2',项目:'乙项目',负责人:'组长乙',邀请人:'丙',角色:'售后支撑',createdAt:'2026-11-13T01:00:00.000Z'},
      ]}/>
      <VerifyInbox 们={[
        {projectId:'v1',项目:'待复核一',负责人:'甲',步:'市场复核',无效原因:'联系方式无效',初判说明:null,复核说明:null,异议说明:null,更新于:'2026-11-14T01:00:00.000Z'},
        {projectId:'v2',项目:'待复核二',负责人:'乙',步:'总管理终判',无效原因:null,初判说明:null,复核说明:null,异议说明:'不同意',更新于:'2026-11-14T01:00:00.000Z'},
      ]}/>
      {window.__首页 && <VerifyInbox 们={[{projectId:'v3',项目:'待复核三',负责人:'丙',步:'市场复核',无效原因:null,初判说明:null,复核说明:null,异议说明:null,更新于:new Date(1e12).toISOString(),无效凭证:[{attachmentId:'att-1',name:长+'聊天截图.png'},{attachmentId:'att-2',name:'公告.pdf'}]}]}/>}
      {window.__首页 && <VerifyInbox 首页 们={[{projectId:'h1',项目:'首页待复核'+长,负责人:'甲',步:'市场复核',无效原因:'销售自述客户终止、无沟通佐证',初判说明:null,复核说明:null,异议说明:null,更新于:new Date(1e12).toISOString(),无效凭证:[{attachmentId:'att-h',name:'首页凭证.png'}]}]}/>}
      {window.__多 && <VerifyInbox 首页 们={[1,2,3,4].map((i)=>({projectId:'k'+i,项目:'多条'+i+长,负责人:'甲',步:'市场复核',无效原因:null,初判说明:null,复核说明:null,异议说明:null,更新于:new Date(1e12).toISOString()}))}/>}
      {window.__空 && <VerifyInbox 们={[]} 还有={window.__空==='还有'}/>}
      {window.__代判 && <VerifyInbox 还有 首页={window.__代判==='首页'} 们={[
        {projectId:'d1',项目:'代判缺项'+长,负责人:'甲',步:'销售初判',打不开:true,无效原因:null,初判说明:null,复核说明:null,异议说明:null,更新于:new Date(1e12).toISOString(),
          代判:{步:'销售初判',称:'直属上级',选项:['有效','无效'],缺项:['需求状态'],原因选项:['联系方式无效','销售自述客户终止、无沟通佐证'],原因字数上限:null,能传凭证:false}},
        {projectId:'d2',项目:'代判复核',负责人:'乙',步:'市场复核',无效原因:'联系方式无效',初判说明:'打不通',复核说明:null,异议说明:null,更新于:new Date(1e12).toISOString(),
          代判:{步:'市场复核',称:'创建人',选项:['有效','无效'],缺项:[],原因选项:['联系方式无效'],原因字数上限:null,能传凭证:true}},
        {projectId:'d3',项目:'代判确认',负责人:'丙',步:'销售终验',打不开:true,无效原因:null,初判说明:null,复核说明:'客户在用',异议说明:null,更新于:new Date(1e12).toISOString(),
          代判:{步:'销售终验',称:'直属上级',选项:['接受复核'],缺项:[],原因选项:[],原因字数上限:null,能传凭证:false}},
      ]}/>}
    </VP></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width = 1280, 视图只读 = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.clock.install();
  if (视图只读) await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__viewAs = true;
    (window as unknown as Record<string, unknown>).__reply = () => ({ ok: false, error: "正在切换视图（只读）：不能改任何数据。要改请先点顶上的「退出」回到自己的身份" });
  });
  await page.route("http://inbox.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://inbox.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.getByText("待我回的项目组邀请（2）").waitFor();
  return { page, errors };
}
const 调用 = (page: Page) => page.evaluate(() => (window as unknown as { __calls?: unknown[][] }).__calls ?? []);

it("拒绝邀请：一步收起、计数变；8 秒内撤销 = 没交；再拒一次，8 秒后才交（拒绝）", async () => {
  const { page, errors } = await open();
  try {
    await page.getByRole("button", { name: /^拒\s*绝$/ }).first().click();
    await page.getByText("待我回的项目组邀请（1）").waitFor();
    expect(await page.getByRole("button", { name: /^拒\s*绝$/ }).count()).toBe(1);
    await page.getByText("已拒绝「甲项目", { exact: false }).waitFor();
    await page.locator(".undo-bar .undo-btn").dispatchEvent("click");
    await page.getByText("待我回的项目组邀请（2）").waitFor();
    await page.clock.runFor(7000);
    expect(await 调用(page)).toEqual([]);
    // 再拒一次：到点才交
    await page.getByRole("button", { name: /^拒\s*绝$/ }).first().click();
    await page.clock.runFor(6000);
    expect(await 调用(page)).toEqual([]);
    await page.clock.runFor(2500);
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
    expect(await 调用(page)).toEqual([["回邀请", "m1", false]]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("判有效：一步收起，8 秒后才交（不带说明）；「补一句」开说明框，写完确定才交、带说明；判无效照旧先弹框", async () => {
  const { page, errors } = await open(1024);
  try {
    await page.getByTestId("verify-row-v1").getByRole("button", { name: "判有效" }).click();
    await page.getByText("待复核的线索（1）").waitFor();
    expect(await page.getByTestId("verify-row-v1").count()).toBe(0);
    expect(await 调用(page)).toEqual([]);
    // 8 秒内撤销 = 没交，这一条摆回来
    await page.locator(".undo-bar").getByRole("button", { name: /撤销/ }).dispatchEvent("click");
    await page.getByText("待复核的线索（2）").waitFor();
    await page.clock.runFor(7000);
    expect(await 调用(page)).toEqual([]);
    await page.getByTestId("verify-row-v1").getByRole("button", { name: "判有效" }).click();
    await page.getByText("待复核的线索（1）").waitFor();
    await page.clock.runFor(8500);
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
    expect(await 调用(page)).toEqual([["市场复核", "v1", true, ""]]);
    // 总管理终判那一条：补一句
    await page.getByTestId("verify-row-v2").getByRole("button", { name: "判有效" }).click();
    // 判有效的撤销条走全站底部那一条（g.undo），不是顶部提示；写着哪一条
    await page.locator(".undo-bar", { hasText: "「待复核二」已判有效" }).waitFor();
    expect(await page.locator(".ant-message").count()).toBe(0);
    // 撤销条进出场时位置在挪（上一条正收起），按「稳定」等会被假时钟卡住：直接派发点击
    await page.locator(".undo-bar").getByRole("button", { name: "补一句" }).dispatchEvent("click");
    const 框 = page.getByRole("dialog", { name: "判有效" });
    await 框.waitFor();
    await 框.getByLabel("复核说明").fill("电话打通了");
    await page.clock.runFor(7000);
    expect(await 调用(page)).toEqual([["市场复核", "v1", true, ""]]); // 开着说明框不自动交
    await 框.getByRole("button", { name: /确\s*定/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 1);
    expect((await 调用(page))[1]).toEqual(["总管理终判", "v2", true, "电话打通了"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("到点交出去、撤销条还在收起时又拒一条 / 判一条：前一条不重交（UndoBar 收起动画里再按到点）", async () => {
  const { page, errors } = await open();
  try {
    await page.getByRole("button", { name: /^拒\s*绝$/ }).first().click();
    await page.clock.runFor(8100); // 到点（8 秒），收起动画还没放完（兜底 600ms）
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
    await page.getByRole("button", { name: /^拒\s*绝$/ }).first().click();
    await page.getByTestId("verify-row-v1").getByRole("button", { name: "判有效" }).click();
    await page.clock.runFor(100);
    expect(await 调用(page)).toEqual([["回邀请", "m1", false], ["回邀请", "m2", false]]);
    await page.clock.runFor(8500);
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 2);
    expect(await 调用(page)).toEqual([["回邀请", "m1", false], ["回邀请", "m2", false], ["市场复核", "v1", true, ""]]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("判无效：先弹确认框，不点确定不交", async () => {
  const { page, errors } = await open();
  try {
    await page.getByTestId("verify-row-v1").getByRole("button", { name: "判无效" }).click();
    await page.getByRole("dialog", { name: "判无效" }).waitFor();
    await page.clock.runFor(7000);
    expect(await 调用(page)).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("切换视图（只读）中拒绝邀请：直接交、不弹「已拒绝」撤销条、行不消失，红字同「同意」被拒那一句", async () => {
  const { page, errors } = await open(1280, true);
  try {
    await page.getByRole("button", { name: /^拒\s*绝$/ }).first().click();
    await page.getByRole("alert").filter({ hasText: "正在切换视图（只读）：不能改任何数据" }).waitFor();
    expect(await 调用(page)).toEqual([["回邀请", "m1", false]]);
    expect(await page.locator(".undo-bar").count()).toBe(0);
    expect(await page.getByText("已拒绝「", { exact: false }).count()).toBe(0);
    await page.getByText("待我回的项目组邀请（2）").waitFor();
    await page.clock.runFor(12000);
    await page.getByText("待我回的项目组邀请（2）").waitFor();
    expect(await 调用(page)).toEqual([["回邀请", "m1", false]]);
    // 同意被拒：同一句红字
    await page.getByRole("button", { name: /^同\s*意$/ }).first().click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 1);
    expect(await page.getByRole("alert").filter({ hasText: "正在切换视图（只读）" }).count()).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("待复核的线索摆着凭证：390 宽点得到、触屏够高、不撑宽，点开是附件地址；没凭证的不摆（T-0876）", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
  try {
    await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__首页 = true; });
    await page.route("http://inbox.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://inbox.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    for (const [行, 份, 址] of [["v3", 2, "att-1"], ["h1", 1, "att-h"]] as const) {
      const 钮 = page.getByTestId(`verify-row-${行}`).getByTestId("invalid-proof-btn");
      expect(await 钮.innerText()).toContain(`凭证 ${份} 份`);
      const 框 = (await 钮.boundingBox())!;
      expect(框.height).toBeGreaterThanOrEqual(44);
      expect(框.x + 框.width).toBeLessThanOrEqual(390);
      await 钮.click();
      const 链 = page.locator(`a[href="/api/attachments/${址}"]`);
      await 链.waitFor();
      // 弹层有放大动画：等它站稳再量
      await expect.poll(async () => (await 链.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      const 链框 = (await 链.boundingBox())!;
      expect(链框.x).toBeGreaterThanOrEqual(0);
      expect(链框.x + 链框.width).toBeLessThanOrEqual(390);
      await 钮.click();
    }
    expect(await page.getByTestId("verify-row-v2").getByTestId("invalid-proof-btn").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  } finally { await page.close(); }
});

for (const [摆, 锚, 话] of [["空", "#verify-inbox", "这条已经判过了，或已不归你判"], ["空", "", null], ["还有", "", "可能还有等你代判的线索没列出来"]] as const)
  it(`一条待判的都没有（${摆}，${锚 || "不带锚"}）：${话 ?? "什么都不出"}（T-0899）`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.addInitScript((v) => { (window as unknown as Record<string, unknown>).__空 = v; }, 摆);
      await page.route("http://inbox.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto(`http://inbox.test/${锚}`); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      await page.getByTestId("verify-row-v1").waitFor();
      const 块 = page.getByTestId("verify-inbox-empty");
      if (话) expect(await 块.textContent()).toContain(话);
      else expect(await 块.count()).toBe(0);
    } finally { await page.close(); }
  });

for (const [宽, 摆] of [[1280, "卡"], [390, "首页"]] as const)
  it(`等我代判的（T-0899，${宽}，${摆}）：缺项「代判有效」灰着、写差哪项；打不开的不给链接；传不了凭证写明原因；判完只收这一行`, async () => {
    const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
    const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.addInitScript((v) => { (window as unknown as Record<string, unknown>).__代判 = v; }, 摆);
      await page.route("http://inbox.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
      await page.goto("http://inbox.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      const 行 = (id: string) => page.getByTestId(`verify-row-${id}`);
      await 行("d1").waitFor();
      if (摆 === "首页") await page.getByRole("button", { name: "展开其余 1 条" }).click();
      expect(await 行("d1").getByRole("button", { name: "代判有效" }).isDisabled()).toBe(true);
      expect(await 行("d1").getByTestId("lead-verify-proxy-miss").textContent()).toContain("需求状态");
      expect(await 行("d1").locator("a").count()).toBe(0);
      expect(await 行("d2").locator("a").count()).toBe(1);
      expect(await 行("d2").getByRole("button", { name: "代判有效" }).isDisabled()).toBe(false);
      expect(await page.getByTestId("verify-inbox-more").textContent()).toContain("只列前 20 条");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(宽);
      // 按钮整颗在这一行里，没有被挤出去
      const 框 = (await 行("d1").boundingBox())!, 钮 = (await 行("d1").getByRole("button", { name: "代判无效" }).boundingBox())!;
      expect(钮.x).toBeGreaterThanOrEqual(框.x); expect(钮.x + 钮.width).toBeLessThanOrEqual(框.x + 框.width);
      // 无效：不选原因点不了；要凭证又传不了的写明原因、没有上传钮；服务端没让过，原因写在框里、框不关
      await 行("d1").getByRole("button", { name: "代判无效" }).click();
      const 弹 = page.getByRole("dialog");
      // 按位置找：交过一次后转圈图标退场那一会儿，按钮的可读名字里还带着 loading，按名字找会找不到
      const 确定 = 弹.locator(".ant-modal-footer .ant-btn-dangerous");
      expect((await 确定.textContent())?.replace(/\s/g, "")).toContain("确定");
      expect(await 确定.isDisabled()).toBe(true);
      await 弹.getByRole("combobox").click();
      await page.locator(".ant-select-item-option", { hasText: "销售自述客户终止" }).click();
      expect(await 弹.getByTestId("proxy-proof-blocked").textContent()).toContain("你这里传不了");
      expect(await 弹.getByTestId("invalid-proof").count()).toBe(0);
      await page.evaluate(() => { (window as unknown as Record<string, unknown>).__reply = () => ({ ok: false, error: "请先补一条带附件的沟通" }); });
      await 确定.click();
      await 弹.getByRole("alert").filter({ hasText: "请先补一条带附件的沟通" }).waitFor();
      await page.evaluate(() => { delete (window as unknown as Record<string, unknown>).__reply; });
      await 弹.getByRole("combobox").click();
      await page.locator(".ant-select-item-option", { hasText: "联系方式无效" }).click();
      await 确定.click();
      await 行("d1").waitFor({ state: "detached" });
      await 弹.waitFor({ state: "hidden" }).catch(() => {});
      // 接受复核一步交；别的行还在
      await 行("d3").getByRole("button", { name: "代判接受复核" }).click();
      await 行("d3").waitFor({ state: "detached" });
      expect(await 行("d2").count()).toBe(1);
      expect((await 调用(page)).slice(1)).toEqual([
        ["代判", "d1", "销售初判", { 有效: false, invalidReason: "联系方式无效", 说明: "" }],
        ["代判", "d3", "销售终验", { 接受: true }],
      ]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

// T-1092 ④：首页超过两条默认收起，只露数字和前 2 条；从提醒点进来（锚点）直接摊开
for (const [宽, 锚] of [[1366, ""], [390, ""], [390, "#verify-inbox"]] as const)
  it(`首页待复核超过两条默认收起（${宽}${锚}）`, async () => {
    const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
    try {
      await page.addInitScript(() => { (window as unknown as Record<string, unknown>).__多 = true; });
      await page.route("http://inbox.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><body style='margin:0'><div id='root'></div>" }));
      await page.goto(`http://inbox.test/${锚}`); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
      const 块 = page.locator(".home-verify");
      await 块.locator("[data-testid^=verify-row-]").first().waitFor();
      const 行数 = () => 块.locator("[data-testid^=verify-row-]:visible").count();
      expect(await 块.locator(".home-verify-hd").textContent()).toContain("待复核的线索 4");
      if (!锚) {
        expect(await 行数()).toBe(2);
        const 钮 = 块.getByRole("button", { name: "展开其余 2 条" });
        if (宽 === 390) expect((await 钮.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await 钮.click();
        expect(await 行数()).toBe(4);
        await 块.getByRole("button", { name: "收起" }).click();
        expect(await 行数()).toBe(2);
      } else await expect.poll(行数).toBe(4);
      expect(await 块.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    } finally { await page.close(); }
  });
