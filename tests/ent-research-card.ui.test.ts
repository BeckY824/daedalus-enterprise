/**
 * 企业版客户详情左栏「客户背调」卡（customers/[id]/EntResearchCard.tsx，2026-11-12）在真浏览器里。
 * 打包法照 research-card.ui.test：esbuild 打成 iife，Playwright Chromium 挂上；服务端动作换成桩，/api/ai/stream 由页面路由拦。
 *
 * 钉的是：
 *   1. 没背调过：一句说明 +「开始背调」；开始 / 重新背调每次都弹窗确认公司名（有就预填、可改；没有就填，先写进客户资料再发起），写还剩几次
 *   2. 进行中：第 n / 6 步 + 这一步叫什么、等待计时；别人在跑写谁在跑、不给发起
 *   3. 有结果：真实性灯、相关性分、五项（长的一行省略号、悬停 title 看全文）、更新时间 + 谁发起；
 *      「看完整报告」开右侧抽屉（宽 560、窄屏占满），里面是整份报告
 *   4. 弹窗：取消 / Esc 不写不发、焦点回位；写客户资料失败不发起；改了名只用这一次；用完次数确定键灰掉；只读的只看历史
 *   5. 左栏 260 宽、1024 窗口：不横向撑出
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 初始状态, 归约 } from "@/lib/research/state";
import { 算相关性 } from "@/lib/research/score";
import { 合成真实性 } from "@/lib/research/verify/rules";
import type { 研究事件 } from "@/lib/research/types";
import { 当前步 } from "@/app/(app)/customers/[id]/EntResearchCard";

let browser: Browser;
let bundle: string;
const css = [读全局样式(), fs.readFileSync(path.resolve("src/components/research/research.css"), "utf8")].join("\n");

const 长主营 = "户外 / 工业 LED 照明分销，兼做路灯、工矿灯、隧道灯和太阳能灯的进口与仓储，覆盖德奥瑞三国";
const 事件: 研究事件[] = [
  ...(["identify", "basics", "fit", "signals", "risks", "approach"] as const).flatMap((s) => [
    { type: "stage", stage: s, status: "running" } as 研究事件,
    { type: "stage", stage: s, status: "done" } as 研究事件,
  ]),
  { type: "field", key: "country", value: "德国·汉堡", source: "https://lumora-trading.example/about" },
  { type: "field", key: "founded", value: "2009 年", source: "https://lumora-trading.example/about" },
  { type: "field", key: "business", value: 长主营, source: "https://lumora-trading.example/about" },
  { type: "field", key: "site", value: "lumora-trading.example", source: "https://lumora-trading.example/about" },
  { type: "score", 评分: 算相关性([{ 维度: "category", 档: "high", 证据: "主营户外照明", 来源: "https://lumora-trading.example/about" }]) },
  {
    type: "verify",
    真实性: 合成真实性(
      [
        { key: "registry", 灯: "green", 态: "已核", 事实: "示例登记库：Lumora Trading GmbH，存续" },
        { key: "sanctions", 灯: "green", 态: "已核", 事实: "美国 OFAC：未命中" },
      ],
      { key: "footprint", 灯: "green", 态: "已核", 事实: "Facebook 主页：有" },
    ),
  },
  { type: "done", charge: 1, 不完整: false },
];
const 最终 = 事件.reduce(归约, 初始状态({ name: "Lumora Trading GmbH" }));
const 上次 = { id: "r-1", at: "2026-11-12T06:30:00.000Z", 谁: "测试员甲", 状态: 最终, 用量: { searches: 6, pages: 3 } };

const plugin: Plugin = {
  name: "ent-research-card",
  setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
    stub(/\.css$/, "");
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(
      /research-actions$/,
      `export const 企业客户背调=async()=>{const d=window.__数据;if(window.__下次数据){window.__数据=window.__下次数据;window.__下次数据=null}return d};
       export const 背调价目=async()=>window.__关着?({可用:false,原因:'背调未开启'}):({可用:true,扣次:1,还剩:window.__还剩??7,模拟:false,每日上限:10});
       export const 最近背调=async()=>null,认号码动作=async()=>null,存背调到客户=async(id)=>({ok:true,id,存成:'背调'}),认联系方式=async()=>({email:'',phone:''}),新建客户并存背调=async()=>({ok:true,id:'n'}),找同名客户=async()=>[];`,
    );
    // 客户资料写回（patchCustomer，同记录页行内改）：记下写了什么；__写失败 时回服务端那句
    stub(/customer-actions$|project-followup-actions$|^\.\.\/actions$/, "export const patchCustomer=async(id,k,v)=>{window.__写.push([id,k,v]);await new Promise(r=>setTimeout(r,150));return window.__写失败?{ok:false,error:window.__写失败}:{ok:true}};export const 项目沟通须知=async()=>({ok:false});");
    b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  },
};

beforeAll(async () => {
  bundle = (
    await build({
      stdin: {
        contents: `
          import React from 'react'; import { createRoot } from 'react-dom/client'; import { App } from 'antd';
          import EntResearchCard from '@/app/(app)/customers/[id]/EntResearchCard';
          const root = createRoot(document.getElementById('root'));
          window.__render = (能发起, 公司) => root.render(<App><div style={{ width: 260 }}>
            <EntResearchCard customerId="c1" customerName="Anna Beispiel" 档案={{ company: 公司, country: '德国' }} 能发起={能发起} />
          </div></App>);`,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "iife",
      jsx: "automatic",
      alias: { "@": path.resolve("src") },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [plugin],
      logLevel: "silent",
    })
  ).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => {
  await browser?.close();
});

type 开法 = { 数据?: unknown; 下次数据?: unknown; 能发起?: boolean; 流?: "完" | "挂着" | "拒" | "收尾挡" | "背调关"; width?: number; 还剩?: number; 公司?: string | null; 写失败?: string; 关着?: boolean };
async function open(o: 开法 = {}): Promise<{ page: Page; 请求: unknown[]; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: o.width ?? 1366, height: 900 } });
  page.setDefaultTimeout(8000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const 请求: unknown[] = [];
  await page.route("http://card.test/", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.route("http://card.test/api/ai/**", (r) => {
    if (!r.request().url().endsWith("/api/ai/stream")) return r.fulfill({ status: 404, body: "" });
    请求.push(JSON.parse(r.request().postData() ?? "{}"));
    if (o.流 === "挂着") return; // 一直不回：卡停在进行中
    if (o.流 === "拒") return r.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "result", ok: false, error: "今天的背调次数用完了" })}\n\n` });
    if (o.流 === "收尾挡") {
      // 步骤都动过（卡上本来会把出错原吞掉），最后一刻被挡：服务端带固定码
      const 挡 = [{ type: "research-start", 扣次: 1 }, ...事件.map((e) => ({ type: "research", e })), { type: "result", ok: false, error: "这位客户已在公海", code: "research-final-blocked" }];
      return r.fulfill({ contentType: "text/event-stream", body: 挡.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("") });
    }
    if (o.流 === "背调关") return r.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "result", ok: false, error: "背调未开启", code: "research-off" })}\n\n` });
    const sse = [{ type: "research-start", 扣次: 1 }, ...事件.map((e) => ({ type: "research", e })), { type: "result", ok: true, answer: { text: "报告", records: [], customers: [], proposals: [], research: 最终, 存了: { id: "r-2", customerId: "c1" } } }]
      .map((x) => `data: ${JSON.stringify(x)}\n\n`)
      .join("");
    return r.fulfill({ contentType: "text/event-stream", body: sse });
  });
  await page.goto("http://card.test/");
  await page.addStyleTag({ content: css });
  await page.addScriptTag({
    content: `window.process={env:{}}; window.__数据=${JSON.stringify(o.数据 ?? { 上次: null, 在跑: null, 能发起: true })}; window.__下次数据=${JSON.stringify(o.下次数据 ?? null)}; window.__还剩=${JSON.stringify(o.还剩 ?? null)} ?? undefined; window.__写=[]; window.__写失败=${JSON.stringify(o.写失败 ?? null)}; window.__关着=${!!o.关着};`,
  });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([x, c]) => (window as unknown as { __render: (v: boolean, c: string | null) => void }).__render(x as boolean, c as string | null), [o.能发起 ?? true, o.公司 === undefined ? "Lumora Trading GmbH" : o.公司] as const);
  await page.locator(".ent-rs-card").waitFor();
  return { page, 请求, errors };
}

it("当前步：第一个没做完的那一步；全做完停在第 6 步", () => {
  expect(当前步(undefined)).toEqual({ 第: 1, 名: "认准公司" });
  const 两步 = 事件.slice(0, 4).reduce(归约, 初始状态({ name: "x" }));
  expect(当前步(两步)).toEqual({ 第: 3, 名: "和我们的相关性" });
  expect(当前步(最终)).toEqual({ 第: 6, 名: "切入建议" });
});

/** 开始 / 重新背调的弹窗 */
const 弹窗 = (page: Page) => page.locator(".ant-modal").filter({ has: page.getByLabel("公司名称") });

it("背调开关已被关掉（价目返回不可用）：点开始背调不开弹窗、不写客户资料、不发请求，提示后刷新", async () => {
  const { page, 请求 } = await open({ 公司: null, 关着: true });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    await page.getByText("背调已关闭").waitFor();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新 ?? 0)).toBeGreaterThan(0);
    expect(await 弹窗(page).isVisible()).toBe(false);
    expect(await page.evaluate(() => (window as unknown as { __写: unknown[] }).__写)).toEqual([]);
    expect(请求).toHaveLength(0);
  } finally {
    await page.close();
  }
}, 30_000);

it("有公司也弹窗：预填客户公司名、写今天还剩几次；确定才发，按填的查，不写客户资料；跑完卡上出结果", async () => {
  const { page, 请求, errors } = await open({ 下次数据: { 上次, 在跑: null, 能发起: true } });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await expect.poll(() => 卡.textContent()).toContain("几分钟出一份报告");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    const 框 = 弹窗(page);
    await 框.waitFor();
    expect(await 框.getByLabel("公司名称").inputValue()).toBe("Lumora Trading GmbH");
    expect(await 框.textContent()).toContain("背调需要公司名");
    expect(await 框.textContent()).toContain("会占今天 1 次背调额度（今天还剩 7 次）");
    expect(请求).toHaveLength(0);
    await 框.getByRole("button", { name: "开始背调" }).click();
    await 卡.getByRole("button", { name: "看完整报告" }).waitFor();
    expect(请求).toEqual([{ mode: "research", company: "Lumora Trading GmbH", customerId: "c1" }]);
    expect(await page.evaluate(() => (window as unknown as { __写: unknown[] }).__写)).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("有公司、弹窗里改了名：只用于这一次（按改的查），不改客户资料", async () => {
  const { page, 请求 } = await open({ 流: "挂着" });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    const 框 = 弹窗(page);
    await 框.getByLabel("公司名称").fill("Lumora Holding AG");
    expect(await 框.textContent()).toContain("改了只用于这一次");
    await 框.getByRole("button", { name: "开始背调" }).click();
    await expect.poll(() => 请求).toEqual([{ mode: "research", company: "Lumora Holding AG", customerId: "c1" }]);
    expect(await page.evaluate(() => (window as unknown as { __写: unknown[] }).__写)).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("没公司：弹窗空着、必填；填了先写进客户公司字段（patchCustomer school），写上了才发起；确定键转圈、连点只发一次", async () => {
  const { page, 请求 } = await open({ 公司: null, 流: "挂着" });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    const 框 = 弹窗(page);
    await 框.waitFor();
    expect(await 框.getByLabel("公司名称").inputValue()).toBe("");
    expect(await 框.textContent()).toContain("会同时写进这位");
    const 确定 = 框.getByRole("button", { name: "开始背调" });
    await 确定.click();
    await 框.getByText("填上公司名称").waitFor();
    expect(请求).toHaveLength(0);
    await 框.getByLabel("公司名称").fill("Lumora Trading GmbH");
    await 确定.click();
    await 确定.click({ force: true }).catch(() => {});
    await page.locator(".ant-modal .ant-btn-loading").waitFor().catch(() => {});
    await expect.poll(() => 请求.length).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { __写: unknown[] }).__写)).toEqual([["c1", "school", "Lumora Trading GmbH"]]);
    expect(请求).toEqual([{ mode: "research", company: "Lumora Trading GmbH", customerId: "c1" }]);
  } finally {
    await page.close();
  }
}, 30_000);

it("跑完收尾被客户背调挡挡下：卡上说清「结果没存、照常算 1 次」（步骤动过也不吞），并刷新「能发起」", async () => {
  const { page, errors } = await open({ 流: "收尾挡" });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    await 弹窗(page).getByRole("button", { name: "开始背调" }).click();
    await 卡.getByRole("alert").waitFor();
    expect(await 卡.getByRole("alert").textContent()).toContain("这次背调跑完时客户的情况变了（已进公海或你不能再改它），结果没存，这次照常算 1 次");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新)).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("流里收到「背调已关」(research-off)：提示「背调已关闭」，刷新一次后把这条旧错误从全局任务里清掉，卡上不再留「背调未开启」（#833）", async () => {
  const { page, errors } = await open({ 流: "背调关" });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    await 弹窗(page).getByRole("button", { name: "开始背调" }).click();
    await page.getByText("背调已关闭").waitFor();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __刷新?: number }).__刷新)).toBe(1);
    await expect.poll(() => 卡.getByRole("alert").count()).toBe(0);
    expect(await 卡.textContent()).not.toContain("背调未开启");
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("没公司、先写了公司名、发起被服务端拒（次数用完 / 别人在跑）：错误里说一句公司名已写进资料；有公司的不加这句", async () => {
  const 没公司 = await open({ 公司: null, 流: "拒" });
  try {
    await 没公司.page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    const 框 = 弹窗(没公司.page);
    await 框.getByLabel("公司名称").fill("Lumora Trading GmbH");
    await 框.getByRole("button", { name: "开始背调" }).click();
    await 没公司.page.getByText(/今天的背调次数用完了（公司名已写进.*资料）/).waitFor();
  } finally {
    await 没公司.page.close();
  }
  const 有公司 = await open({ 流: "拒" });
  try {
    await 有公司.page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    await 弹窗(有公司.page).getByRole("button", { name: "开始背调" }).click();
    await 有公司.page.getByText("今天的背调次数用完了").waitFor();
    expect(await 有公司.page.locator(".ent-rs-card").textContent()).not.toContain("公司名已写进");
  } finally {
    await 有公司.page.close();
  }
}, 30_000);

it("没公司、写客户资料失败：不发起，说原因，弹窗还开着", async () => {
  const { page, 请求 } = await open({ 公司: null, 写失败: "你没有改这一格的权限" });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" }).click();
    const 框 = 弹窗(page);
    await 框.getByLabel("公司名称").fill("Lumora Trading GmbH");
    await 框.getByRole("button", { name: "开始背调" }).click();
    await page.getByText(/这次没开始背调：你没有改这一格的权限/).waitFor();
    expect(请求).toHaveLength(0);
    expect(await 框.isVisible()).toBe(true);
  } finally {
    await page.close();
  }
}, 30_000);

it("取消 / Esc：不写不发，焦点回到「开始背调」", async () => {
  const { page, 请求 } = await open({ 公司: null });
  try {
    const 按钮 = page.locator(".ent-rs-card").getByRole("button", { name: "开始背调" });
    await 按钮.click();
    const 框 = 弹窗(page);
    await 框.getByLabel("公司名称").fill("随便填的");
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent ?? "")).toBe("开始背调");
    await 按钮.focus();
    await page.keyboard.press("Enter");
    await 弹窗(page).getByLabel("公司名称").waitFor();
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent ?? "")).toBe("开始背调");
    expect(请求).toHaveLength(0);
    expect(await page.evaluate(() => (window as unknown as { __写: unknown[] }).__写)).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("进行中：第 1 / 6 步 · 认准公司 + 等待计时；切走不丢（任务挂在 ai-jobs 上）", async () => {
  const { page } = await open({ 流: "挂着" });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    await 弹窗(page).getByRole("button", { name: "开始背调" }).click();
    await 卡.locator(".ent-rs-step").waitFor();
    expect(await 卡.locator(".ent-rs-step").textContent()).toBe("第 1 / 6 步 · 认准公司");
    await 卡.getByRole("status").waitFor(); // AiWait
    expect(await 卡.getByRole("button", { name: "开始背调" }).count()).toBe(0);
    expect(await 卡.getByRole("button", { name: /停\s*下/ }).count()).toBe(1);
  } finally {
    await page.close();
  }
}, 30_000);

it("别人在跑：写谁在跑，不给发起", async () => {
  const { page } = await open({ 数据: { 上次: null, 在跑: { 谁: "测试员乙", 我: false, at: "2026-11-12T06:00:00.000Z" }, 能发起: true } });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await expect.poll(() => 卡.textContent()).toContain("测试员乙正在背调这位客户");
    expect(await 卡.getByRole("button", { name: /背调/ }).count()).toBe(0);
  } finally {
    await page.close();
  }
}, 30_000);

it("有结果：灯、分、五项（长的一行省略号 + 悬停全文）、时间和发起人；看完整报告开 560 宽抽屉", async () => {
  const { page, errors } = await open({ 数据: { 上次, 在跑: null, 能发起: true } });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.locator(".ent-rs-sum").waitFor();
    expect(await 卡.locator(`.rs-light-${最终.真实性!.总灯}`).textContent()).toBe(`真实性${{ green: "可信", yellow: "留意", red: "高危", gray: "没法判断" }[最终.真实性!.总灯]}`);
    expect(await 卡.locator(".ent-rs-score b").textContent()).toBe(String(最终.评分!.分));
    expect(await 卡.locator(".ent-rs-field dt").allTextContents()).toEqual(["国家 / 城市", "成立", "规模", "主营", "官网"]);
    const 主营 = 卡.locator(".ent-rs-field", { hasText: "主营" }).locator("dd");
    expect(await 主营.getAttribute("title")).toBe(长主营);
    const 量 = await 主营.evaluate((el) => ({ 宽: el.scrollWidth, 框: el.clientWidth, 高: el.getBoundingClientRect().height, 省: getComputedStyle(el).textOverflow }));
    expect(量.宽).toBeGreaterThan(量.框);
    expect(量.省).toBe("ellipsis");
    expect(量.高).toBeLessThan(30);
    expect(await 卡.locator(".ent-rs-field", { hasText: "规模" }).locator("dd").textContent()).toBe("没查到");
    expect(await 卡.locator(".ent-rs-meta").textContent()).toMatch(/^2026-11-12 \d\d:30 · 测试员甲发起$/);
    // 不横向撑出左栏
    expect(await 卡.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    await 卡.getByRole("button", { name: "看完整报告" }).click();
    const 抽屉 = page.locator(".ant-drawer-content-wrapper");
    await page.locator(".ant-drawer .rs-card").waitFor();
    expect(Math.round((await 抽屉.boundingBox())!.width)).toBe(560);
    expect(await page.locator(".ant-drawer-title").textContent()).toBe("客户背调 · Lumora Trading GmbH");
    // 标题一行省略 + title（长公司名不折两行）
    expect(await page.locator(".ant-drawer-title .ent-rs-dtitle").getAttribute("title")).toBe("客户背调 · Lumora Trading GmbH");
    expect(await page.locator(".ant-drawer-title .ent-rs-dtitle").evaluate((el) => { const c = getComputedStyle(el); return c.whiteSpace === "nowrap" && c.textOverflow === "ellipsis" && el.getBoundingClientRect().height < 32; })).toBe(true);
    expect(await page.locator(".ant-drawer .rs-card").textContent()).toContain("德国·汉堡");
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("窄屏：抽屉占满", async () => {
  const { page } = await open({ 数据: { 上次, 在跑: null, 能发起: true }, width: 390 });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "看完整报告" }).click();
    await page.locator(".ant-drawer .rs-card").waitFor();
    expect(Math.round((await page.locator(".ant-drawer-content-wrapper").boundingBox())!.width)).toBe(390);
  } finally {
    await page.close();
  }
}, 30_000);

it("重新背调：同一个弹窗（预填、写还剩几次、会替换卡上结果），取消不发，确定才发；不连弹两个框", async () => {
  const { page, 请求 } = await open({ 数据: { 上次, 在跑: null, 能发起: true }, 还剩: 4 });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "重新背调" }).click();
    const 框 = 弹窗(page);
    await 框.waitFor();
    expect(await page.locator(".ant-modal").count()).toBe(1);
    expect(await 框.getByLabel("公司名称").inputValue()).toBe("Lumora Trading GmbH");
    expect(await 框.textContent()).toContain("会占今天 1 次背调额度（今天还剩 4 次），跑完替换卡上的结果");
    await 框.getByRole("button", { name: /取\s*消/ }).click();
    await expect.poll(() => 框.isVisible()).toBe(false);
    expect(请求).toHaveLength(0);
    await 卡.getByRole("button", { name: "重新背调" }).click();
    await 弹窗(page).getByRole("button", { name: "重新背调" }).click();
    await expect.poll(() => 请求.length).toBe(1);
  } finally {
    await page.close();
  }
}, 30_000);

it("今天次数用完：弹窗里确定键灰掉、写原因", async () => {
  const { page } = await open({ 数据: { 上次, 在跑: null, 能发起: true }, 还剩: 0 });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "重新背调" }).click();
    const 框 = 弹窗(page);
    await 框.waitFor();
    expect(await 框.getByRole("button", { name: "重新背调" }).isDisabled()).toBe(true);
    expect(await 框.textContent()).toContain("今天的背调次数用完了");
  } finally {
    await page.close();
  }
}, 30_000);

it("上次按的公司名和客户资料上不一样：卡上写「按『X』背调」", async () => {
  const { page } = await open({ 数据: { 上次: { ...上次, 用量: { ...上次.用量, 公司: "Lumora Holding AG" } }, 在跑: null, 能发起: true } });
  try {
    await expect.poll(() => page.locator(".ent-rs-card .ent-rs-as").textContent()).toBe("按「Lumora Holding AG」背调");
  } finally {
    await page.close();
  }
  const 同 = await open({ 数据: { 上次: { ...上次, 用量: { ...上次.用量, 公司: "Lumora Trading GmbH" } }, 在跑: null, 能发起: true } });
  try {
    await 同.page.locator(".ent-rs-card .ent-rs-sum").waitFor();
    expect(await 同.page.locator(".ent-rs-card .ent-rs-as").count()).toBe(0);
  } finally {
    await 同.page.close();
  }
}, 30_000);

it("只读（不能编辑这位客户 / 只读管理员 / 切换视图）：只看历史，没有发起按钮", async () => {
  const 有 = await open({ 数据: { 上次, 在跑: null, 能发起: false }, 能发起: false });
  try {
    const 卡 = 有.page.locator(".ent-rs-card");
    await 卡.locator(".ent-rs-sum").waitFor();
    expect(await 卡.getByRole("button", { name: "看完整报告" }).count()).toBe(1);
    expect(await 卡.getByRole("button", { name: /背调/ }).count()).toBe(0);
  } finally {
    await 有.page.close();
  }
  const 没 = await open({ 能发起: false });
  try {
    const 卡 = 没.page.locator(".ent-rs-card");
    await expect.poll(() => 卡.textContent()).toContain("还没有背调记录");
    expect(await 卡.getByRole("button").count()).toBe(0);
  } finally {
    await 没.page.close();
  }
}, 30_000);
