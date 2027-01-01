/**
 * 设计语言 HC-1（11-22，首页对话：骨架、头部、列宽、待办、滚动、390 对话栏；依据 现在-首页对话-20261122.md，
 * 用户 11-22 选 C0-A / C1-A / C2-A / C3-A / C5-A / C12-A / C13-A，C5 补「问候、快捷问题、输入框这一组在卡里上下居中」）：
 *   C0 一张纸：页面不滚，框四边一律 24（1024 / 1366 / 1920，中栏开 / 收起）；对话在框里滚
 *   C2 对话列 760：问句气泡、回答、输入框同宽同边，在框里左右居中
 *   C1 框头：标题点了就地改名（回车存、Esc 不改）；列表不在时出「显示对话列表」「新建对话」；⋯ 菜单
 *   C3 顶部待办收成「待办 N」，点开浮层、Esc 收
 *   C12 往上翻出「↓」，下面长新字带蓝点，点了回到最新；刚发那一轮留一框高的空（问句能顶到框顶）
 *   C13 390：对话栏 52 高、钮 44；框铺满、输入框贴视口底；不横滚
 *   C5 还没问（12-25 改版）：框高跟内容走，整个框在这一格里上下居中（1366 / 1024 / 390；有没有顶部待办都量）
 *   HC-5（11-23，P-界面-60，用户选 C）：这一格宽 ≥1340（1920、2560，中栏开 / 收）问过之后右边四张卡不收、和问之前同一个 2:1，
 *     卡栏顶和框顶齐、发第一问卡不变高不横挪；1536 / 1440 / 1366 / 1280 / 1024 照旧收起
 *
 * 外面的结构照 AppShell + HomeChat 驾驶舱那一支摆（HomeChat 连着对话流、路由、背调，单拎出来画不了；同 ent-design-ha-layout.ui.test.ts），
 * 框头、回到最新、问候、输入框底栏、指标卡用真组件
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-hc1", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/projects\/new\/AttachEntry$/, "export default function A(){return null}");
  // T-1092：抽屉下半的本人待办另有用例（ent-home-todo-drawer），这里只量框头和提醒行
  stub(/(^|\/)TodoList$/, "export default function T(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新=(window.__刷新||0)+1},push(u){window.__去=u},prefetch(){}});export const usePathname=()=>'/dashboard';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/(^|\/)chat-threads$/, 补全动作桩("src/actions/chat-threads.ts", "export const 重命名对话=async(id,t)=>{window.__改名=[id,t];if(window.__改名抛)throw new TypeError('Failed to fetch');return window.__改名失败?{ok:false,error:'x'}:{ok:true}};"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

/** 固定基准：纪元后第 10 天 12:00（北京）；页面时钟和造的时刻都从它算 */
const 基 = (9 * 24 + 4) * 3_600_000;

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import ChatHead from '@/app/(app)/dashboard/ChatHead';
    import ToLatest, { useToLatestKey } from '@/app/(app)/dashboard/ToLatest';
    import Welcome from '@/app/(app)/dashboard/Welcome';
    import { ComposerFoot, SendKey } from '@/app/(app)/dashboard/ComposerParts';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    import AwaitAssignTodo from '@/app/(app)/leads/AwaitAssignTodo';
    import ReplyDueTodo from '@/app/(app)/dashboard/ReplyDueTodo';
    import AssignEtaLine from '@/app/(app)/dashboard/AssignEtaLine';
    import { 今天两组 } from '@/app/(app)/dashboard/home-todo-text';
    import { configureBrowserBusinessTimeZone } from '@/lib/business-clock';
    configureBrowserBusinessTimeZone('Asia/Shanghai');
    const 基 = ${基};
    const 长 = '某某超长贸易进出口有限公司'.repeat(4);
    const 卡数 = { "month-new": 591, key: 123, "no-follow": 4802, "due-soon": 0 };
    const 示例们 = [
      { label: "今天该跟谁", question: "今天该跟谁", kind: "fill" },
      { label: "帮我记一条：…", question: "帮我记一条：", kind: "fill" },
      { label: "哪些项目 3 天内回公海", question: "我手上哪些项目 3 天内回公海", kind: "fill" },
    ];
    const 待办们 = (n) => n ? <>
      <AwaitAssignTodo 数据={{ 条数: 128, 最早: '11-22 09:30', 最早At: new Date(基).toISOString() }} />
      <ReplyDueTodo 数据={{ 条数: window.__长时段 ? 1 : 8, 超时: window.__长时段 ? 0 : 3, 最早: { projectId: 'p2', name: 长, 时: '11-22 21:00 – 22:00', 始: window.__长时段 ? new Date(基 - 3 * 864e5).toISOString() : new Date(基).toISOString(), 终: window.__长时段 ? new Date(基 + 3 * 864e5).toISOString() : new Date(基).toISOString(), 超时: true } }} />
      {n > 2 && <AssignEtaLine 轮到={{ 数: 12, 待补: 0, 放弃待补: 0 }} />}
      {null}
    </> : null;
    const 输入框 = (空) => (
      <div className={'cli-composer' + (空 ? '' : ' cli-composer-sticky')}>
        <div className="cli-input cli-input-rich">
          <textarea rows={1} defaultValue="" aria-label="问一句" />
          <div className="cli-bar2"><div className="cli-bar2-l" /><div className="cli-bar2-r"><SendKey 在跑={false} onStop={() => {}} canSend={false} on发={() => {}} /></div></div>
        </div>
        <ComposerFoot 摆建议={空} suggestions={示例们} suggIdx={-1} 空={空} 在跑={false} 背调模式={false} 背调价={null} AI已用完={false} on问={() => {}} />
      </div>
    );
    // 问过后抽屉的内容和件数（T-1690）：行和件数出自同一份数据，件数走页面同一个 今天两组；「快轮到」照 HomeChat 放在不计数的「另」
    const 抽屉内容 = (n) => {
      if (!n) return undefined;
      const 待分配 = { 条数: 128, 最早: '11-22 09:30', 最早At: new Date(基).toISOString() };
      const 客户 = { 条数: window.__长时段 ? 1 : 8, 超时: window.__长时段 ? 0 : 1, 最早: { projectId: 'p2', name: 长, 时: '11-22 21:00 – 22:00', 始: window.__长时段 ? new Date(基 - 3 * 864e5).toISOString() : new Date(基).toISOString(), 终: window.__长时段 ? new Date(基 + 3 * 864e5).toISOString() : new Date(基).toISOString(), 超时: true } };
      const 两组 = 今天两组({ 删除: 0, 划转: 0, 共享: 0, 放弃: 0, 待分配, 主题: null, 客户, 复核: 0, 超上限: 0 });
      const 件 = (们) => 们.reduce((s, x) => s + x.数, 0);
      return { 定数: 件(两组.定), 办数: 件(两组.办), 办: <><AwaitAssignTodo 数据={待分配} /><ReplyDueTodo 数据={客户} /></>, 另: n > 2 ? <AssignEtaLine 轮到={{ 数: 12, 待补: 0, 放弃待补: 0 }} /> : undefined };
    };
    function 问过({ 轮数, 待办, 新, 对话 }) {
      // 照 HomeChat：key 按这一屏装着的对话 id 换，认领（空 → 真 id、刚发的还在）不换
      const 键 = useToLatestKey(对话 === undefined ? 'c1' : 对话, !!新);
      const 轮们 = Array.from({ length: 轮数 }, (_, i) => i);
      return (
        <div className="cli cli-paper"><div className="cli-ck"><div className="cli-ck-g">
          <div className="cli-col cli-frame">
            <ChatHead 标题="今天该跟谁" 对话id="c1" 能改 抽屉={抽屉内容(待办)} />
            <div className="cli-log">
              {轮们.map((i) => (
                <div key={i} className={'cli-turn' + (新 && i === 轮数 - 1 ? ' cli-turn-new' : '')} data-i={i}>
                  <div className="cli-user"><div className="cli-bubble">{'问题 ' + i + (i % 2 ? '：' + 长 : '')}</div></div>
                  <div className="cli-a">{('回答第 ' + i + ' 轮。' + 长 + '。').repeat(i % 3 + 1)}</div>
                </div>
              ))}
              <div />
            </div>
            <ToLatest key={键} 刚发={!!新} />
            {输入框(false)}
          </div>
        </div></div></div>
      );
    }
    function 没问({ 待办 }) {
      return (
        <div className="cli cli-empty"><div className="cli-ck"><div className="cli-ck-g">
          <div className="cli-col cli-frame">
            {待办们(待办)}
            <Welcome userName="测试员" context="" 欢迎="欢迎使用 测试产品" />
            {输入框(true)}
            <HomeCards 数={卡数} />
          </div>
        </div></div></div>
      );
    }
    let root;
    window.__画 = (el, 样, o) => { root = createRoot(el); root.render(<ConfigProvider locale={zhCN}><App component={false}>{样 === '问过' ? <问过 {...o} /> : <没问 {...o} />}</App></ConfigProvider>); };
    window.__重画 = (样, o) => root.render(<ConfigProvider locale={zhCN}><App component={false}>{样 === '问过' ? <问过 {...o} /> : <没问 {...o} />}</App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 开参 = { 宽: number; 高?: number; 样?: "问过" | "没问"; 轮数?: number; 待办?: number; 新?: boolean; 收列表?: boolean; 长时段?: boolean };
async function 开(o: 开参): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: o.宽, height: o.高 ?? 900 }, reducedMotion: "reduce", timezoneId: "Europe/London" });
  await page.clock.setFixedTime(基);
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const 手机 = o.宽 < 768;
  // 照 AppShell：电脑 = 左栏 220 + 中栏 232（开着、够宽时）+ main（内边距 22 / 26，里面一层换页框 .page-fade）；手机 = 顶栏 48 + Content，里面同样一层 .page-fade（跳转优化 PR-A 起两边都是 NavProgress.tsx 的 PageFade）
  const 中栏 = !手机 && !o.收列表 && o.宽 >= 220 + 232 + 640;
  const 壳 = 手机
    ? `<section class='ant-layout' style='min-height:100vh;display:flex;flex-direction:column'><header style='height:48px;flex:none;border-bottom:1px solid #eee'></header><main class='app-content' style='padding:22px 26px'><div class='page-fade' id='root'></div></main></section>`
    : `<div class='shell'><nav style='width:220px;flex:none'></nav>${中栏 ? "<aside class='pane' style='width:232px'></aside>" : ""}<main class='main app-content' style='padding:22px 26px'><div class='page-fade' id='root' style='max-width:1720px;margin:0 auto'></div></main></div>`;
  await page.route("http://hc1.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><body style='margin:0'>${壳}</body></html>` }));
  await page.goto("http://hc1.test/dashboard");
  if (o.收列表) await page.evaluate(() => localStorage.setItem("pane.chat.collapsed", "true"));
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  if (o.长时段) await page.evaluate(() => { (window as unknown as { __长时段: boolean }).__长时段 = true; });
  await page.evaluate(([样, opt]) => (window as unknown as { __画: (el: Element, s: string, o: unknown) => void }).__画(document.getElementById("root")!, 样 as string, opt), [o.样 ?? "问过", { 轮数: o.轮数 ?? 12, 待办: o.待办 ?? 2, 新: o.新 ?? false }] as const);
  await page.locator(".cli-frame .cli-input").waitFor();
  await page.waitForTimeout(50);
  if (errors.length) throw new Error(errors.join("\n"));
  return { page, errors };
}
const 盒 = (page: Page, sel: string, 末 = false) => (末 ? page.locator(sel).last() : page.locator(sel).first()).evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, w: r.width, h: r.height }; });
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const 不整页滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);

// 第三项（12-07 改）：原 HC-5「格宽 ≥1340 卡不收」作废，下面 留卡 一列全是 false——任何宽度问过之后右边四张卡都收起。格宽 = 视口 − 左栏 220 −（中栏开着 232）− 四边 48，正文上限 1720：
// 1920 开 1420 / 收 1652、2560 开收都 1720 → 留卡；1536 开 1036 / 收 1268、1440 开 940 / 收 1172、1366、1280、1024 → 收起
for (const [宽, 收, 留卡] of [[1366, false, false], [1366, true, false], [1024, false, false], [1920, false, false], [1920, true, false], [1280, false, false],
  [2560, false, false], [2560, true, false], [1536, false, false], [1536, true, false], [1440, false, false], [1440, true, false]] as const) {
  it(`C0 / C2 / HC-5（${宽}${收 ? "，中栏收起" : ""}，长对话）：页面不滚、四边 24、对话在框里滚；对话列 ≤760 居中，气泡 / 回答 / 输入框同边；${留卡 ? "格宽 ≥1340 右边四张卡照摆" : "卡收起、框铺满"}`, async () => {
    const { page, errors } = await 开({ 宽, 收列表: 收, 轮数: 14 });
    try {
      expect(await 不横滚(page)).toBe(true);
      expect(await 不整页滚(page)).toBe(true);
      const 框 = await 盒(page, ".cli-frame");
      const 主 = await 盒(page, ".main");
      const 格 = await 盒(page, ".cli-ck");
      // 12-07：问过之后卡栏一律收起（不再看格宽），框铺满整格
      if (!留卡) expect(Math.abs(框.w - 格.w)).toBeLessThanOrEqual(1);
      expect(await page.locator(".home-cards").isVisible()).toBe(留卡);
      // 四边一律 24（main 的内容盒到框；留卡时右边量到卡栏）。2560 正文到 1720 上限、整块在 main 里居中：左右各 24 + 多出来的一半
      const 右沿 = 留卡 ? (await 盒(page, ".home-cards")).r : 框.r;
      const 边 = 24 + Math.max(0, (主.w - 48 - 1720) / 2);
      expect(Math.abs(框.t - 主.t - 24)).toBeLessThanOrEqual(1);
      expect(Math.abs(主.b - 框.b - 24)).toBeLessThanOrEqual(1);
      expect(Math.abs(框.l - 主.l - 边)).toBeLessThanOrEqual(1);
      expect(Math.abs(主.r - 右沿 - 边)).toBeLessThanOrEqual(1);
      if (留卡) {
        // 和问之前同一个 2:1：框右边 = 卡栏左边 − 24；卡栏顶和框顶齐，四张卡照内容高、不拉满
        const 卡 = await 盒(page, ".home-cards");
        expect(Math.abs(卡.l - 框.r - 24)).toBeLessThanOrEqual(1);
        expect(Math.abs(框.w - (格.w - 24) * 2 / 3)).toBeLessThanOrEqual(1);
        expect(Math.abs(卡.t - 框.t)).toBeLessThanOrEqual(1);
        expect(卡.h).toBeLessThan(框.h);
        expect(await page.locator(".home-cards > .home-card").count()).toBe(4);
      }
      // 框头 48，框外没有那颗飘着的列表开关
      expect((await 盒(page, ".cli-head")).h).toBe(48);
      // 对话在框里滚
      const log = await page.locator(".cli-log").evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight, oy: getComputedStyle(e).overflowY }));
      expect(log.oy).toBe("scroll"); // 写死：Safari 只写 scrollbar-gutter 不留槽，左右就不一样宽
      expect(log.sh).toBeGreaterThan(log.ch);
      // 一打开落在最底下
      expect(await page.locator(".cli-log").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(2);
      // 输入框贴框底（框底留 24）
      const 输 = await 盒(page, ".cli-frame .cli-input");
      expect(输.b).toBeLessThan(框.b);
      // 对话列：宽 ≤760、在框里左右居中；问句气泡右边 = 回答列右边 = 输入框右边；回答左边 = 输入框左边
      const 列 = await 盒(page, ".cli-log > .cli-turn", true);
      // 12-07 飞书：不再封顶 760，左右留白按对话区宽度的 3%（最小 16）等比，消息列和输入框同宽同线
      const 留白 = Math.max(16, (await 盒(page, ".cli-ck")).w * 0.03);
      expect(Math.abs(列.l - 框.l - 留白)).toBeLessThanOrEqual(1.5);
      expect(Math.abs((列.l - 框.l) - (框.r - 列.r))).toBeLessThanOrEqual(1);
      const 泡 = await 盒(page, ".cli-log > .cli-turn .cli-user", true);
      expect(Math.abs(泡.r - 列.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(输.r - 列.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(输.l - 列.l)).toBeLessThanOrEqual(1);
      // 中栏不在（收起 / 太窄成抽屉）才出「显示对话列表」「新建对话」
      const 列表不在 = 收 || 宽 < 220 + 232 + 640;
      expect(await page.getByRole("button", { name: "显示对话列表" }).count()).toBe(列表不在 ? 1 : 0);
      expect(await page.getByRole("button", { name: "新建对话" }).count()).toBe(列表不在 ? 1 : 0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const 收 of [false, true]) {
  it(`HC-5（1920×950${收 ? "，中栏收起" : ""}）：没问时四个数照内容高、在框里输入框下面；发第一问后卡栏收起、框铺满格，页面不横滚`, async () => {
    const { page, errors } = await 开({ 宽: 1920, 高: 950, 收列表: 收, 样: "没问", 待办: 0 });
    try {
      const 量卡 = () => page.locator(".home-cards").evaluate((e) => {
        const r = e.getBoundingClientRect(), 框 = document.querySelector(".cli-frame")!.getBoundingClientRect();
        return { t: r.top, 框t: 框.top, 框w: 框.width, 可见: getComputedStyle(e).display !== "none", 高们: [...e.children].map((c) => Math.round(c.getBoundingClientRect().height)) };
      });
      const 前 = await 量卡();
      expect(前.可见).toBe(true);
      expect(前.高们).toHaveLength(4);
      for (const h of 前.高们) expect(h).toBeGreaterThan(0);
      // 12-25 用户定首页甲：问候 → 输入框 → 快捷问淡字 → 最下面一行小字数字
      expect((await 盒(page, ".cli-frame .cli-input")).t).toBeGreaterThanOrEqual((await 盒(page, ".cli-welcome-t")).b);
      expect(前.t).toBeGreaterThanOrEqual((await 盒(page, ".cli-frame .cli-welcome-q")).b);
      await page.evaluate(() => (window as unknown as { __重画: (s: string, o: unknown) => void }).__重画("问过", { 轮数: 1, 待办: 0, 新: true }));
      await page.locator(".cli-paper").waitFor();
      await page.waitForTimeout(50);
      // 12-07：开聊后右侧 4 张指标卡隐藏（display:none），框占满整格
      expect(await page.locator(".home-cards").isVisible()).toBe(false);
      // 问过之后数字那一行不摆，框宽直接量框
      const 格 = await 盒(page, ".cli-ck");
      expect(Math.abs((await 盒(page, ".cli-frame")).w - 格.w)).toBeLessThanOrEqual(1);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("C1：标题点了就地改名（回车存、Esc 不改）；⋯ 菜单有重命名 / 删除这段对话；新建对话回到 /dashboard", async () => {
  const { page, errors } = await 开({ 宽: 1366, 收列表: true });
  try {
    const 题 = page.locator(".cli-head-t");
    expect(await 题.textContent()).toBe("今天该跟谁");
    await 题.click();
    const 框 = page.locator(".cli-head-in");
    expect(await 框.evaluate((e) => document.activeElement === e)).toBe(true);
    await 框.fill("华东展具回电");
    await 框.press("Enter");
    await page.waitForFunction(() => (window as unknown as { __改名?: unknown }).__改名 != null);
    expect(await page.evaluate(() => (window as unknown as { __改名: unknown }).__改名)).toEqual(["c1", "华东展具回电"]);
    expect(await 题.textContent()).toBe("华东展具回电");
    // Esc 不改
    await 题.click();
    await page.locator(".cli-head-in").fill("不要这个");
    await page.locator(".cli-head-in").press("Escape");
    expect(await page.locator(".cli-head-t").textContent()).toBe("华东展具回电");
    // 改名框和标题同一行、不撑高框头
    expect((await 盒(page, ".cli-head")).h).toBe(48);
    // ⋯ 菜单
    await page.getByRole("button", { name: "这段对话的操作" }).click();
    await page.getByRole("menuitem", { name: /重命名/ }).waitFor();
    expect(await page.getByRole("menuitem", { name: /删除这段对话/ }).count()).toBe(1);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "新建对话" }).click();
    expect(await page.evaluate(() => (window as unknown as { __去: string }).__去)).toBe("/dashboard");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C1（改名失败）：「改不了这条对话」不一直挂着——鼠标移开就收，不动也 3 秒后自己收", async () => {
  const { page, errors } = await 开({ 宽: 1366, 收列表: true });
  try {
    await page.evaluate(() => { (window as unknown as { __改名失败: boolean }).__改名失败 = true; });
    const 提示 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden)", { hasText: "改不了这条对话" });
    // 用 element.click() 进改名：鼠标不挪到标题上，免得「移开」那一下抢先把提示收了
    const 改一下 = async (名: string) => {
      await page.mouse.move(5, 600);
      await page.locator(".cli-head-t").evaluate((e) => (e as HTMLElement).click());
      await page.locator(".cli-head-in").fill(名);
      await page.locator(".cli-head-in").press("Enter");
      await 提示.waitFor();
      expect(await page.locator(".cli-head-t").textContent()).toBe("今天该跟谁");
    };
    // 鼠标移开就收（远早于 3 秒）
    await 改一下("改名一");
    await page.locator(".cli-head-t").hover();
    await page.mouse.move(5, 600);
    await expect.poll(() => 提示.count(), { timeout: 1500 }).toBe(0);
    // 不动：3 秒后自己收
    await 改一下("改名二");
    await page.waitForTimeout(2000);
    expect(await 提示.count()).toBe(1);
    await expect.poll(() => 提示.count(), { timeout: 2500 }).toBe(0);
    // 断网（重命名对话 直接抛错、不是回 ok:false）：同样回退到原名、出提示（3703 补点）
    await page.evaluate(() => { const w = window as unknown as { __改名失败: boolean; __改名抛: boolean }; w.__改名失败 = false; w.__改名抛 = true; });
    await 改一下("断网时改的名");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C3：顶部待办收成「待办 N」（N = 两组件数合计，状态行不计数），点开抽屉每行原样，Esc / 点外面收；没有待办不出钮", async () => {
  const { page, errors } = await 开({ 宽: 1366, 待办: 3 });
  try {
    // 待办行不再挂在对话上面
    expect(await page.locator(".cli-log .home-cth-todo").count()).toBe(0);
    const 钮 = page.locator(".cli-head-chip");
    // 件数合计：待分配 128 + 待回复客户 8；「快轮到」是状态行、不计数（T-1690）
    expect(await 钮.textContent()).toBe("待办 136");
    expect(await page.locator(".cli-head-pop").isVisible()).toBe(false);
    await 钮.click();
    expect(await page.locator(".cli-head-pop").isVisible()).toBe(true);
    expect(await page.locator(".cli-head-pop .home-cth-todo, .cli-head-pop .sc-status").count()).toBe(3);
    // 浮层在框里、不出视口右边（T-1092 改成右侧抽屉：先等滑完再量）
    await expect.poll(async () => (await 盒(page, ".cli-head-pop")).r).toBeLessThanOrEqual(1366);
    await page.locator(".home-todo-drawer .ant-drawer-close").focus();
    await page.keyboard.press("Escape");
    await expect.poll(() => page.locator(".cli-head-pop").isVisible()).toBe(false);
    await 钮.click();
    // 点外面 = 点抽屉的蒙层
    await page.locator(".home-todo-drawer .ant-drawer-mask").click({ position: { x: 10, y: 10 } });
    await expect.poll(() => page.locator(".cli-head-pop").isVisible()).toBe(false);
    // 没有待办：钮不出
    await page.evaluate(() => (window as unknown as { __重画: (s: string, o: unknown) => void }).__重画("问过", { 轮数: 12, 待办: 0 }));
    await page.waitForTimeout(50);
    expect(await page.locator(".cli-head-chip").isVisible()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C3（390）：点「待办 N」，抽屉全屏、提醒条左右各离边 16，不出屏", async () => {
  const { page, errors } = await 开({ 宽: 390, 高: 844, 待办: 2 });
  try {
    await page.locator(".cli-head-chip").click();
    // 抽屉整块是一份名单：不套白卡，提醒条和下面行的底色块一样离边 16
    await expect.poll(async () => Math.round((await 盒(page, ".cli-head-pop .home-cth-todo")).l)).toBe(16);
    const 块 = await 盒(page, ".home-todo-drawer .kit-mod-list");
    expect([Math.round(块.l), Math.round(390 - 块.r)], JSON.stringify(块)).toEqual([16, 16]);
    const 层 = await 盒(page, ".cli-head-pop");
    expect(层.l, JSON.stringify(层)).toBeGreaterThanOrEqual(0);
    expect(层.r, JSON.stringify(层)).toBeLessThanOrEqual(390);
    for (const 行 of await page.locator(".cli-head-pop .home-cth-todo").all()) {
      const r = await 行.evaluate((e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right }; });
      expect(Math.abs(r.l - 16), JSON.stringify(r)).toBeLessThanOrEqual(1);
      expect(Math.abs(390 - r.r - 16), JSON.stringify(r)).toBeLessThanOrEqual(1);
    }
expect(await page.locator(".cli-head-pop .home-cth-todo").count()).toBe(2);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C3（390，标题短 + 跨天的指定回复时段）：浮层里不折行的时间串整段摆得下，浮层不横滚、每格不出行右边（3703 补点）", async () => {
  const { page, errors } = await 开({ 宽: 390, 高: 844, 待办: 2, 长时段: true });
  try {
    await page.locator(".cli-head-chip").click();
    const 时 = await page.locator(".cli-head-pop .home-cth-todo-time", { hasText: "指定回复" }).evaluate((e) => ({ t: e.textContent, w: e.getBoundingClientRect().width }));
    expect(时.t).toMatch(/^指定回复 .+ – .+/);
    // 12-07 方案 C：≤480 灰字说明（含这段时间串）不摆在行里，整句进 ⓘ——行里不再有 249 宽的不折行串，浮层自然不横滚；整句要在 ⓘ 里读得到
    expect(时.w, "手机上说明收进 ⓘ，行里的时间串不占宽").toBe(0);
    const 说明 = await page.locator(".cli-head-pop .home-cth-todo", { has: page.locator(".home-cth-todo-time", { hasText: "指定回复" }) }).locator(".sc-info").getAttribute("aria-label");
    expect(说明, "时间串整句在 ⓘ 里").toContain((时.t ?? "").trim());
    const 层 = await page.locator(".cli-head-pop").evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    expect(层.sw, JSON.stringify(层)).toBeLessThanOrEqual(层.cw);
    const 越界 = await page.locator(".cli-head-pop .home-cth-todo").evaluateAll((rows) => rows.flatMap((row) => {
      const R = row.getBoundingClientRect();
      return [...row.querySelectorAll<HTMLElement>(".home-cth-todo-s, .home-cth-todo-time, .home-cth-todo-a")]
        .map((x) => ({ c: x.className, r: Math.round(x.getBoundingClientRect().right), 行右: Math.round(R.right) }))
        .filter((x) => x.r > x.行右 + 1);
    }));
    expect(越界).toEqual([]);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C12：往上翻出「↓」，下面长新字带蓝点，点了回到最新；框头滚过顶才出下沿线；刚发那一轮留一框高的空", async () => {
  const { page, errors } = await 开({ 宽: 1366, 轮数: 14 });
  try {
    const 钮 = page.locator(".cli-latest-b");
    expect(await 钮.isVisible()).toBe(false);
    expect(await page.locator(".cli-frame").getAttribute("data-scrolled")).toBe("");
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    expect(await 钮.isVisible()).toBe(true);
    expect(await page.locator(".cli-frame").getAttribute("data-scrolled")).toBeNull();
    // 钮在输入框上方、框里左右居中
    const b = await 盒(page, ".cli-latest-b"), 输 = await 盒(page, ".cli-frame .cli-input"), 框 = await 盒(page, ".cli-frame");
    expect(b.b).toBeLessThanOrEqual(输.t);
    expect(Math.abs((b.l + b.r) / 2 - (框.l + 框.r) / 2)).toBeLessThanOrEqual(1);
    expect(await 钮.evaluate((e) => e.classList.contains("has-new"))).toBe(false);
    // 步骤条上的秒数、回答时间那行在变不算新内容（#410：还在查数据、正文没出字蓝点就亮了）
    await page.locator(".cli-log .cli-turn").last().evaluate((t) => {
      const 条 = document.createElement("div"); 条.className = "ais"; 条.innerHTML = "<span class='ais-t'>查数据 · 1 秒</span>";
      const 时 = document.createElement("span"); 时.className = "cli-bar-t"; 时.textContent = "刚刚";
      t.append(条, 时);
    });
    await page.waitForTimeout(50);
    // 上面插进去那一下本身算新结构：先回到底再翻上去，清掉
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    expect(await 钮.evaluate((e) => e.classList.contains("has-new"))).toBe(false);
    for (const n of [2, 3, 4]) {
      await page.locator(".cli-log .ais .ais-t").evaluate((e, n) => { e.firstChild!.textContent = "查数据 · " + n + " 秒"; }, n);
      await page.locator(".cli-log .cli-bar-t").evaluate((e, n) => { e.textContent = n + " 秒前"; }, n);
      await page.waitForTimeout(30);
    }
    expect(await 钮.evaluate((e) => e.classList.contains("has-new"))).toBe(false);
    await page.locator(".cli-log .cli-a").last().evaluate((e) => { e.append(" 又出了几个字"); });
    await page.waitForTimeout(50);
    expect(await 钮.evaluate((e) => e.classList.contains("has-new"))).toBe(true);
    await 钮.click();
    await page.waitForFunction(() => { const e = document.querySelector(".cli-log")!; return e.scrollHeight - e.scrollTop - e.clientHeight < 2; });
    await page.waitForTimeout(50);
    expect(await 钮.isVisible()).toBe(false);
    // 刚发那一轮：至少一框高（减底边留白），问句能顶到框顶
    await page.evaluate(() => (window as unknown as { __重画: (s: string, o: unknown) => void }).__重画("问过", { 轮数: 3, 待办: 2, 新: true }));
    await page.waitForTimeout(50);
    const [新轮, 框高] = await page.locator(".cli-log").evaluate((e) => [(e.querySelector(".cli-turn-new") as HTMLElement).offsetHeight, e.clientHeight]);
    expect(新轮 + 16).toBeGreaterThanOrEqual(框高 - 1);
    await page.locator(".cli-log").evaluate((e) => { const t = e.querySelector(".cli-turn-new") as HTMLElement; e.scrollTop = t.offsetTop; });
    const 顶差 = await page.locator(".cli-log").evaluate((e) => (e.querySelector(".cli-turn-new") as HTMLElement).getBoundingClientRect().top - e.getBoundingClientRect().top);
    expect(Math.abs(顶差)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

type 画参 = { 轮数: number; 待办?: number; 新?: boolean; 对话?: string | null };
const 重画 = (page: Page, o: 画参) => page.evaluate((o) => (window as unknown as { __重画: (s: string, o: unknown) => void }).__重画("问过", { 待办: 2, ...o }), o);
const 离底 = (page: Page) => page.locator(".cli-log").evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight);
const 钮态 = (page: Page) => page.locator(".cli-latest-b").evaluate((e) => ({ 露: !(e as HTMLButtonElement).hidden, 蓝点: e.classList.contains("has-new") }));

for (const [宽, 高] of [[1366, 900], [390, 844]] as const) {
  it(`C12（${宽}，换对话）：列表里先点短的、再点长的——内容后到、后长高，都落到最底；不出「↓」、不带蓝点（3703 实操 #410）`, async () => {
    const { page, errors } = await 开({ 宽, 高, 轮数: 14 });
    try {
      expect(await 离底(page)).toBeLessThan(2);
      // 1) 长 → 短（ToLatest 换 key 重挂，内容同一次提交到）
      await 重画(page, { 轮数: 2, 对话: "短" });
      await page.waitForTimeout(80);
      expect(await 离底(page)).toBeLessThan(2);
      expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
      // 2) 短 → 长，内容异步到：先在旧（短）内容上重挂，过一会儿长内容才装进来（库里读回来）
      await 重画(page, { 轮数: 2, 对话: "长" });
      await page.waitForTimeout(80);
      await 重画(page, { 轮数: 16, 对话: "长" });
      await page.waitForTimeout(80);
      expect(await 离底(page), "长内容到了要落到最底").toBeLessThan(2);
      expect(await page.locator(".cli-log").evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
      expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
      // 3) 再后来某一轮自己长高（表格 / 卡片排版后变高，没有 DOM 结构变化，只有 ResizeObserver 看得见）
      await page.locator(".cli-log .cli-a").last().evaluate((e) => { (e as HTMLElement).style.paddingBottom = "700px"; });
      await page.waitForTimeout(80);
      expect(await 离底(page), "后长高的也跟着落底").toBeLessThan(2);
      expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
      // 4) 长 → 另一段长：上一段停在中间（往上翻着、钮亮着），换过去照样落底、钮收
      await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 300; e.dispatchEvent(new Event("scroll")); });
      await page.waitForTimeout(50);
      expect((await 钮态(page)).露).toBe(true);
      await 重画(page, { 轮数: 12, 对话: "又一段" });
      await page.waitForTimeout(80);
      expect(await 离底(page)).toBeLessThan(2);
      expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("C12（换对话，不回归）：刚发的问句仍顶到框顶离顶 14、回答长高不被落底拽走；换过去后往上翻 / 在框里按了键，流式回答不拽回底部、往上翻着照旧亮蓝点", async () => {
  const { page, errors } = await 开({ 宽: 1366, 轮数: 14 });
  try {
    const 顶到新轮 = () => page.locator(".cli-log").evaluate((e) => { const t = e.querySelector(".cli-turn-new") as HTMLElement; e.scrollTop = t.offsetTop; e.dispatchEvent(new Event("scroll")); });
    const 新轮离顶 = () => page.locator(".cli-log").evaluate((e) => {
      const L = e.getBoundingClientRect().top;
      const t = e.querySelector(".cli-turn-new") as HTMLElement;
      // `|| 0`：-0 和 0 在 toEqual 里不等（亚像素四舍五入出 -0）
      return { 轮: Math.round(t.getBoundingClientRect().top - L) || 0, 问: Math.round(t.querySelector(".cli-user")!.getBoundingClientRect().top - L) || 0 };
    });
    // a) 换到一段、挂上时就是刚发（新一轮带 cli-turn-new，TurnView 把它顶到框顶）：回答长出来不落底
    await 重画(page, { 轮数: 4, 对话: "刚发", 新: true });
    await page.waitForTimeout(80);
    await 顶到新轮();
    await page.locator(".cli-log .cli-turn-new .cli-a").evaluate((e) => { e.append(" 流出来的字".repeat(40)); (e as HTMLElement).style.paddingBottom = "1500px"; });
    await page.waitForTimeout(80);
    expect(await 新轮离顶()).toEqual({ 轮: 0, 问: 14 });
    // b) 打开一段（还在贴底）、什么都没动就发了一问：刚发那一刻起不再贴底
    await 重画(page, { 轮数: 10, 对话: "再发" });
    await page.waitForTimeout(80);
    expect(await 离底(page)).toBeLessThan(2);
    await 重画(page, { 轮数: 11, 对话: "再发", 新: true });
    await page.waitForTimeout(80);
    await 顶到新轮();
    await page.locator(".cli-log .cli-turn-new .cli-a").evaluate((e) => { e.append(" 流出来的字".repeat(40)); (e as HTMLElement).style.paddingBottom = "1500px"; });
    await page.waitForTimeout(80);
    expect(await 新轮离顶()).toEqual({ 轮: 0, 问: 14 });
    // c) 换过去之后人往上翻：流式回答不拽回底部，钮亮、下面出字带蓝点（原行为）
    await 重画(page, { 轮数: 12, 对话: "翻上去" });
    await page.waitForTimeout(80);
    expect(await 离底(page)).toBeLessThan(2);
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    await page.locator(".cli-log .cli-a").last().evaluate((e) => { e.append(" 又出了几个字"); (e as HTMLElement).style.paddingBottom = "400px"; });
    await page.waitForTimeout(80);
    expect(await page.locator(".cli-log").evaluate((e) => e.scrollTop)).toBe(0);
    expect(await 钮态(page)).toEqual({ 露: true, 蓝点: true });
    // d) 换过去之后人在框里按了键（输入框里打字 / 回车发问、重试）：还在底上也不再跟着往下拽
    await 重画(page, { 轮数: 12, 对话: "按了键" });
    await page.waitForTimeout(80);
    expect(await 离底(page)).toBeLessThan(2);
    await page.locator(".cli-frame textarea").press("a");
    const 前 = await page.locator(".cli-log").evaluate((e) => e.scrollTop);
    await page.locator(".cli-log .cli-a").last().evaluate((e) => { e.append(" 流出来的字"); (e as HTMLElement).style.paddingBottom = "900px"; });
    await page.waitForTimeout(80);
    expect(await page.locator(".cli-log").evaluate((e) => e.scrollTop)).toBe(前);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C12（新对话认领）：欢迎页问第一问、回答超出一框、往上翻着带蓝点，答完认领成新对话（id 空 → 真 id）——「↓」和蓝点原样留着；还没认领就点列表另一段照样落底（HC-1 3703 补点）", async () => {
  const { page, errors } = await 开({ 宽: 1366, 轮数: 2 });
  try {
    // 一屏新对话：对话 id 还是空，刚发的那一问在屏上
    await 重画(page, { 轮数: 2, 对话: null, 新: true });
    await page.waitForTimeout(80);
    // 回答流出来、超出一框；人往上翻着看，下面又出字 → 钮亮、带蓝点
    await page.locator(".cli-log .cli-turn-new .cli-a").evaluate((e) => { e.append(" 流出来的字".repeat(60)); (e as HTMLElement).style.paddingBottom = "1200px"; });
    await page.waitForTimeout(50);
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 100; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    await page.locator(".cli-log .cli-turn-new .cli-a").evaluate((e) => { e.append(" 答完了"); });
    await page.waitForTimeout(50);
    expect(await 钮态(page)).toEqual({ 露: true, 蓝点: true });
    const 前 = await page.locator(".cli-log").evaluate((e) => e.scrollTop);
    // 答完落库、认领上 id：不重挂，钮和蓝点照旧、位置不动
    await 重画(page, { 轮数: 2, 对话: "认领的", 新: true });
    await page.waitForTimeout(80);
    expect(await 钮态(page)).toEqual({ 露: true, 蓝点: true });
    expect(await page.locator(".cli-log").evaluate((e) => e.scrollTop)).toBe(前);
    // 之后在这段里换到别的对话：照样重挂落底
    await 重画(page, { 轮数: 12, 对话: "别的" });
    await page.waitForTimeout(80);
    expect(await 离底(page)).toBeLessThan(2);
    expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
    // 新起一屏又问了一问、还没认领（刚发的在屏上），就点列表里另一段：那几轮整个换掉、刚发的不在了 → 照样算换对话、落底
    await 重画(page, { 轮数: 2, 对话: null, 新: true });
    await page.waitForTimeout(80);
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    await 重画(page, { 轮数: 14, 对话: "列表里另一段" });
    await page.waitForTimeout(80);
    expect(await 离底(page)).toBeLessThan(2);
    expect(await 钮态(page)).toEqual({ 露: false, 蓝点: false });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C13（390，触屏点击区）：框头标题改名钮、「待办 N」、「↓ 回到最新」点击区 ≥ 44（--hit-touch）；外观不变；1366 不撑", async () => {
  const 量 = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
    // 以中心为准 44 见方（±21.5）的四角、四边中点都要点得中它
    const 点 = [-21.5, 0, 21.5].flatMap((dx) => [-21.5, 0, 21.5].map((dy) => [cx + dx, cy + dy]));
    const 没中 = 点.filter(([x, y]) => document.elementFromPoint(x, y)?.closest("button") !== el).map(([x, y]) => [Math.round(x - cx), Math.round(y - cy)]);
    return { w: Math.round(r.width), h: Math.round(r.height), 没中 };
  });
  const { page, errors } = await 开({ 宽: 390, 高: 844, 轮数: 10, 待办: 2 });
  try {
    await page.locator(".cli-log").evaluate((e) => { e.scrollTop = 0; e.dispatchEvent(new Event("scroll")); });
    await page.waitForTimeout(50);
    const 标题 = await 量(page, ".cli-head-t");
    expect(标题.没中, JSON.stringify(标题)).toEqual([]);
    expect(标题.h).toBeGreaterThanOrEqual(44);
    const 待办 = await 量(page, ".cli-head-chip");
    expect(待办.没中, JSON.stringify(待办)).toEqual([]);
    expect(待办.h, "「待办 N」外观仍 32 高").toBe(32);
    const 回 = await 量(page, ".cli-latest-b");
    expect(回.没中, JSON.stringify(回)).toEqual([]);
    expect([回.w, 回.h], "「↓」外观仍 32 见方").toEqual([32, 32]);
    // 撑出去的那圈不挡别的：框头仍 52 高、点「待办 N」照样开浮层
    expect((await 盒(page, ".cli-head")).h).toBe(52);
    await page.locator(".cli-head-chip").click();
    expect(await page.locator(".cli-head-pop").isVisible()).toBe(true);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  // 电脑宽度不撑（只 390 / 触屏）
  const 宽屏 = await 开({ 宽: 1366, 轮数: 10, 待办: 2 });
  try {
    expect(await 宽屏.page.locator(".cli-head-chip").evaluate((e) => getComputedStyle(e, "::before").content)).toBe("none");
    // 改版后标题行收到控件小高（--ctl-h-sm 28：区块字号 15，行高 21 + 上下 3 不足 28 时撑到 28），仍远小于触屏 44
    expect((await 盒(宽屏.page, ".cli-head-t")).h).toBe(28);
    expect(宽屏.errors).toEqual([]);
  } finally { await 宽屏.page.close(); }
});

it("C13（390）：正文外那层换页框（AppShell 的 PageFade，.page-fade）不断手机那条 flex 链：框铺满、对话区撑开（3703 实操 11-24：.cli-log 只剩 12 高、输入框顶在上面）", async () => {
  const { page, errors } = await 开({ 宽: 390, 高: 844, 轮数: 10 });
  try {
    // 真壳里 .cli 不是 Content 的直接孩子，中间隔着 .page-fade
    expect(await page.locator("main.app-content > .page-fade > .cli-paper").count()).toBe(1);
    const 层 = await 盒(page, ".page-fade");
    expect(Math.abs(层.b - 844)).toBeLessThanOrEqual(1);
    expect(层.h).toBeGreaterThan(700);
    const log = await page.locator(".cli-log").evaluate((e) => e.clientHeight);
    expect(log).toBeGreaterThan(200);
    const 输 = await 盒(page, ".cli-frame .cli-input");
    expect(844 - 输.b).toBeLessThan(80);
    expect(await 不整页滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("C13（390）：全站顶栏下一条对话栏 52 高、钮 44；框铺满、在框里滚，输入框贴视口底；不横滚、不整页滚", async () => {
  const { page, errors } = await 开({ 宽: 390, 高: 844, 轮数: 10 });
  try {
    expect(await 不横滚(page)).toBe(true);
    expect(await 不整页滚(page)).toBe(true);
    const 头 = await 盒(page, ".cli-head");
    expect(头.h).toBe(52);
    expect(头.t).toBeGreaterThanOrEqual(48);
    expect(Math.abs(头.l)).toBeLessThanOrEqual(1);
    expect(Math.abs(头.r - 390)).toBeLessThanOrEqual(1);
    // 列表 · 标题 · 待办 · 新建 · ⋯：钮都 44
    for (const 名 of ["显示对话列表", "新建对话", "这段对话的操作"]) {
      const r = await page.getByRole("button", { name: 名 }).evaluate((e) => e.getBoundingClientRect());
      expect(r.width, 名).toBeGreaterThanOrEqual(44);
      expect(r.height, 名).toBeGreaterThanOrEqual(44);
    }
    expect(await page.locator(".cli-head-chip").textContent()).toBe("待办 136");
    // 标题不把右边的钮挤出去
    const 末 = await 盒(page, ".cli-head > :last-child");
    expect(末.r).toBeLessThanOrEqual(390);
    // 框铺满、输入框贴视口底
    const 框 = await 盒(page, ".cli-frame");
    expect(Math.abs(框.b - 844)).toBeLessThanOrEqual(1);
    const 输 = await 盒(page, ".cli-frame .cli-input");
    expect(输.b).toBeLessThanOrEqual(844);
    expect(844 - 输.b).toBeLessThan(80);
    expect(await page.locator(".cli-log").evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const [宽, 待办] of [[1366, 0], [1366, 2], [1024, 0], [390, 0], [390, 2]] as const) {
  it(`C5（${宽}${待办 ? "，顶部 2 行待办" : ""}）：还没问时问候、快捷问题、输入框这一组在卡里上下居中——框高跟内容走、整组在这一格里上下居中`, async () => {
    const { page, errors } = await 开({ 宽, 样: "没问", 待办 });
    try {
      await page.locator(".cli-frame .cli-welcome-q .cli-q").first().waitFor();
      // 问候淡入（motion y 6 → 0、cli-greet-in）走完再量
      await page.waitForTimeout(700);
      const 框 = await 盒(page, ".cli-frame");
      const 框内 = await page.locator(".cli-frame").evaluate((e) => { const s = getComputedStyle(e); return { pt: parseFloat(s.paddingTop), pb: parseFloat(s.paddingBottom), bt: parseFloat(s.borderTopWidth), bb: parseFloat(s.borderBottomWidth) }; });
      const 起 = 待办 ? (await 盒(page, ".cli-frame > .home-cth-todo", true)).b : 框.t + 框内.bt + 框内.pt;
      const 问候 = await 盒(page, ".cli-frame > .cli-welcome");
      const 输 = await 盒(page, ".cli-frame > .cli-composer");
      // 待办条和问候之间的外边距（方案 C 白条 margin-bottom = var(--s2)）：从样式里读，不写死
      const 距 = 待办 ? await page.locator(".cli-frame > .home-cth-todo").last().evaluate((e) => parseFloat(getComputedStyle(e).marginBottom)) : 0;
      const 上 = 问候.t - 起 - 距;
      const 下 = 框.b - 框内.bb - 框内.pb - (await 盒(page, ".cli-frame > .home-cards")).b;
      // 12-25 首页甲：框不跟内容以外拉高——问候贴框内顶，数字那一行收在框底；居中改由整个框在这一格里做（11-11 用户定的「上下居中」）
      expect(上, JSON.stringify({ 上, 下 })).toBeLessThanOrEqual(3);
      expect(下, JSON.stringify({ 上, 下 })).toBeLessThanOrEqual(45);
      const 格 = await 盒(page, ".cli-ck"), 组 = await 盒(page, ".cli-ck-g");
      expect(Math.abs((组.t - 格.t) - (格.b - 组.b)), JSON.stringify({ 格, 组 })).toBeLessThanOrEqual(3);
      // 快捷问淡字在输入框下面、不叠；数字那一行再在它下面
      const 首问 = await 盒(page, ".cli-frame .cli-welcome-q .cli-q"), 末问 = await 盒(page, ".cli-frame .cli-welcome-q .cli-q", true), 框入 = await 盒(page, ".cli-frame .cli-input");
      expect(首问.t - 框入.b, JSON.stringify({ 首问, 框入 })).toBeGreaterThanOrEqual(8);
      expect((await 盒(page, ".cli-frame > .home-cards")).t).toBeGreaterThanOrEqual(末问.b);
      // 「帮我记一条：…」去掉省略号
      expect(await page.locator(".cli-frame .cli-welcome-q .cli-q").nth(1).textContent()).toBe("帮我记一条");
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

/* F-074（12-08 员工反馈）：对话详情没有关闭 / 返回——框头右侧「关闭」×、手机最左「返回」、Esc 同效（输入框有字时不触发） */
it("F-074：1366 框头有「关闭对话」×，点了回首页初始态；手机的「返回」电脑上不出", async () => {
  const { page, errors } = await 开({ 宽: 1366, 高: 800 });
  try {
    expect(await page.getByRole("button", { name: "关闭对话" }).isVisible()).toBe(true);
    expect(await page.getByRole("button", { name: "返回首页" }).isVisible()).toBe(false);
    // 关闭在 ⋯ 的右边，框头不撑高
    const 关 = await 盒(page, ".cli-head-close"), 点 = await 盒(page, ".cli-head button[aria-label='这段对话的操作']");
    expect(关.l).toBeGreaterThan(点.l);
    expect((await 盒(page, ".cli-head")).h).toBe(48);
    await page.getByRole("button", { name: "关闭对话" }).click();
    expect(await page.evaluate(() => (window as unknown as { __去: string }).__去)).toBe("/dashboard");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("F-074：Esc 同关闭；输入框里有字、改名框开着、⋯ 菜单开着时不触发", async () => {
  const { page, errors } = await 开({ 宽: 1366, 高: 800 });
  const 去 = () => page.evaluate(() => (window as unknown as { __去?: string }).__去 ?? null);
  try {
    // 输入框有字：Esc 不关
    await page.locator(".cli-input textarea").fill("先写一半");
    await page.locator(".cli-input textarea").press("Escape");
    // 收着的待办抽屉不接这一下：焦点还在输入框里，没被「待办 N」抢走（T-1098）
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("TEXTAREA");
    await page.locator(".cli-frame").click({ position: { x: 5, y: 200 } });
    await page.keyboard.press("Escape");
    expect(await 去()).toBeNull();
    // ⋯ 菜单开着：Esc 只收菜单
    await page.locator(".cli-input textarea").fill("");
    await page.getByRole("button", { name: "这段对话的操作" }).click();
    await page.getByRole("menuitem", { name: /重命名/ }).waitFor();
    await page.keyboard.press("Escape");
    expect(await 去()).toBeNull();
    // 菜单收完（收起动画跑完）再按下一下：机器忙时固定等 300 毫秒不够
    await page.locator(".ant-dropdown:not(.ant-dropdown-hidden)").waitFor({ state: "detached" });
    // 都没有：Esc 回初始态
    await page.locator(".cli-frame").click({ position: { x: 5, y: 200 } });
    await page.keyboard.press("Escape");
    expect(await 去()).toBe("/dashboard");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("F-074：390 手机框头最左有「返回首页」（≥44 高），点了回初始态；右侧 × 收起不挤", async () => {
  const { page, errors } = await 开({ 宽: 390, 高: 800 });
  try {
    const 返 = page.getByRole("button", { name: "返回首页" });
    expect(await 返.isVisible()).toBe(true);
    expect(await page.getByRole("button", { name: "关闭对话" }).isVisible()).toBe(false);
    const b = (await 返.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x).toBeLessThan(60);
    expect(await 不横滚(page)).toBe(true);
    await 返.click();
    expect(await page.evaluate(() => (window as unknown as { __去: string }).__去)).toBe("/dashboard");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it.each([1366, 390])("框头删对话不问（%i）：点了直接回首页、出撤销条", async (宽) => {
  const { page, errors } = await 开({ 宽, 收列表: true });
  try {
    await page.getByRole("button", { name: "这段对话的操作" }).click();
    await page.getByRole("menuitem", { name: /删除这段对话/ }).click();
    await page.getByText("已删除").waitFor();
    expect(await page.locator(".inlc-ask").count()).toBe(0);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __去?: string }).__去)).toBe("/dashboard");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
