/**
 * 设置 → 成员与部门（单 3）：左部门树（带人数，点部门筛右表）+ 一张成员表 + 右侧抽屉 + 勾选批量条。
 * 写入全走现有 设成员 / 设只看某人（这里是桩，只看调用参数和界面反馈）；窄屏树收成下拉、表不横滚。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name,角色,在职=true)=>({id,name,email:id,title:'',role:'SALES',active:在职,customerCount:1,oppCount:0,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3});
    const 人=(id,name,deptId,bizRole,managerId=null)=>({id,name,deptId,bizRole,line:null,managerId,dottedManagerId:null});
    window.__render=({宽,停用设着})=>{
      const 们=[行('boss','老板',['director']),行('u1','销售甲',['sales']),行('u2','销售乙',['sales']),行('u3','销售丙',['sales']),行('u4','走了的丁',['sales'],false)];
      const 组织={部门:[{id:'d1',name:'内贸',parentId:null,sort:0},{id:'d2',name:'外贸',parentId:null,sort:1},{id:'d3',name:'外贸一组',parentId:'d2',sort:0}],
        成员:[人('boss','老板','d1','director'),人('u1','销售甲','d1','sales','boss'),人('u2','销售乙','d3','sales'),人('u3','销售丙',null,'sales')],
        只看某人:停用设着?{u1:'u4',u4:'u2'}:{u1:'u4'},只看某人停用:[{id:'u4',name:'走了的丁'}],能改:true,是老板:true,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin 用邮箱登录={false} 企业版 下属可停用={[]} 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w = 1366) => {
  const r = await 开页(browser, bundle, { 宽: Math.min(w - 32, 732) }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
};
const 行数 = (page: Page) => page.locator(".member-table tr.ant-table-row").count();
const 选项 = async (page: Page, 锚: string, 字: string) => {
  await page.locator(`[data-set-id="${锚}"]`).first().click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: 字 }).first().click();
};
const 看停用 = (page: Page) => 选项(page, "member.status_filter", "已停用");
const 设成员调用 = async (page: Page) => (await 调用们(page)).filter(([n]) => n === "设成员");

describe("成员与部门：树 + 一张表", () => {
  it("只有一张成员表，树上有人数，点部门筛右表（含下级）", async () => {
    const { page, errors } = await 开();
    try {
      expect(await page.locator(".member-table").count()).toBe(1);
      // 默认只列在用的（T-1091）
      expect(await 行数(page)).toBe(4);
      expect(await page.locator("[data-testid=org-depts]").innerText()).toMatch(/全部\s*4/);
      await page.locator(".member-tree-item", { hasText: "外贸" }).first().click();
      expect(await 行数(page)).toBe(1);
      await page.locator(".member-tree-item", { hasText: "未分部门" }).click();
      expect(await 行数(page)).toBe(1);
      await page.locator(".member-tree-item", { hasText: "内贸" }).first().click();
      expect(await 行数(page)).toBe(2);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("成员抽屉", () => {
  it("点一行开抽屉，改部门保存：调 设成员 一次、抽屉收起", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await 设成员调用(page)).toEqual([["设成员", ["u1", { deptId: "d3" }]]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("T-0676 只看某人的目标已停用：下拉显示「名字（已停用）」不显示编号；不改它保存不调 设只看某人", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      const 值 = await page.locator('[data-set-id="org.member.only_see"]').first().innerText();
      expect(值, "只看某人这一格显示的文字").toContain("走了的丁（已停用）");
      expect(值).not.toContain("u4");
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect((await 调用们(page)).filter(([n]) => n === "设只看某人")).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("T-0720 本人已停用：抽屉里只有「只看某人」一格能动，下拉只有原来那个人；清掉保存调 设只看某人(本人, null)", async () => {
    const { page, errors } = await 开页(browser, bundle, { 宽: 732, 停用设着: true }, 1366);
    try {
      await 看停用(page);
      await page.locator(".member-table tr.ant-table-row", { hasText: "走了的丁" }).locator("td").nth(2).click();
      const 抽屉 = page.getByTestId("member-drawer");
      await 抽屉.waitFor();
      expect(await 抽屉.locator('[data-set-id="org.member.dept"]').count()).toBe(0);
      const 格 = 抽屉.locator('[data-set-id="org.member.only_see"]').first();
      expect(await 格.count(), "停用的人也要有取消的入口").toBe(1);
      expect(await 格.innerText()).toContain("销售乙");
      await 格.click();
      expect(await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").allInnerTexts()).toEqual(["销售乙"]);
      await 格.hover();
      await 格.locator(".ant-select-clear").click();
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await 抽屉.waitFor({ state: "detached" });
      const 调 = await 调用们(page);
      expect(调.filter(([n]) => n === "设只看某人")).toEqual([["设只看某人", ["u4", null]]]);
      expect(调.filter(([n]) => n === "设成员")).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("T-0720 停用成员取消没成：只说这一项没取消成，不说「其余已保存」", async () => {
    const { page } = await 开页(browser, bundle, { 宽: 732, 停用设着: true }, 1366);
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设只看某人" ? { ok: false, error: "稍后再试" } : { ok: true }); });
      await 看停用(page);
      await page.locator(".member-table tr.ant-table-row", { hasText: "走了的丁" }).locator("td").nth(2).click();
      const 格 = page.getByTestId("member-drawer").locator('[data-set-id="org.member.only_see"]').first();
      await 格.hover();
      await 格.locator(".ant-select-clear").click();
      await page.locator('[data-set-id="member.drawer.save"]').click();
      const 话 = await page.getByTestId("member-drawer-err").innerText();
      expect(话).toContain("「只看某人」没取消成：稍后再试");
      expect(话).not.toContain("其余已保存");
    } finally { await page.close(); }
  });

  it("T-0720 本人已停用、没设过只看某人：抽屉里没有这一格", async () => {
    const { page, errors } = await 开();
    try {
      await 看停用(page);
      await page.locator(".member-table tr.ant-table-row", { hasText: "走了的丁" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      expect(await page.locator('[data-set-id="org.member.only_see"]').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("服务端回 提示：抽屉收起，用 warning 显示那句提示", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设成员" ? { ok: true, 提示: "销售甲 不再是系统管理员，只管内贸线" } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await page.locator('.set-note[data-tone="提醒"]').innerText()).toContain("不再是系统管理员，只管内贸线");
      expect(await page.locator("body").innerText()).not.toContain("已保存「销售甲」");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("有未存改动时右上角 X 和 Esc 先问放弃；没改动直接关", async () => {
    const { page, errors } = await 开();
    try {
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await page.getByTestId("member-drawer").waitFor();
      await page.keyboard.press("Escape");
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "内贸");
      await page.locator(".member-drawer .ant-drawer-close").click();
      await page.getByRole("button", { name: "放弃改动" }).waitFor();
      expect(await page.getByTestId("member-drawer").count()).toBe(1);
      await page.getByRole("button", { name: "放弃改动" }).click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await 设成员调用(page)).toEqual([]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("服务端拒绝：原话显示在抽屉里，抽屉不收", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设成员" ? { ok: false, error: "他已经是别人的下属，不能再当上级" } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售乙" }).locator("td").nth(2).click();
      await 选项(page, "org.member.dept", "内贸");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer-err").waitFor();
      expect(await page.getByTestId("member-drawer-err").innerText()).toContain("他已经是别人的下属，不能再当上级");
      expect(await page.getByTestId("member-drawer").count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("批量条", () => {
  it("勾两行浮出批量条，改部门：逐人调 设成员；服务端拒绝的原话列出", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string, id: string) => unknown }).__act = (n, id) => (n === "设成员" && id === "u2" ? { ok: false, error: "这个部门满员了" } : { ok: true }); });
      expect(await page.getByTestId("member-batch").count()).toBe(0);
      for (const 名 of ["销售甲", "销售乙"]) await page.locator(".member-table tr.ant-table-row", { hasText: 名 }).locator("input[type=checkbox]").check();
      await page.getByTestId("member-batch").waitFor();
      await 选项(page, "member.batch.dept", "内贸");
      await page.getByRole("button", { name: "确定改" }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length >= 2);
      expect((await 设成员调用(page)).map(([, a]) => (a as unknown[])[0])).toEqual(["u1", "u2"]);
      expect(await page.locator("body").innerText()).toContain("销售乙：这个部门满员了");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

/** 1222-4 实操：手机宽批量条压在底部导航下面，「接收设置…」点不到 */
it("390 批量条整条在底部导航上面，每颗都点得中、不出屏", async () => {
  const { page, errors } = await 开(390);
  try {
    await page.setViewportSize({ width: 390, height: 520 }); // 表比屏长，条贴底；矮过 500 时底栏自己收起（键盘弹出，T-1579）
    await page.evaluate(() => {
      const 根 = document.getElementById("root")!;
      根.classList.add("has-bottom-nav");
      根.insertAdjacentHTML("beforeend", '<nav class="m-bottom-nav"></nav>');
    });
    await page.locator(".member-table thead input[type=checkbox]").check();
    await page.getByTestId("member-batch").waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    const 量 = await page.getByTestId("member-batch").evaluate((el) => {
      const r = el.getBoundingClientRect();
      const 控件 = [...el.querySelectorAll<HTMLElement>(".ant-select, .ant-btn")];
      return { 数: 控件.length, 底: r.bottom, 高: r.height, 导航顶: document.querySelector(".m-bottom-nav")!.getBoundingClientRect().top,
        点不中: 控件.filter((c) => { const b = c.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth || !c.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)); }).map((c) => c.dataset.setId ?? c.textContent) };
    });
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/member-batch-390.png`, animations: "disabled" });
    expect(量.数).toBe(6);
    expect(量.点不中).toEqual([]);
    expect(量.底, JSON.stringify(量)).toBeLessThanOrEqual(量.导航顶);
    expect(量.高, "最多三排").toBeLessThanOrEqual(130);
    await page.locator('[data-set-id="member.batch.receive"]').first().click();
    await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").first().waitFor();
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** T-0427：批量开关接收设置。先预览再确认；长名字、多人时弹层不横滚 */
describe("批量改接收设置", () => {
  const 长名 = "名字特别特别长的销售同事甲乙丙丁戊己庚辛壬癸（外贸一组兼内贸二组临时支援）";
  for (const w of [1280, 390]) {
    it(`${w} 宽：选「关闭接收新线索」→ 先说后果（几个人、没人能接、跳过谁）→ 确定才写；页面、弹层不横滚`, async () => {
      const { page, errors } = await 开(w);
      try {
        await page.evaluate((长名) => {
          (window as unknown as { __act: (n: string) => unknown }).__act = (n) => n === "预览批量改接收"
            ? { ok: true, 要改: ["销售甲", 长名], 跳过: [{ name: "老板", 因: "自己的请到「个人资料 → 接收设置」里改" }], 没人接: ["内贸"], 仍停: [], 休息日仍不分: [], 会变一样: [], 停表: false, 日历: false, 周末计时: false }
            : n === "批量改接收" ? { ok: true, 改了: 2, 跳过: [{ name: "老板", 因: "自己的请到「个人资料 → 接收设置」里改" }] } : { ok: true };
        }, 长名);
        await page.locator(".member-table thead input[type=checkbox]").check(); // 全选
        await page.getByTestId("member-batch").waitFor();
        await page.locator('[data-set-id="member.batch.receive"]').first().click();
        const 首项 = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").first();
        await 首项.waitFor();
        const 层 = await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)").boundingBox();
        expect(层!.x, "下拉左边在视口内").toBeGreaterThanOrEqual(0);
        expect(层!.x + 层!.width, "下拉右边在视口内").toBeLessThanOrEqual(w);
        await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: "关闭「接收新线索」" }).click();
        const 是 = page.getByRole("button", { name: "确定关闭" });
        await 是.waitFor();
        await page.waitForFunction(() => !document.querySelector(".ant-select-dropdown:not(.ant-select-dropdown-hidden)"), undefined, { timeout: 3000 }); // 下拉收起，不压在后果框上
        const 名们 = (await 调用们(page)).map(([n]) => n);
        expect(名们, "没点确定不写").not.toContain("批量改接收");
        const t = await page.locator(".ant-modal").innerText();
        for (const 句 of ["给 2 人关闭「接收新线索」", "关掉后内贸没有销售能接新线索", "新线索不再分给他们", "这次操作不收回手上已有的；计时照走，超时仍会按规则转走", "重复咨询挑不到人时不建单", "不能新建自己名下的客户", 长名, "跳过", "老板（自己的请到"]) expect(t).toContain(句);
        const 宽 = await page.evaluate(() => { const m = document.querySelector(".ant-modal") as HTMLElement; const r = m.getBoundingClientRect(); return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 框: m.scrollWidth - m.clientWidth, 左: r.left, 右: r.right }; });
        expect(宽.页).toBeLessThanOrEqual(0);
        expect(宽.框).toBeLessThanOrEqual(0);
        expect(宽.左).toBeGreaterThanOrEqual(0);
        expect(宽.右).toBeLessThanOrEqual(w);
        if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/recv-batch-${w}.png`, animations: "disabled" });
        await 是.click();
        await page.locator('.set-note[data-tone="提醒"]').waitFor();
        expect(await page.locator('.set-note[data-tone="提醒"]').innerText()).toMatch(/2 人；跳过 1 人：老板/);
        const 写 = (await 调用们(page)).filter(([n]) => n === "批量改接收");
        expect(写.length).toBe(1);
        expect((写[0]![1] as unknown[]).slice(1)).toEqual(["接收", false]);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
  const 预览 = (page: Page, 补: object) => page.evaluate((补) => {
    (window as unknown as { __act: (n: string) => unknown }).__act = (n) => n === "预览批量改接收"
      ? { ok: true, 要改: ["销售甲"], 跳过: [], 没人接: [], 仍停: [], 休息日仍不分: [], 会变一样: [], 停表: false, 日历: false, 周末计时: false, ...补 } : { ok: true, 改了: 1, 跳过: [] };
  }, 补);
  const 弹框话 = async (page: Page, 项: string) => {
    await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("input[type=checkbox]").check();
    await 选项(page, "member.batch.receive", 项);
    await page.locator(".ant-modal .csq-list").waitFor();
    return page.locator(".ant-modal").innerText();
  };
  it("停表开着：计时跟着接收设置停，不说「照走」；付费日历补一句；还停着的点名写原因；会改成一样的点名", async () => {
    const { page, errors } = await 开();
    try {
      await 预览(page, { 停表: true, 日历: true, 仍停: [{ name: "销售甲", 因: "正在请假" }], 会变一样: ["销售甲"] });
      const t = await 弹框话(page, "打开「周末、节假日也接收」");
      for (const 句 of ["这次操作不收回手上已有的；计时跟着各人的接收设置走", "单独点亮、点灭的日子和请假照旧", "还停着", "销售甲（正在请假）", "销售甲 的周末和节假日原来设得不一样"]) expect(t).toContain(句);
      expect(t).not.toContain("计时照走");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("打开「接收新线索」：休息日仍不分单独一行，不并进「还停着」；日历开着但停表关着，不提点亮点灭和请假", async () => {
    const { page, errors } = await 开();
    try {
      await 预览(page, { 停表: false, 日历: true, 休息日仍不分: [{ name: "销售甲", 因: "「周末、节假日也接收」关着" }] });
      const t = await 弹框话(page, "打开「接收新线索」");
      for (const 句 of ["新线索可以分给他们（下面「休息日仍不分」的只在工作日分）", "销售甲（「周末、节假日也接收」关着）"]) expect(t).toContain(句);
      expect(t).not.toContain("还停着");
      expect(t).not.toContain("点灭");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("停表关着：说清计时照走、超时仍会转走；没有付费日历不提点亮点灭", async () => {
    const { page, errors } = await 开();
    try {
      await 预览(page, {});
      const t = await 弹框话(page, "关闭「接收新线索」");
      expect(t).toContain("这次操作不收回手上已有的；计时照走，超时仍会按规则转走");
      expect(t).not.toContain("点灭");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("390 宽、40 人：名单限高可滚，不滚页面就能看到并点「确定打开」", async () => {
    const { page, errors } = await 开(390);
    try {
      await page.setViewportSize({ width: 390, height: 667 });
      const 名 = Array.from({ length: 40 }, (_, i) => `测试销售同事${i + 1}`);
      await 预览(page, { 要改: 名, 日历: true, 停表: true, 会变一样: 名, 仍停: 名.map((name) => ({ name, 因: "正在请假" })), 跳过: 名.map((name) => ({ name, 因: "已停用" })) });
      await 弹框话(page, "打开「周末、节假日也接收」");
      const 框 = page.locator(".csq-names").first();
      expect(await 框.innerText()).toContain("测试销售同事40");
      expect(await 框.evaluate((e) => e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY === "auto")).toBe(true);
      const 是 = page.getByRole("button", { name: "确定打开" });
      await page.waitForFunction(() => { const m = document.querySelector(".ant-modal"); return !!m && m.getAnimations({ subtree: true }).every((a) => a.playState !== "running"); });
      const 盒 = (await 是.boundingBox())!;
      expect(盒.y).toBeGreaterThanOrEqual(0);
      expect(盒.y + 盒.height, "确定在首屏内").toBeLessThanOrEqual(667);
      await 是.click();
      await page.locator(".ant-modal").waitFor({ state: "hidden" });
      expect((await 调用们(page)).filter(([n]) => n === "批量改接收").length).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
  it("预览说一个都不用改：就地说原因，不弹框、不写", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "预览批量改接收" ? { ok: true, 要改: [], 跳过: [{ name: "销售甲", 因: "本来就是开着的" }], 没人接: [], 仍停: [], 休息日仍不分: [], 会变一样: [], 停表: false, 日历: false, 周末计时: false } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row", { hasText: "销售甲" }).locator("input[type=checkbox]").check();
      await 选项(page, "member.batch.receive", "打开「周末、节假日也接收」");
      await page.locator('.set-note[data-tone="提醒"]').waitFor();
      expect(await page.locator('.set-note[data-tone="提醒"]').innerText()).toContain("销售甲（本来就是开着的）");
      expect((await 调用们(page)).map(([n]) => n)).not.toContain("批量改接收");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("批量里改到自己", () => {
  it("服务端要确认的单独写「改自己的请在抽屉里改」，不混进没改成", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string, id: string) => unknown }).__act = (n, id) => (n === "设成员" && id === "boss" ? { ok: false, error: "要你确认一下", 要确认: "改完你将不再是系统管理员" } : { ok: true }); });
      for (const 名 of ["老板", "销售甲"]) await page.locator(".member-table tr.ant-table-row").filter({ has: page.getByRole("button", { name: `打开 ${名} 的详情` }) }).locator("input[type=checkbox]").check();
      await 选项(page, "member.batch.dept", "外贸一组");
      await page.getByRole("button", { name: "确定改" }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length >= 2);
      const t = await page.locator('.set-note[data-tone="提醒"]').innerText();
      expect(t).toContain("老板：改自己的请在抽屉里改");
      expect(t).not.toContain("没改成");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("窄屏", () => {
  for (const w of [390, 767]) {
    it(`${w} 宽：树收成顶部下拉，页面和表都不横滚`, async () => {
      const { page, errors } = await 开(w);
      try {
        expect(await page.locator("[data-testid=org-depts]").count()).toBe(0);
        expect(await page.locator('[data-set-id="member.tree_sel"]').count()).toBe(1);
        const o = await page.evaluate(() => { const c = document.querySelector(".member-table .ant-table-content, .member-table .ant-table-body") as HTMLElement; return { 页: document.documentElement.scrollWidth - document.documentElement.clientWidth, 表: c.scrollWidth - c.clientWidth }; });
        expect(o.页).toBeLessThanOrEqual(0);
        expect(o.表).toBeLessThanOrEqual(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
});

describe("批量里改到名下还有东西的人（T-1503）", () => {
  it("说清是谁、有什么、去哪改，不说成改自己的", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { const 话 = "销售甲名下还有 2 位客户。建议先转走再改。"; (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "设成员" ? { ok: false, error: "要你确认一下", 要确认: 话, 名下: { 话 } } : { ok: true }); });
      await page.locator(".member-table tr.ant-table-row").filter({ has: page.getByRole("button", { name: "打开 销售甲 的详情" }) }).locator("input[type=checkbox]").check();
      await 选项(page, "member.batch.dept", "外贸一组");
      await page.getByRole("button", { name: "确定改" }).click();
      const 条 = page.locator('.set-note[data-tone="提醒"]');
      await 条.waitFor();
      const t = await 条.innerText();
      expect(t).toContain("销售甲名下还有 2 位客户。建议先转走再改。仍要改请打开他的详情");
      expect(t).not.toContain("改自己的");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});
