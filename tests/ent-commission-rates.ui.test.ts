/**
 * 设置 → 提成比例：内贸 / 外贸 / 不限三行（10-27 会议，服务端规则见 enterprise-commission.test.ts）。
 *
 *   三行各有底价、溢价两个输入；说明里写按负责人的业务线取、两边都做的用不限
 *   只改内贸一格，保存只交这一格（T-0749：没碰过的不交，两位总管理先后存不互相盖）
 *   不能改的人：输入全灰、没有保存
 *   Windows 1024 / 1280 / 1366：卡片不横向撑出，保存点得中
 * 开关关闭时页面传 提成比例=null，卡片不出（ent-blocker-no-deadline.ui.test.ts 等传的就是 null）。
 *
 * 10-28 按人设置（服务端规则见 enterprise-commission-per-user.test.ts）：
 *   每个销售一行两个输入，单设过的有值，没设的空着、灰字是他业务线那一套
 *   只交改了的人；清空 = 交 null（跟业务线）
 *   不能改的人：输入全灰、没有保存
 *   名字很长：省略号，不把行撑出；1024 / 1280 不横向撑出，保存点得中
 */
import { 选到 } from "./helpers/pick-option";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "rates-boundaries", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/blocker-actions$/, `const f=${空跑};export const 存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f,卡点登记料Action=f;`);
  stub(/board-fill-action$|\/project-actions$|project-rule-actions$|\/projects\/actions$|\/ent-dict-actions$|\/nurture-hide-actions$|\/commission-actions$/, `const f=${空跑};export const 读挪动清单=async()=>({ok:false}),确认挪动潜客培育=async()=>({ok:false}),加组员角色=f,改组员角色=f,加项目异常类别=f,改项目异常类别=f,改组织规则=f,预览超时回收=async()=>({ok:true,项目:[]}),改提成比例=async x=>{window.__存=x;return{ok:true,变了:true}},改按人提成比例=async x=>{window.__按人=x;return window.__回按人??{ok:true,变了:true}},加企业选项=f,改企业选项=f,存分配谁能用=f;export const 补填项目底价=async()=>({ok:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Settings from '@/app/(app)/settings/ProjectSettingsTab';import {默认卡点默认} from '@/lib/project-core/blocker-rules';
    const root=createRoot(document.getElementById('root'));
    const 比例={内贸:{底价比例:2,溢价比例:30},外贸:{底价比例:3,溢价比例:40},不限:{底价比例:2,溢价比例:30}};
    const 长名='欧阳超级无敌长名字销售同学（华东大区第三组）zhangsan.very.long.email@example.com';
    const 按人提成={人们:[{id:'u1',name:'张三',范围:'内贸'},{id:'u2',name:长名,范围:'外贸'},{id:'u3',name:'李四',范围:'不限'}],比例:{u1:{底价比例:5}}};
    const 有停用={人们:[...按人提成.人们,{id:'u4',name:长名+'乙',范围:'内贸',停用:true}],比例:{u1:{底价比例:5},u4:{底价比例:7}}};
    // T-0745：配着「每人选结算口径」的那一态；换比例 = 别人存过之后页面刷新拿到的新值
    const 选口径={人们:按人提成.人们,比例:{u1:{底价比例:5},u3:{口径:'结算金额',结算金额比例:4}},开关:{每人选:true,隐底价:false}};
    window.__render=({能改,宽,按人,财务开,选,换比例,换三套,停,停设})=>root.render(<App><div style={{maxWidth:宽,padding:16}}><Settings 成员={[]} value={{角色们:[],类别们:[],组织规则:null,持有:{},企业选项:null,卡点默认:默认卡点默认,财务管理开:!!财务开,提成比例:换三套??比例,能改提成比例:能改,按人提成:停?(停设?{...有停用,开关:{每人选:true,隐底价:false},比例:{...有停用.比例,u4:停设}}:有停用):按人?{...(选?{...选口径,开关:{每人选:true,隐底价:选==="隐"}}:按人提成),...(换比例?{比例:换比例}:{})}:null,挡:{字典:null,持有上限:null,节点时限:null,必填字段:null,阶段规则:null}}}/></div></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });
async function open(能改: boolean, width = 1366, 宽: number | string = "none", 按人 = false, 财务开 = false, 选: boolean | "隐" = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://rates.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://rates.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(x => (window as unknown as { __render: (x: unknown) => void }).__render(x), { 能改, 宽, 按人, 财务开, 选 });
  const 卡 = page.locator(".ant-card").filter({ hasText: "提成比例" }).filter({ hasText: "不限" }).filter({ hasNotText: "按人设置" });
  await 卡.waitFor();
  const 按人卡 = page.locator(".ant-card").filter({ hasText: "提成比例 · 按人设置" });
  return { page, errors, 卡, 按人卡 };
}
const 套 = ["内贸", "外贸", "不限"];

it("三行各两个输入，值对得上；说明写了按负责人业务线、两边都做用不限", async () => {
  const { page, errors, 卡 } = await open(true);
  try {
    for (const k of 套) for (const x of ["底价", "溢价"]) expect(await 卡.getByLabel(`${k} ${x}提成比例`).count()).toBe(1);
    expect(await 卡.getByLabel("外贸 溢价提成比例").inputValue()).toBe("40.00");
    const t = await 卡.innerText();
    expect(t).toContain("按项目负责人的业务线");
    expect(t).toContain("两边都做或没设业务线的用「不限」");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只改内贸底价：保存只交这一格，没碰过的五格不交", async () => {
  const { page, errors, 卡 } = await open(true);
  try {
    const 存 = 卡.getByRole("button", { name: /保\s*存/ });
    expect(await 存.isDisabled()).toBe(true);
    const 格 = 卡.getByLabel("内贸 底价提成比例");
    await 格.fill("1.5"); await 格.blur();
    expect(await 存.isDisabled()).toBe(false);
    await 存.click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toEqual({ 内贸: { 底价比例: 1.5 } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("清空一格：提示是哪一套，保存灰掉", async () => {
  const { page, 卡 } = await open(true);
  try {
    const 格 = 卡.getByLabel("外贸 溢价提成比例");
    await 格.fill(""); await 格.blur();
    expect(await 卡.innerText()).toMatch(/外贸：/);
    expect(await 卡.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
  } finally { await page.close(); }
});

it("不能改的人：六格全灰，没有保存，写着谁能改", async () => {
  const { page, 卡 } = await open(false);
  try {
    expect(await 卡.locator("input:disabled").count()).toBe(6);
    expect(await 卡.getByRole("button", { name: /保\s*存/ }).count()).toBe(0);
    expect(await 卡.innerText()).toContain("只有总管理能改");
  } finally { await page.close(); }
});

it.each([1024, 1280, 1366])("Windows %ipx：卡片不横向撑出（含 640 窄栏），保存点得中", async (w) => {
  for (const 宽 of ["none", 640]) {
    const { page, 卡 } = await open(true, w, 宽);
    try {
      const 格 = 卡.getByLabel("不限 溢价提成比例");
      await 格.fill("31"); await 格.blur();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await 卡.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const btn = 卡.getByRole("button", { name: /保\s*存/ });
      await btn.scrollIntoViewIfNeeded();
      const box = (await btn.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
      expect(点中).toBe(await btn.textContent());
    } finally { await page.close(); }
  }
});

it("没给按人数据（开关关闭 / 不是企业版）：按人设置卡不出", async () => {
  const { page, 按人卡 } = await open(true);
  try { expect(await 按人卡.count()).toBe(0); } finally { await page.close(); }
});

it("按人设置：每人一行两个输入；单设过的有值，没设的空着、灰字是他业务线那一套", async () => {
  const { page, errors, 按人卡 } = await open(true, 1366, "none", true);
  try {
    await 按人卡.waitFor();
    expect(await 按人卡.locator("input").count()).toBe(6);
    expect(await 按人卡.getByLabel("张三 底价提成比例").inputValue()).toBe("5.00");
    expect(await 按人卡.getByLabel("张三 溢价提成比例").inputValue()).toBe("");
    expect(await 按人卡.getByLabel("张三 溢价提成比例").getAttribute("placeholder")).toBe("30");
    expect(await 按人卡.getByLabel("李四 底价提成比例").getAttribute("placeholder")).toBe("2");
    const t = await 按人卡.innerText();
    expect(t).toContain("比上面按业务线的那一套优先");
    expect(t).toContain("留空跟外贸");
    expect(t).toContain("已单设 1 人");
    expect(await 按人卡.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("按人设置：只交改了的人；清空交 null（跟业务线）", async () => {
  const { page, errors, 按人卡 } = await open(true, 1366, "none", true);
  try {
    await 按人卡.waitFor();
    const 李四溢价 = 按人卡.getByLabel("李四 溢价提成比例");
    await 李四溢价.fill("35"); await 李四溢价.blur();
    const 张三底价 = 按人卡.getByLabel("张三 底价提成比例");
    await 张三底价.fill(""); await 张三底价.blur();
    const 存 = 按人卡.getByRole("button", { name: /保\s*存/ });
    expect(await 存.isDisabled()).toBe(false);
    await 存.click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({
      u1: { 底价比例: null }, u3: { 溢价比例: 35 }, // T-0745：没碰过的那一项不交（不是交 null）
    });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("按人设置：不能改的人六格全灰、没有保存", async () => {
  const { page, 按人卡 } = await open(false, 1366, "none", true);
  try {
    await 按人卡.waitFor();
    expect(await 按人卡.locator("input:disabled").count()).toBe(6);
    expect(await 按人卡.getByRole("button", { name: /保\s*存/ }).count()).toBe(0);
    expect(await 按人卡.innerText()).toContain("只有总管理或财务能改");
  } finally { await page.close(); }
});

it.each([1024, 1280])("按人设置 Windows %ipx（含 640 窄栏）：长名字省略不撑出，保存点得中", async (w) => {
  for (const 宽 of ["none", 640]) {
    const { page, 按人卡 } = await open(true, w, 宽, true);
    try {
      await 按人卡.waitFor();
      const 格 = 按人卡.getByLabel("张三 溢价提成比例");
      await 格.fill("31"); await 格.blur();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(await 按人卡.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const 名 = 按人卡.locator("span[title^='欧阳超级无敌长名字']");
      expect(await 名.evaluate(el => el.getBoundingClientRect().width <= 160 && el.scrollWidth > el.clientWidth)).toBe(true);
      const btn = 按人卡.getByRole("button", { name: /保\s*存/ });
      await btn.scrollIntoViewIfNeeded();
      const box = (await btn.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(w);
      const 点中 = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [box.x + box.width / 2, box.y + box.height / 2]);
      expect(点中).toBe(await btn.textContent());
    } finally { await page.close(); }
  }
});

it("提成比例说明的底价叫法跟「财务管理」开关：关着「项目底价」、开着「结算底价」（两种文字都断言）", async () => {
  for (const [开, 有, 无] of [[false, "项目底价", "结算底价"], [true, "结算底价", "项目底价"]] as const) {
    const { page, errors, 卡 } = await open(true, 1366, "none", false, 开);
    try {
      const t = await 卡.innerText();
      expect(t).toContain(`底价提成 = ${有} × 底价比例`);
      expect(t).toContain(`（成交金额 − ${有}）× 溢价比例`);
      expect(t).not.toContain(无);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

// T-0745：填错的字原样留在框里、旁边红字说原因、保存灰掉；不替人改数，也不当成清空
const 坏输入 = [["-5", "要在 0% 到 100% 之间"], ["101", "要在 0% 到 100% 之间"], ["五", "要填一个数"], ["12.345", "最多两位小数"]] as const;
const 三处 = [["业务线三套", "内贸 底价提成比例"], ["按人底价", "张三 底价提成比例"], ["按人结算金额比例", "李四 结算金额提成比例"]] as const;
it.each(三处.flatMap(([处, 标]) => 坏输入.map(([字, 话]) => [处, 标, 字, 话] as const)))("%s（%s）填 %s：失焦后原样留着、红字「%s」、保存灰", async (处, 标, 字, 话) => {
  const { page, errors, 卡, 按人卡 } = await open(true, 1366, "none", true, false, true);
  try {
    const 在 = 处 === "业务线三套" ? 卡 : 按人卡;
    const 格 = 在.getByLabel(标);
    await 格.fill(字); await 格.blur();
    expect(await 格.inputValue(), "框里的字").toBe(字);
    expect(await 格.getAttribute("aria-invalid")).toBe("true");
    expect(await 在.locator(".pu-err").first().innerText()).toBe(话);
    expect(await 在.getByRole("button", { name: /保\s*存/ }).isDisabled(), "保存要灰").toBe(true);
    // 改对了：红字消失、能存
    await 格.fill("12.34"); await 格.blur();
    expect(await 格.inputValue()).toBe("12.34");
    expect(await 在.locator(".pu-err").count()).toBe(0);
    expect(await 在.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("边界：0、100、两位小数收；填错后底下红字写是谁；撤销改动回到原值", async () => {
  const { page, 按人卡 } = await open(true, 1366, "none", true);
  try {
    const 格 = 按人卡.getByLabel("张三 底价提成比例"), 存 = 按人卡.getByRole("button", { name: /保\s*存/ });
    for (const [字, 显] of [["0", "0.00"], ["100", "100.00"], ["0.01", "0.01"], ["7.5%", "7.50"]]) {
      await 格.fill(字); await 格.blur();
      expect(await 格.inputValue()).toBe(显);
      expect(await 存.isDisabled(), `${字} 能存`).toBe(false);
    }
    await 格.fill("100.01"); await 格.blur();
    expect(await 存.isDisabled()).toBe(true);
    expect(await 按人卡.innerText()).toContain("张三：底价提成比例要在 0% 到 100% 之间");
    await 按人卡.getByRole("button", { name: /撤销改动/ }).click();
    expect(await 格.inputValue()).toBe("5.00");
    expect(await 按人卡.locator(".pu-err").count()).toBe(0);
  } finally { await page.close(); }
});

it("每人选开着：只改底价只交底价；只改口径只交口径；只改结算金额比例只交它", async () => {
  const { page, 按人卡 } = await open(true, 1366, "none", true, false, true);
  const 交的 = async () => {
    await page.evaluate(() => { Reflect.deleteProperty(window, "__按人"); });
    await 按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    return page.evaluate(() => Reflect.get(window, "__按人"));
  };
  try {
    const 底 = 按人卡.getByLabel("张三 底价提成比例");
    await 底.fill("3"); await 底.blur();
    expect(await 交的()).toEqual({ u1: { 底价比例: 3 } });
  } finally { await page.close(); }
  const 二 = await open(true, 1366, "none", true, false, true);
  try {
    const 金 = 二.按人卡.getByLabel("李四 结算金额提成比例");
    await 金.fill("6"); await 金.blur();
    await 二.按人卡.getByLabel("张三 结算口径").click({ force: true });
    await 选到(二.page, 二.按人卡.getByLabel("张三 结算口径"), "按结算金额");
    await 二.按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await 二.page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await 二.page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u1: { 口径: "结算金额" }, u3: { 结算金额比例: 6 } });
  } finally { await 二.page.close(); }
});

it("存完页面拿到新值：别人刚改的溢价照新值显示，不当成我的改动（再存一次也不会把它冲掉）", async () => {
  const { page, 按人卡 } = await open(true, 1366, "none", true);
  try {
    const 底 = 按人卡.getByLabel("张三 底价提成比例");
    await 底.fill("3"); await 底.blur();
    await 按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 换比例: { u1: { 底价比例: 3, 溢价比例: 20 } } }));
    await expect.poll(() => 按人卡.getByLabel("张三 溢价提成比例").inputValue()).toBe("20.00");
    expect(await 按人卡.getByRole("button", { name: /撤销改动/ }).count(), "没有剩下的改动").toBe(0);
    // 之后别人又改了我存过的那一项：也跟着新值走
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 换比例: { u1: { 底价比例: 8, 溢价比例: 20 } } }));
    await expect.poll(() => 底.inputValue()).toBe("8.00");
  } finally { await page.close(); }
});

// T-0749
it("业务线三套：存完页面拿到新值，别人刚改的外贸照新值显示；再改一格只交那一格，不把别人的盖回去", async () => {
  const { page, errors, 卡 } = await open(true);
  try {
    const 存 = 卡.getByRole("button", { name: /保\s*存/ }), 内 = 卡.getByLabel("内贸 底价提成比例");
    await 内.fill("1.5"); await 内.blur();
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 换三套: { 内贸: { 底价比例: 1.5, 溢价比例: 30 }, 外贸: { 底价比例: 3, 溢价比例: 45 }, 不限: { 底价比例: 2, 溢价比例: 30 } } }));
    await expect.poll(() => 卡.getByLabel("外贸 溢价提成比例").inputValue()).toBe("45.00");
    expect(await 存.isDisabled(), "没有剩下的改动").toBe(true);
    const 限 = 卡.getByLabel("不限 溢价提成比例");
    await 限.fill("31"); await 限.blur();
    await 存.click();
    await page.waitForFunction(() => Reflect.get(window, "__存"));
    expect(await page.evaluate(() => Reflect.get(window, "__存"))).toEqual({ 不限: { 溢价比例: 31 } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([["１２．５", "12.50"], ["１２．５％", "12.50"], ["１００", "100.00"]])("全角数字 %s 当半角认，显示 %s、能存", async (字, 显) => {
  const { page, 卡, 按人卡 } = await open(true, 1366, "none", true);
  try {
    for (const [在, 标] of [[卡, "内贸 底价提成比例"], [按人卡, "张三 底价提成比例"]] as const) {
      const 格 = 在.getByLabel(标);
      await 格.fill(字); await 格.blur();
      expect(await 格.inputValue()).toBe(显);
      expect(await 在.locator(".pu-err").count()).toBe(0);
      expect(await 在.getByRole("button", { name: /保\s*存/ }).isDisabled()).toBe(false);
    }
    // 转成半角后照旧查规矩
    const 格 = 卡.getByLabel("内贸 底价提成比例");
    await 格.fill("１０１"); await 格.blur();
    expect(await 格.inputValue()).toBe("１０１");
    expect(await 卡.locator(".pu-err").innerText()).toBe("要在 0% 到 100% 之间");
  } finally { await page.close(); }
});

it("收起的格不校验也不提交：底价填错、溢价改对后切「按结算金额」能存，只交口径；切回来错的原样还在、又灰", async () => {
  const { page, errors, 按人卡 } = await open(true, 1366, "none", true, false, true);
  try {
    const 存 = 按人卡.getByRole("button", { name: /保\s*存/ });
    const 选 = async (话: string) => {
      const 单 = page.locator(".ant-select-dropdown:visible");
      await 按人卡.getByLabel("张三 结算口径").click({ force: true });
      await 选到(page, 按人卡.getByLabel("张三 结算口径"), 话);
      await expect.poll(() => 单.count(), { message: "下拉收完再做下一步" }).toBe(0); // 收起动画没放完就再点，会打不开
    };
    await 按人卡.getByLabel("张三 底价提成比例").fill("101");
    await 按人卡.getByLabel("张三 溢价提成比例").fill("20");
    expect(await 存.isDisabled(), "还摆着时要灰").toBe(true);
    await 选("按结算金额");
    await expect.poll(() => 存.isDisabled(), { message: "错的那格收起来了，要能存" }).toBe(false);
    expect(await 按人卡.innerText()).not.toContain("要在 0% 到 100% 之间");
    await 选("按结算底价");
    expect(await 按人卡.getByLabel("张三 底价提成比例").inputValue()).toBe("101");
    expect(await 存.isDisabled()).toBe(true);
    await 选("按结算金额");
    await 存.click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u1: { 口径: "结算金额" } });
    // 存进去以后，收起的旧草稿不再留着：切回来是库里的值
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 选: true, 换比例: { u1: { 底价比例: 5, 口径: "结算金额" } } }));
    await expect.poll(() => 按人卡.getByRole("button", { name: /撤销改动/ }).count()).toBe(0);
    await 选("按结算底价");
    expect(await 按人卡.getByLabel("张三 底价提成比例").inputValue()).toBe("5.00");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("每人选结算口径关着：存过「按结算金额」的人照样摆底价、溢价两格，能改能存，只交改过的那格", async () => {
  const { page, errors, 按人卡 } = await open(true, 1366, "none", true, false, true);
  try {
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 选: false, 换比例: { u1: { 底价比例: 5, 口径: "结算金额", 结算金额比例: 8 } } }));
    await expect.poll(() => 按人卡.getByLabel("张三 结算口径").count()).toBe(0);
    expect(await 按人卡.getByLabel("张三 底价提成比例").inputValue()).toBe("5.00");
    const 溢 = 按人卡.getByLabel("张三 溢价提成比例");
    await 溢.fill("20"); await 溢.blur();
    await 按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u1: { 溢价比例: 20 } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("隐藏结算底价开着（T-0696）：不强制口径，口径照样能选，按底价的人底价、溢价两格照摆照改，只交改过的", async () => {
  const { page, 按人卡 } = await open(true, 1366, "none", true, false, "隐");
  try {
    expect(await 按人卡.locator(".ant-select-disabled").count()).toBe(0);
    expect(await 按人卡.getByLabel("李四 底价提成比例").count()).toBe(0); // 他自己选了按结算金额
    const 底 = 按人卡.getByLabel("张三 底价提成比例");
    expect(await 底.inputValue()).toBe("5.00");
    await 底.fill("3"); await 底.blur();
    await 按人卡.getByLabel("李四 结算口径").click({ force: true });
    await 选到(page, 按人卡.getByLabel("李四 结算口径"), "底价");
    await 按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u1: { 底价比例: 3 }, u3: { 口径: "底价" } });
  } finally { await page.close(); }
});

// ===== T-0698 溢价按金额分档（设计稿 E-1518） =====
it("按金额分档：展开成表、实时算例 12 万 = 38,000；没填好存不了；存之前看一眼影响，只交整张档位表和看到的那一份", async () => {
  const { page, errors, 按人卡 } = await open(true, 1280, "none", true);
  try {
    await 按人卡.waitFor();
    await 按人卡.getByRole("button", { name: "李四 按金额分档" }).click();
    const 表 = 按人卡.getByTestId("premium-tiers"), 存 = 按人卡.getByRole("button", { name: /保\s*存/ });
    expect(await 按人卡.innerText()).toContain("溢价分 2 档");
    expect(await 表.innerText()).toContain("填好各档后出算例");
    expect(await 存.isDisabled(), "第 2 档比例没填").toBe(true);
    const 二 = 表.getByLabel("李四 第 2 档比例");
    await 二.fill("40"); await 二.blur();
    await expect.poll(() => 表.innerText()).toMatch(/前 100,000 × 30%\s*= 30,000[\s\S]*其中 20,000 × 40%\s*= 8,000[\s\S]*溢价提成\s*= 38,000/);
    const 起 = 表.getByLabel("李四 第 2 档起点");
    await 起.fill("0"); await 起.blur();
    expect(await 按人卡.innerText()).toContain("李四：第 2 档的起点要比上一档大");
    expect(await 存.isDisabled()).toBe(true);
    await 起.fill("100000"); await 起.blur();
    await 存.click();
    const 框 = page.getByRole("dialog");
    await expect.poll(() => 框.innerText()).toContain("李四 名下还没固定的项目");
    expect(await page.evaluate(() => Reflect.get(window, "__按人")), "还没确认就不交").toBeUndefined();
    await 框.getByRole("button", { name: /确认保存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u3: { 溢价分档: [{ 起: 0, 比例: 30 }, { 起: 100000, 比例: 40 }], 看到的: { 溢价比例: null, 溢价分档: null } } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("已分档的人：打开就是表；改着的时候别人先存了，交的还是动手那一刻看到的（服务端会拦）；改回一个比例交溢价比例；坏的档位表提示重配", async () => {
  const { page, 按人卡 } = await open(true, 1280, "none", true);
  const 画 = (换比例: unknown) => page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 换比例: x }), 换比例);
  const 档 = (比例: number) => [{ 起: 0, 比例: 30 }, { 起: 100000, 比例 }];
  try {
    await 画({ u3: { 溢价分档: 档(40) } });
    const 表 = 按人卡.getByTestId("premium-tiers"), 存 = 按人卡.getByRole("button", { name: /保\s*存/ });
    const 二 = 表.getByLabel("李四 第 2 档比例");
    await expect.poll(() => 二.inputValue()).toBe("40.00");
    expect(await 存.isDisabled(), "没改就不能存").toBe(true);
    await 二.fill("35"); await 二.blur();
    await 画({ u3: { 溢价分档: 档(45) } });
    await 存.click();
    await page.getByRole("button", { name: /确认保存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u3: { 溢价分档: 档(35), 看到的: { 溢价比例: null, 溢价分档: 档(40) } } });
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    // 存成当场收掉草稿；刷新回来刚存的值，之后别人又改成 45
    expect(await 按人卡.getByRole("button", { name: /撤销改动/ }).count()).toBe(0);
    await 画({ u3: { 溢价分档: 档(35) } });
    await 画({ u3: { 溢价分档: 档(45) } });
    await expect.poll(() => 二.inputValue()).toBe("45.00");
    await 按人卡.getByRole("button", { name: "改回一个比例" }).click();
    await expect.poll(() => 按人卡.getByLabel("李四 溢价提成比例").inputValue()).toBe("30.00");
    await page.evaluate(() => Reflect.deleteProperty(window, "__按人"));
    await 存.click();
    await page.getByRole("button", { name: /确认保存/ }).click();
    await page.waitForFunction(() => Reflect.get(window, "__按人"));
    expect(await page.evaluate(() => Reflect.get(window, "__按人"))).toEqual({ u3: { 溢价比例: 30, 看到的: { 溢价比例: null, 溢价分档: 档(45) } } });
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await 画({ u3: { 溢价分档坏: true } });
    await expect.poll(() => 按人卡.innerText()).toContain("溢价分档认不出来，提成先不算，请重新配");
  } finally { await page.close(); }
});

it.each([1280, 390])("分档表在 %i 宽不横向撑出；长名字、六档也放得下；只读的人全灰、没有加删", async (宽) => {
  const { page, 按人卡 } = await open(false, 宽, "none", true);
  try {
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: false, 宽: "none", 按人: true, 换比例: { u2: { 溢价分档: [0, 1, 2, 3, 4, 5].map((i) => ({ 起: i * 12345678.9, 比例: 30 + i })) } } }));
    const 表 = 按人卡.getByTestId("premium-tiers");
    await 表.waitFor();
    expect(await 按人卡.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await 表.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await 表.locator("input:not(:disabled)").count(), "只有算例能填").toBe(1);
    expect(await 表.getByRole("button", { name: /加一档|改回|删除/ }).count()).toBe(0);
  } finally { await page.close(); }
});

/** 「已单设 N 人」（T-1341 二）：改一个人、点保存，记下卡头数字出现过的每个值（页面还没重取，看的是存完当场算的） */
async function 改后数(人: string, 值: string, 回?: object) {
  const x = await open(true, 1366, "none", true);
  if (回) await x.page.evaluate((r) => Reflect.set(window, "__回按人", r), 回);
  await x.page.evaluate(() => {
    const 见: string[] = []; Reflect.set(window, "__见", 见);
    const 记 = () => { const n = document.body.innerText.match(/已单设 (\d+) 人/)?.[1] ?? "0"; if (见.at(-1) !== n) 见.push(n); };
    记(); new MutationObserver(记).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const 格 = x.按人卡.getByLabel(`${人} 底价提成比例`);
  await 格.fill(值); await 格.blur();
  await x.按人卡.getByRole("button", { name: /保\s*存/ }).click();
  await x.page.waitForFunction(() => Reflect.get(window, "__按人"));
  await x.page.waitForTimeout(300);
  return { ...x, 见: () => x.page.evaluate(() => Reflect.get(window, "__见") as string[]) };
}

it("已单设人数：给没单设的人单设，存完加 1，中途不多不少", async () => {
  const { page, errors, 见 } = await 改后数("李四", "3");
  try {
    expect(await 见()).toEqual(["1", "2"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("已单设人数：改已单设的人，数不变", async () => {
  const { page, errors, 见 } = await 改后数("张三", "6");
  try {
    expect(await 见()).toEqual(["1"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("已单设人数：存失败，数不动，写明没存上", async () => {
  const { page, errors, 见 } = await 改后数("李四", "3", { ok: false, error: "这次没存上" });
  try {
    await page.getByText("这次没存上").first().waitFor();
    expect(await 见()).toEqual(["1"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("已单设人数：清掉某人的单设，存完当场减 1", async () => {
  const { page, errors, 见 } = await 改后数("张三", "");
  try {
    expect(await 见()).toEqual(["1", "0"]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([["结算金额", { 口径: "结算金额", 结算金额比例: 4 }], ["公式", { 口径: "公式" }]] as const)("停用同事是%s口径：说明写先换口径，不写清掉就行（T-1483）", async (_n, 设) => {
  const { page, errors, 按人卡 } = await open(true, 1280, "none", true);
  try {
    await page.evaluate((x) => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 停: true, 停设: x }), 设);
    await 按人卡.getByText("已停用").waitFor();
    const 字 = await 按人卡.innerText();
    expect(字).toMatch(/口径换成「按.+」、比例留空并保存后，按内贸业务线的比例算，之后不能再单独设/);
    expect(字).not.toContain("清掉单独设置并保存后");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1280, 390])("停用同事（T-1483）%ipx：排最后带「已停用」和说明，能改能清，长名字不溢出", async (w) => {
  const { page, errors, 按人卡 } = await open(true, w, "none", true);
  try {
    await page.evaluate(() => (window as unknown as { __render: (x: unknown) => void }).__render({ 能改: true, 宽: "none", 按人: true, 停: true }));
    await 按人卡.getByText("已停用").waitFor();
    const 名们 = await 按人卡.locator("span[title]").evaluateAll((els) => els.map((e) => e.getAttribute("title")));
    expect(名们.at(-1)).toContain("乙");
    expect(await 按人卡.innerText()).toContain("清掉单独设置并保存后，按内贸业务线的比例算，之后不能再单独设");
    const 格 = 按人卡.getByLabel(/乙 底价提成比例/);
    expect(Number(await 格.inputValue())).toBe(7);
    await 格.fill(""); await 格.blur();
    await 按人卡.getByRole("button", { name: /保\s*存/ }).click();
    await page.waitForFunction(() => !!(window as unknown as { __按人?: unknown }).__按人);
    expect(await page.evaluate(() => (window as unknown as { __按人: unknown }).__按人)).toEqual({ u4: { 底价比例: null } });
    expect(await 按人卡.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
