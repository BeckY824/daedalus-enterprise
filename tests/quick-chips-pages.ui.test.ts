/** 常用筛选胶囊摆进真的客户页、项目页（T-0860 返修）：筛的那一下表格不动、「列」不掉行；停用的老值能存能套；看不到的负责人跳过；久未跟进和手动选同一个地址；慢取不冲掉刚做的 */
import { 选到 } from "./helpers/pick-option";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomersView from '@/app/(app)/customers/CustomersView';import ProjectsView from '@/app/(app)/projects/ProjectsView';
    import {UserPrefProvider} from '@/lib/user-pref-client';import {改胶囊} from '@/lib/quick-chips';import {themeConfig} from '@/lib/theme';
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小李',email:'s2',role:'SALES',active:true}];
    const 客=(id)=>({id,name:'客户'+id,phone:null,school:null,grade:null,major:null,followStatus:'待跟进',decisionStatus:'了解中',custStatus:'潜在',salesOwnerId:'me',salesOwnerName:'小王',createdAt:'2020-01-01T00:00:00.000Z',updatedAt:'2020-01-01T00:00:00.000Z',lastFollowAt:null,signedAmount:0,referrerCustomerId:null,referrerName:null,channelId:null,channelName:null,expectedSignAt:null,remark:null,addrCountry:null,extra:{},customerNo:12});
    const 项=(id)=>({id,name:'项目'+id,customerId:'c'+id,customerName:'客户'+id,ownerId:id==='p1'?'me':'u2',ownerName:'小王',phase:'线索',node:'潜客培育',result:null,exceptionCategory:null,exceptionReason:null,pooled:false,amount:1,currency:'CNY',updatedAt:'2020-01-01T00:00:00.000Z'});
    const 渠道=[{value:'c1',label:'展会'},{value:'c2',label:'老渠道（已停用）'}];
    const 板列=(i)=>({列:'列'+i,名:'第'+i+'列',色:'线索',阶段:'线索',空态:'空',数:0,合计:[],待核数:0,行:[]});
    let n=0;
    window.__render=(p)=>{
      if(p.我名)users[0].name=p.我名;
      const 键='chips:'+(p.页??'customers');window.__库=p.胶囊??[];
      window.__act=(名)=>名==='项目标签筛选项'?new Promise(r=>{window.__放=()=>r({启用:['标签甲'],停用:[]})}):{ok:true};
      const 改常用=async(页,操作)=>{const r=改胶囊(页,window.__库,操作,()=>'新'+(++n));if(r.ok)window.__库=r.值;return r.ok?r:{...r,值:window.__库}};
      (window.__root??=createRoot(document.getElementById('root'))).render(<ConfigProvider locale={zhCN} theme={themeConfig}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><我Provider value={{id:'me',name:'小王'}}>
        <UserPrefProvider value={{人:'me',视图中:false,值:{[键]:window.__库},存:async()=>({ok:true,值:null}),改常用}}>
        {p.页==='projects'
          ?<div className='proj-wrap'><ProjectsView 我id='me' 行={[项('p1'),项('p2')]} 列={Array.from({length:p.列数??0},(_,i)=>板列(i))} 总数={2} 页={1} 每页={20} users={users} 企业版 换回客户列表={!!p.市场} 市场={p.市场?{视角:'市场管理',创建人们:users}:null} 渠道筛选项={渠道} filters={{keyword:'',ownerId:'',pool:'',recycled:'',f:'',phase:'',node:'',channelId:'',level:'',projTag:'',source:'',createdFrom:'',createdTo:'',...p.筛}}/></div>
          :<CustomersView rows={[客('c1'),客('c2')]} total={2} page={1} requestedPage='1' pageSize={20} users={users} channels={[]} 客户数={2} 企业版 项目看板 能新建和领取 渠道筛选项={渠道} 旧职位={['老职位']} 分配方式筛选名={['指定分配','老分配']} 分配方式选项={['指定分配']} 客户状态选项={['潜在','意向']} 胶囊负责人={['me']} 等级排序={p.排}
            filters={{keyword:'',salesOwnerId:'',custStatus:'',phase:'',node:'',triState:'',grade:'',level:'',channelId:'',idleDays:'',createdFrom:'',createdTo:'',xf:'',phone:'',sort:'',scope:'visible',...p.筛}} 客户范围={{值:'visible',默认:'visible',选项:['mine','joined','visible']}}/>}
        </UserPrefProvider></我Provider></BusinessProvider></App></ConfigProvider>);
    };
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 颗 = (id: string, 名: string, 筛: Record<string, string>) => ({ id, 名, 筛 });
const 开 = async (p: Record<string, unknown>, 宽 = 1440, 看法 = "列表") => {
  const r = await 开页(browser, 包, p, 宽, "", (page) => page.addInitScript((v) => localStorage.setItem("projects-view", JSON.stringify(v)), 看法));
  await r.page.addStyleTag({ content: 宽 >= 768 ? "#root{margin-left:220px;padding:22px 26px}" : "#root{padding:14px 12px}" });
  await r.page.locator(看法 === "看板" ? ".pipe" : ".list-bar").first().waitFor();
  return r;
};
const 地址 = async (page: Page) => {
  const 末 = await page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed?.at(-1) ?? "");
  return Object.fromEntries(new URLSearchParams(末.split("?")[1] ?? ""));
};
const 点 = (page: Page, 名: string) => page.getByRole("button", { name: 名, exact: true }).click();

/** 表格顶边、「列」钮顶边、筛选组高、页面横滚、存为常用看不看得见 */
const 量一次 = (page: Page) => page.evaluate(() => {
  const 上 = (s: string) => { const e = [...document.querySelectorAll(s)].find((x) => (x as HTMLElement).getClientRects().length); return e ? Math.round(e.getBoundingClientRect().top * 10) / 10 : null; };
  const 条 = document.querySelector(".list-bar")!, 列 = [...条.querySelectorAll("button")].filter((x) => x.getClientRects().length).find((x) => /^(列|列设置|显示列)/.test(x.textContent!.trim() || x.getAttribute("aria-label") || ""));
  const 存 = document.querySelector(".qc-save");
  return { 表: 上(".ant-table-wrapper, .dl-cards, [class*='-card-list']"), 条高: Math.round(条.getBoundingClientRect().height), 列距: 列 ? Math.round(列.getBoundingClientRect().top - 条.getBoundingClientRect().top) : null,
    横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth, 存见: !!存 && getComputedStyle(存).visibility === "visible", 存宽: 存 ? Math.round(存.getBoundingClientRect().width) : 0 };
});
/** 筛选行按实测宽度收放，机器慢时一加载就量会量到收放前的样子：隔 150 毫秒量一次，连着三次一样才算数 */
const 量 = async (page: Page) => {
  let 上次 = await 量一次(page), 同 = 0;
  for (let i = 0; i < 40 && 同 < 2; i++) {
    await page.waitForTimeout(150);
    const 这次 = await 量一次(page);
    同 = JSON.stringify(这次) === JSON.stringify(上次) ? 同 + 1 : 0;
    上次 = 这次;
  }
  if (同 < 2) throw new Error("量了 40 次版面还没停下来");
  return 上次;
};

/** 手机客户页：只看星标 / 重置 / 常用筛选在「筛选」面板里（UI-1226 丑四），电脑上就在筛选行里 */
const 开面板 = async (page: Page) => {
  await page.locator(".list-bar .filter-sheet-btn").click();
  await page.locator(".filter-sheet-body .list-reset:not(.qc-save)").waitFor({ state: "attached" });
  await page.waitForTimeout(400);
};

for (const 页 of ["customers", "projects"]) for (const 宽 of [390, 1024, 1280, 1440])
  it(`${页} ${宽}：没存过的人一筛，表格顶边不动、「列」不掉行，「存为常用」才看得见`, async () => {
    const 甲 = await 开({ 页 }, 宽), 前 = await 量(甲.page);
    const 乙 = await 开({ 页, 筛: { createdFrom: "2020-01-01" } }, 宽), 后 = await 量(乙.page);
    if (process.env.QC_SHOT) { await 甲.page.screenshot({ path: `${process.env.QC_SHOT}/${页}-${宽}-0.png` }); await 乙.page.screenshot({ path: `${process.env.QC_SHOT}/${页}-${宽}-1.png` }); }
    expect(前.表).not.toBeNull(); expect(后.表).toBe(前.表); expect(后.条高).toBe(前.条高); expect(后.列距).toBe(前.列距);
    if (宽 >= 768) expect(后.条高).toBeLessThanOrEqual(40);
    const 面板 = 页 === "customers" && 宽 < 768;
    if (面板) {
      expect(后.横滚).toBe(0);
      await 开面板(甲.page); await 开面板(乙.page);
      expect(await 甲.page.getByRole("button", { name: "存为常用" }).count()).toBe(0);
      const 存 = 乙.page.locator(".filter-sheet-body").getByRole("button", { name: "存为常用" });
      await expect.poll(() => 存.isVisible()).toBe(true);
      expect(await 存.innerText()).toContain("存为常用");
      await 乙.page.keyboard.press("Escape"); await 乙.page.locator(".filter-sheet-body").waitFor({ state: "hidden" });
    } else {
      expect([前.存见, 后.存见, 后.横滚]).toEqual([false, true, 0]);
      expect(后.存宽 < 60).toBe(宽 < 1440);
      expect(await 乙.page.getByRole("button", { name: "存为常用" }).count()).toBe(1);
    }
    // 点进搜索框会变宽一点，也不许把后面的挤下去
    await 乙.page.locator(".list-bar .ant-input-affix-wrapper input").first().focus(); await 乙.page.waitForTimeout(400);
    expect((await 量(乙.page)).条高).toBe(前.条高);
    expect(甲.errors.concat(乙.errors)).toEqual([]);
    await 甲.page.close(); await 乙.page.close();
    // 外面那几个下拉也选上（变成「名 · 值 ×」标签）、更多筛选里再挂一项：照样一行。客户页 1024 除外：两枚标签都摆开本来就放不下一行（加这颗之前也折）
    if (页 === "customers" && 宽 === 1024) return;
    const 丙 = await 开({ 页, 筛: { ...(页 === "customers" ? { custStatus: "潜在", salesOwnerId: "me" } : { ownerId: "me" }), level: "A", createdFrom: "2020-01-01" } }, 宽), 满 = await 量(丙.page);
    if (process.env.QC_SHOT) await 丙.page.screenshot({ path: `${process.env.QC_SHOT}/${页}-${宽}-2.png` });
    expect([满.条高, 满.列距, 满.横滚]).toEqual([前.条高, 前.列距, 0]);
    await 丙.page.close();
  });

// T-1116：窄到 320，搜索 / 筛选 / 排序仍是一排（筛了也一样）；只看星标、重置、存为常用在面板里点得开
for (const 宽 of [320, 340, 390])
  it(`customers ${宽}：搜索框、筛选、排序同一排，面板里有只看星标、重置、存为常用`, async () => {
    for (const 筛 of [{}, { createdFrom: "2020-01-01" }]) {
      const { page, errors } = await 开({ 页: "customers", 筛, 胶囊: [颗("a", "甲组", { level: "A" })] }, 宽);
      try {
        const 中线 = await page.locator(".list-bar").first().evaluate((b) => [".ant-input-affix-wrapper", ".filter-sheet-btn", ".dl-sort-btn"]
          .map((s) => { const r = b.querySelector(s)!.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
        expect(Math.max(...中线) - Math.min(...中线), `各格中线 ${中线}`).toBeLessThanOrEqual(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
        await 开面板(page);
        const 板 = page.locator(".filter-sheet-body");
        expect(await 板.locator(".cust-star-only").isVisible()).toBe(true);
        expect(await 板.locator(".qc-chip", { hasText: "甲组" }).isVisible()).toBe(true);
        if ("createdFrom" in 筛) {
          expect(await 板.locator(".list-reset:not(.qc-save)").isVisible()).toBe(true);
          expect(await 板.getByRole("button", { name: "存为常用" }).isVisible()).toBe(true);
        }
        await 点(page, "甲组");
        expect(await 地址(page)).toMatchObject({ level: "A" });
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  });

/** 看板顶边、看板上面那一行的高、「存为常用」 */
const 量看板 = (page: Page) => page.evaluate(() => {
  const 行 = document.querySelector(".pipe-top")!, 存 = document.querySelector(".qc-save")!, 高 = (s: string) => Math.round(行.querySelector(s)!.getBoundingClientRect().height);
  return { 板顶: Math.round(document.querySelector(".pipe")!.getBoundingClientRect().top * 10) / 10, 行高: Math.round(行.getBoundingClientRect().height), 组高: 高(".ant-space"), 存见: getComputedStyle(存).visibility === "visible",
    存宽: Math.round(存.getBoundingClientRect().width), 更多宽: Math.round(行.querySelector("[data-cf-more]")!.getBoundingClientRect().width), 组宽: Math.round(行.querySelector(".ant-space")!.getBoundingClientRect().width),
    横滚: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});
// 看板的筛选行在 .pipe-top 里，不是 .list-bar。列数 0 = 没有「还有 N 列」那一句，12 = 有（真库里就是这样）
for (const [名, 市场] of [["项目看板", false], ["市场看板", true]] as const) for (const 宽 of (process.env.QC_W?.split(',').map(Number) ?? [800, 1024, 1200, 1280, 1440, 1536]))
  it(`${名} ${宽}：筛一项前后看板顶边不动`, async () => {
    for (const 列数 of [0, 12]) {
      const p = { 页: "projects", 市场, 列数 }, { page, errors } = await 开(p, 宽, "看板");
      await page.waitForTimeout(300);
      const 前 = await 量看板(page), 数: unknown[] = [["没筛", 前]];
      const 筛们 = { 创建时间: { createdFrom: "2020-01-01" }, 负责人: { ownerId: "me" }, 进程: { node: "潜客培育" }, 两项: { ownerId: "me", createdFrom: "2020-01-01" } };
      for (const [项, 筛] of Object.entries(筛们)) {
        await page.evaluate((q) => (window as unknown as { __render: (x: unknown) => void }).__render(q), { ...p, 筛 });
        await page.waitForTimeout(350);
        const 后 = await 量看板(page); 数.push([项, 后]);
        if (process.env.QC_SHOT && 项 === "创建时间") await page.screenshot({ path: `${process.env.QC_SHOT}/${名}-${宽}-${列数}列-筛后.png` });
        expect.soft([后.板顶, 后.存见, 后.横滚], `${列数} 列 ${项}`).toEqual([前.板顶, true, 0]);
      }
      if (process.env.QC_LOG) console.log(名, 宽, `${列数}列`, 数.map((x) => JSON.stringify(x)).join("\n   "));
      // 1440 和加「存为常用」之前一样是一行
      if (宽 === 1440 && !市场 && 列数 === 0) expect.soft(前.行高).toBeLessThanOrEqual(40);
      expect.soft(前.存宽).toBeLessThan(60);
      expect(errors).toEqual([]);
      if (process.env.QC_SHOT) { await page.evaluate((q) => (window as unknown as { __render: (x: unknown) => void }).__render(q), p); await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.QC_SHOT}/${名}-${宽}-${列数}列-没筛.png` }); }
      if (process.env.QC_LOG) { await page.addStyleTag({ content: ".ant-space-item:has(> .qc-save){display:none !important}" }); await page.waitForTimeout(350); console.log(名, 宽, `${列数}列 不摆存为常用`, JSON.stringify(await 量看板(page))); }
      await page.close();
    }
  });

it("停用渠道、旧职位、停用的分配方式：下拉还能选，胶囊就能套、能存", async () => {
  const xf = `assignway:${encodeURIComponent("老分配")}`;
  for (const 筛 of [{ channelId: "c2" }, { grade: "老职位" }, { xf }] as Record<string, string>[]) {
    const { page } = await 开({ 胶囊: [颗("a", "甲组", 筛)] });
    await 点(page, "甲组");
    expect(await 地址(page)).toMatchObject(筛);
    await page.locator(".qc-chip.is-on").waitFor();
    await page.close();
    const 存 = await 开({ 筛 });
    await 点(存.page, "存为常用");
    await 存.page.getByRole("textbox", { name: "常用筛选的名字" }).fill("老的");
    await 存.page.locator(".ant-modal-footer .ant-btn-primary").click();
    await 存.page.locator(".qc-chip.is-on", { hasText: "老的" }).waitFor();
    await 存.page.close();
  }
  const 项 = await 开({ 页: "projects", 胶囊: [颗("a", "甲组", { channelId: "c2" })] });
  await 点(项.page, "甲组");
  expect(await 地址(项.page)).toMatchObject({ channelId: "c2" });
  await 项.page.close();
});

it("看不到的负责人：跳过并说一句，别的条件照套；只有这一项就不动；这一页没有的筛选项另说", async () => {
  const { page } = await 开({ 胶囊: [颗("a", "甲组", { salesOwnerId: "u2", level: "A" }), 颗("b", "乙组", { salesOwnerId: "u2" }), 颗("c", "丙组", { salesOwnerId: "me", source: "展会" })] });
  await 点(page, "乙组");
  await page.getByText("「乙组」里的条件现在都用不了：负责人里有现在选不到或看不到的").waitFor();
  expect(await 地址(page)).toEqual({});
  await 点(page, "甲组");
  await page.getByText("负责人里有现在选不到或看不到的，已跳过").waitFor();
  const 址 = await 地址(page);
  expect(址.level).toBe("A"); expect(址.salesOwnerId).toBeUndefined();
  await 点(page, "丙组");
  await page.getByText("这一页没有来源这一项，已跳过").waitFor();
  expect((await 地址(page)).salesOwnerId).toBe("me");
  await page.close();
});

it("久未跟进：没在排序时带「最久没跟进的在前」，已在排的不动", async () => {
  for (const [sort, 要] of [["", "follow-asc"], ["level-asc", "level-asc"]]) {
    const { page } = await 开({ 排: sort, 胶囊: [颗("a", "甲组", { idleDays: "30" })] });
    await 点(page, "甲组");
    expect(await 地址(page)).toMatchObject({ idleDays: "30", sort: 要 });
    await page.close();
  }
});

it("项目标签候选慢：等的时候搜的词不被冲掉；又点了别的胶囊，先点的那次作废", async () => {
  const 胶囊 = [颗("a", "标签组", { projTag: "标签甲" }), 颗("b", "级别组", { level: "A" })];
  const 放 = (page: Page) => page.evaluate(() => (window as unknown as { __放: () => void }).__放());
  const 一 = await 开({ 页: "projects", 胶囊 });
  await 点(一.page, "标签组");
  const 搜 = 一.page.locator(".list-bar .ant-input-affix-wrapper input").first();
  await 搜.fill("新词"); await 搜.press("Enter");
  await expect.poll(async () => (await 地址(一.page)).keyword).toBe("新词");
  await 放(一.page);
  await expect.poll(async () => (await 地址(一.page)).projTag).toBe("标签甲");
  expect((await 地址(一.page)).keyword).toBe("新词");
  await 一.page.close();
  const 二 = await 开({ 页: "projects", 胶囊 });
  await 点(二.page, "标签组"); await 点(二.page, "级别组");
  await expect.poll(async () => (await 地址(二.page)).level).toBe("A");
  await 放(二.page);
  await 二.page.waitForTimeout(150);
  const 址 = await 地址(二.page);
  expect(址.level).toBe("A"); expect(址.projTag).toBeUndefined();
  await 二.page.close();
});

it("项目标签候选慢：等的时候点了「重置」或改了别的筛选项，回来后不再套；搜的词变了不算", async () => {
  const 胶囊 = [颗("a", "标签组", { projTag: "标签甲" })];
  const 放 = async (page: Page) => { await page.evaluate(() => (window as unknown as { __放: () => void }).__放()); await page.waitForTimeout(200); };
  const 一 = await 开({ 页: "projects", 胶囊, 筛: { level: "A" } });
  await 点(一.page, "标签组");
  await 一.page.locator(".list-reset:not(.qc-save)").click();
  await expect.poll(() => 一.page.evaluate(() => (window as unknown as { __pushed?: string[] }).__pushed?.length ?? 0)).toBe(1);
  await 放(一.page);
  const 重置后 = await 地址(一.page);
  expect([重置后.projTag, 重置后.level]).toEqual([undefined, undefined]);
  await 一.page.close();
  const 二 = await 开({ 页: "projects", 胶囊 });
  await 点(二.page, "标签组");
  await 二.page.getByRole("combobox", { name: "负责人" }).click();
  await 选到(二.page, 二.page.getByRole("combobox", { name: "负责人" }), "小李");
  await expect.poll(async () => (await 地址(二.page)).ownerId).toBe("u2");
  await 放(二.page);
  const 址 = await 地址(二.page);
  expect(址.ownerId).toBe("u2"); expect(址.projTag).toBeUndefined();
  await 二.page.close();
});

// T-0938：点胶囊后「更多筛选」多出「（N）」，「重置」不许跟着挪。点前、点中（每帧）、点后都量
for (const 页 of ["customers", "projects"]) for (const 宽 of [390, 1024, 1280, 1440])
  it(`T-0938 ${页} ${宽}：点快捷胶囊前、中、后「重置」左边位置差 ≤1px`, async () => {
    const p = { 页, 胶囊: [颗("a", "今年新建", { createdFrom: "2020-01-01" })] }, { page, errors } = await 开(p, 宽);
    await page.waitForTimeout(300);
    const 面板 = 页 === "customers" && 宽 < 768;
    if (面板) await 开面板(page);
    await page.evaluate((行) => {
      const w = window as unknown as { __左: number[] }, 记 = () => { w.__左.push(document.querySelector(`${行} .list-reset`)!.getBoundingClientRect().left); requestAnimationFrame(记); };
      w.__左 = []; 记();
    }, 面板 ? ".filter-sheet-body" : ".list-bar");
    await 点(page, "今年新建"); await page.waitForTimeout(150);
    const 画 = (x: unknown) => page.evaluate((q) => (window as unknown as { __render: (x: unknown) => void }).__render(q), x);
    await 画({ ...p, 筛: { createdFrom: "2020-01-01" } }); await page.waitForTimeout(450);
    if (面板) expect(await page.locator(".list-bar .filter-sheet-btn").getAttribute("aria-label")).toBe("筛选，已选 1 项");
    else expect(await page.locator(".list-bar [data-cf-more]").getAttribute("aria-label")).toContain("已筛 1 项");
    if (process.env.QC_SHOT) await page.screenshot({ path: `${process.env.QC_SHOT}/T0938-${页}-${宽}.png` });
    await 画(p); await page.waitForTimeout(450);
    const 左 = await page.evaluate(() => (window as unknown as { __左: number[] }).__左), 差 = Math.max(...左) - Math.min(...左);
    console.log("T-0938", 页, 宽, 差);
    expect(差).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
    await page.close();
  });

// T-0948：手机宽两枚标签都选上，名字至少露 3 个汉字（放不下换行）；1280 标签宽度照旧钉住
for (const 宽 of [390, 1280])
  it(`T-0948 市场看板 ${宽}：负责人和创建人都选上，名字${宽 === 390 ? "至少露 3 个汉字" : "标签宽度不变、长名省略、悬停有全名"}`, async () => {
    const 筛 = { ownerId: "me", creator: "me" }, { page, errors } = await 开({ 页: "projects", 市场: true, 列数: 12, 筛, 我名: "欧阳测试长名字甲乙丙" }, 宽, "看板");
    await page.waitForTimeout(450);
    const 量 = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".pipe-top .ant-select.cf-chip")].map((e) => {
      const 内 = e.querySelector<HTMLElement>(".ant-select-content")!, s = getComputedStyle(内), 清 = e.querySelector(".ant-select-clear")?.getBoundingClientRect(), r = 内.getBoundingClientRect(), 左 = r.left + parseFloat(s.paddingLeft);
      return { 名宽: Math.round(Math.min(r.right - parseFloat(s.paddingRight), 清 && 清.width ? 清.left : Infinity) - 左), 字号: parseFloat(s.fontSize), 宽: Math.round(e.getBoundingClientRect().width), 题: e.getAttribute("title") ?? e.closest("[title]")?.getAttribute("title"), 顶: Math.round(e.getBoundingClientRect().top), 字: 内.innerText };
    }));
    const 横滚 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    console.log("T-0948", 宽, 横滚, JSON.stringify(量));
    if (process.env.QC_SHOT) await page.screenshot({ path: `${process.env.QC_SHOT}/T0948-${宽}.png` });
    expect(量.length).toBe(2); expect(横滚).toBe(0);
    for (const x of 量) expect(x.题).toContain("欧阳测试长名字甲乙丙");
    if (宽 === 390) for (const x of 量) expect(x.名宽).toBeGreaterThanOrEqual(x.字号 * 3);
    else expect(量.map((x) => x.宽)).toEqual([106, 120]);
    expect(errors).toEqual([]);
    await page.close();
  });
