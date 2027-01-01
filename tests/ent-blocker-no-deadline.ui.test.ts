/**
 * 卡点去时限（10-27 会议：先不设解决时限，只记从出现到解决的实际耗时；等级照旧）。
 *
 *   卡点列表：没解决的「已开 N 天」，解决了的「用了 N 天解决」；不再有「时限 N 天」「（已超时）」和标红
 *   发布框：没有「解决时限」输入，交上去不带 dueDays（服务端按类型默认值照旧写库）；阻碍原因多选（11-01 B9）
 *   11-19：发布框没有标题、卡在哪儿；阻碍原因必填（没选「发布」灰着、写「请选阻碍原因」），能直接打字新增；新卡点没描述不占一行
 *   设置 → 卡点默认值：没有每类的时限天数，默认类型和影响还在；阻碍原因是单独的字典卡
 *   Windows 1024 / 1280 / 1366：超长描述、超长认领人名不横向撑出，「认领」「我已完成」点得中
 * 卡点只有企业版有（开关关时项目详情的卡点是 null，见 ent-project-detail.ui.test.ts）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 耗时文字 } from "@/app/(app)/projects/BlockerPanel";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "blocker-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/blocker-actions$/, `const f=${空跑},字=async()=>({ok:true,字典:[]});export const 发布卡点Action=async(id,input)=>{window.__发布=input;window.__发布挂=id;return window.__发布回??{ok:true}},认领卡点Action=async(id)=>{(window.__认领??=[]).push(id);return window.__认领回??{ok:true}},完成卡点Action=f,卡点登记料Action=f,删卡点Action=async(id)=>{(window.__删??=[]).push(id);return window.__删回??{ok:true}},存卡点默认Action=async(p)=>{window.__存=p;return{ok:true}},存卡点角色开关Action=f,新增原因Action=字,改原因名Action=字,改原因状态Action=字,删原因Action=字,合并原因Action=字;`);
  stub(/\/projects\/actions$|\/ent-dict-actions$|\/nurture-hide-actions$|\/commission-actions$/, `const f=${空跑};export const 读挪动清单=async()=>({ok:false}),确认挪动潜客培育=async()=>({ok:false}),加组员角色=f,改组员角色=f,加项目异常类别=f,改项目异常类别=f,改组织规则=f,预览超时回收=async()=>({ok:true,项目:[]}),改提成比例=f,改按人提成比例=f,加企业选项=f,改企业选项=f,存分配谁能用=f;export const 补填项目底价=async()=>({ok:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {BlockerList,PublishBlockerModal} from '@/app/(app)/projects/BlockerPanel';import Settings from '@/app/(app)/settings/ProjectSettingsTab';
    import {默认卡点默认,默认卡点角色开关} from '@/lib/project-core/blocker-rules';
    const root=createRoot(document.getElementById('root'));
    const 串='卡在哪'.repeat(40)+'X'.repeat(120), 天前=n=>new Date(Date.now()-n*86400000).toISOString();
    const 长名='认领人'+'X'.repeat(60);
    const 卡=(id,status,开,解)=>({id,code:'BLK-20261101-00'+id,title:'报价卡住'+'Y'.repeat(60),有标题:true,projectId:'p1',项目:'项目',followUpId:'f1',phase:'订单',type:'重要卡点',impact:'可能丢单',
      原因们:[{id:'r1',name:'价格',status:'启用'}],description:串,status,发布人:'组长甲',resourceRequest:null,solution:解==null?null:'降价',result:解==null?null:'签了',
      resolvedAt:解==null?null:天前(解),createdAt:天前(开),流转:[],
      认领:status==='待接受'?[]:[{名字:长名,done:status==='已解决',note:null,doneAt:null,是我:true}],进度:{完成:status==='已解决'?1:0,共:status==='待接受'?0:1},
      能:{认领:status==='待接受',完成:status==='处理中',最后一个:status==='处理中'}});
    window.__render=(what)=>root.render(<App>{
      what==='list新'?<BlockerList 们={[{...卡('4','待接受',2,null),title:'重要卡点 · 价格',有标题:false,description:''}]}/>:
      what==='list'?<BlockerList 们={[卡('1','待接受',5,null),卡('2','处理中',4,null),卡('3','已解决',9,6)]} 带项目/>:
      what==='publish2'?<PublishBlockerModal followUpId='f1' 沟通们={[{id:'f1',occurredAt:new Date(Date.now()-86400000).toISOString(),content:'最近这条：客户说预算要再批'},{id:'f2',occurredAt:new Date(Date.now()-8*86400000).toISOString(),content:'上周那条'+'很长'.repeat(40)}]} 默认={默认卡点默认} 原因们={['价格','交期']} onClose={()=>{window.__关=1}}/>:
      what==='publish'?<PublishBlockerModal followUpId='f1' 默认={默认卡点默认} 原因们={['价格','交期']} onClose={()=>{}}/>:
      <div style={{maxWidth:640,padding:16}}><Settings 成员={[]} value={{角色们:[],类别们:[],组织规则:null,持有:{},企业选项:null,卡点默认:默认卡点默认,卡点原因:[{id:'r1',name:'价格',status:'启用',sort:0,用了:2,并入:null},{id:'r2',name:'前台新加的',status:'待审核',sort:1,用了:1,并入:null}],卡点开关:默认卡点角色开关,能改卡点:true,提成比例:null,能改提成比例:false,挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></div>
    }</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
// 注入时钟：页面里的 Date.now() 固定在「今天北京日历日」的某个时刻（日期随真实今天，钟点固定；不写死日历日期）；默认北京正午
const 北京时刻 = (时: number, 分 = 0) => Math.floor((Date.now() + 8 * 3600e3) / 86400e3) * 86400e3 - 8 * 3600e3 + 时 * 3600e3 + 分 * 60e3;
async function open(what: "list" | "list新" | "publish" | "publish2" | "settings", width = 1366, 现在 = 北京时刻(12)) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(现在);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://blk.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://blk.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(w => (window as unknown as { __render: (x: string) => void }).__render(w), what);
  return { page, errors };
}

it("耗时：没解决按北京日历日数「已开 N 天」、今天建的写「今天新建」，解决了按解决时间算、不满一天算 1 天", () => {
  // 北京日历日数：「现在」取今天北京正午，其余时刻都从它往前推（不写死日历日期）
  const 日 = 86400000, 时 = 3600000;
  const 正午 = Math.floor((Date.now() + 8 * 时) / 日) * 日 - 8 * 时 + 12 * 时;
  const 前 = (ms: number) => new Date(正午 - ms).toISOString();
  const now = new Date(正午);
  expect(耗时文字({ status: "处理中", createdAt: 前(3 * 日), resolvedAt: null }, now)).toBe("已开 3 天");
  expect(耗时文字({ status: "待接受", createdAt: 前(时), resolvedAt: null }, now)).toBe("今天新建");
  // 按北京日历日数：昨天 23:30 建的、现在北京凌晨 00:30，只隔 1 小时也是「已开 1 天」
  expect(耗时文字({ status: "待接受", createdAt: 前(12.5 * 时), resolvedAt: null }, new Date(正午 - 11.5 * 时))).toBe("已开 1 天");
  expect(耗时文字({ status: "已解决", createdAt: 前(7 * 日), resolvedAt: 前(5 * 日 - 时) }, now)).toMatch(/^用了 3 天解决（/);
});

// 北京 23:30、00:10、12:00 各跑一遍：天数按北京日历日数，跨零点前后都不变（原按小时算，23–24 点必红）
it.each([["23:30", 北京时刻(23, 30)], ["00:10", 北京时刻(0, 10)], ["12:00", 北京时刻(12)]])("卡点列表：显示开了几天 / 用了几天解决，没有时限、没有「已超时」、不标红（北京 %s）", async (_n, 现在) => {
  const { page, errors } = await open("list", 1366, 现在);
  try {
    const t = await page.locator("#root").innerText();
    expect(t).toContain("已开 5 天");
    expect(t).toContain("已开 4 天");
    expect(t).toMatch(/用了 3 天解决/);
    expect(t).not.toMatch(/时限|超时/);
    expect(await page.locator("#root [style*='danger']").count()).toBe(0);
    // 等级照旧；没有指认 / 转让 / 退回
    expect(await page.getByText("重要卡点").count()).toBe(3);
    expect(t).not.toMatch(/指认|转让|退回|标为已解决/);
    // R-A（11-22）：卡点卡片 状态点+文字在首行，会签行写「还没人认领」/「会签 x/y ✓甲 ⏳乙」
    expect(t).toContain("还没人认领");
    expect(t).toMatch(/会签 0\/1 ⏳认领人/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("11-19 新卡点（没存标题）：卡片头只有标签行，不再加粗写一遍「类型 · 原因」；没描述不占一行；老卡点的标题照旧", async () => {
  const { page, errors } = await open("list新");
  try {
    await page.getByText("BLK-20261101-004").waitFor();
    expect(await page.getByText("重要卡点 · 价格").count()).toBe(0);
    expect(await page.getByText("重要卡点", { exact: true }).count()).toBe(1);
    expect(await page.locator(".bk-card").innerText()).not.toContain("Y".repeat(10));
    await page.evaluate(() => (window as unknown as { __render: (x: string) => void }).__render("list"));
    await page.getByText("报价卡住" + "Y".repeat(60)).first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("发布框：没有「解决时限」，交上去不带 dueDays；11-19 没有标题、卡在哪儿，阻碍原因必填、能打字新增", async () => {
  const { page, errors } = await open("publish");
  try {
    const dlg = page.getByRole("dialog"); await dlg.waitFor();
    expect(await dlg.getByLabel("解决时限").count()).toBe(0);
    expect(await dlg.innerText()).not.toMatch(/时限/);
    expect(await dlg.getByLabel("卡点标题").count()).toBe(0);
    expect(await dlg.getByLabel("卡点描述").count()).toBe(0);
    // 设计语言 D4 · M9-a：提交键叫「保存」、一直能点；每格有标签（* 在标签前），占位字不再写「必填」
    expect(await dlg.locator(".fm-label").allInnerTexts()).toEqual(["*卡点类型", "*影响等级", "*阻碍原因", "资源申请"]);
    expect(await dlg.innerText()).not.toMatch(/（必填/);
    const 发布键 = dlg.getByRole("button", { name: /保\s*存/ });
    expect(await 发布键.isDisabled()).toBe(false);
    expect(await dlg.innerText()).not.toContain("请选阻碍原因");
    // 没选原因点保存：原因格下报红、格子标红、焦点落在原因格；不交
    await 发布键.click();
    await dlg.locator(".fm-err").waitFor();
    expect(await dlg.locator(".fm-err").innerText()).toBe("请选阻碍原因");
    expect(await dlg.locator('[data-fk="阻碍原因"] .ant-select-status-error').count()).toBe(1);
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-fk="阻碍原因"]'))).toBe(true);
    expect(await page.evaluate(() => Reflect.get(window, "__发布"))).toBeFalsy();
    await dlg.getByLabel("阻碍原因").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "价格" }).click();
    // 直接打字新增一个字典里没有的（纯空格不算）
    await page.keyboard.type("   ");
    await page.keyboard.press("Enter");
    await page.keyboard.type("自填的原因");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await page.locator(".ant-select-dropdown:visible").waitFor({ state: "hidden" });
    // 选上了红字当场消失
    expect(await dlg.locator(".fm-err").count()).toBe(0);
    await 发布键.click();
    await page.waitForFunction(() => Reflect.get(window, "__发布"));
    const 交 = await page.evaluate(() => Reflect.get(window, "__发布") as Record<string, unknown>);
    expect(交).not.toHaveProperty("dueDays");
    expect(交).not.toHaveProperty("title");
    expect(交).not.toHaveProperty("description");
    expect(交.reasons).toEqual(["价格", "自填的原因"]);
    expect(交).not.toHaveProperty("obstacle");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("设置 → 卡点默认值：没有每类的时限天数，默认类型还在；阻碍原因是字典卡（待审核标出来）；保存不带时限", async () => {
  const { page, errors } = await open("settings");
  try {
    const 卡 = page.locator(".ant-card").filter({ hasText: "卡点默认值" });
    await 卡.waitFor();
    expect(await 卡.locator("input[aria-label$='解决时限']").count()).toBe(0);
    expect(await 卡.getByLabel("默认卡点类型").count()).toBe(1);
    const 字典 = page.getByRole("list", { name: "阻碍原因字典" });
    expect(await 字典.innerText()).toMatch(/前台新加的[\s\S]*待审核/);
    expect(await page.getByRole("table", { name: "卡点角色开关" }).count()).toBe(1);
    await 卡.getByLabel("默认卡点类型").click();
    await page.locator(".ant-select-item-option").filter({ hasText: "轻度卡点" }).click();
    await 卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    const 存 = await page.evaluate(() => Reflect.get(window, "__存") as Record<string, unknown>);
    expect(存).not.toHaveProperty("时限天数");
    expect(存.默认类型).toBe("轻度卡点");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：超长描述、标题、认领人名不横向撑出，按钮点得中", async (w) => {
  const { page } = await open("list", w);
  try {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const name of [/^认\s*领$/, /我已完成/]) {
      const btn = page.getByRole("button", { name }).first();
      const box = (await btn.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
      expect(点中).toBe(await btn.textContent());
    }
  } finally { await page.close(); }
});

/* dt.blocker（PR7b 第三批）：不弹顶部提示——认领就地变色、发布框写挂在哪条沟通（可换）、没成原因写在框里 / 那条卡点下面 */
const 窗 = (page: import("playwright").Page, k: string) => page.evaluate((k) => Reflect.get(window, k) ?? null, k);
it("dt.blocker：认领就地变色、不弹提示、没有撤销；被挡原因写在那条卡点下面、按钮还在", async () => {
  const { page, errors } = await open("list");
  try {
    const 第一条 = page.locator(".bk-card").first();
    await 第一条.getByRole("button", { name: /^认\s*领$/ }).click();
    await expect.poll(() => 第一条.getAttribute("class")).toContain("is-claimed");
    await 第一条.getByRole("status").filter({ hasText: "已认领" }).waitFor();
    expect(await 窗(page, "__认领")).toEqual(["1"]);
    expect(await page.locator(".ant-message").innerText().catch(() => "")).toBe("");
    expect(await page.locator("#undo-host").count()).toBe(0);
    expect(await 第一条.getByRole("button", { name: /^认\s*领$/ }).count()).toBe(0);
  } finally { await page.close(); }
  const p2 = await open("list");
  try {
    await p2.page.evaluate(() => Reflect.set(window, "__认领回", { ok: false, error: "这个卡点已经有人认领了" }));
    const 第一条 = p2.page.locator(".bk-card").first();
    await 第一条.getByRole("button", { name: /^认\s*领$/ }).click();
    await 第一条.getByRole("alert").filter({ hasText: "已经有人认领" }).waitFor();
    expect(await 第一条.getAttribute("class")).not.toContain("is-claimed");
    expect(await 第一条.getByRole("button", { name: /^认\s*领$/ }).count()).toBe(1);
    expect(await p2.page.locator(".ant-message").innerText().catch(() => "")).toBe("");
    expect(p2.errors).toEqual([]);
  } finally { await p2.page.close(); }
  expect(errors).toEqual([]);
});

it("dt.blocker：发布框写「挂在」哪条沟通、能换；类型影响一行带默认；被挡原因写在框里、框不关", async () => {
  for (const w of [1024, 1366]) {
    const { page, errors } = await open("publish2", w);
    try {
      const dlg = page.getByRole("dialog"); await dlg.waitFor();
      expect(await dlg.locator(".pd-blk-on").innerText()).toContain("挂在");
      expect(await dlg.locator(".pd-blk-on").innerText()).toContain("最近这条");
      // 类型、影响在同一行
      const [甲, 乙] = await Promise.all([dlg.getByLabel("卡点类型").boundingBox(), dlg.getByLabel("影响等级").boundingBox()]);
      expect(Math.abs((甲?.y ?? 0) - (乙?.y ?? 99))).toBeLessThan(4);
      // 换挂到上周那条（超长内容不把框撑宽）
      await dlg.getByLabel("挂在哪条沟通").click();
      await page.locator(".ant-select-item-option").filter({ hasText: "上周那条" }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      await dlg.getByLabel("阻碍原因").click();
      await page.locator(".ant-select-item-option").filter({ hasText: "价格" }).click();
      await page.keyboard.press("Escape");
      await page.evaluate(() => Reflect.set(window, "__发布回", { ok: false, error: "这条沟通已经删了，换一条" }));
      const 发布键 = dlg.locator(".ant-modal-footer").getByRole("button").last();
      await 发布键.click();
      // 没发出去（原型 dt.blocker 发布键里反馈）：键上写「没发出去」，原因浮在键正上方（不是顶部提示），读屏也读得到；框不关
      await expect.poll(() => 发布键.innerText()).toContain("没存上");
      // 原因浮签（SaveButton 11-15 起不用 antd Tooltip，是自己的浮签 role=tooltip，键 aria-describedby 指向它）
      const 浮签 = page.getByRole("tooltip").filter({ hasText: "已经删了" });
      await 浮签.waitFor();
      expect(await 发布键.getAttribute("aria-describedby")).toBe(await 浮签.getAttribute("id"));
      expect(await dlg.getByRole("status").innerText()).toContain("已经删了");
      expect(await 窗(page, "__发布挂")).toBe("f2");
      expect(await 窗(page, "__关")).toBeNull();
      expect(await page.locator(".ant-message").innerText().catch(() => "")).toBe("");
      // 放行：键里「已发布」放完框才关，不弹顶部提示
      await page.evaluate(() => Reflect.set(window, "__发布回", undefined));
      await 发布键.click();
      await expect.poll(() => 发布键.innerText()).toContain("已保存");
      expect(await 窗(page, "__关")).toBeNull();
      await expect.poll(() => 窗(page, "__关"), { timeout: 4000 }).toBe(1);
      expect(await page.locator(".ant-message").innerText().catch(() => "")).toBe("");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);
