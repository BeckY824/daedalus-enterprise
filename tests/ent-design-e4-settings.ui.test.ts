/**
 * 设计语言 E4 · 设置（11-22；落地计划-客户详情设计 E4 节）：
 *   K6  回收站 1024 宽（设置正文约 494）横向溢出 42px、长客户名推到 64px：表格按列宽排，名称列分剩下的、长名字省略号
 *   D09 成员表行内动作「图标 + 字」（编辑、停用、恢复、办离职），用 L-B 定的 .row-act 款；行上不标红；1024 / 1366 设置正文里不横滚、点得中；390 点击区 ≥44
 *   「总管理」角色标签红 → 灰（红按规则只给出问题；D1 实测）
 *   D19 设置卡片里的小节标题（Title 5）和卡头同号 15；D16 设置锁「已发给…」、首页模型备注的小字绿用 --success-text
 *   D22 层级：设置已改整页、无浮层（12-07）
 * 宽度：设置正文 1024 宽时 494、1366 宽时约 784（.set 1040 − 左栏 200 − 间距 − 卡片内边距），手机 390 约 358
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
const 长 = "某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期".repeat(2);
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Typography,Select} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import TrashTab from '@/app/(app)/settings/TrashTab';import MembersTab from '@/app/(app)/settings/MembersTab';import AuditTab from '@/app/(app)/settings/AuditTab';import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 长=${JSON.stringify(长)};
    const 条=(i,表)=>({表,id:'t'+i,名称:长+i,客户:表==='Customer'?null:{id:'c'+i,name:长,也删了:false},deletedAt:'2026-11-20T00:00:00.000Z',剩几天:20,连带:表==='Customer'?{联系人:3,项目:2,沟通记录:12}:undefined});
    // 合并客户第一批（11-25）：__并入 = 再加一位已并入别家的客户（恢复、彻底删除灰着）
    window.__act=(名)=>名==='回收站列表动作'?{ok:true,能彻底删除:true,条目:[条(1,'Customer'),{...条(2,'Project'),有已确认回款:window.__回款?true:undefined},条(3,'Contact'),条(4,'FollowUp'),...(window.__并入?[{...条(5,'Customer'),已并入:{id:'A',名:长}}]:[])]}:{ok:true};
    const 人=(id,name,角色,active=true)=>({id,name,email:id,title:'',role:'SALES',active,customerCount:12,oppCount:0,项目阶段:{线索:2,商机:1},业务角色:角色,系统管理员:角色.includes('director')?{on:true,有线:false}:undefined,followCount:30});
    const 们=[人('boss','老板'+长,['director']),人('u1','销售甲',['sales']),人('u2','管理员乙',['admin']),人('u3','走了的丙',['sales'],false)];
    const 日志=[{id:'a1',at:'2026-11-28T10:00:00.000Z',userName:'系统管理员',action:'update',entity:'Setting',summary:'改组织规则：超长摘要'+'x'.repeat(80),detail:JSON.stringify({公海:{持有上限开:true,默认上限:3},超长键:'v'.repeat(120)})}];
    window.__render=({页,宽,isAdmin,并入,回款})=>(window.__并入=并入,window.__回款=回款,createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><BusinessProvider value={DEFAULT_BUSINESS}><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
      {页==='零件'?<><Typography.Title level={5}>状态显示名</Typography.Title><span className='set-lock-sent'>已发给总管理</span><span className='mp-note'>备注</span><div className='setm' data-k='setm'><Select open aria-label='下拉' options={[{value:'a',label:'甲'}]}/></div></>:页==='回收站'?<TrashTab/>:页==='日志'?<AuditTab logs={日志}/>:<MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={isAdmin!==false} 用邮箱登录={false} 企业版 下属可停用={isAdmin===false?['u1']:[]}/>}
    </div></BusinessProvider></App></ConfigProvider>));`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 正文宽 = (w: number) => (w >= 1366 ? 784 : w >= 1024 ? 494 : w - 32);
async function 开(页: "回收站" | "成员" | "零件" | "日志", w: number, isAdmin = true, 并入 = false, 回款 = false) {
  const r = await 开页(browser, bundle, { 页, 宽: 正文宽(w), isAdmin, 并入, 回款 }, w);
  await r.page.locator(页 === "零件" ? ".set-lock-sent" : 页 === "回收站" || 页 === "日志" ? (w < 768 ? (页 === "回收站" ? ".set-trash-cards li.dl-card" : ".audit-cards li.dl-card") : "tr.ant-table-row") : ".member-table tr.ant-table-row").first().waitFor();
  return r;
}
/** 正文（.set-body）里横向伸出去多少：表格比正文宽、或表格自己出了横滚 */
const 伸出 = (page: Page) => page.evaluate(() => {
  const 体 = document.querySelector(".set-body")!;
  const 表 = 体.querySelector(".ant-table, .dl-cards")!;
  return { 正文: Math.max(0, 体.scrollWidth - 体.clientWidth), 表: Math.max(0, 表.getBoundingClientRect().right - 体.getBoundingClientRect().right) };
});
/** 回收站一行：电脑是表格行，手机是一张卡 */
const 行选 = (w: number) => (w < 768 ? ".set-trash-cards li.dl-card" : "tr.ant-table-row");
/** 名字真写全：连里面的元素都不裁宽、不裁高，且折了行（超长名一行放不下） */
const 写全 = (l: Locator) => l.evaluate((el) => {
  const 们 = [el, ...el.querySelectorAll("*")].filter((x) => getComputedStyle(x).display !== "inline");
  return [们.every((x) => x.scrollWidth <= x.clientWidth + 1), 们.every((x) => x.scrollHeight <= x.clientHeight + 2), el.getBoundingClientRect().height > 30];
});
const 点得中 = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }));

for (const w of [1024, 1280, 1366, 390]) {
  it(`K6 回收站 ${w} 宽 + 超长客户名：正文不横向溢出，名称省略号，「恢复」「彻底删除」点得中`, async () => {
    const { page, errors } = await 开("回收站", w);
    try {
      expect(await 伸出(page)).toEqual({ 正文: 0, 表: 0 });
      // 每行「恢复」+「⋯」（彻底删除在菜单里）。手机卡片比表格行高，后两张在首屏下面：逐个滚到眼前再量点不点得中
      const 钮选 = `${行选(w)} .ant-btn`;
      // 每行「恢复」+「⋯」（彻底删除在菜单里）。只有手机卡片高、后几张在屏外，先滚到眼前；电脑宽不滚，免得把横滚区里的钮也滚出来
      if (w < 768) for (const b of await page.locator(钮选).all()) {
        await b.evaluate((el) => el.scrollIntoView({ block: "center" }));
        expect(await b.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })).toBe(true);
      } else expect(await 点得中(page, 钮选)).toEqual(Array(8).fill(true));
      expect(await page.locator(钮选).count()).toBe(8);
      // 电脑宽名称格是省略号；手机卡片里名字写全（折行、不截），都不整串撑开
      if (w < 768) {
        const 名 = page.locator(行选(w)).first().locator(".dl-card-name");
        expect(await 名.innerText()).toContain("某某超长名字");
        expect(await 写全(名)).toEqual([true, true, true]);
      } else {
        const 名 = page.locator("tr.ant-table-row").first().locator(".ant-typography-ellipsis").first();
        expect(await 名.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const w of [1024, 390]) {
  it(`[合并客户第一批 11-25] 回收站 ${w}：已并入别家的客户写「已并入 → A」（一行省略），恢复、彻底删除灰着，悬停说只能在 A 上撤回合并；别的行照旧`, async () => {
    const { page, errors } = await 开("回收站", w, true, true);
    try {
      const 行 = page.locator(行选(w)).nth(4);
      const 标 = 行.getByTestId("trash-merged");
      // 电脑宽「已并入 → A」一行省略；手机卡片里小字标「已并入」、后面 A 写全
      if (w < 768) {
        expect(await 行.innerText()).toMatch(/已并入\s*→ 某某超长名字/);
        expect(await 写全(标)).toEqual([true, true, true]);
        expect(await 标.evaluate((el) => el.getBoundingClientRect().right <= el.closest("li")!.getBoundingClientRect().right)).toBe(true);
      } else {
        expect(await 标.innerText()).toMatch(/^已并入 → 某某超长名字/);
        expect(await 标.evaluate((el) => [getComputedStyle(el).textOverflow, el.scrollWidth > el.clientWidth])).toEqual(["ellipsis", true]);
      }
      const 钮们 = 行.locator(".ant-btn");
      expect(await 钮们.count()).toBe(2);
      for (const b of await 钮们.all()) expect(await b.isDisabled()).toBe(true);
      await 行.getByTestId("trash-merged-acts").hover();
      const 提示 = page.locator(".ant-tooltip:not(.ant-tooltip-hidden)");
      await 提示.waitFor();
      expect((await 提示.innerText()).trim()).toBe(`只能在「${"某某超长名字的智能制造装备与工业自动化系统集成有限公司华东区域采购项目第二期".repeat(2)}」上撤回合并`);
      // 别的行的「恢复」照常能点
      expect(await page.locator(行选(w)).first().getByRole("button", { name: "恢复" }).isDisabled()).toBe(false);
      expect(await 伸出(page)).toEqual({ 正文: 0, 表: 0 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const w of [1280, 390]) {
  it(`[小修2] 回收站 ${w}：有已确认回款的行「有已确认的回款，不会自动清」最多两行、第二行不孤字、不撑出表格；没回款的行仍写「还剩 N 天」`, async () => {
    const { page, errors } = await 开("回收站", w, true, false, true);
    try {
      const 行们 = page.locator(行选(w));
      // 「还剩 / 不会自动清」在删除时间那一格：电脑是第 2 列，手机是卡片里「删除时间」那一行
      const 时间 = (i: number) => (w < 768 ? 行们.nth(i).locator(".dl-card-extra", { hasText: "删除时间" }) : 行们.nth(i).locator("td").nth(1));
      const 句 = 时间(1).locator(".ant-typography").first();
      expect((await 句.innerText()).replace(/\s+/g, "")).toBe("有已确认的回款，不会自动清");
      const 量 = await 句.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const 行 = new Set([...r.getClientRects()].map((x) => Math.round(x.top))); const 格 = el.closest("td, .dl-card-extra")!.getBoundingClientRect(); return { 行数: 行.size, 出格: Math.max(0, [...r.getClientRects()].reduce((m, x) => Math.max(m, x.right), 0) - 格.right) }; });
      expect(await 句.locator("span").allInnerTexts()).toEqual(["有已确认的回款，", "不会自动清"]); // 只在两小句之间折，不从句中间断开、不孤字
      expect(await 句.locator("span").evaluateAll((els) => els.map((e) => e.getClientRects().length))).toEqual([1, 1]);
      expect(量.行数).toBeLessThanOrEqual(2);
      expect(量.出格).toBe(0);
      expect(await 时间(0).innerText()).toContain("还剩 20 天");
      expect(await 伸出(page)).toEqual({ 正文: 0, 表: 0 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("D09 成员表（系统管理员）：行内动作「编辑」「停用」「恢复」图标 + 字，.row-act 款（不带框、蓝字）；停用不标红", async () => {
  const { page, errors } = await 开("成员", 1366);
  try {
    const 行 = page.locator(".member-table tr.ant-table-row");
    for (const [名, 字] of [["编辑 销售甲", "编辑"], ["停用成员 销售甲", "停用"], ["恢复成员 走了的丙", "恢复"]]) {
      const b = 行.getByRole("button", { name: 名, exact: true });
      expect((await b.innerText()).trim(), 名).toBe(字);
      expect(await b.locator(".anticon").count(), 名).toBe(1);
      const s = await b.evaluate((el) => { const c = getComputedStyle(el); return { 框: c.borderTopColor, 底: c.backgroundColor, 类: el.className }; });
      expect(s.框).toBe("rgba(0, 0, 0, 0)");
      expect(s.底).toBe("rgba(0, 0, 0, 0)");
      expect(s.类).toMatch(/\brow-act\b/);
      expect(s.类).not.toMatch(/ant-btn-dangerous/);
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("D09 成员表（直属上级，不是系统管理员）：「办离职」图标 + 字", async () => {
  const { page, errors } = await 开("成员", 1366, false);
  try {
    const b = page.getByRole("button", { name: "给 销售甲 办离职", exact: true });
    expect((await b.innerText()).trim()).toBe("办离职");
    expect(await b.locator(".anticon").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [1024, 1280, 1366]) {
  it(`D09 成员表 ${w} 宽：操作列放得下两颗带字的键、不被裁，点得中；1366 正文里不横滚`, async () => {
    const { page, errors } = await 开("成员", w);
    try {
      const 行 = page.locator(".member-table tr.ant-table-row").nth(1);
      const 格 = await 行.locator("td").last().evaluate((el) => el.getBoundingClientRect().toJSON()) as DOMRect;
      for (const sel of ['[aria-label="编辑 销售甲"]', '[aria-label="停用成员 销售甲"]']) {
        const r = await page.locator(sel).evaluate((el) => el.getBoundingClientRect().toJSON()) as DOMRect;
        expect(r.right, sel).toBeLessThanOrEqual(格.right + 0.5);
        expect(r.left, sel).toBeGreaterThanOrEqual(格.left - 0.5);
        expect(Math.abs(r.top - 格.top - (格.height - r.height) / 2), `${sel} 同一行`).toBeLessThan(2);
      }
      // 表格自己可能横滚（1024 本来就滚），滚到最右再点
      await page.locator(".member-table .ant-table-content, .member-table .ant-table-body").first().evaluate((el) => { el.scrollLeft = el.scrollWidth; });
      expect(await 点得中(page, '[aria-label="编辑 销售甲"], [aria-label="停用成员 销售甲"]')).toEqual([true, true]);
      if (w >= 1366) expect(await page.locator(".member-table .ant-table-content, .member-table .ant-table-body").first().evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect((await 伸出(page)).正文).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("D09 成员表 390 触屏：带字的键点击区 ≥44、两颗同一行、在格子里", async () => {
  const { page, errors } = await 开("成员", 390);
  try {
    const 键 = page.locator('[aria-label="编辑 销售甲"], [aria-label="停用成员 销售甲"]');
    const 框们 = await 键.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON())) as DOMRect[];
    expect(框们.every((r) => r.height >= 44 && r.width >= 44)).toBe(true);
    expect(Math.abs(框们[0].top - 框们[1].top)).toBeLessThan(1);
    const 格 = await page.locator(".member-table tr.ant-table-row").nth(1).locator("td").last().evaluate((el) => el.getBoundingClientRect().toJSON()) as DOMRect;
    expect(框们[1].right).toBeLessThanOrEqual(格.right + 0.5);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「总管理」「管理员」角色标签灰（不再红）；销售标签照旧默认灰", async () => {
  const { page, errors } = await 开("成员", 1366);
  try {
    const 标 = page.locator(".member-role-tag");
    const 色们 = await 标.evaluateAll((els) => els.map((el) => ({ 字: el.textContent, 类: el.className })));
    for (const x of 色们) expect(x.类, x.字 ?? "").not.toMatch(/ant-tag-red|ant-tag-color-red/);
    expect(色们.map((x) => x.字)).toEqual(expect.arrayContaining(["总管理"]));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

const 色 = (page: Page, v: string) => page.evaluate((x) => { const d = document.createElement("i"); d.style.color = `var(${x})`; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; }, v);
const 算 = (page: Page, sel: string, k: string) => page.locator(sel).first().evaluate((el, kk) => getComputedStyle(el).getPropertyValue(kk), k);

it("D19 / D16：设置小节标题 15（同卡头）；「已发给…」、模型备注小字绿用 --success-text", async () => {
  const { page, errors } = await 开("零件", 1366);
  try {
    expect(await 算(page, ".set-body h5.ant-typography", "font-size")).toBe("15px");
    const 深绿 = await 色(page, "--success-text");
    expect(await 算(page, ".set-lock-sent", "color")).toBe(深绿);
    expect(await 算(page, ".mp-note", "color")).toBe(深绿);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("D22（12-07 改）：设置不再是浮层——设置页没有 .setm 浮层样式；下拉层级在气泡层（1030）之上", async () => {
  const { page, errors } = await 开("零件", 1366);
  try {
    // 设置内容就在正文区（.set-body）里，不是 fixed 浮层；旧 .setm 零件没有任何层级样式
    expect(await 算(page, "[data-k=setm]", "position")).toBe("static");
    expect(await 算(page, "[data-k=setm]", "z-index")).toBe("auto");
    expect(await page.locator(".set-body [data-k=setm]").count()).toBe(1);
    expect(await page.locator(".setm-box, .setm-scroll").count()).toBe(0);
    const 下拉 = page.locator(".ant-select-dropdown").first();
    await 下拉.waitFor();
    expect(Number(await 下拉.evaluate((el) => getComputedStyle(el).zIndex))).toBeGreaterThan(1030);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

for (const w of [1280, 390]) {
  it(`操作日志展开区 ${w} 宽：.audit-detail 字号跟正文（桌面 14、手机 15）且不撑出横滚`, async () => {
    const { page, errors } = await 开("日志", w);
    try {
      if (w < 768) await page.locator(".audit-cards").getByRole("button", { name: "详情" }).first().click();
      else await page.locator(".ant-table-row-expand-icon").first().click();
      const 详 = page.locator(".audit-detail").first();
      await 详.waitFor();
      const 正文字号 = parseFloat(await 算(page, "body", "font-size"));
      const 详字号 = parseFloat(await 算(page, ".audit-detail", "font-size"));
      expect(详字号).toBeGreaterThanOrEqual(正文字号);
      expect(详字号).toBe(w < 768 ? 15 : 14); // 手机正文 15（T-1101 c2）
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      expect((await 伸出(page)).正文).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
