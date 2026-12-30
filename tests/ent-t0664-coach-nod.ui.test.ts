/**
 * 教练主题回复上的「认可」「改一句」界面（T-0664 乙，packs/coach/ui/projects/id/CoachReplyNod.tsx）：情况表逐格。
 * 服务端判定见 tests/ent-t0664-coach-nod.test.ts；这里动作是假的，只看画什么、发什么
 */
import { 读全局样式, 读样式文件 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "coach-nod", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新?.()},push(){}});");
  stub(/coach-topic-actions$/, [
    "const 记=(n,a)=>{(window.__调??=[]).push([n,...a]);return new Promise((ok)=>setTimeout(()=>{const r=window.__回话??{ok:true};if(r.ok)window.__改数据?.(n,...a);ok(r)},80))};",
    "export const 认可回复动作=(...a)=>记('认可',a),撤回认可动作=(...a)=>记('撤回',a),改一句动作=(...a)=>记('改',a);",
    "const f=async()=>({ok:true});export const 发主题动作=f,回复主题动作=f,关闭主题动作=f,删主题动作=f;",
  ].join(""));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,theme} from 'antd';
    import CoachTopics from '@/packs/coach/ui/projects/id/CoachTopics';
    const root=createRoot(document.getElementById('root'));
    window.__render=(回复们,暗)=>{
      let 们=回复们.map((r,i)=>({id:'r'+i,name:'项目负责人甲',createdAt:new Date(3*36e5).toISOString(),是负责人:true,认可:[],我认可了:false,能点评:true,改句:[],...r}));
      const 画=()=>root.render(<ConfigProvider theme={{algorithm:暗?theme.darkAlgorithm:theme.defaultAlgorithm}}><App><div style={{maxWidth:'min(640px, calc(100vw - 24px))',margin:'12px auto'}}>
        <CoachTopics 数据={{能发:false,项目名:'示例项目',当前节点:'线索验证',待回复数:0,冻结:false,填写人:null,负责人:null,们:[{id:'t1',node:'线索验证',title:'先问清预算',body:'下次沟通先确认预算范围',status:'已回复',createdAt:new Date(2*36e5).toISOString(),closedAt:null,
          作者:{id:'u1',name:'教练甲',身份:'销售教练'},关的人:null,回复们:们,能回:false,能关:false,能删:false}]}}/></div></App></ConfigProvider>);
      window.__改数据=(n,id,句,原句,改后)=>{们=们.map((r)=>r.id!==id?r:n==='认可'?{...r,我认可了:true,认可:[...r.认可,{id:'me',name:'我本人',at:''}]}
        :n==='撤回'?{...r,我认可了:false,认可:r.认可.filter((x)=>x.id!=='me')}:{...r,改句:[...r.改句.filter((e)=>e.句!==句),{句,原句,改后,name:'我本人',at:''}]});};
      window.__刷新=画;画();
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(回复们: object[], width = 1280, 暗 = false) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://cth.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><html${暗 ? " data-mode='dark'" : ""}><body><div id='root'></div>` }));
  await page.goto("http://cth.test/");
  await page.addStyleTag({ content: 读全局样式() });
  if (暗) {
    await page.addStyleTag({ content: 读样式文件("dark.css") });
    await page.evaluate(() => document.documentElement.setAttribute("data-mode", "dark"));
  }
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([r, d]) => (window as unknown as { __render: (a: unknown, b: unknown) => void }).__render(r, d), [回复们, 暗] as const);
  await page.getByTestId("coach-reply").first().waitFor();
  return { page, errors };
}
const 调过 = (page: Page) => page.evaluate(() => (window as unknown as { __调?: unknown[] }).__调 ?? []);
const 拒 = (page: Page, error: string) => page.evaluate((e) => { (window as unknown as { __回话: unknown }).__回话 = { ok: false, error: e }; }, error);
const 认可钮 = (page: Page) => page.getByRole("button", { name: /^(已认可|认可)$/ });
const 改钮 = (page: Page) => page.getByRole("button", { name: "改一句" });
const 框 = (page: Page) => page.getByLabel("改这一句");
const 改好 = (page: Page) => page.getByRole("button", { name: /^改\s?好$/ });
const 两句 = "预算还没问到。周三再约一次！";

it("能点评 / 不能点评：有两个钮 / 一个都没有，已有的认可和改句照样看得到", async () => {
  const 已有 = { body: 两句, 认可: [{ id: "a", name: "组长甲", at: "" }, { id: "b", name: "总监乙", at: "" }], 改句: [{ 句: 1, 原句: "周三再约一次！", 改后: "周二就约。", name: "教练甲", at: "" }] };
  const 能 = await open([已有]);
  expect(await 认可钮(能.page).count()).toBe(1);
  expect(await 改钮(能.page).count()).toBe(1);
  await 能.page.close();
  const { page, errors } = await open([{ ...已有, 能点评: false }]);
  expect(await page.locator("[data-testid=coach-reply] button").count()).toBe(0);
  expect((await page.getByTestId("coach-reply-nods").innerText()).trim()).toBe("组长甲、总监乙 认可");
  expect(await page.getByTestId("coach-reply-nods").locator(".anticon-check").count()).toBe(1);
  expect(await page.locator("del").innerText()).toBe("周三再约一次！");
  expect(errors).toEqual([]);
  await page.close();
});

it("点认可、再点一次：调认可、调撤回各一次；连点两下不发两次", async () => {
  const { page, errors } = await open([{ body: 两句 }]);
  // 同一拍里点两下：界面还没重画，第二下也不能发出去
  await 认可钮(page).evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await page.getByRole("button", { name: "已认可" }).and(page.locator(":enabled")).waitFor();
  expect(await 调过(page)).toEqual([["认可", "r0"]]);
  expect((await page.getByTestId("coach-reply-nods").innerText()).trim()).toBe("我本人 认可");
  expect(await page.getByTestId("coach-reply-nods").locator(".anticon-check").count()).toBe(1);
  await 认可钮(page).click();
  await page.getByRole("button", { name: "认可", exact: true }).waitFor();
  expect(await 调过(page)).toEqual([["认可", "r0"], ["撤回", "r0"]]);
  expect(await page.getByTestId("coach-reply-nods").count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("多句回复点第二句：只带出第二句，发出去的原句和改后都对", async () => {
  const { page, errors } = await open([{ body: "预算还没问到。周三再约一次！\n对方在比价" }]);
  await 改钮(page).click();
  expect(await 框(page).count()).toBe(0);
  expect(await page.locator(".cth-pick").allInnerTexts()).toEqual(["预算还没问到。", "周三再约一次！", "对方在比价"]);
  await page.locator(".cth-pick").nth(1).click();
  expect(await 框(page).inputValue()).toBe("周三再约一次！");
  await 框(page).fill("周二上午就约。");
  await 改好(page).click();
  await page.locator("del").waitFor();
  expect(await 调过(page)).toEqual([["改", "r0", 1, "周三再约一次！", "周二上午就约。"]]);
  expect(await 框(page).count()).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
});

it("只有一句直接长出；没改动、清空时改好点不动；Esc 收起、不发（挑句子时也一样）", async () => {
  const { page } = await open([{ body: "周三再约。" }, { body: 两句 }]);
  await 改钮(page).first().click();
  expect(await 框(page).inputValue()).toBe("周三再约。");
  expect(await 改好(page).isDisabled()).toBe(true);
  await 框(page).fill("   ");
  expect(await 改好(page).isDisabled()).toBe(true);
  await 框(page).fill("周二再约。");
  expect(await 改好(page).isDisabled()).toBe(false);
  await 框(page).press("Escape");
  expect(await 框(page).count()).toBe(0);
  await 改钮(page).nth(1).click();
  expect(await page.locator(".cth-pick").count()).toBe(2);
  await page.keyboard.press("Escape");
  expect(await page.locator(".cth-pick").count()).toBe(0);
  expect(await 调过(page)).toEqual([]);
  await page.close();
});

it("服务端拒：框还在，写那句话，打的字还在", async () => {
  const { page } = await open([{ body: "周三再约。" }]);
  await 拒(page, "这个主题已经关闭了");
  await 改钮(page).click();
  await 框(page).fill("周二再约。");
  await 改好(page).click();
  expect(await page.getByRole("alert").innerText()).toBe("这个主题已经关闭了");
  expect(await 框(page).inputValue()).toBe("周二再约。");
  await page.close();
});

it("改过的显示：删除线＋改后＋谁改；原文没有那句时单独列一行、不崩", async () => {
  const 改 = (句: number, 原句: string, 改后: string) => ({ 句, 原句, 改后, name: "教练甲", at: "" });
  const { page, errors } = await open([{ body: 两句, 改句: [改(0, "预算还没问到。", "先问预算。"), 改(5, "原文里没有的话。", "单独列出的话。")] }]);
  expect(await page.locator("del").allInnerTexts()).toEqual(["预算还没问到。"]);
  expect(await page.locator(".cth-reply > .cth-reply-body").first().innerText()).toBe("预算还没问到。先问预算。（教练甲 改）周三再约一次！");
  expect(await page.locator(".cth-edit-line").innerText()).toBe("单独列出的话。（教练甲 改）");
  expect(errors).toEqual([]);
  await page.close();
});

const 同句: [string, string, [number, string, string][], string][] = [
  ["两句一样改后一句", "先等一等。对方没回。先等一等。", [[2, "先等一等。", "明天就催。"]], "先等一等。对方没回。先等一等。明天就催。（教练甲 改）"],
  ["「我不同意」换行「同意」改第二句", "我不同意\n同意", [[1, "同意", "可以"]], "我不同意\n同意可以（教练甲 改）"],
  ["「还没约采购。约采购。」两句都改", "还没约采购。约采购。", [[0, "还没约采购。", "采购未约。"], [1, "约采购。", "周三约。"]], "还没约采购。采购未约。（教练甲 改）约采购。周三约。（教练甲 改）"],
];
for (const [名, body, 改们, 画成] of 同句) {
  it(`${名}：只划改的那一句，改后跟在它后面`, async () => {
    const { page, errors } = await open([{ body, 改句: 改们.map(([句, 原句, 改后]) => ({ 句, 原句, 改后, name: "教练甲", at: "" })) }]);
    expect(await page.locator(".cth-reply > .cth-reply-body").first().textContent()).toBe(画成);
    expect(await page.locator("del").allTextContents()).toEqual(改们.map((x) => x[1]));
    expect(await page.locator(".cth-edit-line").count()).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });
}

it("同一句改第二次：框里带出最新改后那句，没再动时改好点不动，发出去的原句仍是原文那句", async () => {
  const { page } = await open([{ body: 两句, 改句: [{ 句: 1, 原句: "周三再约一次！", 改后: "周二就约。", name: "教练甲", at: "" }] }]);
  await 改钮(page).click();
  await page.locator(".cth-pick").nth(1).click();
  expect(await 框(page).inputValue()).toBe("周二就约。");
  expect(await 改好(page).isDisabled()).toBe(true);
  await 框(page).fill("周三再约一次！");
  expect(await 改好(page).isDisabled()).toBe(false);
  await 框(page).fill("周一就约。");
  await 改好(page).click();
  await 框(page).waitFor({ state: "detached" });
  expect(await 调过(page)).toEqual([["改", "r0", 1, "周三再约一次！", "周一就约。"]]);
  await page.close();
});

for (const [w, 暗] of [[390, false], [1280, true]] as const) {
  it(`${w} ${暗 ? "深色" : "浅色"}，超长一句：不横滚、不叠字`, async () => {
    const 长 = "建议下次沟通先问清预算范围和拍板人".repeat(8) + "Z".repeat(160) + "。";
    const { page, errors } = await open([
      { body: 长, 认可: [{ id: "a", name: "组长甲", at: "" }], 改句: [{ 句: 0, 原句: 长, 改后: 长, name: "教练甲", at: "" }] },
      { body: "客户说预算要等下季度。周三再约一次！对方在比价。", 改句: [{ 句: 1, 原句: "周三再约一次！", 改后: "周二上午就约，带上报价单。", name: "教练甲", at: "" }] },
      { body: "方案已经发过去了。下周跟进。" },
    ], w, 暗);
    await 改钮(page).nth(2).click();
    await page.locator(".cth-pick").nth(1).click();
    const 量 = await page.evaluate(() => {
      const 坏: string[] = [];
      if (document.documentElement.scrollWidth > window.innerWidth) 坏.push("页面横滚");
      for (const el of document.querySelectorAll<HTMLElement>(".cth-item, .cth-reply, .cth-nod-acts, .cth-edit")) if (el.scrollWidth > el.clientWidth + 1) 坏.push(el.className);
      const 行 = [...document.querySelectorAll(".cth-reply")].map((r) => r.getBoundingClientRect());
      行.forEach((r, i) => { if (i && r.top < 行[i - 1].bottom - 1) 坏.push("回复叠了"); });
      const 钮高 = [...document.querySelectorAll(".cth-nod-btn, .cth-edit-btns button")].map((b) => b.getBoundingClientRect().height);
      return { 坏, 最矮: Math.min(...钮高) };
    });
    expect(量.坏).toEqual([]);
    if (w < 768) expect(量.最矮).toBeGreaterThanOrEqual(32);
    if (process.env.T0664_SHOT) await page.screenshot({ path: `${process.env.T0664_SHOT}/${w}-${暗 ? "dark" : "light"}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await page.close();
  });
}
