/**
 * 设计语言 H-A（11-21，首页骨架、顶部提示、输入框、指标卡；依据 现在-首页-20261121.md H0 / H4 / H6 / H7）：
 *   H-新4 还没问时整块上下居中照留；命令表从输入框上沿浮出、不撑高；多行输入、展开指标卡时顶边不动（usePinCenter）
 *   H-新3 命令表键盘选中 / 鼠标悬停只亮一行；H-新5 发送钮品牌蓝；D38 手机不写键盘提示
 *   H-新7 / 12 / 13 / 14 顶部提示同一种行、量词「N 条」、smartTime、时间不掉行不截；H-新8 自动分配不整句加粗
 *   H-新1 / 2 / 15 指标卡悬停只换底色、橙数不变蓝、右上 ›；390 展开「看这 N 个项目 ›」不截、「收起」不竖折
 * 排版门槛：Windows 1024 / 1280 / 1366 + 手机 390，超长数据；scrollWidth ≤ innerWidth、关键按钮 elementFromPoint 命中自己。
 *
 * 外面的结构照 HomeChat 驾驶舱那一支摆（HomeChat / Composer 连着对话流、路由、背调，单拎出来画不了；同 ent-home-frame.ui.test.ts），
 * 钉住居中用 HomeChat 同一个 usePinCenter
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ent-design-ha", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  // 待复核（VerifyInbox）的判有效 / 判无效：服务端那串进不了浏览器包
  const 动作 = "const r=async()=>({ok:true});export const 线索初判Action=r,市场复核Action=r,销售终验Action=r,总管理终判Action=r,销售认领Action=r,撤回验证Action=r,线索代判Action=r;";
  stub(/customer-detail-actions$|^\.\/actions$/, 动作);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React, { useEffect, useRef, useState } from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Welcome from '@/app/(app)/dashboard/Welcome';
    import { ComposerFoot, ComposerTop, SendKey } from '@/app/(app)/dashboard/ComposerParts';
    import HomeCards from '@/app/(app)/dashboard/HomeCards';
    import AwaitAssignTodo from '@/app/(app)/leads/AwaitAssignTodo';
    import HomeTodoGroup from '@/app/(app)/dashboard/HomeTodoGroup';
    import CapOverMark from '@/app/(app)/dashboard/CapOverMark';
    import CoachTopicTodo from '@/packs/coach/ui/dashboard/CoachTopicTodo';
    import ReplyDueTodo from '@/app/(app)/dashboard/ReplyDueTodo';
    import AssignEtaLine from '@/app/(app)/dashboard/AssignEtaLine';
    import VerifyInbox from '@/app/(app)/projects/VerifyInbox';
    import { usePinCenter } from '@/app/(app)/dashboard/use-pin-center';
    import { configureBrowserBusinessTimeZone } from '@/lib/business-clock';
    // 企业版浏览器端业务钟 = 北京（app/(app)/layout.tsx 的 BusinessProvider 传 timeZone）；页面本身开在伦敦时区，时间仍按北京写
    configureBrowserBusinessTimeZone('Asia/Shanghai');
    const 长 = '某某超长贸易进出口有限公司'.repeat(5);
    const 示例们 = [
      { label: "今天该跟谁", question: "今天该跟谁", kind: "fill" },
      { label: "帮我记一条：…", question: "帮我记一条：", kind: "fill" },
      { label: "哪些项目 3 天内回公海", question: "我手上哪些项目 3 天内回公海", kind: "fill" },
    ];
    const 命令们 = [
      { cmd: "/prep", hint: "准备下次跟进：找我最该联系的那位，读完记录给建议" },
      { cmd: "/recap", hint: "回顾上次沟通：上次跟的那位聊到哪了" },
      { cmd: "/watch", hint: "盯盘：正在被遗忘的人，各自该从哪接上" },
      { cmd: "/board", hint: "打开复盘" },
      { cmd: "/clear", hint: "清空这一屏" },
    ];
    const 今 = new Date();
    const 两位 = (n) => String(n).padStart(2, '0');
    const 北京 = new Date(今.getTime() + 8 * 3600_000);
    const 今天串 = 两位(北京.getUTCMonth() + 1) + '-' + 两位(北京.getUTCDate());
    const 今天日 = 北京.getUTCFullYear() + '-' + 今天串;
    const 京 = (hm) => new Date(今天日 + 'T' + hm + ':00+08:00').toISOString();
    function 首页({ 待办: 给的待办, 卡数, 短名, 晚到 }) {
      /* 晚到：顶部待办进页后才出现（数据晚一步到、或别的提示行后挂上），先 0 行、200ms 后才是给的那几行 */
      const [到了, set到了] = useState(!晚到);
      useEffect(() => { if (!晚到) return; const t = setTimeout(() => set到了(true), 200); return () => clearTimeout(t); }, [晚到]);
      const 待办 = 到了 ? 给的待办 : false;
      const [q, setQ] = useState("");
      const [idx, setIdx] = useState(0);
      const 网格 = useRef(null);
      usePinCenter(网格, true);
      const 开命令 = q.startsWith('/');
      return (
        <><div className="cli cli-empty"><div className="cli-ck"><div className="cli-ck-g" ref={网格}>
          <div className="cli-col cli-frame">
            {待办 && <>
              {待办 === 4 && <><HomeTodoGroup
                待分配={{ 条数: 3, 最早: 今天串 + ' 09:30', 最早At: 京('09:30') }}
                待回复主题={{ 条数: 2, 最早: { at: new Date(今.getTime() - 3600_000).toISOString(), projectId: 'p1', title: '主题' + 长 } }}
                待回复客户={{ 条数: 1, 最早: { projectId: 'p2', name: 长, 时: 今天串 + ' 21:00 – 22:00', 始: 京('21:00'), 终: 京('22:00'), 超时: false } }} />
                <CapOverMark 们={[{ id: 'c1', name: '甲' + 长, 有: 12, 上限: 10, 超: 2 }]} /></>}
              {待办 !== 3 && 待办 !== 4 && <AwaitAssignTodo 数据={{ 条数: 128, 最早: 今天串 + ' 09:30', 最早At: 京('09:30') }} />}
              {待办 === true && <CoachTopicTodo 数据={{ 条数: 12, 最早: { at: new Date(今.getTime() - 3600_000).toISOString(), projectId: 'p1', title: '主题' + 长 } }} />}
              {待办 !== 1 && 待办 !== 4 && <ReplyDueTodo 数据={{ 条数: 8, 超时: 3, 最早: { projectId: 'p2', name: 长, 时: 今天串 + ' 21:00 – 22:00', 始: 京('21:00'), 终: 京('22:00'), 超时: true, 截止话: '请在 12-01 09:30 前记录一条有效沟通', 截止于: new Date(Date.now() + (3 * 60 + 20) * 60_000 + 30_000).toISOString() } }} />}
              {待办 === true && <VerifyInbox 首页 们={[
                { projectId: 'p3', 项目: '超长项目名' + 长, 负责人: '负责人' + 长, 步: '市场复核', 无效原因: '其他：' + 长, 初判说明: '说明' + 长, 复核说明: null, 异议说明: null, 更新于: new Date(今.getTime() - 2 * 86400_000).toISOString() },
                { projectId: 'p4', 项目: '二号', 负责人: '乙', 步: '销售终验', 无效原因: null, 初判说明: null, 复核说明: null, 异议说明: null, 更新于: 今.toISOString() },
              ]} />}
              {(待办 === true || 待办 === 3) && <AssignEtaLine 轮到={{ 数: 128, 待补: 2, 放弃待补: 1 }} />}
            </>}
            <Welcome userName={短名 ? "测试员" : "测试员" + 长} context="" 欢迎={"欢迎使用 测试产品"} />
            <div className="cli-composer">
              <ComposerTop 客户="客户" 背调模式={false} 邮件={null} on去掉邮件={() => {}} 提示粘贴={null} on切={() => {}} on不切={() => {}}
                没这个命令={false} q={q} cmdMatches={开命令 ? 命令们 : []} cmdIdx={idx} on选命令={() => {}}
                浮 on指命令={setIdx} />
              <div className="cli-input cli-input-rich">
                <textarea rows={1} value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} onKeyDown={(e) => { if (开命令 && e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => (i + 1) % 命令们.length); } }} />
                <div className="cli-bar2"><div className="cli-bar2-l" /><div className="cli-bar2-r"><SendKey 在跑={false} onStop={() => {}} canSend={!!q.trim()} on发={() => {}} /></div></div>
              </div>
              <ComposerFoot 摆建议 suggestions={示例们} suggIdx={-1} 空 背调模式={false} 背调价={null} AI已用完={false} on问={(x) => setQ(x.question)} />
            </div>
            {/* 12-25 用户定首页甲：四个数是最下面一行小字 */}
            <HomeCards 数={卡数} />
          </div>
        </div></div></div>
        {/* 别的页右侧 AI 面板那颗发送钮（不在 .cli-frame 里）：H-新5 只改首页，这颗照旧墨色 */}
        <div data-testid="dock-like"><button type="button" className="cli-send" aria-label="发送">↑</button></div>
        </>
      );
    }
    const root = createRoot(document.getElementById('root'));
    window.__画 = (待办, 卡数, 短名, 晚到) => root.render(<ConfigProvider locale={zhCN}><App><首页 待办={待办} 卡数={卡数} 短名={短名} 晚到={晚到} /></App></ConfigProvider>);
    window.__输 = (v) => { const ta = document.querySelector('.cli-frame textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(ta, v); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 卡数 = { "month-new": 591, key: 123, "no-follow": 4802, "due-soon": 0 };
async function 开(o: { 宽: number; 高?: number; 待办?: boolean | 1 | 2 | 3 | 4; 壳?: boolean; 短名?: boolean; 晚到?: boolean; 进场?: boolean }): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: o.宽, height: o.高 ?? 900 }, reducedMotion: "reduce", timezoneId: "Europe/London" });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://ha.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><html><meta charset='utf-8'><body style='margin:0'>${o.壳 ? "<div class='shell'><nav style='width:220px;flex:none'></nav><main class='main app-content' style='padding:22px 26px'><div id='above'></div><div id='wrap' style='max-width:1720px;margin:0 auto" + (o.进场 ? ";transform:translateY(4px)" : "") + "'><div id='root'></div></div></main></div>" : "<main style='padding:24px'><div id='root'></div></main>"}</body></html>` }));
  await page.goto("http://ha.test/dashboard");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(([待办, 数, 短名, 晚到]) => (window as unknown as { __画: (a: unknown, b: unknown, c: unknown, d: unknown) => void }).__画(待办, 数, 短名, 晚到), [o.待办 ?? true, 卡数, !!o.短名, !!o.晚到] as const);
  await page.locator(".cli-frame .cli-input").waitFor();
  await page.locator(".cli-frame .cli-welcome-q .cli-q").first().waitFor();
  if (errors.length) throw new Error(errors.join("\n"));
  return { page, errors };
}
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** 元素中心点上最上面那一个就是它自己（或它里面的） */
const 点得中 = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect(); const y = r.top + r.height / 2;
  if (y < 0 || y > innerHeight) { el.scrollIntoView({ block: "center" }); }
  const r2 = el.getBoundingClientRect(); const hit = document.elementFromPoint(r2.left + r2.width / 2, r2.top + r2.height / 2);
  return !!hit && (hit === el || el.contains(hit));
}));
const 顶 = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top + scrollY);

for (const 宽 of [1024, 1280, 1366, 390]) {
  it(`${宽}：超长数据不横滚；顶部提示同一种行、时间 smartTime 不掉行不截；发送钮、判有效 / 判无效、指标卡点得中`, async () => {
    const { page, errors } = await 开({ 宽 });
    try {
      expect(await 不横滚(page)).toBe(true);
      // 顶部提示：五种都是同一种行（home-cth-todo），待复核不再是带表头的卡
      // 方案 C（12-07）：自动分配改成贴内容宽的 .sc-status 胶囊，不再是 home-cth-todo 行，所以这一类剩 5 行
      expect(await page.locator(".cli-frame .home-cth-todo").count()).toBe(5);
      expect(await page.locator(".cli-frame [data-testid=verify-inbox] .ant-card").count()).toBe(0);
      // 量词「N 条」、smartTime
      expect(await page.getByTestId("home-await-assign").textContent()).toContain("待分配新线索 128 条最早 今天 09:30");
      expect(await page.getByTestId("home-coach-topics").textContent()).toMatch(/待回复主题 12 条最早 (今天|昨天)/);
      expect(await page.getByTestId("home-reply-due").textContent()).toContain("待回复客户 8 条（超时 3 条）还剩 3 小时 20 分 · ");
      // 剩余时间（E-597 四.1，钟点在悬停）在名字前、长客户名也不被省略号吃掉（整段落在可见区内）
      // 手机（≤480）待回复客户收成胶囊、说明进 ⓘ，行里那截说明不显示（下面单独一条用例量）
      if (宽 === 390) {
        expect(await page.getByTestId("home-reply-due").getByRole("button", { name: /还剩 3 小时 20 分/ }).count()).toBe(1);
        expect(await page.getByTestId("home-reply-due-by").isVisible()).toBe(false);
      }
      // 电脑宽度才量：剩余时间整段落在说明可见区内（手机 ≤480 说明不显示，已在上面按 ⓘ 断言）
      if (宽 !== 390) {
        const 截 = await page.getByTestId("home-reply-due-by").evaluate((el) => {
          const s = el.parentElement!; const r = el.getBoundingClientRect(); const sr = s.getBoundingClientRect();
          return { 字: el.textContent, 可见: r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 };
        });
        expect(截, JSON.stringify(截)).toMatchObject({ 字: "还剩 3 小时 20 分", 可见: true });
      }
      expect(await page.getByTestId("verify-row-p3").textContent()).toContain(" · 2 天前 · 无效原因");
      // 时间不拆行、整段看得见（不被省略号吃掉，不掉到下一行一半）
      const 时们 = await page.locator(".cli-frame .home-cth-todo .home-cth-todo-time:visible").evaluateAll((els) => els.map((el) => {
        const 行 = el.closest(".home-cth-todo")!.getBoundingClientRect(); const s = el.parentElement!; const rs = el.getClientRects();
        return { 字: el.textContent, 一行: rs.length === 1, 在行内: el.getBoundingClientRect().right <= 行.right + 1, 段没截: s.scrollWidth <= s.clientWidth + 1 || getComputedStyle(s).textOverflow !== "ellipsis" };
      }));
      // 方案 C：手机 ≤480 待分配 / 待回复主题 / 待回复客户三条的说明整句进 ⓘ（行里不摆时间），剩两行待复核照摆；电脑五行都摆
      expect(时们.length).toBe(宽 === 390 ? 2 : 5);
      for (const t of 时们) expect(t, JSON.stringify(t)).toMatchObject({ 一行: true, 在行内: true });
      // 手机：说明整句折行，不省略（H-新14）
      if (宽 === 390) for (const t of 时们) expect(t.段没截, JSON.stringify(t)).toBe(true);
      // 方案 C：自动分配只留结论，待补是轻胶囊，估算 / 规则说明收进 ⓘ（aria-label 承载）
      expect(await page.getByTestId("home-assign-eta").textContent()).toBe("自动分配 · 前面约 128 条轮到你待补 2 条");
      expect(await page.getByTestId("home-assign-eta").getByRole("button", { name: /判无效待补 1 条、豁免记的待补 1 条，优先补给你 · 这是估算/ }).count()).toBe(1);
      // 关键按钮命中自己
      expect(await 点得中(page, ".home-verify-a .ant-btn")).toEqual([true, true]);
      expect(await 点得中(page, ".home-cth-todo-a")).not.toContain(false);
      expect(await 点得中(page, ".cli-frame .cli-send")).toEqual([true]);
      expect(await 点得中(page, ".home-kpi-head")).toEqual([true, true, true, true]);
      if (宽 === 390) {
        // 触屏点击区 44（--hit-touch）
        for (const h of await page.locator(".home-verify-a .ant-btn").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
      }
      // 按键提示不再常摆（12-25 用户）：电脑和手机都没有那一排
      expect(await page.locator(".cli-hints-keys").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

/* 手机（照 AppShell 外壳）：问答框左右各留 14（12-25 改版：壳间距 10 + 4），框里内容左右对称，不横滚（D-2「一张纸」铺满全宽 11-23 随白底一起删了，回到原样） */
it.each([390, 375])("%ipx（照 AppShell 外壳）：问答框左右各留 14、框里内容左右对称、不横滚", async (宽) => {
  const { page, errors } = await 开({ 宽, 壳: true });
  try {
    await page.evaluate(() => { (document.querySelector(".shell > nav") as HTMLElement).style.display = "none"; });
    // 等布局稳定再量：.main 上有 transition: all，白卡外边距（:has(.cli-ck) 命中后 0 → 8）在过渡中会量到中间值；连续两次间隔 200ms 读到同一个框左才算稳（12 这个数不放宽）
    await page.waitForFunction(() => new Promise<boolean>((ok) => {
      const 左 = () => document.querySelector(".cli-ck .cli-frame")!.getBoundingClientRect().left;
      const a = 左(); setTimeout(() => ok(a === 左()), 200);
    }));
    const 原 = await page.evaluate(() => {
      const 框 = document.querySelector(".cli-ck .cli-frame")!.getBoundingClientRect();
      const 行 = document.querySelector(".cli-frame .home-cth-todo")!.getBoundingClientRect();
      return { 框左: 框.left, 框右: 框.right, 行左距: 行.left - 框.left, 行右距: 框.right - 行.right, 页宽: document.documentElement.clientWidth, 横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    // 12-25 改版：外壳白卡离屏边 10（--shell-card-gap），加卡内 4 = 14
    expect(原.框左, JSON.stringify(原)).toBeCloseTo(14, 0);
    expect(原.框右, JSON.stringify(原)).toBeCloseTo(原.页宽 - 14, 0);
    expect(Math.abs(原.行左距 - 原.行右距), JSON.stringify(原)).toBeLessThanOrEqual(1);
    expect(原.横滚).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/* 手机 390：顶部提示（不含带操作的「新分到你」黄卡）只占两颗胶囊；待回复客户和自动分配同款、不叠罗汉、不横滚、和欢迎语隔开 */
it("390：待回复客户 + 自动分配是单行白条 + 状态胶囊，合计不超两行、不横滚、离欢迎语 ≥12", async () => {
  const { page, errors } = await 开({ 宽: 390, 壳: true, 待办: 3 });
  try {
    await page.evaluate(() => { (document.querySelector(".shell > nav") as HTMLElement).style.display = "none"; });
    await page.waitForFunction(() => new Promise<boolean>((ok) => { const 左 = () => document.querySelector(".cli-ck .cli-frame")!.getBoundingClientRect().left; const a = 左(); setTimeout(() => ok(a === 左()), 200); }));
    const 量 = await page.evaluate(() => {
      const 框 = document.querySelector(".cli-ck .cli-frame")!.getBoundingClientRect();
      const 甲 = document.querySelector<HTMLElement>("[data-testid=home-reply-due]")!;
      const 乙 = document.querySelector<HTMLElement>("[data-testid=home-assign-eta]")!;
      const 甲r = 甲.getBoundingClientRect(); const 乙r = 乙.getBoundingClientRect();
      const 欢 = document.querySelector(".cli-frame .cli-welcome")!.getBoundingClientRect();
      // 语义圆点：待回复客户的在琥珀胶囊 .sc-chip 上，自动分配状态胶囊的在自己身上，都是 ::before 画的
      const 点 = (e: HTMLElement) => getComputedStyle(e.querySelector(".sc-chip") ?? e, "::before").content;
      return {
        甲高: 甲r.height, 乙高: 乙r.height, 总高: 乙r.bottom - 甲r.top, 甲有框: getComputedStyle(甲).borderTopWidth, 甲左: 甲r.left, 乙左: 乙r.left, 甲宽: 甲r.width, 乙宽: 乙r.width, 框宽: 框.width,
        甲在框内: 甲r.left >= 框.left - 1 && 甲r.right <= 框.right + 1, 乙在框内: 乙r.left >= 框.left - 1 && 乙r.right <= 框.right + 1,
        离欢迎语: 欢.top - 乙r.bottom, 点们: [点(甲), 点(乙)], 说明显示: !!甲.querySelector<HTMLElement>(".home-cth-todo-s")!.getClientRects().length,
        横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    const 说 = JSON.stringify(量);
    expect(量.甲高, 说).toBeLessThanOrEqual(42);
    expect(量.甲高, 说).toBeGreaterThanOrEqual(38);
    expect(量.乙高, 说).toBeLessThanOrEqual(36);
    expect(量.总高, 说).toBeLessThanOrEqual(量.甲高 + 量.乙高 + 8);
    expect(量.甲有框, 说).toBe("0px");
    expect(量.点们.every((c: string) => c && c !== "none"), 说).toBe(true);
    // 手机顶部几条同一左边、同一宽（402b760ff5「首页顶部条同宽折行」）：原来胶囊按字宽，现在和待回复客户那条齐
    expect(Math.abs(量.乙宽 - 量.框宽), 说).toBeLessThanOrEqual(1);
    expect(Math.abs(量.甲宽 - 量.乙宽), 说).toBeLessThanOrEqual(1);
    expect(Math.abs(量.甲左 - 量.乙左), 说).toBeLessThanOrEqual(1);
    expect(量.甲在框内 && 量.乙在框内, 说).toBe(true);
    expect(量.说明显示, 说).toBe(false);
    expect(量.离欢迎语, 说).toBeGreaterThanOrEqual(12);
    expect(量.横滚, 说).toBeLessThanOrEqual(0);
    expect(await page.getByTestId("home-reply-due").textContent()).toContain("去联系");
    expect(await page.getByTestId("home-reply-due").locator(".anticon-right").count()).toBe(1);
    expect(await 点得中(page, "[data-testid=home-reply-due] .home-cth-todo-a")).toEqual([true]);
    // 指标卡描边、发送钮蓝、快捷问横排：390 宽不溢出
    expect(await page.locator(".cli-frame .cli-q").evaluateAll((els) => els.every((e) => e.getBoundingClientRect().right <= innerWidth))).toBe(true);
    expect(await 不横滚(page)).toBe(true);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("H-新4 / 新3 / 新5（1366 高 900）：整块上下居中；开命令表不撑高、顶边不动；只亮一行；多行输入顶边不动；发送钮品牌蓝", async () => {
  const { page } = await 开({ 宽: 1366, 待办: false });
  try {
    const 组 = await page.locator(".cli-ck-g").evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom, h: r.height }; });
    const 页 = await page.locator(".cli").evaluate((e) => { const r = e.getBoundingClientRect(); return { t: r.top, b: r.bottom }; });
    // 居中照留（11-11 用户定）
    expect(Math.abs((组.t - 页.t) - (页.b - 组.b))).toBeLessThan(2);
    expect(组.t - 页.t).toBeGreaterThan(40);
    // 人点进输入框、打「/」
    await page.locator(".cli-frame textarea").click();
    await page.locator(".cli-frame textarea").pressSequentially("/");
    // 命令表浮在输入框上面，不占高度：整块顶边、高度都不变
    await page.locator(".cli-cmds").waitFor();
    // 发送钮：有字品牌蓝（等底色过渡走完）
    await page.waitForTimeout(300);
    expect(await page.locator(".cli-frame .cli-send").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(10, 102, 216)");
    // 右侧 AI 面板（别的页）那颗不改：照旧墨色
    expect(await page.locator("[data-testid=dock-like] .cli-send").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(29, 29, 31)");
    expect(await page.locator(".cli-cmds-float").count()).toBe(1);
    expect(await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height)).toBeCloseTo(组.h, 0);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 组.t)).toBeLessThan(1.5);
    const 表底 = await page.locator(".cli-cmds").evaluate((e) => e.getBoundingClientRect().bottom);
    expect(表底).toBeLessThanOrEqual(await 顶(page, ".cli-frame .cli-input"));
    expect(await 点得中(page, ".cli-cmd")).toEqual([true, true, true, true, true]);
    // 键盘选中第二行，鼠标指到第四行：只亮一行（选中跟着鼠标走）
    await page.locator(".cli-frame textarea").press("ArrowDown");
    await page.locator(".cli-cmd").nth(3).hover();
    // 等离开那一行的底色褪完（--t-leave 150ms）
    await page.waitForTimeout(300);
    const 亮 = () => page.locator(".cli-cmd").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor !== "rgba(0, 0, 0, 0)"));
    expect(await 亮()).toEqual([false, false, false, true, false]);
    await page.locator(".cli-frame textarea").press("ArrowDown");
    await page.waitForTimeout(300);
    expect(await 亮()).toEqual([false, false, false, false, true]);
    // 多行输入：问答卡长高，顶边钉住、往下长
    await page.locator(".cli-frame textarea").fill("");
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输(Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join("\n")));
    await page.waitForTimeout(100);
    expect(await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThan(组.h + 20);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 组.t)).toBeLessThan(1.5);
    // 清空回原位
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输(""));
    await page.waitForTimeout(300);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 组.t)).toBeLessThan(1.5);
    // 12-08 对稿：空输入时发送钮也是品牌蓝实心圆（稿），只是点不了（disabled）
    expect(await page.locator(".cli-frame .cli-send").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgb(10, 102, 216)");
    const 空钮 = await page.locator(".cli-frame .cli-send").evaluate((e) => ({ d: (e as HTMLButtonElement).disabled, o: parseFloat(getComputedStyle(e).opacity) }));
    expect(空钮.d).toBe(true);
    expect(空钮.o).toBeLessThan(1);
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输("你好"));
    await page.waitForTimeout(200);
    expect(await page.locator(".cli-frame .cli-send").evaluate((e) => parseFloat(getComputedStyle(e).opacity))).toBe(1);
  } finally { await page.close(); }
});

// 12-25 用户定首页甲：指标是一行小字——不铺底、无影、没有 ›，悬停只变字色
it("H-新1 / 新2 / 新4（1366）：指标小字悬停不铺底不出影、不上浮、橙数不变蓝；展开一个整块顶边不动", async () => {
  const { page } = await 开({ 宽: 1366, 待办: false });
  try {
    await page.waitForTimeout(700);
    const 卡 = page.locator(".home-kpi-card").nth(2);
    expect(await page.locator(".home-kpi-chev").count()).toBe(0);
    const 量 = () => 卡.evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, top: e.getBoundingClientRect().top, 影: getComputedStyle(e).boxShadow, 数: getComputedStyle(e.querySelector(".home-card-v")!).color }));
    const 前 = await 量();
    const 组顶 = await 顶(page, ".cli-ck-g");
    await 卡.locator(".home-kpi-head").hover();
    await page.waitForTimeout(300);
    const 后 = await 量();
    expect([前.bg, 后.bg, 前.影, 后.影]).toEqual(["rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", "none", "none"]);
    expect(后.top).toBeCloseTo(前.top, 0);
    expect(后.数).toBe(前.数);
    // 点开：整块顶边不动（往下长）
    await 卡.locator(".home-kpi-head").click();
    await 卡.locator(".home-kpi-body").waitFor();
    await page.waitForTimeout(400);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 组顶)).toBeLessThan(1.5);
  } finally { await page.close(); }
});

it("390：数卡点开后那行说明被底栏压住时自己往上滚，没压住不动", async () => {
  const { page } = await 开({ 宽: 390, 待办: false });
  try {
    await page.addStyleTag({ content: "body { padding-bottom: 200px !important; } :root:root:root:root .home-kpi-body { scroll-margin-bottom: 68px; }" });
    const 头 = page.locator(".home-kpi-card").nth(1).locator(".home-kpi-head"), 体 = page.locator(".home-kpi-body");
    const 底 = () => 体.evaluate((e) => Math.round(e.getBoundingClientRect().bottom + scrollY));
    await 头.click(); await 体.waitFor(); await page.waitForTimeout(300);
    const 原底 = await 底();
    await 头.click(); await 体.waitFor({ state: "detached" });
    // 整段在屏里、但落进底栏那 68
    await page.setViewportSize({ width: 390, height: 原底 + 20 }); await page.evaluate(() => scrollTo(0, 0));
    await 头.click(); await 体.waitFor();
    await expect.poll(() => 体.evaluate((e) => Math.round(innerHeight - e.getBoundingClientRect().bottom)), { timeout: 5_000 }).toBeGreaterThanOrEqual(68);
    await 头.click(); await 体.waitFor({ state: "detached" });
    // 够高：不动
    await page.setViewportSize({ width: 390, height: 原底 + 100 }); await page.evaluate(() => scrollTo(0, 0));
    await 头.click(); await 体.waitFor(); await page.waitForTimeout(300);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  } finally { await page.close(); }
});

it("H-新15（390）：指标卡展开「看这 N 个项目 ›」不截、「收起」一行", async () => {
  const { page } = await 开({ 宽: 390, 待办: false });
  try {
    await page.locator(".home-kpi-card").first().locator(".home-kpi-head").click();
    const 体 = page.locator(".home-kpi-card").first().locator(".home-kpi-body");
    await 体.waitFor();
    expect((await 体.locator(".home-kpi-go").textContent())!.trim()).toBe("看这 591 个项目");
    expect(await 体.locator(".home-kpi-go .anticon-right").count()).toBe(1);
    // 不截、不折行：链接不裁切、一行高；末尾箭头带左右 -0.15em 的光学外扩（12-26 圆头符号），按箭头实际右沿量、不按 scrollWidth
    expect(await 体.locator(".home-kpi-go").evaluate((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); const i = e.querySelector(".anticon-right")!.getBoundingClientRect(); return [s.overflow, s.textOverflow, r.height < 30, i.right - r.right <= 2, i.right <= e.closest(".home-kpi-card")!.getBoundingClientRect().right]; })).toEqual(["visible", "clip", true, true, true]);
    expect(await 体.locator(".home-kpi-go").evaluate((e) => e.getBoundingClientRect().right <= e.closest(".home-kpi-card")!.getBoundingClientRect().right)).toBe(true);
    expect(await 体.locator(".home-kpi-close").evaluate((e) => e.getClientRects().length === 1 && e.getBoundingClientRect().width > e.getBoundingClientRect().height)).toBe(true);
    expect(await 点得中(page, ".home-kpi-close")).toEqual([true]);
    expect(await 不横滚(page)).toBe(true);
  } finally { await page.close(); }
});

/*
  3704 实操（11-22）挡下的：顶部两行待办（销售、销售管理、市场管理常见）时，多行输入把问答卡撑高、外层 .cli-ck 跟着过了 min-height，
  原来按容器高当「窗口变了」重新居中，整块往上跳（1024×768 115 → 54、1366×900 149 → 138；展开指标卡挪 2px）。只认视口尺寸变了才重钉
*/
it.each([[1024, 768], [1366, 900]])("H-新4（%i×%i，顶部 2 行待办）：多行输入、展开指标卡，问答卡顶不动（≤1px）", async (宽, 高) => {
  const { page } = await 开({ 宽, 高, 待办: 2 });
  try {
    expect(await page.locator(".cli-frame .home-cth-todo").count()).toBe(2);
    const 起 = await 顶(page, ".cli-ck-g");
    await page.locator(".cli-frame textarea").click();
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输(Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join("\n")));
    await page.waitForTimeout(150);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${宽} 多行`).toBeLessThanOrEqual(1);
    expect(Math.abs(await 顶(page, ".cli-frame") - 起), `${宽} 问答卡顶`).toBeLessThanOrEqual(1);
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输(""));
    await page.waitForTimeout(300);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${宽} 清空`).toBeLessThanOrEqual(1);
    await page.locator(".home-kpi-card").nth(1).locator(".home-kpi-head").click();
    await page.locator(".home-kpi-body").waitFor();
    await page.waitForTimeout(300);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${宽} 展开指标卡`).toBeLessThanOrEqual(1);
    // 展开着再多行输入：还是不动
    await page.evaluate(() => (window as unknown as { __输: (v: string) => void }).__输(Array.from({ length: 12 }, (_, i) => `第 ${i + 1} 行`).join("\n")));
    await page.waitForTimeout(150);
    expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${宽} 展开 + 多行`).toBeLessThanOrEqual(1);
  } finally { await page.close(); }
});

/*
  3703 补点（11-22）：销售 1024、还没问、顶部只有 1 行待办，直接展开「暂未跟进」指标卡，整块上移约 19px（2 行待办时 −1.2px）。
  原因：usePinCenter 只把 pointerdown / keydown 算「有人动过」，没有按下那一下的点击（element.click()：读屏、自动化、扩展）
  到来时还按「没人动过」重新居中，卡列变高 → 整块上移半个增量。2 行待办时问答卡比卡列高，展开卡不改这一组的高，所以看不出。
  修：click、input 也算动过。真鼠标点、element.click() 各量一次；1 行待办时这一组确实变高了（钉住生效，不是白量）
*/
it.each([[1, 1024, 768], [1, 1366, 900], [2, 1024, 768], [2, 1366, 900]] as const)("H-新4（顶部 %i 行待办，%i×%i，照 AppShell 外壳）：进页直接展开指标卡（鼠标 / element.click()），卡顶不动（≤1px）", async (行, 宽, 高) => {
  for (const 点法 of ["鼠标", "click()"] as const) {
    const { page } = await 开({ 宽, 高, 待办: 行, 壳: true, 短名: true });
    try {
      expect(await page.locator(".cli-frame .home-cth-todo").count()).toBe(行);
      await page.waitForTimeout(300);
      const 起 = await 顶(page, ".cli-ck-g");
      const 框起 = await 顶(page, ".cli-frame");
      const 组高 = await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height);
      const 头 = page.locator(".home-kpi-card").nth(2).locator(".home-kpi-head");
      const 点 = () => (点法 === "鼠标" ? 头.click() : 头.evaluate((e) => (e as HTMLElement).click()));
      await 点();
      await page.locator(".home-kpi-body").waitFor();
      await page.waitForTimeout(400);
      const 标 = `${行} 行 ${宽}×${高} ${点法}`;
      // 1024（右栏落到下面）展开一张这一组一定变高，量得出钉住生效
      if (行 === 1 && 宽 === 1024) expect(await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height), `${标} 这一组变高了`).toBeGreaterThan(组高 + 10);
      // 1366 量展开的那张真摆得下：卡底边不超出 .cli-ck-g（超出就是压到下面去、被截或盖住别的）
      if (宽 === 1366) {
        const 底 = await page.evaluate(() => ({ 卡: document.querySelectorAll(".home-kpi-card")[2].getBoundingClientRect().bottom, 组: document.querySelector(".cli-ck-g")!.getBoundingClientRect().bottom }));
        expect(底.卡, `${标} 展开的卡底边不出 .cli-ck-g`).toBeLessThanOrEqual(底.组 + 0.5);
      }
      expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${标} 展开`).toBeLessThanOrEqual(1);
      expect(Math.abs(await 顶(page, ".cli-frame") - 框起), `${标} 问答卡顶`).toBeLessThanOrEqual(1);
      await 点();
      await page.waitForTimeout(400);
      expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${标} 收起`).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }
});

/*
  #408 审查 + 3704 实操（11-22）：上面那条修（click 也算动过）在真实例上没生效——销售 1024、1 行待办，鼠标点和 element.click() 都上移 19px、--ck-nudge 一直 0。
  真因：「顶」记的是进页时量的位置，之后过期。进页后这一组还会挪位（换页淡入那层 transform 收掉、正文上方挂上提示条），
  它自己和外层尺寸都不变，尺寸监听不触发；第一次点开时原顶 ≥ 旧「顶」，走了「重新钉」，--ck-nudge 归 0。
  修：位置改量「这一组相对外层 .cli-ck 的上沿」（上面怎么挪都不算）；第一次动的时候（捕获阶段，早于 React 改状态）先按此刻的位置钉一次再算动过。
  三种「进页后才挪」各量一次：待办行晚到（0 → 1 行）、正文上方晚挂一条提示、换页淡入的 transform 收掉；鼠标 / element.click() 两种点法
*/
it.each([
  ["待办行晚到（0 → 1 行）", { 晚到: true }],
  ["正文上方晚挂一条提示", { 上方: true }],
  ["换页淡入的 transform 收掉", { 进场: true }],
] as const)("H-新4（1024×768，1 行待办）：%s，再展开指标卡，卡顶不动（≤1px）", async (_名, 情形) => {
  for (const 点法 of ["鼠标", "click()"] as const) {
    const { page } = await 开({ 宽: 1024, 高: 768, 待办: 1, 壳: true, 短名: true, 晚到: "晚到" in 情形, 进场: "进场" in 情形 });
    try {
      await page.waitForTimeout(400);
      expect(await page.locator(".cli-frame .home-cth-todo").count()).toBe(1);
      if ("上方" in 情形) await page.evaluate(() => { document.getElementById("above")!.style.height = "40px"; });
      if ("进场" in 情形) await page.evaluate(() => { document.getElementById("wrap")!.style.transform = "none"; });
      await page.waitForTimeout(200);
      const 起 = await 顶(page, ".cli-ck-g");
      const 组高 = await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height);
      const 头 = page.locator(".home-kpi-card").nth(2).locator(".home-kpi-head");
      if (点法 === "鼠标") await 头.click();
      else await 头.evaluate((e) => (e as HTMLElement).click());
      await page.locator(".home-kpi-body").waitFor();
      await page.waitForTimeout(400);
      const 标 = `${_名} ${点法}`;
      expect(await page.locator(".cli-ck-g").evaluate((e) => e.getBoundingClientRect().height), `${标} 这一组变高了`).toBeGreaterThan(组高 + 10);
      expect(Math.abs(await 顶(page, ".cli-ck-g") - 起), `${标} 展开`).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }
});

/* 方案 C 审后必改：待回复主题 / 待分配新线索 / 超上限 和「待回复客户」同款白条；同类 ≥2 种时顶上只一行汇总，点开才逐条列 */
for (const 宽 of [1366, 390]) {
  it(`${宽}：待分配 + 待回复主题 + 待回复客户同时有，顶上只一行汇总（≤42 高），点开逐条是同款白条（无框、有圆点胶囊、单行）；超上限条同款`, async () => {
    const { page, errors } = await 开({ 宽, 待办: 4 });
    try {
      const 汇 = page.getByTestId("home-todo-sum");
      expect(await 汇.count()).toBe(1);
      expect((await 汇.boundingBox())!.height).toBeLessThanOrEqual(42);
      expect(await 汇.innerText()).toContain("待分配新线索 3 条");
      expect(await page.getByTestId("home-coach-topics").isVisible()).toBe(false);
      expect(await page.getByTestId("home-reply-due").isVisible()).toBe(false);
      await page.getByTestId("home-todo-toggle").click();
      for (const id of ["home-await-assign", "home-coach-topics", "home-reply-due", "home-cap-over"]) {
        const 条 = page.getByTestId(id);
        expect(await 条.isVisible(), id).toBe(true);
        const 量 = await 条.evaluate((el) => {
          const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const 胶 = el.querySelector(".sc-chip");
          return { 高: r.height, 框: cs.borderTopWidth, 阴影: cs.boxShadow !== "none", 点: 胶 ? getComputedStyle(胶, "::before").content : "无胶囊", 右: r.right, 看得见: r.right <= innerWidth + 1 };
        });
        const 说 = id + JSON.stringify(量);
        expect(量.高, 说).toBeLessThanOrEqual(42);
        expect(量.框, 说).toBe("0px");
        expect(量.阴影, 说).toBe(true);
        expect(量.点 !== "none" && 量.点 !== "无胶囊", 说).toBe(true);
        expect(量.看得见, 说).toBe(true);
      }
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
