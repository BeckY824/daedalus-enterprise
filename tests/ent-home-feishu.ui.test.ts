/**
 * 首页飞书式外壳与对话（12-07 用户）：
 *   - 对话列表和对话区是两块同圆角（--r-pop）、无描边的白卡，两卡之间、卡与外缘同一个缝
 *   - 对话区没有内层带描边的框；标题栏有贯通的底部分隔线
 *   - 助手消息：左「X³」头像 + 灰气泡；你的话：右侧头像（和左栏账号行同一个 UserAvatar）+ 浅蓝气泡 + 已读小勾
 *   - 出错提示在助手气泡里；左右留白 1024 / 1440 / 1920 下占宽度的同一比例（3%，最小 16）
 *   - 左栏导航项 15px、选中加粗；左栏没有「问一下」（AI 任务条）
 * 外面的结构同 ent-hc2a-layout.ui.test.ts，里面是真 TurnView。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-home-feishu", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/dynamic$/, "export default ()=>()=>null;");
  stub(/(^|\/)ProposalCard$/, "export default function C({proposal}){return <div className='prop'><div className='prop-h'><span className='prop-t'>{proposal.subject}</span></div><div className='prop-foot'><button type='button' className='prop-ok'>确认</button></div></div>}");
  stub(/(^|\/)ProposalBatch$/, "export default function B(){return null}");
  stub(/(^|\/)(ResearchRun|ResearchPerson)$/, "export default function View(){return null};export function ResearchPick(){return null}");
  stub(/(^|\/)AiCost$/, "export default function Cost(){return null};export const useAiOutOfCredits=()=>false;");
  stub(/^@\/lib\/ai-jobs$/, "export const clearJob=()=>{},useJob=key=>(window.__jobs||{})[key];");
  stub(/^@\/components\/draft-jobs$/, "export const useCopyDraft=()=>()=>{},草稿键=(kind,id)=>kind+id,起草=()=>{};");
  stub(/^@\/lib\/clipboard$/, "export const useCopy=()=>async(t,话)=>{window.__复制=[t,话]};");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };


beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TurnView from '@/app/(app)/dashboard/TurnView';
    import UserAvatar from '@/components/UserAvatar';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    let root;
    function 页({ 轮们 }) {
      return (
        <div className="cli cli-paper"><div className="cli-ck"><div className="cli-ck-g">
          <div className="cli-col cli-frame">
            <div className="cli-head"><span className="cli-head-t">你好</span></div>
            <div className="cli-log">
              {轮们.map((t) => <TurnView key={t.id} turn={t} userName="测试员" onRetry={() => {}} onRemove={() => {}} onAsk={() => {}} scrollOnMount={false} />)}
              <div />
            </div>
            <div className="cli-composer cli-composer-sticky"><div className="cli-input"><textarea rows={1} aria-label="问一句" /></div></div>
          </div>
        </div></div>
        <button type="button" className="rail-user" id="rail-fixture" style={{position:'fixed',left:0,bottom:0}}><UserAvatar name="测试员" size={24} fontSize={12} /></button>
        </div>
      );
    }
    window.__画 = (el, 轮们) => { root = createRoot(el); root.render(<ConfigProvider locale={zhCN}><App component={false}><BusinessProvider value={DEFAULT_BUSINESS}><页 轮们={轮们} /></BusinessProvider></App></ConfigProvider>); };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 起 = Date.now() - 20_000;
const 步 = (i: number) => ({ type: "step", id: `tool-${i}`, label: "search_customers(华东)", status: "done", detail: "3 位", at: 起 + 2000 });
const 轮们 = ["t0", "t1", "t2", "t3"].map((id, i) => ({ id, question: `第 ${i} 问`, kind: "ask", at: 起 }));
const 任务们 = {
  "home:t0": { status: "done", startedAt: 起, value: { ms: 8000, text: "好的", steps: [步(0)], answer: { text: "好的", records: [], customers: [], proposals: [] } } },
  "home:t1": { status: "loading", startedAt: 起, value: { steps: [] } },
  "home:t2": { status: "loading", startedAt: 起, value: { steps: [步(0)], text: "" } },
  "home:t3": { status: "error", startedAt: 起, endedAt: 起 + 1000, error: "网络断了", value: { steps: [] } },
};

async function 开(宽: number): Promise<{ page: Page; close: () => Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 宽, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 壳 = `<div class='shell'><nav class='rail'><a class='rail-item on'><span class='anticon'>i</span><b>首页</b></a><a class='rail-item'><span class='anticon'>i</span><b>客户</b></a></nav><aside class='pane pane-chat' id='pc'></aside><main class='main app-content' style='padding:22px 26px'><div class='page-fade' id='root'></div></main></div>`;
  await page.route("http://feishu.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><body style='margin:0'>${壳}</body></html>` }));
  await page.goto("http://feishu.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([轮, 任务]) => { (window as unknown as { __jobs: unknown }).__jobs = 任务; (window as unknown as { __画: (el: Element, t: unknown) => void }).__画(document.getElementById("root")!, 轮); }, [轮们, 任务们] as const);
  await page.locator(".cli-turn").first().waitFor();
  await page.waitForTimeout(50);
  if (errors.length) throw new Error(errors.join("\n"));
  return { page, close: () => ctx.close() };
}

it("两块白卡：同圆角、无描边、卡与卡之间的缝 = 卡与外缘的缝；对话区没有内层描边框；标题栏有分隔线", async () => {
  const { page, close } = await 开(1440);
  try {
    const 量 = (sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { 圆角: c.borderTopLeftRadius, 边: c.borderTopWidth, l: r.left, r: r.right, t: r.top }; });
    const 列表 = await 量("#pc"), 对话 = await 量(".main");
    expect(列表.圆角).toBe("16px");
    expect(对话.圆角).toBe(列表.圆角);
    expect(列表.边).toBe("0px");
    expect(对话.边).toBe("0px");
    expect(Math.abs(对话.l - 列表.r - 10)).toBeLessThanOrEqual(1); // 四道缝都 10（用户 12-25）
    expect(列表.t).toBe(10);
    expect(对话.t).toBe(10);
    expect(await page.evaluate(() => innerWidth - document.querySelector(".main")!.getBoundingClientRect().right)).toBe(10);
    const 内框 = await page.locator(".cli-frame").evaluate((e) => { const c = getComputedStyle(e); return { 边: c.borderTopWidth, 圆角: c.borderTopLeftRadius }; });
    expect(内框).toEqual({ 边: "0px", 圆角: "0px" });
    expect(await page.locator(".cli-head").evaluate((e) => getComputedStyle(e).borderBottomWidth)).toBe("1px");
  } finally { await close(); }
});

it("左栏：导航项 15px，选中加粗；没有「问一下」那条（AI 任务条）", async () => {
  const { page, close } = await 开(1440);
  try {
    const 字 = (sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return { 字号: c.fontSize, 字重: c.fontWeight }; });
    expect(await 字(".rail-item:not(.on) b")).toEqual({ 字号: "15px", 字重: "400" });
    expect(await 字(".rail-item.on b")).toEqual({ 字号: "15px", 字重: "600" });
    expect(await page.locator(".rail-item").first().evaluate((e) => e.getBoundingClientRect().height)).toBe(40);
    expect(await page.locator(".aitasks, .aitask").count()).toBe(0);
  } finally { await close(); }
});

it("左栏（12-07 飞书）：未选中 = 次文字灰，选中 = 主文字黑加粗，悬停变黑；默认宽度收到 192、最长项不换行；导航项没有悬浮提示（title）", async () => {
  const { page, close } = await 开(1440);
  try {
    const 令牌色 = (v: string) => page.evaluate((名) => { const d = document.createElement("div"); d.style.color = `var(${名})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; }, v);
    const 色 = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).color);
    expect(await 色(".rail-item:not(.on)")).toBe(await 令牌色("--text-muted"));
    expect(await 色(".rail-item:not(.on) > .anticon")).toBe(await 令牌色("--text-muted"));
    expect(await 色(".rail-item.on")).toBe(await 令牌色("--ink"));
    expect(await 色(".rail-item.on > .anticon")).toBe(await 令牌色("--ink"));
    await page.locator(".rail-item:not(.on)").first().hover();
    await expect.poll(() => 色(".rail-item:not(.on)")).toBe(await 令牌色("--ink"));
    expect(await page.locator(".rail").evaluate((e) => e.getBoundingClientRect().width)).toBe(192);
    expect(await page.locator(".rail-item").evaluateAll((els) => els.every((e) => e.querySelector("b")!.getBoundingClientRect().height < 24 && !e.hasAttribute("title")))).toBe(true);
  } finally { await close(); }
});

it("头像：助手 X³、你的头像和左栏账号行同源；已读小勾：收到 = 勾，没动静 = 转圈，没发出去 = 叹号；出错提示在助手气泡里", async () => {
  const { page, close } = await 开(1440);
  try {
    expect(await page.locator(".cli-turn").nth(0).locator(".cli-ai-av").innerText()).toBe("X³");
    const 头像 = (sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { 底: c.backgroundColor, 字: e.textContent, 宽: r.width }; });
    const 我 = await 头像(".cli-turn .cli-user .user-avatar"), 左下 = await 头像("#rail-fixture .user-avatar");
    expect(我.底).toBe(左下.底);
    expect(我.字).toBe(左下.字);
    expect(我.宽).toBe(36);
    expect((await 头像(".cli-ai-av")).宽).toBe(36);
    const 勾 = (i: number) => page.locator(".cli-turn").nth(i).locator(".cli-read").getAttribute("class");
    expect(await 勾(0)).toContain("cli-read-ok");
    expect(await 勾(1)).toContain("cli-read-wait");
    expect(await 勾(2)).toContain("cli-read-ok");
    expect(await 勾(3)).toContain("cli-read-fail");
    expect(await page.locator(".cli-turn").nth(3).locator(".cli-ai-bub .ais-error").count()).toBe(1);
    // 气泡：你的话浅蓝、助手浅灰，圆角同白卡
    const 泡 = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).borderTopLeftRadius);
    expect(await 泡(".cli-bubble")).toBe("16px");
    expect(await 泡(".cli-ai-bub")).toBe("16px");
  } finally { await close(); }
});

for (const 宽 of [1024, 1440, 1920]) {
  it(`对话区左右留白占宽度的同一比例（${宽}），消息列与输入框同一条线`, async () => {
    const { page, close } = await 开(宽);
    try {
      const 盒 = (sel: string) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; });
      const 区 = await 盒(".cli-ck"), 列 = await 盒(".cli-log > .cli-turn"), 输 = await 盒(".cli-composer .cli-input");
      const 留 = Math.max(16, 区.w * 0.03);
      expect(Math.abs(列.l - 区.l - 留)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(区.r - 列.r - 留)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(输.l - 列.l)).toBeLessThanOrEqual(1);
      expect(Math.abs(输.r - 列.r)).toBeLessThanOrEqual(1);
    } finally { await close(); }
  });
}

it("助手行（12-08）：头像和「用了 N 秒 · N 步」胶囊不挤（间距 = 用户行头像和气泡的间距 = --s3）、竖直居中对齐；已读勾读完变成功绿，发送中保持灰", async () => {
  const { page, close } = await 开(1440);
  try {
    const 令牌 = (v: string, 属性: string) => page.evaluate(([名, 性]) => { const d = document.createElement("div"); d.style.setProperty(性, `var(${名})`); document.body.appendChild(d); const c = getComputedStyle(d).getPropertyValue(性); d.remove(); return c; }, [v, 属性]);
    const 盒 = (sel: string) => page.locator(".cli-turn").first().locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, mid: (r.top + r.bottom) / 2 }; });
    const 头像 = await 盒(".cli-ai-av"), 胶囊 = await 盒(".ais-hd-b");
    const 间距 = parseFloat(await 令牌("--s3", "width"));
    expect(胶囊.l - 头像.r).toBeGreaterThanOrEqual(间距 - 0.5);
    expect(Math.abs(胶囊.mid - 头像.mid)).toBeLessThanOrEqual(1);
    const 用户 = await 盒(".cli-user > .user-avatar"), 泡 = await 盒(".cli-bubble");
    expect(Math.abs(用户.l - 泡.r - 间距)).toBeLessThanOrEqual(0.5);
    const 勾色 = (i: number) => page.locator(".cli-turn").nth(i).locator(".cli-read").evaluate((e) => getComputedStyle(e).color);
    const 绿 = await 令牌("--sc-ok", "color"), 灰 = await 令牌("--text-muted", "color");
    expect(await 勾色(0)).toBe(绿);
    expect(await 勾色(2)).toBe(绿);
    expect(await 勾色(1)).toBe(灰);
  } finally { await close(); }
});
