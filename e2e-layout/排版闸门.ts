/**
 * 发版前必过的排版闸门（2026-10-19 团队版主动排查）。
 *
 * 10-19 客户连报的几个显示 bug（Windows 上客户详情左栏商机小行溢出卡片、时间线跟进头一行被长商机名挤到 AI 栏底下点不动、
 * 跟进记录页右上按钮被切一半、毛玻璃中栏白线）全是客户先发现的。这一份让同一类问题在 CI 里先红：
 *
 *   - 数据：e2e-layout/企业版.ts 起服务前建库灌数据，名字、长句取自 e2e-layout/种子.ts，照真客户的样子（一整句英文项目名、英国公司全大写长名、
 *     整段询盘、长网址、长中文、中英混排、一个长英文名同事挂大额项目），业务配置写长来源 / 职级 / 行业选项 + 长字段名（10-22 排版普查）
 *   - 窗口：Windows 常见的 1024 / 1280 / 1366 宽（高 680：任务栏 + 标题栏之后剩的），每个宽度三种摆法：默认、右边 AI 栏常驻、左栏拖到最宽
 *   - 页面：首页、客户列表、客户记录页（名单 + 详情）、商机列表 / 看板、订单列表 / 详情、跟进记录、计划、待跟名单、供应商、设置各页、团队页
 *     10-28 起本仓库只出企业版：闸门改到企业版服务上（e2e-layout/企业版.ts 建库灌数据，playwright.layout.config.ts 的「企业版」项目），
 *     页面按企业版左栏换成首页、客户列表、客户记录页、项目看板 / 列表 / 公海 / 详情、跟进记录 / 计划、数据、新线索、联系人、渠道、设置各页；
 *     商机、订单、供应商、桌面端 / 团队设置企业版用户进不去，不再量
 *   - 每页量（e2e/layout-audit.ts）：盒子里有东西伸出去（撑出 / 被裁，有意横滚的区域不算）、按钮链接被切一半（出界）、
 *     不折行的字冲出自己的盒子（字溢出）、可点的东西中心点上是别人（被盖住）、短字被挤成竖排（折行）、整页横滚。顶上量一次，滚到底再量一次
 *
 * 10-28 按宽度拆成三份（排版闸门-1024 / -1280 / -1366.spec.ts，每份三种摆法），CI 好把它们摊到不同片上；
 * 单跑哪一份都行。用例本身在这里，三份 spec 只是调用。
 *
 *   npx playwright test -c playwright.layout.config.ts               # 有问题就红，失败说明里列出每一条
 *   npx playwright test -c playwright.layout.config.ts 排版闸门-1280     # 只跑一个宽度
 *   TEAM_QA_REPORT=1 E2E_SHOT_DIR=… npx playwright test -c playwright.layout.config.ts   # 只记：JSON + 有问题那屏截图，不判红
 *
 * 不许为了变绿放宽检查：真有意横滚的区域在页面上就是 overflow-x: auto，检查自己会跳过；被误伤的先查是不是真问题
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { 查排版, 说问题, type 排版问题 } from "../e2e/layout-audit";
import { 企业版进门, 企业版种子 } from "./企业版";
import 现存问题清单 from "./现存问题.json";

const 只记 = process.env.TEAM_QA_REPORT === "1";
const 出处 = process.env.E2E_SHOT_DIR ? path.join(process.env.E2E_SHOT_DIR, "闸门") : null;

/*
  现存问题清单（e2e-layout/现存问题.json）：第一次跑出来、在别的会话负责的文件里（10-19 时是 #39 外贸功能会话的客户记录页、商机列表、跟进记录）的问题。
  不是放宽：清单里的每一条照样量、照样记进报告；清单外**新**冒出来的任何一条都判红。
  清单里的修好了（一整轮都没再出现）会在输出里提示「可以从清单删掉」——删掉之后它再回来就红。
  键 = 页面 | 类 | 位置最后两层；不含宽度和像素数，同一处问题在哪个宽度出现都算同一条
*/
// 标上类型：清单删空（[]）时 JSON 推出来是 never[]，下面取 .键 会编译不过
const 现存问题: { 键: string; 归属: string; 在哪几组: string[] }[] = 现存问题清单;
const 已知 = new Map(现存问题.map((x) => [x.键, x.归属]));
const 键 = (页: string, x: 排版问题) => `${页} | ${x.类} | ${x.在哪.split(" > ").slice(-2).join(" > ")}`;

/** 三份 spec 各管一个宽度；playwright.layout.config.ts 的分片表按文件名认 */
export const 宽们 = [1024, 1280, 1366] as const;
const 摆法们 = ["默认", "AI栏常驻", "左栏最宽"] as const;
type 摆法 = (typeof 摆法们)[number];

/**
 * 存：进页前写进 localStorage 的偏好（项目页看板 / 列表两种看法共用一个地址）。项目 id 是起服务前建库时才定的，到用例里再取。
 * 饼：进页前写的 cookie（客户页「列表 / 看板」记在 cookie 里，服务端据此画哪一个，lib/customers-view-pref.ts）
 */
const 页们 = (种子 = 企业版种子()): { 名: string; 址: string; 存?: Record<string, string>; 饼?: Record<string, string> }[] => [
  { 名: "首页", 址: "/" },
  { 名: "客户列表", 址: "/customers", 饼: { "customers-view": "list" } },
  // 11-12 客户详情合并第 3 批：客户页的看板视图（页头、筛选行照客户列表，表格换成按节点分列的项目看板）
  { 名: "客户看板", 址: "/customers", 饼: { "customers-view": "board" } },
  { 名: "客户记录页", 址: "/customers/gate-scandi" },
  { 名: "客户记录页-长英文名", 址: "/customers/gate-long-uk" },
  { 名: "客户记录页-无空格名", 址: "/customers/gate-nospace" },
  { 名: "项目看板", 址: "/projects", 存: { "projects-view": JSON.stringify("看板") } },
  { 名: "项目列表", 址: "/projects", 存: { "projects-view": JSON.stringify("列表") } },
  // 看板 / 列表这个偏好三处共用（项目、公海、新线索），不写就接着上一页的，这里写死成默认的看板
  { 名: "项目公海", 址: "/projects?pool=1", 存: { "projects-view": JSON.stringify("看板") } },
  // 11-12 客户详情合并第 2 批：项目详情并进客户详情（/projects/<id> 跳 /customers/<客户>?project=<id>），量的是客户页项目区停在这个页签。
  // 种子第一个项目挂在 gate-scandi 名下（企业版.ts）；直接写跳过去的地址，省一跳，「项目详情-顶 / 底」改名「客户详情-项目区-顶 / 底」
  { 名: "客户详情-项目区", 址: `/customers/gate-scandi?project=${种子.项目}` },
  { 名: "计划", 址: "/follow-ups/plans" },
  { 名: "数据", 址: "/overview" },
  // 企业版的新线索 = 线索阶段的项目（leads/page.tsx 画的是 ProjectsView），不是老线索表
  { 名: "新线索", 址: "/leads", 存: { "projects-view": JSON.stringify("看板") } },
  { 名: "联系人", 址: "/contacts" },
  { 名: "渠道", 址: "/channels" },
  { 名: "设置-团队成员", 址: "/settings?tab=members" },
  { 名: "设置-业务配置", 址: "/settings?tab=business" },
  { 名: "设置-AI", 址: "/settings?tab=ai" },
  { 名: "设置-组织架构", 址: "/settings?tab=org" },
  { 名: "设置-项目模式", 址: "/settings?tab=project" },
  // 10-22 排版普查 #13：导入记录定宽列加起来超过设置页正文，空表就横滚
  { 名: "设置-导入记录", 址: "/settings?tab=imports" },
  { 名: "设置-企业版导入", 址: "/settings?tab=enterprise" },
];

/** antd 的提示、通知是浮在最上面一会儿就走的；水合时 Next 的开发提示也不算 */
const 忽略 = [".ant-message", ".ant-notification", "nextjs-portal"];

/** 「已更新到 …」那个弹窗盖在页面上会把量出来的东西全搅乱，出现就点「知道了」关掉（等 = 0 时只看一眼不等） */
export async function 关掉弹窗(page: Page, 等 = 0) {
  const 弹窗 = page.getByRole("dialog", { name: /已更新到/ });
  if (await 弹窗.waitFor({ state: "visible", timeout: 等 || 1 }).then(() => true, () => false)) {
    await 弹窗.getByRole("button", { name: /知\s*道\s*了/ }).click();
    await expect(弹窗).toBeHidden();
  }
}

/** 新库第一次进主界面会在页面出来之后自己弹「已更新到 …」：等一下，弹了就关（点过一次服务端记住，后面不再弹） */
export async function 去(page: Page, 址: string, 摆: 摆法, 存?: Record<string, string>, 饼?: Record<string, string>) {
  if (饼) await page.context().addCookies(Object.entries(饼).map(([name, value]) => ({ name, value, url: new URL(page.url()).origin })));
  if (存) {
    await page.evaluate((kv) => {
      try {
        for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v);
      } catch { /* 存不下就是默认 */ }
    }, 存);
  }
  await page.goto(址);
  // networkidle 最多等 5 秒：（当年的）订单详情页在 CI 上一直等不到（10-19 #40 第一次跑卡了 583 秒），落定靠下面那 500ms
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await 关掉弹窗(page);
  // 首页（/ → /dashboard）本身就是宽模式的 AI 对话，那里没有右栏（AiDock 在 /dashboard 不画）
  if (摆 === "AI栏常驻" && !new URL(page.url()).pathname.startsWith("/dashboard")) {
    /*
      不到 1600 宽默认收着；用户「保持常驻」时是 ⌘J / Ctrl+J 打开的。
      企业版项目模式 11-15 起 AI 不占右边一栏，是正文中下方的浮窗（P-界面-39，AiDock 浮窗模式，读屏名「AI 对话」）：
      同一个 ⌘J 打开，量法见下面 浮窗遮挡（滚到底时一个按钮都不许压；顶上时页头、左栏不许压）
    */
    const AI = page.getByRole("complementary", { name: "AI 面板" }).or(page.getByRole("complementary", { name: "AI 对话" }));
    if (!(await AI.isVisible().catch(() => false))) await page.keyboard.press("Control+j");
    await expect(AI).toBeVisible();
  }
  // 动画、图表、骨架屏落定
  await page.waitForTimeout(500);
}

/**
 * AI 浮窗（企业版项目模式，P-界面-39）开着时：它就是浮在正文中下方的一层，顶上那屏正文行从它底下过是设计如此（正文底部固定留 --ai-room 那一截，开不开浮窗都一样，滚到底就让开；11-15 起浮窗能拖，默认位置在正文中下方）。
 * 所以「顶」这一屏：页头的按钮、左栏的入口一个都不许和浮窗框有交叠（同 tests/ent-ai-float.ui.test.ts 的遮挡检查，按框交叠算、不只看中心点），浮窗不许出窗口；
 * 「底」这一屏照通用规则量，浮窗当普通的层：滚到底还有按钮中心压在它下面就是「被盖住」
 */
async function 浮窗遮挡(page: Page): Promise<排版问题[]> {
  return page.evaluate(() => {
    const 浮窗 = document.querySelector<HTMLElement>(".dock-float:not(.is-min)");
    if (!浮窗) return [];
    const d = 浮窗.getBoundingClientRect();
    const 名 = (el: Element) => {
      const 父 = el.parentElement;
      const 父名 = 父 ? (typeof 父.className === "string" && 父.className.trim() ? `.${父.className.trim().split(/\s+/)[0]}` : 父.tagName.toLowerCase()) : "";
      return [父名, el.tagName.toLowerCase()].filter(Boolean).join(" > ");
    };
    const 问题: { 类: "被盖住" | "出界"; 在哪: string; 字: string; 量: string }[] = [];
    for (const b of document.querySelectorAll<HTMLElement>("main .page-head button, main .page-head a, .rail a, .rail button")) {
      if (!b.offsetParent) continue;
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.bottom < 0 || r.top > innerHeight) continue;
      if (r.left < d.right && r.right > d.left && r.top < d.bottom && r.bottom > d.top)
        问题.push({ 类: "被盖住", 在哪: 名(b), 字: (b.textContent || b.getAttribute("aria-label") || "").trim().slice(0, 30), 量: "和 AI 浮窗的框交叠" });
    }
    if (d.left < 0 || d.right > innerWidth + 1 || d.bottom > innerHeight + 1)
      问题.push({ 类: "出界", 在哪: "AI 浮窗", 字: "", 量: `浮窗框 ${Math.round(d.left)}–${Math.round(d.right)} × ${Math.round(d.top)}–${Math.round(d.bottom)}，窗口 ${innerWidth} × ${innerHeight}` });
    return 问题;
  });
}

async function 滚到(page: Page, 比例: number) {
  await page.evaluate((f) => {
    for (const e of document.querySelectorAll<HTMLElement>("*")) {
      const oy = getComputedStyle(e).overflowY;
      if ((oy === "auto" || oy === "scroll") && e.scrollHeight > e.clientHeight + 1) e.scrollTop = (e.scrollHeight - e.clientHeight) * f;
    }
    window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * f);
  }, 比例);
  await page.waitForTimeout(200);
}

/**
 * 手机宽度（员工反馈第 2 批 2H，11-17）：客户在飞书里直接打开手机网页用（P-界面-14：登录、首页、客户、项目、线索、跟进、设置、拍名片）。
 * 宽度按项目的手机断点（≤767px，AppShell 的 小屏）取两档常见的：375（iPhone SE / mini 一档）和 390（iPhone 12–16 一档）；
 * 高度取飞书内置浏览器去掉顶栏后剩的（375 × 667、390 × 844 各减飞书标题栏 44）。UA 带 Lark/，触屏 + isMobile，同 e2e-ent/main-flow 那条手机用例。
 * 手机上没有左栏、AI 栏常驻这两种摆法，只有一种；另外量两个点开的弹层：顶上「打开导航菜单」、首页「更多入口」（拍名片在里面）。
 * 量法和桌面三档同一套（e2e/layout-audit.ts：整页横滚、撑出、被裁、出界、被盖住〔elementFromPoint〕、压字、折行），数据同一份长名客户。
 * 已知例外照桌面的现存问题清单（现存问题.json），在哪几组写「375 手机」「390 手机」；清单外新冒出来的判红。为之后 2G「手机客户详情一屏」防回退
 */
export const 手机宽们 = [375, 390] as const;
const 手机高: Record<(typeof 手机宽们)[number], number> = { 375: 623, 390: 800 };
/**
 * 点开：点开一个弹层再量，返回弹层的选择器。只量弹层里面（菜单项出界、被裁、被盖住、折行）：
 * 弹层盖住底下页面的按钮是设计如此，页面本身在「手机-首页」那一屏已经量过
 */
type 手机页 = { 名: string; 址: string; 存?: Record<string, string>; 饼?: Record<string, string>; 点开?: (page: Page) => Promise<string> };
const 开着的下拉 = ".ant-dropdown:not(.ant-dropdown-hidden)";
const 手机页们 = (种子 = 企业版种子()): 手机页[] => [
  { 名: "手机-首页", 址: "/dashboard" },
  {
    名: "手机-导航菜单", 址: "/dashboard",
    点开: async (page) => {
      await page.getByRole("button", { name: "打开导航菜单" }).click();
      // 主菜单改成左侧整屏高的抽屉（T-1095）；等滑进来停稳再量
      const 抽屉 = page.locator(".m-nav .ant-drawer-content-wrapper");
      await expect(抽屉.locator(".ant-menu")).toBeVisible();
      await expect.poll(async () => (await 抽屉.boundingBox())?.x).toBe(0);
      return ".m-nav .ant-drawer-content-wrapper";
    },
  },
  {
    // 拍名片入口：首页输入框「+」（更多入口）里的拍名片 / 查重 / 背调；手机上相机键另在输入框里（capture=environment）
    名: "手机-首页更多入口", 址: "/dashboard",
    点开: async (page) => {
      await page.getByRole("button", { name: "更多入口" }).click();
      await expect(page.locator(开着的下拉).getByText("拍名片", { exact: true })).toBeVisible();
      return 开着的下拉;
    },
  },
  { 名: "手机-客户列表", 址: "/customers", 饼: { "customers-view": "list" } },
  { 名: "手机-客户看板", 址: "/customers", 饼: { "customers-view": "board" } },
  { 名: "手机-客户记录页", 址: "/customers/gate-scandi" },
  { 名: "手机-客户记录页-长英文名", 址: "/customers/gate-long-uk" },
  { 名: "手机-客户记录页-无空格名", 址: "/customers/gate-nospace" },
  { 名: "手机-客户详情-项目区", 址: `/customers/gate-scandi?project=${种子.项目}` },
  { 名: "手机-项目看板", 址: "/projects", 存: { "projects-view": JSON.stringify("看板") } },
  { 名: "手机-项目列表", 址: "/projects", 存: { "projects-view": JSON.stringify("列表") } },
  { 名: "手机-项目公海", 址: "/projects?pool=1", 存: { "projects-view": JSON.stringify("看板") } },
  { 名: "手机-新线索", 址: "/leads", 存: { "projects-view": JSON.stringify("看板") } },
  { 名: "手机-跟进计划", 址: "/follow-ups/plans" },
  { 名: "手机-设置", 址: "/settings" },
  { 名: "手机-设置-团队成员", 址: "/settings?tab=members" },
  { 名: "手机-设置-业务配置", 址: "/settings?tab=business" },
];

/** 手机宽度一组（登录页 + 手机页们 + 两个弹层）；在 spec 文件顶层调用，一个宽度一份 spec，好摊到不同分片 */
export function 手机排版闸门(宽: (typeof 手机宽们)[number]) {
  test.describe.configure({ mode: "serial" });
  test.use({
    viewport: { width: 宽, height: 手机高[宽] },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Lark/7.20.0 LarkLocale/zh_CN",
  });
  const 组 = `${宽} 手机`;
  const 记录: { 宽: number; 摆法: string; 屏: string; 问题: 排版问题[] }[] = [];
  const 见过的已知 = new Set<string>();

  test.afterAll(async () => {
    const 好了 = 现存问题.filter((x) => x.在哪几组.includes(组) && !见过的已知.has(x.键)).map((x) => x.键);
    if (好了.length) console.log(`\n排版闸门 ${组}：现存问题清单里这 ${好了.length} 条这一轮没再出现，确认修好后从 e2e-layout/现存问题.json 删掉（或删掉「${组}」这一组）：\n${好了.map((k) => `  - ${k}`).join("\n")}`);
    if (出处) { mkdirSync(出处, { recursive: true }); writeFileSync(path.join(出处, `闸门排版问题-手机${宽}.json`), JSON.stringify(记录, null, 2)); }
  });

  test(`${宽} 手机（飞书里打开）：登录、首页、客户、项目、线索、跟进、设置、拍名片不横滚、不撑破、按钮点得到`, async ({ page }) => {
    test.setTimeout(10 * 60_000);
    const 这一组: string[] = [];
    const 量 = async (名: string, 段: string, 范围?: string) => {
      const 问题 = await 查排版(page, { 忽略, 范围 });
      if (!问题.length) return;
      const 屏 = `${名}-${段}`;
      记录.push({ 宽, 摆法: "手机", 屏, 问题 });
      for (const x of 问题) if (已知.has(键(名, x))) 见过的已知.add(键(名, x));
      const 新的 = 问题.filter((x) => !已知.has(键(名, x)));
      if (新的.length) 这一组.push(`「${屏}」\n${说问题(新的)}`);
      if (出处) { mkdirSync(出处, { recursive: true }); await page.screenshot({ path: path.join(出处, `${宽}-手机-${屏}.png`) }); }
    };

    // 登录页：没登录时量（飞书里点链接进来第一眼）
    await page.goto("/login?next=/customers");
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(300);
    await 量("手机-登录", "顶");

    await 企业版进门(page);
    for (const p of 手机页们()) {
      await 去(page, p.址, "默认", p.存, p.饼);
      if (p.点开) {
        const 弹层 = await p.点开(page);
        await page.waitForTimeout(300);
        await 量(p.名, "顶", 弹层);
        await page.keyboard.press("Escape");
        continue;
      }
      for (const [比例, 段] of [[0, "顶"], [1, "底"]] as const) {
        await 滚到(page, 比例);
        await 量(p.名, 段);
      }
    }
    if (!只记) expect(这一组, `${组}：\n${这一组.join("\n\n")}`).toEqual([]);
  });
}

/** 一个宽度的三组（默认 / AI栏常驻 / 左栏最宽）连同收尾；在 spec 文件顶层调用 */
export function 排版闸门(宽: (typeof 宽们)[number]) {
  test.describe.configure({ mode: "serial" });

  const 记录: { 宽: number; 摆法: string; 屏: string; 问题: 排版问题[] }[] = [];
  // 状态放在函数里：同一个 worker 里几份 spec 共用这个模块，放外面会串
  const 见过的已知 = new Set<string>();

  // 数据在企业版服务起之前就灌好了（e2e-layout/企业版.ts，库只给闸门用、每轮重建），这里不用灌也不用删
  test.afterAll(async () => {
    // 只看清单里标了在这个宽度出现过的条目；单跑某一组时别的组才有的问题本来就看不到，三个宽度九组都跑完再信这份名单
    const 好了 = 现存问题.filter((x) => x.在哪几组.some((g) => g.startsWith(`${宽} `)) && !见过的已知.has(x.键)).map((x) => x.键);
    if (好了.length) console.log(`\n排版闸门 ${宽} 宽：现存问题清单里这 ${好了.length} 条这一轮没再出现，整轮确认修好后从 e2e-layout/现存问题.json 删掉：\n${好了.map((k) => `  - ${k}`).join("\n")}`);
    if (出处) { mkdirSync(出处, { recursive: true }); writeFileSync(path.join(出处, `闸门排版问题-${宽}.json`), JSON.stringify(记录, null, 2)); }
  });

  for (const 摆 of 摆法们) {
    test(`${宽} 宽 · ${摆}：主要页面不撑破、不被切、不被盖住`, async ({ page }) => {
      test.setTimeout(10 * 60_000);
      await page.setViewportSize({ width: 宽, height: 680 });
      await 企业版进门(page);
      await page.evaluate((m) => {
        try {
          localStorage.setItem("rail-w", m === "左栏最宽" ? "360" : "220");
          localStorage.setItem("dock-w", "380");
        } catch { /* 存不下就是默认 */ }
      }, 摆);
      const 这一组: string[] = [];
      for (const p of 页们()) {
        await 去(page, p.址, 摆, p.存, p.饼);
        for (const [比例, 段] of [[0, "顶"], [1, "底"]] as const) {
          await 滚到(page, 比例);
          // 表格还在转圈时量，转着的圈会算成伸出几像素（T-1666）：等圈没了再量，等不到照量
          await expect(page.locator(".ant-spin-spinning:visible")).toHaveCount(0, { timeout: 8_000 }).catch(() => undefined);
          // 浮窗开着的顶上那屏：正文从它底下过是设计如此，盖没盖页头 / 左栏另用 浮窗遮挡 量；滚到底照通用规则量
          const 浮窗顶屏 = 摆 === "AI栏常驻" && 段 === "顶" && (await page.locator(".dock-float:not(.is-min)").count()) > 0;
          const 问题 = 浮窗顶屏
            ? [...(await 查排版(page, { 忽略: [...忽略, ".dock-float"] })), ...(await 浮窗遮挡(page))]
            : await 查排版(page, { 忽略 });
          if (!问题.length) continue;
          const 屏 = `${p.名}-${段}`;
          记录.push({ 宽, 摆法: 摆, 屏, 问题 });
          for (const x of 问题) if (已知.has(键(p.名, x))) 见过的已知.add(键(p.名, x));
          const 新的 = 问题.filter((x) => !已知.has(键(p.名, x)));
          if (新的.length) 这一组.push(`「${屏}」\n${说问题(新的)}`);
          if (出处) { mkdirSync(出处, { recursive: true }); await page.screenshot({ path: path.join(出处, `${宽}-${摆}-${屏}.png`) }); }
        }
      }
      if (!只记) expect(这一组, `${宽} 宽 · ${摆}：\n${这一组.join("\n\n")}`).toEqual([]);
    });
  }
}
