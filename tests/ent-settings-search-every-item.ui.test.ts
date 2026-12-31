/**
 * 1215A-19：设置搜索「每一项」遍历：搜得到、点得过去、落点那一行（页面上 data-set-id 对应元素）在视口内；
 * 宽度 1280 / 1440 / 390 各量一次目录和内容不横向滚。
 * 数据全是编的；不用日期。遍历的是系统管理员 + 企业版 + 组织架构有值的页面，
 * 页面上没渲染出锚的（要真数据才出的卡：业务配置、AI、字典、飞书同步、成员树等，这里的假数据撑不起来）只记日志不判红；
 * 组织规则、功能开关、数据统计起算日、个人资料这几组用假数据能撑起来，必须落得到（下面「必须落」）。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";
import { 北京日期 } from "./helpers/beijing-date";
import { 备好现场 } from "./helpers/stuck-stack";
import { 设置项们, 搜设置 } from "@/lib/enterprise/settings-registry";

let browser: Browser, 页包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    // 读余额提醒回 null（= 这人看不了，整块不出）：回假对象会让输入框当成改过，手机一组两段同挂时切组被「没保存」拦住
    window.__act=(n)=>n==='读余额提醒Action'?null:({ok:false,error:'不测'});
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content' style={{padding:'22px 26px'}}><V business={DEFAULT_BUSINESS} {...p}/></main></div></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 人 = (id: string, name: string) => ({ id, name, email: id, title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, 业务角色: ["director"] });
const 组织架构 = {
  部门: [], 成员: [], 新建限角色待拦ids: undefined, 能改: true, 是老板: true, 线索不设配额: null,
  功能开关: { market_judge: false, scan_detect: true, repeat_sleep_assign: false, pending_claim_remind: false, pool_by_line: false, create_roles: false, paste_direct_write: false, paste_confirm_first: false, paste_autofill: true, paste_autoadvance: true, feishu_inbound: false },
  直写授权未含: false,
  规则开着: { 按组织看客户: false, 线索分配: false, 字段权限: false, 市场复核: true, 超时自动转: true, 主动放弃: false, 无意义沟通拦: true, 免打扰: true }, 免打扰时段: { 起: 22, 止: 8.5 },
  字段权限: {}, 字段权限挡: null, 改权限: {}, 线索分配: null, 统计起算: null,
};
const props = {
  users: [人("u1", "周宁")], me: { id: "u1", name: "周宁", email: "u1", role: "ADMIN", title: "" },
  isAdmin: true, 只读: false, 只个人: false, 身份: "系统管理员", 企业版: true, 我的角色: ["director"], 回收站: true,
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 导出记录: [], 组织架构,
};

/** 页面上摆着的段（左目录 tab 的 id = set-tab-<段>） */
async function 在场段们(page: Page) {
  const 全 = new Set<string>();
  const 组们 = await page.locator("[id^='set-grp-']").evaluateAll((els) => els.map((e) => e.id));
  for (const id of 组们) {
    await page.locator(`[id="${id}"]`).click();
    for (const t of await page.locator("[id^='set-tab-']").evaluateAll((els) => els.map((e) => e.id.replace("set-tab-", "")))) 全.add(t);
  }
  return 全;
}

/**
 * 页面的 setTimeout / rAF / Date 换成假钟（T-1081）：产品「跳过去再对齐」的定时（0.1 / 0.4 / 0.9 / 1.6 秒、找锚 10×0.15 秒）照原时长走完，但不真等。
 * 每推一格让浏览器画两帧真帧（装假钟前先存下原生 rAF），懒挂载的观察器和排版才跟得上。
 */
const 装假钟 = async (page: Page) => {
  // 真帧等不到（和别的浏览器用例挤在一台机器上，页面整段不出帧）最多等 250 毫秒真时间就往下走：GitHub 上卡死过两次，各 25 分钟
  await page.addInitScript(() => {
    const 帧 = window.requestAnimationFrame.bind(window), 等 = window.setTimeout.bind(window);
    (window as unknown as { __两帧: () => Promise<void> }).__两帧 = () => new Promise<void>((好) => { 等(好, 250); 帧(() => 帧(() => 好())); });
  });
  await page.clock.install();
};
const 格 = 200;
class 页面卡住 extends Error {}
async function 走(page: Page, 毫秒: number) {
  let 钟: NodeJS.Timeout | undefined;
  const 到点 = new Promise<never>((_, 坏) => { 钟 = setTimeout(() => 坏(new 页面卡住(`页面 60 秒没往下走（在走 ${毫秒} 毫秒假时间）`)), 60_000); });
  try { await Promise.race([走一段(page, 毫秒), 到点]); } finally { clearTimeout(钟); }
}
async function 走一段(page: Page, 毫秒: number) {
  for (let 过 = 0; 过 < 毫秒; 过 += 格) {
    await page.clock.runFor(Math.min(格, 毫秒 - 过));
    await page.evaluate(() => (window as unknown as { __两帧: () => Promise<void> }).__两帧());
  }
}

it("1280 / 1440 / 1920 / 1024 / 390：目录和内容不横向滚，目录里同时只有一项亮", async () => {
  for (const w of [1280, 1440, 1920, 1024, 390]) {
    const { page, errors } = await 开页(browser, 页包, props, w);
    try {
      await page.getByRole("searchbox", { name: "搜索设置" }).waitFor();
      for (const 组 of ["people", "lead", "data"]) {
        const 钮 = page.locator(`#set-grp-${组}`);
        if (await 钮.count()) { await 钮.click(); await page.waitForTimeout(150); }
        const 横 = await page.evaluate(() => {
          const nav = document.querySelector(".set-nav") as HTMLElement | null, body = document.querySelector(".set-body") as HTMLElement | null;
          return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 目录: nav ? nav.scrollWidth - nav.clientWidth : 0, 内容: body ? body.scrollWidth - body.clientWidth : 0 };
        });
        // 390 宽目录是一排可左右划的小标签（settings.css 有意为之，overflow-x:auto），不算「目录横向滚」；只量页和内容
        expect(w > 767 ? 横 : { ...横, 目录: 0 }, `${w} 宽 · ${组}`).toEqual({ 页: 0, 目录: 0, 内容: 0 });
        // 目录同时只一项亮（二级段 .on 至多 1 个；组按钮用 aria-current 至多 1 个）
        expect(await page.locator(".set-nav-i.on").count(), `${w} 宽 · ${组} 段亮`).toBeLessThanOrEqual(1);
        expect(await page.locator(".set-nav-grp[aria-current='true']").count(), `${w} 宽 · ${组} 组亮`).toBe(1);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 120_000);

// e2e window-sizes 的本机对照：原来守「外接屏直接打开设置不铺满（整块 ≤1040）」；T-1106 起外框随窗口伸缩，改守「外框铺到头、里面的卡和设置行 ≤1000」
it("2560：外框随窗口铺开，卡和设置行仍有上限宽", async () => {
  const { page } = await 开页(browser, 页包, props, 2560);
  try {
    await page.locator(".set-nav").waitFor();
    let 量到 = 0;
    for (const 组 of await page.locator("[id^='set-grp-']").evaluateAll((els) => els.map((e) => e.id))) {
      await page.locator(`[id="${组}"]`).click();
      const r = await page.evaluate(() => {
        const 框 = document.querySelector(".set.set-frame")!.getBoundingClientRect();
        const 宽们 = [...document.querySelectorAll(".set-sec:not([hidden]) :is(.ant-card:not(:has(.ant-table)), .org-rules)")].map((e) => e.getBoundingClientRect().width).filter(Boolean);
        return { 框宽: 框.width, 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 宽们 };
      });
      expect(r.页, 组).toBe(0);
      expect(r.框宽, 组).toBeGreaterThan(2500);
      expect(Math.max(0, ...r.宽们), 组).toBeLessThanOrEqual(1000);
      量到 += r.宽们.length;
    }
    expect(量到).toBeGreaterThan(0);
  } finally { await page.close(); }
});

for (const w of [1280, 390]) {
  it(`${w} 宽：每一项都搜得到、点得过去、落点那行在视口内`, async () => {
    const 栏出错 = new Set<string>(), errors: string[] = [], 卡过 = new Set<string>();
    const 新页 = async () => {
      const 开 = await 开页(browser, 页包, props, w, "", 装假钟);
      开.page.on("console", (m) => { const t = m.text(); const g = t.match(/设置页「(\w+)」这一栏出错/); if (m.type() === "error" && g) 栏出错.add(g[1]); });
      await 开.page.getByRole("searchbox", { name: "搜索设置" }).waitFor();
      return { ...开, 现场: await 备好现场(开.page) };
    };
    let 现 = await 新页(), page = 现.page;
    try {
      const 在场 = await 在场段们(page);
      const 搜不到: string[] = [], 没落点: string[] = [], 屏外: string[] = [];
      let 试了 = 0;
      const 查一项 = async (项: (typeof 设置项们)[number]) => {
        const 框 = page.getByRole("searchbox", { name: "搜索设置" });
        if (项.类型 === "按钮" || 项.id.includes(".act.")) return;
        const 命中 = 搜设置(项.名, 在场, { 企业版: true }).find((h) => h.项.id === 项.id);
        if (!命中) { if ([项.段, ...(项.也在段 ?? [])].some((k) => 在场.has(k))) 搜不到.push(项.id); return; }
        试了++;
        await 框.fill(项.名);
        const 钮 = page.locator(`[data-set-hit="${项.id}"]`);
        if (!(await 钮.count())) { 搜不到.push(`${项.id}（页面结果里没有）`); return; }
        await 钮.first().click();
        // 只认看得见的那份：同一项在「功能开关」页和原段各摆一份，点过的段挂着不卸（藏起来），取页面顺序第一个会取到藏着的
        const 落 = page.locator(`[data-set-id="${项.锚}"]:visible, [id="${项.锚}"]:visible`).first();
        // 最多走 2.5 秒假时间等落点那行露出来（原来是真等 2.5 秒，一百来项没数据的卡每项都等满）
        let 露出 = await 落.isVisible();
        for (let 过 = 0; !露出 && 过 < 2500; 过 += 250) { await 走(page, 250); 露出 = await 落.isVisible(); }
        if (!露出) { 没落点.push(项.id); return; }
        // 跳转后补对齐最长到 1.6 秒：先走 0.8 秒看一次，不在内再走到 2 秒看第二次（假钟，见上）
        const 量 = () => 落.evaluate((el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, h: b.height, vh: window.innerHeight }; });
        // 整块卡比标题栏（高 顶栏）以下能露出的还高：放不进整块，要求顶边紧贴标题栏下面，从头看起
        const 顶栏 = 74;
        const 在 = (r: Awaited<ReturnType<typeof 量>>) => (r.h > r.vh - 顶栏 ? r.top >= 0 && r.top <= 顶栏 + 40 : r.top >= 0 && r.bottom <= r.vh);
        await 走(page, 800);
        let r = await 量();
        if (!在(r)) { await 走(page, 1200); r = await 量(); }
        const 在内 = 在(r);
        if (!在内) 屏外.push(`${项.id}(top ${Math.round(r.top)} bottom ${Math.round(r.bottom)} / ${r.vh})`);
        await 框.fill("");
      };
      for (const 项 of 设置项们) {
        try { await 查一项(项); } catch (e) {
          // 整页偶尔 60 秒不动，原因没查明（T-1861）：把页面当时在跑什么写进日志，换新页从这一项接着查；再卡一次照样红
          if (!(e instanceof 页面卡住)) throw e;
          console.log(`[${w}] 查 ${项.id} 时${e.message}，换新页再查这一项\n${await 现.现场()}`);
          if (卡过.size) throw new Error(`又卡住了：先前 ${[...卡过].join("、")}，这次 ${项.id}`);
          卡过.add(项.id); errors.push(...现.errors);
          void page.close().catch(() => {});
          现 = await 新页(); page = 现.page;
          await 查一项(项);
        }
      }
      console.log(`[${w}] 试了 ${试了}；搜不到 ${搜不到.length}；没落点 ${没落点.length}；屏外 ${屏外.length}`);
      console.log(JSON.stringify({ 搜不到, 没落点, 屏外, 栏出错: [...栏出错] }));
      expect(试了).toBeGreaterThan(50);
      const 必须落 = 设置项们.filter((x) => /^(org\.rule\.|org\.switch\.|org\.stats_start|profile\.name)/.test(x.id) && !x.id.endsWith("no_quota") && !x.id.endsWith("lead_giveup_monthly") && !x.id.endsWith("no_reach_max")).map((x) => x.id);
      expect(必须落.length).toBeGreaterThan(10);
      expect(没落点.filter((id) => 必须落.includes(id)), "该落得到的项没落点").toEqual([]);
      expect(搜不到, "搜不到").toEqual([]);
      expect(屏外, "落点不在视口内").toEqual([]);
      expect([...errors, ...现.errors]).toEqual([]);
    } finally { await page.close(); }
  }, 1_500_000);
}

// T-1091 丙3-1：搜部门 / 成员树落到部门树整块（手机是部门下拉），搜历史起算落到起算日那行
for (const w of [1366, 390]) {
  it(`${w} 宽：搜「部门」「成员树」「历史起算」点第一条，落到的块看得见`, async () => {
    const 有部门 = { ...props, 组织架构: { ...组织架构, 部门: [{ id: "d1", name: "编造部", parentId: null, sort: 0 }], 历史起算: { 日期: null, 已到: false, 今天: 北京日期(0), 生效于: null } } };
    const { page, errors } = await 开页(browser, 页包, 有部门, w);
    try {
      const 框 = page.getByRole("searchbox", { name: "搜索设置" });
      for (const 词 of ["部门", "成员树", "历史起算"]) {
        await 框.fill(词);
        const 钮 = page.locator("[data-set-hit]").first();
        const id = (await 钮.getAttribute("data-set-hit"))!;
        const 锚 = 设置项们.find((x) => x.id === id)!.锚;
        await 钮.click();
        const 落 = page.locator(`[data-set-id="${锚}"]:visible, [id="${锚}"]:visible`).first();
        await 落.waitFor();
        await expect.poll(() => 落.evaluate((el) => { const b = el.getBoundingClientRect(); return b.top < window.innerHeight && b.bottom > 0 && b.height > 0; }), { message: `${词} → ${id}`, timeout: 4000 }).toBe(true);
        console.log(`[${w}] ${词} → ${id} → ${锚}`);
        await 框.fill("");
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 60_000);
}
