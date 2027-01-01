/**
 * T-1106 收尾：所有开关收在「功能开关」页。还留在原段的十一项也有一行（同一个控件、同一个保存动作、同样的后果框），
 * 带明细的给「去设置」；搬走的开关经 #、搜索、场景包「去看」都落到新页那一行并闪一下。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { 开关项id, 注册表按id } from "@/lib/enterprise/settings-registry";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {默认组织规则} from '@/lib/project-core/org-rules';import {预览} from '@/lib/enterprise/scene-packs';
    const 态={push:false,sync:false,asr:false,follow:false};
    const 推=()=>({开:态.push,能改:true,配了应用:true,配了地址:true});
    const 转=()=>({开:态.asr,能改:!window.__只读,密钥:'已配置',ffmpeg:{ok:true},配了地址:true,交法:'直传',上次测试:null,失败数:0,沟通:{开:态.follow,保留天:180,最长天:3650},存储:{用了:0,剩:null,满了:false,沟通用了:0,沟通上限:1,沟通不能录:false},转写失败:0});
    window.__act=(名,...a)=>{
      if(名==='读飞书推送')return 推();
      if(名==='设飞书推送'){态.push=a[0];return{ok:true,概况:推()}}
      if(名==='通讯录概况'&&window.__p.通讯录错)return{ok:false,error:window.__p.通讯录错};
      if(名==='通讯录概况')return{ok:true,角色们:[],来源们:[{源:'feishu',名:'飞书',开:态.sync,间隔分钟:60,上次:null,角色对照:{},职务们:[],凭据:{齐了:true,字段:[]}}]};
      if(名==='设通讯录同步'){态.sync=a[1];return{ok:true}}
      if(名==='飞书表概况')return{ok:false,error:'不测'};
      if(名==='读转写设置')return 转();
      if(名==='设录音点评开关'){态.asr=a[0];return{ok:true,概况:转()}}
      if(名==='设沟通录音开关'){if(window.__p.沟通错)return{ok:false,error:window.__p.沟通错};态.follow=a[0];return{ok:true,概况:转()}}
      if(名==='改组织规则'){window.__改(a[0]);return{ok:true,收回:window.__p.超时数??0}}
      if(名==='预览超时回收')return{ok:true,个数:window.__p.超时数??0,团队:false};
      if(名==='读开关全览')return{ok:true,行们:[],当前包:null,上一档:null,偏离:null,轻量:{可用:true}};
      if(名==='预览撤回场景包')return{ok:true,有:false};
      if(名==='预览场景包')return{ok:true,预览:预览(a[0],{开关:{}})};
      return{ok:false,error:'不测'};
    };
    let 根=null;const 规=structuredClone(默认组织规则);
    window.__改=(改)=>{for(const k in 改)规[k]={...规[k],...改[k]};window.__画()};
    window.__render=(p)=>{window.__p=p;Object.assign(态,p.态??{});window.__画=()=>画(p);画(p)};
    const 画=(p)=>{
      window.__只读=!!p.只读;
      const 挡话=p.挡?'只有总管理能改':null;
      const 组织架构={部门:[],成员:[],能改:p.能改??true,是老板:true,线索不设配额:!!p.不设,线索分配:null,字段权限:{},字段权限挡:null,改权限:{},
        规则开着:{线索分配:true,超时自动转:true},功能开关:Object.fromEntries(['market_judge','scan_detect','repeat_sleep_assign','pending_claim_remind','pool_by_line','pool_rating','create_roles','coach_scope','stop_clock','auto_assign','lead_quota','feishu_inbound','feishu_notice_card','paste_direct_write','paste_confirm_first','paste_autofill','paste_autoadvance','script_library','recording_star','finance_mgmt','multi_contract','invoice_ocr','payment_fx','settle_pick','settle_base_off','attach_usage','onboarding_guide','dedup_trace_card','bulk_transfer','receive_calendar','prebrief_push'].map((k)=>[k,false]))};
      const 项目设置={角色们:[],类别们:[],组织规则:{...规},企业选项:null,持有:{},提成比例:null,能改提成比例:false,挡:{字典:null,持有上限:挡话,节点时限:挡话,必填字段:挡话,阶段规则:挡话}};
      const 客户回收={三态:规.三态,超时回收开:false,挡:挡话,占位词:null,敷衍词:null};
      (根??=createRoot(document.getElementById('root'))).render(<App><main className="main app-content">
        <V business={DEFAULT_BUSINESS} users={[]} me={{id:'u1',name:'编造甲',email:'u1',role:'SALES',title:''}} isAdmin 只读={!!p.只读} 身份="系统管理员" 企业版 场景包 我的角色={['director']}
          组织架构={组织架构} 项目设置={项目设置} 客户回收={客户回收} logs={[]} llm={{source:null,baseUrl:'',model:'',keyMasked:null,options:[]}} aiUsage={[]} /></main></App>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (查 = "?tab=switches", props: unknown = {}, 宽 = 1366) => {
  const r = await 开页(browser, 包, props, 宽, 查);
  return r;
};
/** 十一项：锚、所在分段、有没有明细（有 = 行尾「去设置」跳回的原段） */
const 十一项: [string, string, string | null][] = [
  ["project.advance.switch", "公海与项目", "project"], ["project.stage.talk", "公海与项目", null], ["project.stage.push", "公海与项目", null],
  ["project.stage.hide_nurture", "公海与项目", "project"], ["project.limit.switch", "公海与项目", "recycle"], ["project.timeout.switch", "公海与项目", "recycle"],
  ["recycle.switch", "公海与项目", "recycle"], ["org.feishu_push", "飞书", "feishu"], ["org.sync.switch", "飞书", "feishu"], ["asr.switch", "AI", "ai"], ["asr.follow", "AI", "ai"],
];
/** 组织规则行的锚在行自己身上，别的行在里面的开关上 */
const 行 = (page: Page, id: string) => page.locator(`.sw-page .org-rule[data-set-id="${id}"], .sw-page .org-rule:has(> [data-set-id="${id}"]), .sw-page .org-rule:has(> * > [data-set-id="${id}"])`);
const 存过 = async (page: Page, 名: string) => (await 调用们(page)).filter(([n]) => n === 名).map(([, a]) => a);
const 确认 = async (page: Page, 题: string | RegExp, 键: string) => {
  const 框 = page.getByRole("dialog", { name: 题 });
  await 框.waitFor();
  await 框.getByRole("button", { name: 键 }).click();
  await 框.waitFor({ state: "hidden" });
};

it("十一项在功能开关页各有一行，带明细的有「去设置」；筛选带数算进它们；390 不横滚", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByTestId("switch-page").waitFor();
    for (const [id, 段, 明细] of 十一项) {
      await 行(page, id).waitFor();
      expect(await page.locator(`[data-sw-group="${段}"] [data-set-id="${id}"]`).count(), id).toBeGreaterThan(0);
      expect(await 行(page, id).getByRole("link", { name: "去设置" }).count(), id).toBe(明细 ? 1 : 0);
    }
    const 总 = await page.locator(".sw-page .ant-switch, .sw-page .ant-radio-group").count();
    const 开着 = await page.locator('.sw-page .ant-switch[aria-checked="true"]').count();
    await expect.poll(() => page.locator(".sw-chip").first().innerText()).toBe(`全部 ${总}`);
    expect(await page.locator(".sw-chip").nth(1).innerText()).toBe(`开着 ${开着}`);
    await page.getByRole("button", { name: /^开着/ }).click();
    expect(await 行(page, "project.limit.switch").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
  const 窄 = await 开("?tab=switches", {}, 390);
  try {
    await 行(窄.page, "org.sync.switch").waitFor();
    expect(await 窄.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  } finally { await 窄.page.close(); }
});

it("拨动走原来的保存动作和同样的后果框：取消不存，确认才存", async () => {
  const { page, errors } = await 开();
  try {
    await 行(page, "project.advance.switch").getByRole("switch").click();
    await 确认(page, "打开「节点推进」？", "取 消");
    expect(await 存过(page, "改组织规则")).toEqual([]);
    const 改了 = async () => (await 存过(page, "改组织规则")).map((a) => a[0]);
    await 行(page, "project.stage.talk").getByRole("switch").click();
    await 确认(page, "打开「前两个进程各要一条沟通」？", "确认打开");
    await 行(page, "project.stage.push").getByRole("radio", { name: /仅上级推/ }).click();
    await 确认(page, "「谁能往前推进程」改成「仅上级推」？", "确认改");
    await 行(page, "project.stage.hide_nurture").getByRole("switch").click();
    await page.getByRole("dialog").getByRole("button", { name: /^确认/ }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await expect.poll(改了).toEqual([{ 阶段: { 前两节点要沟通: true } }, { 阶段: { 推进权限: "仅上级推" } }, { 阶段: { 隐藏潜客培育: true } }]);
    await 行(page, "project.timeout.switch").getByRole("switch").click();
    await expect.poll(改了).toContainEqual({ 超时回收: { 开: true } });
    await 行(page, "recycle.switch").getByRole("switch").click();
    await 确认(page, "打开客户回收？", "确认打开");
    await expect.poll(改了).toContainEqual({ 三态: { 开: true } });
    await 行(page, "project.limit.switch").getByRole("switch").click();
    await 确认(page, "开持有上限？", "开持有上限");
    await expect.poll(改了).toContainEqual({ 公海: { 持有上限开: true } });
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("飞书推送、通讯录同步、录音点评、沟通录音：一处拨了，原段跟着变", async () => {
  const { page, errors } = await 开();
  try {
    for (const [id, 动作, 参] of [["org.feishu_push", "设飞书推送", [true]], ["org.sync.switch", "设通讯录同步", ["feishu", true]], ["asr.switch", "设录音点评开关", [true]], ["asr.follow", "设沟通录音开关", [true]]] as const) {
      const 钮 = 行(page, id).getByRole("switch");
      await 钮.click();
      await expect.poll(() => 存过(page, 动作)).toEqual([参]);
      await expect.poll(() => 钮.getAttribute("aria-checked"), { message: `${id} ${await 钮.evaluate((e) => e.outerHTML)}` }).toBe("true");
    }
    await 行(page, "org.sync.switch").getByRole("link", { name: "去设置" }).click();
    for (const id of ["org.sync.switch", "org.feishu_push"]) await expect.poll(() => page.locator(`section[data-set-sec="feishu"] [data-set-id="${id}"]`).getAttribute("aria-checked")).toBe("true");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("「去设置」跳到原段那一行并闪一下（新加的和原有带明细的都一样）", async () => {
  for (const [id, , 段] of [["project.limit.switch", "", "recycle"], ["recycle.switch", "", "recycle"], ["project.advance.switch", "", "project"], ["org.rule.reply_overdue", "", "lead"], ["org.switch.coach_scope", "", "visibility"]] as const) {
    const { page, errors } = await 开();
    page.on("console", (m) => { if (m.type() === "error") console.log("[控]", m.text().slice(0, 300)); });
    try {
      await 行(page, id).getByRole("link", { name: "去设置" }).click();
      await page.waitForTimeout(1500);
      console.log("[探]", id, errors, (await page.locator(`section[data-set-sec="${段}"]`).innerText().catch(() => "无此段")).slice(0, 200), await page.evaluate((i) => ({ url: location.search + location.hash, 有: [...document.querySelectorAll(`[data-set-id="${i}"]`)].map((e) => `${e.closest("section[data-set-sec]")?.getAttribute("data-set-sec")}|${e.className}|${e.closest(".set-hit2") ? "亮" : ""}`) }), id));
      await page.locator(`section[data-set-sec="${段}"] .set-hit2 [data-set-id="${id}"], section[data-set-sec="${段}"] .set-hit2[data-set-id="${id}"]`).first().waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("没权限照旧：挡着的拨不动，看不到原卡的人没有飞书两行，只读管理员录音点评灰着", async () => {
  const a = await 开("?tab=switches", { 挡: true });
  try {
    for (const [id] of 十一项.slice(0, 7)) {
      const 控 = id === "project.stage.push" ? 行(a.page, id).getByRole("radio").first() : 行(a.page, id).getByRole("switch");
      expect(await 控.isDisabled(), id).toBe(true);
    }
  } finally { await a.page.close(); }
  const b = await 开("?tab=switches", { 能改: false, 只读: true });
  try {
    await 行(b.page, "asr.switch").waitFor();
    for (const id of ["asr.switch", "asr.follow"]) expect(await 行(b.page, id).getByRole("switch").isDisabled(), id).toBe(true);
    expect(await 行(b.page, "org.feishu_push").count()).toBe(0);
    expect(await 行(b.page, "org.sync.switch").count()).toBe(0);
  } finally { await b.page.close(); }
});

const 搬走 = 开关表.map((s) => 开关项id(s.k)).filter((id): id is string => !!id && 注册表按id.get(id)?.段 === "switches");

it("逐个键：每个开关都有注册项；搬走的经 # 落到功能开关页那一行并闪", async () => {
  expect(开关表.filter((s) => !开关项id(s.k) || !注册表按id.get(开关项id(s.k)!)).map((s) => s.k)).toEqual([]);
  expect(搬走.length).toBeGreaterThanOrEqual(19);
  const { page, errors } = await 开("?tab=lead");
  try {
    const 没闪: string[] = [];
    for (const id of 搬走) {
      await page.evaluate((h) => { location.hash = h; }, id);
      const 锚 = 注册表按id.get(id)!.锚, 根 = 'section[data-set-sec="switches"]:not([hidden]) .org-rule.set-hit2';
      const 到 = page.locator(`${根}[data-set-id="${锚}"], ${根}:has([data-set-id="${锚}"])`);
      await 到.first().waitFor({ timeout: 2500 }).catch(() => 没闪.push(id));
    }
    expect(没闪).toEqual([]);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 90_000);

it("搜索和场景包「去看」：搬走的开关落到新页那一行并闪", async () => {
  const { page, errors } = await 开("?tab=profile");
  try {
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("无意义沟通不能保存");
    await page.getByRole("searchbox", { name: "搜索设置" }).press("Enter");
    await 行(page, "org.rule.block_meaningless").and(page.locator(".set-hit2")).waitFor();
    await page.getByRole("searchbox", { name: "搜索设置" }).fill("");
    await page.locator('[data-set-group="people"] .set-nav-grp').click();
    await page.locator('.set-nav [role=tab]', { hasText: "场景包" }).click();
    await page.locator(".scp-card", { hasText: "强管控" }).click();
    await page.waitForTimeout(1500);
    console.log("[包]", errors, (await page.locator("body").innerText()).slice(-500));
    await page.getByRole("button", { name: "去看「功能开关」" }).first().click();
    await page.locator('section[data-set-sec="switches"]:not([hidden]) .org-rule.set-hit2').first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

const 筛 = (page: Page, 名: "开着" | "关着") => page.getByRole("button", { name: new RegExp(`^${名}`) }).click();
const 提示 = (page: Page) => page.locator(".sw-page .set-note");

it("筛选下沟通录音存失败：看得到原因，只有一份", async () => {
  const { page, errors } = await 开("?tab=switches", { 态: { asr: false, follow: true }, 沟通错: "编造的存失败原因" });
  try {
    await 行(page, "asr.follow").waitFor();
    await 筛(page, "开着");
    expect(await 行(page, "asr.switch").count()).toBe(0);
    await 行(page, "asr.follow").getByRole("switch").click();
    await 提示(page).filter({ hasText: "编造的存失败原因" }).waitFor();
    expect(await page.getByText("编造的存失败原因").locator("visible=true").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("筛「关着」拨成功、行被撤掉后：飞书推送、录音点评、超时回收、客户回收的提示还在", async () => {
  for (const [id, 话, 题, 键] of [
    ["org.feishu_push", "飞书推送已打开", null, null], ["asr.switch", "录音点评已打开", null, null],
    ["project.timeout.switch", "已开超时回收", null, null], ["recycle.switch", "已开始计时", "打开客户回收？", "确认打开"],
  ] as const) {
    const { page, errors } = await 开();
    try {
      await 行(page, id).waitFor();
      await 筛(page, "关着");
      await 行(page, id).getByRole("switch").click();
      if (题) await 确认(page, 题, 键);
      await expect.poll(() => 行(page, id).count(), { message: id }).toBe(0);
      await 提示(page).filter({ hasText: 话 }).waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("超时回收的数框、客户回收的后果框开着时行被撤掉，框还在", async () => {
  for (const [id, 题, 改] of [
    ["project.timeout.switch", /现在会有 2 个项目/, { 超时回收: { 开: true } }],
    ["recycle.switch", "打开客户回收？", { 三态: { 开: true } }],
  ] as const) {
    const { page, errors } = await 开("?tab=switches", { 超时数: 2 });
    try {
      await 行(page, id).waitFor();
      await 筛(page, "关着");
      await 行(page, id).getByRole("switch").click();
      const 框 = page.getByRole("dialog", { name: 题 });
      await 框.waitFor();
      await page.evaluate((x) => (window as unknown as { __改: (v: unknown) => void }).__改(x), 改);
      await expect.poll(() => 行(page, id).count()).toBe(0);
      await page.waitForTimeout(400);
      expect(await 框.isVisible(), id).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("通讯录读不到：同步那里写出原因", async () => {
  const { page, errors } = await 开("?tab=switches", { 通讯录错: "编造的读不到原因" });
  try {
    await page.locator('.sw-page [data-sw-group="飞书"]').getByText("编造的读不到原因").waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 电脑是正文自己滚，手机是整页滚
it.each([["电脑", 1366], ["手机", 390]] as const)("切组被「没保存」拦下、点「留下」后还在刚才看的位置（%s）", async (_, 宽) => {
  const { page, errors } = await 开("?tab=recycle", {}, 宽);
  try {
    const 框 = page.locator('[aria-label$="的处理时长"]:visible').first();
    await 框.fill("9");
    await 框.blur();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // 等进页那一下对齐过去；之后晚到的几次对齐还在路上
    const 滚到 = () => page.locator(".set-body").evaluate((e) => window.scrollY + e.scrollTop);
    // 要带上滚轮事件：页面靠它认「人滚过了」才停掉进页的补对齐；只改 scrollTop 的话，慢机器上会在点切组之前就被拉走
    await page.locator(".set-body").evaluate((e) => { e.dispatchEvent(new WheelEvent("wheel", { bubbles: true })); if (window.innerWidth > 767) e.scrollTop = 200; else window.scrollTo(0, 200); });
    const 前 = await 滚到();
    expect(前).toBeGreaterThan(0);
    await page.waitForTimeout(1000); // 等过 900 毫秒那次补对齐：这时还没点过任何东西，人滚到哪就停在哪
    expect(await 滚到()).toBe(前);
    await page.locator('[data-set-group="people"] .set-nav-grp').click();
    await page.getByTestId("set-leave-stay").click();
    await page.waitForTimeout(600);
    expect(await 滚到()).toBe(前);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 实际点得到的宽高：从中心往四边逐像素探，探到别的东西就停（所以两个相邻的点击区量出来天然不重叠） */
it("390 宽：筛选钮、细则、去设置、普通开关、小号开关点击区都 ≥44", async () => {
  const { page, errors } = await 开("?tab=switches", {}, 390);
  try {
    await 行(page, "org.feishu_push").waitFor();
    await 行(page, "org.sync.switch").waitFor();
    await page.locator(".sw-page .org-rule-more").first().waitFor();
    const 小 = [];
    for (const [类, 选] of [["筛选钮", ".sw-chip"], ["细则", ".sw-page .org-rule-more"], ["去设置", ".sw-page .org-rule-go"], ["普通开关", ".sw-page button.ant-switch:not(.ant-switch-small)"], ["小号开关", ".sw-page button.ant-switch-small"]] as const) {
      const 量们 = await page.locator(选).evaluateAll((els) => els.map((el) => {
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
        const 探 = (dx: number, dy: number) => { let n = 0; while (n < 60 && el.contains(document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1)))) n++; return n; };
        return [探(-1, 0) + 探(1, 0) + 1, 探(0, -1) + 探(0, 1) + 1] as const;
      }));
      expect(量们.length, 类).toBeGreaterThan(0);
      const 最小 = [Math.min(...量们.map((v) => v[0])), Math.min(...量们.map((v) => v[1]))];
      console.log(`[量] ${类} ${量们.length} 个，最小点击区 ${最小[0]}×${最小[1]}`);
      if (最小[0]! < 44 || 最小[1]! < 44) 小.push(`${类} ${最小.join("×")}`);
    }
    expect(小).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("每个筛选的数 = 看得见的行里真合条件的开关数：不合条件的「不设配额」子行不跟着父行出", async () => {
  const { page, errors } = await 开();
  try {
    await page.getByTestId("switch-page").waitFor();
    for (const [id] of 十一项) await 行(page, id).waitFor();
    const 子 = page.getByTestId("org-rule-lead-no-quota");
    const 父 = page.getByTestId("org-rule-lead-assign");
    const 数 = async (i: number) => Number((await page.locator(".sw-chip").nth(i).innerText()).split(" ")[1]);
    const 行数 = () => page.locator(".sw-page .org-rule").count();
    expect(await 行数()).toBe(await 数(0));
    // 「线索分配」开着（默认关）、「不设配额」关着（默认开）：两行都和默认不同、都摆
    await page.locator(".sw-chip").nth(3).click();
    expect([await 父.count(), await 子.count()]).toEqual([1, 1]);
    expect(await 行数()).toBe(await 数(3));
    // 开着：子行自己关着，不跟着出
    await page.locator(".sw-chip").nth(1).click();
    expect([await 父.count(), await 子.count()]).toEqual([1, 0]);
    expect(await 行数()).toBe(await 数(1));
    // 关着：父行只为带出子行而摆（开关仍是开，看得出它自己没关），不算进数
    await page.locator(".sw-chip").nth(2).click();
    expect([await 父.getAttribute("aria-checked"), await 子.count()]).toEqual(["true", 1]);
    expect(await 行数()).toBe((await 数(2)) + 1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只有「线索分配」和默认不同（不设配额开着 = 默认）：和默认不同里不带出子行", async () => {
  const { page, errors } = await 开("?tab=switches", { 不设: true });
  try {
    await page.getByTestId("switch-page").waitFor();
    for (const [id] of 十一项) await 行(page, id).waitFor();
    await page.locator(".sw-chip").nth(3).click();
    await page.getByTestId("org-rule-lead-assign").waitFor();
    expect(await page.getByTestId("org-rule-lead-no-quota").count()).toBe(0);
    expect(await page.locator(".sw-page .org-rule").count()).toBe(Number((await page.locator(".sw-chip").nth(3).innerText()).split(" ")[1]));
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
