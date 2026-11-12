/**
 * 企业版客户详情左栏「客户背调」卡（customers/[id]/EntResearchCard.tsx，2026-11-12）在真浏览器里。
 * 打包法照 research-card.ui.test：esbuild 打成 iife，Playwright Chromium 挂上；服务端动作换成桩，/api/ai/stream 由页面路由拦。
 *
 * 钉的是：
 *   1. 没背调过：一句说明 +「开始背调」，点了直接发请求（不先弹确认），请求带 customerId、公司按档案
 *   2. 进行中：第 n / 6 步 + 这一步叫什么、等待计时；别人在跑写谁在跑、不给发起
 *   3. 有结果：真实性灯、相关性分、五项（长的一行省略号、悬停 title 看全文）、更新时间 + 谁发起；
 *      「看完整报告」开右侧抽屉（宽 680、窄屏占满），里面是整份报告
 *   4. 「重新背调」先确认（占今天 1 次、还剩几次），算了不发；只读的只看历史、没有发起按钮
 *   5. 左栏 260 宽、1024 窗口：不横向撑出
 */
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
const css = [fs.readFileSync(path.resolve("src/app/globals.css"), "utf8"), fs.readFileSync(path.resolve("src/components/research/research.css"), "utf8")].join("\n");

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
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(
      /research\/actions$/,
      `export const 企业客户背调=async()=>{const d=window.__数据;if(window.__下次数据){window.__数据=window.__下次数据;window.__下次数据=null}return d};
       export const 背调价目=async()=>({可用:true,扣次:1,还剩:window.__还剩??7,模拟:false,每日上限:10});
       export const 最近背调=async()=>null,认号码动作=async()=>null,存背调到客户=async(id)=>({ok:true,id,存成:'背调'}),认联系方式=async()=>({email:'',phone:''}),新建客户并存背调=async()=>({ok:true,id:'n'}),找同名客户=async()=>[];`,
    );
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
          window.__render = (能发起) => root.render(<App><div style={{ width: 260 }}>
            <EntResearchCard customerId="c1" customerName="Anna Beispiel" 档案={{ company: 'Lumora Trading GmbH', country: '德国' }} 能发起={能发起} />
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

type 开法 = { 数据?: unknown; 下次数据?: unknown; 能发起?: boolean; 流?: "完" | "挂着"; width?: number; 还剩?: number };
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
    const sse = [{ type: "research-start", 扣次: 1 }, ...事件.map((e) => ({ type: "research", e })), { type: "result", ok: true, answer: { text: "报告", records: [], customers: [], proposals: [], research: 最终, 存了: { id: "r-2", customerId: "c1" } } }]
      .map((x) => `data: ${JSON.stringify(x)}\n\n`)
      .join("");
    return r.fulfill({ contentType: "text/event-stream", body: sse });
  });
  await page.goto("http://card.test/");
  await page.addStyleTag({ content: css });
  await page.addScriptTag({
    content: `window.process={env:{}}; window.__数据=${JSON.stringify(o.数据 ?? { 上次: null, 在跑: null, 能发起: true })}; window.__下次数据=${JSON.stringify(o.下次数据 ?? null)}; window.__还剩=${JSON.stringify(o.还剩 ?? null)} ?? undefined;`,
  });
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __render: (v: boolean) => void }).__render(x), o.能发起 ?? true);
  await page.locator(".ent-rs-card").waitFor();
  return { page, 请求, errors };
}

it("当前步：第一个没做完的那一步；全做完停在第 6 步", () => {
  expect(当前步(undefined)).toEqual({ 第: 1, 名: "认准公司" });
  const 两步 = 事件.slice(0, 4).reduce(归约, 初始状态({ name: "x" }));
  expect(当前步(两步)).toEqual({ 第: 3, 名: "和我们的相关性" });
  expect(当前步(最终)).toEqual({ 第: 6, 名: "切入建议" });
});

it("没背调过：一句说明 +「开始背调」，点了直接跑（不先确认），跑完卡上出结果", async () => {
  const { page, 请求, errors } = await open({ 下次数据: { 上次, 在跑: null, 能发起: true } });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await expect.poll(() => 卡.textContent()).toContain("几分钟出一份报告");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    expect(await page.locator(".ant-modal").count()).toBe(0);
    await 卡.getByRole("button", { name: "看完整报告" }).waitFor();
    expect(请求).toEqual([{ mode: "research", company: "Lumora Trading GmbH", customerId: "c1" }]);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30_000);

it("进行中：第 1 / 6 步 · 认准公司 + 等待计时；切走不丢（任务挂在 ai-jobs 上）", async () => {
  const { page } = await open({ 流: "挂着" });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "开始背调" }).click();
    await 卡.locator(".ent-rs-step").waitFor();
    expect(await 卡.locator(".ent-rs-step").textContent()).toBe("第 1 / 6 步 · 认准公司");
    await 卡.getByRole("status").waitFor(); // AiWait
    expect(await 卡.getByRole("button", { name: "开始背调" }).count()).toBe(0);
    expect(await 卡.getByRole("button", { name: "停下" }).count()).toBe(1);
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

it("有结果：灯、分、五项（长的一行省略号 + 悬停全文）、时间和发起人；看完整报告开 680 宽抽屉", async () => {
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
    expect(Math.round((await 抽屉.boundingBox())!.width)).toBe(680);
    expect(await page.locator(".ant-drawer-title").textContent()).toBe("客户背调 · Lumora Trading GmbH");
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

it("重新背调先确认：占今天 1 次、还剩几次；算了不发，确认才发", async () => {
  const { page, 请求 } = await open({ 数据: { 上次, 在跑: null, 能发起: true }, 还剩: 4 });
  try {
    const 卡 = page.locator(".ent-rs-card");
    await 卡.getByRole("button", { name: "重新背调" }).click();
    const 框 = page.locator(".ant-modal-confirm");
    await 框.waitFor();
    expect(await 框.textContent()).toContain("会占今天 1 次背调额度（今天还剩 4 次）");
    await 框.getByRole("button", { name: /算\s*了/ }).click();
    await 框.waitFor({ state: "detached" });
    expect(请求).toHaveLength(0);
    await 卡.getByRole("button", { name: "重新背调" }).click();
    await page.locator(".ant-modal-confirm").getByRole("button", { name: "重新背调" }).click();
    await expect.poll(() => 请求.length).toBe(1);
  } finally {
    await page.close();
  }
}, 30_000);

it("今天次数用完：确认框里「重新背调」是灰的", async () => {
  const { page } = await open({ 数据: { 上次, 在跑: null, 能发起: true }, 还剩: 0 });
  try {
    await page.locator(".ent-rs-card").getByRole("button", { name: "重新背调" }).click();
    expect(await page.locator(".ant-modal-confirm").getByRole("button", { name: "重新背调" }).isDisabled()).toBe(true);
  } finally {
    await page.close();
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
