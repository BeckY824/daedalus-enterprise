/**
 * 设置 → 成员与部门 重排（T-1091，样张「设置页样张-20261224」#people）：
 * 部门一行只有名字和人数、操作收进「⋯」；成员表默认只列在用的、搜姓名和登录名、角色小标签不截；
 * 点一行开抽屉，账号字段和部门 / 角色 / 上级一处改，新建也用这个抽屉。写入仍走现有动作（这里是桩）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import MembersTab from '@/app/(app)/settings/MembersTab';
    const 行=(id,name,角色,在职=true)=>({id,name,email:'login-'+id,title:'销售',role:'SALES',active:在职,customerCount:7,oppCount:0,项目阶段:{线索:1,商机:2,订单:0},待认领:4,业务角色:角色,系统管理员:{on:false,有线:true},不管设置:false,followCount:3,飞书已绑:id==='u1'});
    const 人=(id,name,deptId,bizRole,managerId=null)=>({id,name,deptId,bizRole,line:null,managerId,dottedManagerId:null});
    window.__render=({宽,能改=true,丁恢复=false})=>{
      const 们=[行('boss','老板',['director']),行('u1','销售甲',['sales_mgr','marketing_mgr','channel_ops']),行('u2','销售乙',['sales']),行('u4','走了的丁',['sales'],丁恢复)];
      const 组织={部门:[{id:'d1',name:'内贸',parentId:null,sort:0},{id:'d2',name:'外贸',parentId:null,sort:1},{id:'d3',name:'外贸一组',parentId:'d2',sort:0}],
        成员:[人('boss','老板','d1','director'),人('u1','销售甲','d1','sales_mgr,marketing_mgr,channel_ops','boss'),人('u2','销售乙','d3','sales'),...(丁恢复?[人('u4','走了的丁','d1','sales','u1')]:[])],
        能改,是老板:能改,规则开着:{},字段权限:{},字段权限挡:null,改权限:{}};
      (window.__root??=createRoot(document.getElementById('root'))).render(<ConfigProvider locale={zhCN} button={{autoInsertSpace:false}}><App><div className="set-body" style={{width:宽,boxSizing:'border-box'}}>
        <MembersTab users={们} me={{id:'boss',name:'老板',email:'boss',role:'SALES',title:'',avatar:null}} isAdmin={能改} 用邮箱登录={false} 企业版 部门={组织.部门} 组织={组织}/>
      </div></App></ConfigProvider>);
    };`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w = 1366, props: object = {}) => {
  const r = await 开页(browser, bundle, { 宽: w < 768 ? w - 24 : Math.min(w - 480, 1200), ...props }, w);
  await r.page.locator(".member-table tr.ant-table-row").first().waitFor();
  return r;
};
const 行 = (page: Page, 名: string) => page.locator(".member-table tr.ant-table-row", { hasText: 名 });
const 名们 = (page: Page) => page.locator(".member-table tr.ant-table-row .member-name-btn").allInnerTexts().then((x) => x.map((t) => t.trim().split("\n").pop()));
const 选项 = async (page: Page, 锚: string, 字: string) => {
  await page.locator(`[data-set-id="${锚}"]`).first().click();
  await page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option", { hasText: 字 }).first().click();
};
const 调 = async (page: Page, n: string) => (await 调用们(page)).filter(([x]) => x === n).map(([, a]) => a);
const 开抽屉 = async (page: Page, 名: string) => {
  await 行(page, 名).locator("td").nth(2).click();
  await page.getByTestId("member-drawer").waitFor();
};
const 部门行 = (page: Page, 名: string) => page.locator(".team-dept-row").filter({ has: page.locator(".team-dept-text", { hasText: new RegExp(`^${名}$`) }) });

describe("部门树", () => {
  it("一行只有名字和人数；「⋯」悬停 / 键盘走到才显，菜单里三项；改名、删除照旧调原动作", async () => {
    const { page, errors } = await 开();
    try {
      const 树 = page.getByTestId("org-depts");
      expect((await 部门行(page, "外贸").innerText()).replace(/\s/g, "")).toBe("外贸1");
      expect(await 树.locator(".ant-btn-link").count()).toBe(0);
      const 更多 = 部门行(page, "外贸").locator('[data-set-id="org.dept.more"]');
      const 不透明 = () => 更多.evaluate((e) => getComputedStyle(e).opacity);
      await page.mouse.move(0, 0);
      await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-set-id="org.dept.more"]')!).opacity === "0");
      await 更多.focus();
      await page.waitForFunction(() => getComputedStyle(document.activeElement!).opacity === "1");
      expect(await 不透明()).toBe("1");
      await 更多.click();
      const 项 = page.locator(".ant-dropdown:not(.ant-dropdown-hidden) .ant-dropdown-menu-item");
      await 项.first().waitFor();
      expect((await 项.allInnerTexts()).map((t) => t.trim())).toEqual(["加子部门", "改名、换上级", "删除部门"]);
      await 项.filter({ hasText: "改名、换上级" }).click();
      await page.getByLabel("部门名字").fill("海外");
      await page.locator(".team-dept-edit .ant-btn-primary").click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "改部门"));
      expect(await 调(page, "改部门")).toEqual([["d2", { name: "海外", parentId: null }]]);
      await 部门行(page, "内贸").hover();
      await 部门行(page, "内贸").locator('[data-set-id="org.dept.more"]').click();
      await 项.filter({ hasText: "删除部门" }).click();
      expect(await 调(page, "删部门"), "点菜单还不删，先就地确认").toEqual([]);
      await page.getByRole("button", { name: "删", exact: true }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "删部门"));
      expect(await 调(page, "删部门")).toEqual([["d1"]]);
      // 树底一颗「新部门」，点开才出输入框
      await page.locator('[data-set-id="org.dept.new"]').click();
      await page.getByLabel("新的一级部门").fill("财务部");
      await page.getByRole("button", { name: "建部门" }).click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "建部门"));
      expect(await 调(page, "建部门")).toEqual([["财务部", null]]);
      // 选中是品牌浅底
      await 部门行(page, "外贸").locator(".member-tree-item").click();
      const 底 = await 部门行(page, "外贸").evaluate((e) => {
        const 样 = document.createElement("i");
        样.style.background = "var(--brand-bg)";
        document.body.appendChild(样);
        return [getComputedStyle(e).backgroundColor, getComputedStyle(样).backgroundColor];
      });
      expect(底[0]).toBe(底[1]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("只能看时没有「⋯」和「新部门」", async () => {
    const { page } = await 开(1366, { 能改: false });
    try {
      expect(await page.locator('[data-set-id="org.dept.more"]').count()).toBe(0);
      expect(await page.locator('[data-set-id="org.dept.new"]').count()).toBe(0);
    } finally { await page.close(); }
  });
});

describe("成员表", () => {
  for (const w of [1366, 1920]) {
    it(`${w}：列齐、行高约 50、角色小标签不截（放不下 +N）`, async () => {
      const { page, errors } = await 开(w);
      try {
        const 头 = (await page.locator(".member-table thead th").allInnerTexts()).map((t) => t.trim()).filter(Boolean);
        expect(头).toEqual(["姓名", "部门", "业务角色", "直属上级", "飞书", "状态"]);
        const 高 = (await 行(page, "销售乙").boundingBox())!.height;
        expect(高).toBeGreaterThanOrEqual(46);
        expect(高).toBeLessThanOrEqual(56);
        const 量 = await 行(page, "销售甲").locator(".member-role-cell").evaluate((格) => {
          const 右 = 格.getBoundingClientRect().right;
          const 标 = [...格.querySelectorAll<HTMLElement>(".member-role-chip")].filter((e) => getComputedStyle(e).display !== "none");
          return { 文: 标.map((e) => e.textContent), 截: 标.filter((e) => e.scrollWidth > e.clientWidth || e.getBoundingClientRect().right > 右 + 0.5).length };
        });
        expect(量.截).toBe(0);
        expect(量.文[0]).toBe("销售管理");
        const 多 = 量.文.find((t) => t!.startsWith("+"));
        expect(量.文.length - (多 ? 1 : 0) + Number(多?.slice(1) ?? 0)).toBe(3);
        await 行(page, "销售甲").locator(".member-role-cell").hover();
        await page.getByRole("tooltip").filter({ hasText: "销售管理、市场管理、渠道运营" }).waitFor();
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }

  it("默认只列在用的，状态筛出停用的；搜姓名或登录名；筛角色；树上人数跟着状态走", async () => {
    const { page, errors } = await 开();
    try {
      expect(await 名们(page)).toEqual(["老板", "销售甲", "销售乙"]);
      expect(await page.getByTestId("member-summary").innerText()).toContain("3 人在用，1 人停用");
      expect(await page.getByTestId("org-depts").innerText()).toMatch(/全部\s*3/);
      const 搜 = page.locator('[data-set-id="member.search"]');
      await 搜.fill("login-u2");
      expect(await 名们(page)).toEqual(["销售乙"]);
      await 搜.fill("甲");
      expect(await 名们(page)).toEqual(["销售甲"]);
      await 搜.fill("");
      await 选项(page, "member.role_filter", "市场管理");
      expect(await 名们(page)).toEqual(["销售甲"]);
      await 选项(page, "member.role_filter", "全部角色");
      await 选项(page, "member.status_filter", "已停用");
      expect(await 名们(page)).toEqual(["走了的丁"]);
      expect(await page.getByTestId("org-depts").innerText()).toMatch(/全部\s*1/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("成员抽屉", () => {
  it("抬头的客户、项目、待认领都是站内跳转，不整页重载", () => {
    const 源 = readFileSync("src/app/(app)/settings/seg/MemberDrawer.tsx", "utf8");
    expect(源).not.toMatch(/<a href=\{`\//);
    expect(源).toContain("<Link href={`/customers?");
  });

  it("抽屉里两组字段同一列左边线、同一种框、同一种行距；系统管理员行左边也对齐（1440 和 390）", async () => {
    for (const 宽 of [1440, 390]) {
      const { page } = await 开(宽);
      try {
        await 开抽屉(page, "销售乙");
        await page.waitForFunction(() => document.querySelector(".member-drawer .ant-drawer-content-wrapper")!.getAnimations({ subtree: true }).every((a) => a.playState !== "running"));
        const 量 = await page.locator(".member-drawer-scroll").evaluate((屉) => {
          const 可见 = (e: Element) => e.getBoundingClientRect().width > 0;
          const 框 = [...屉.querySelectorAll(".ant-input-outlined:not(input input), .ant-input-affix-wrapper, .ant-select")].filter(可见);
          // 两组各收在一块白色模块里（T-1238），行距在组内量，两块之间是模块的空
          const 组 = [...屉.querySelectorAll(".member-drawer-sec, .member-drawer-form")].map((s) => [...s.querySelectorAll(".ant-form-item, :scope > label")].filter(可见).map((e) => e.getBoundingClientRect())).filter((行) => 行.length);
          const 头 = 屉.querySelector(".member-drawer-sec h4")!.getBoundingClientRect().left;
          const 旗 = 屉.querySelector(".member-drawer-flags .member-flag-btn > *");
          return {
            左: [...new Set(框.map((e) => Math.round(e.getBoundingClientRect().left - 头)))],
            边: [...new Set(框.map((e) => getComputedStyle(e).borderTopColor))],
            组数: 组.filter((行) => 行.length > 1).length,
            距: [...new Set(组.flatMap((行) => 行.slice(1).map((r, i) => Math.round(r.top - 行[i].bottom))))],
            旗: 旗 ? Math.round(旗.getBoundingClientRect().left - 头) : null,
          };
        });
        console.log("对齐", 宽, JSON.stringify(量));
        expect(量.左, `${宽} 输入框左边`).toHaveLength(1);
        expect(量.边, `${宽} 边框色`).toHaveLength(1);
        expect(量.组数, `${宽} 两组字段`).toBe(2);
        expect(量.距, `${宽} 行距`).toEqual([12]);
        expect(量.旗, `${宽} 系统管理员行左边`).toBe(0);
      } finally { await page.close(); }
    }
  });

  it("账号和组织字段都在；抬头带客户、项目数可点过去；没有账号状态开关；停用只在底部", async () => {
    const { page, errors } = await 开();
    try {
      await 开抽屉(page, "销售甲");
      const 屉 = page.locator(".member-drawer");
      for (const 锚 of ["member.form.name", "member.form.login", "member.form.title", "member.form.role", "member.form.password", "org.member.dept", "org.member.role", "org.member.line", "org.member.boss", "org.member.dotted", "org.member.only_see", "member.unbind_feishu", "members.act.memberstab3"]) {
        expect(await 屉.locator(`[data-set-id="${锚}"]`).count(), 锚).toBeGreaterThan(0);
      }
      expect(await 屉.locator('[data-set-id="member.form.active"]').count()).toBe(0);
      expect(await page.locator('[data-set-id="members.act.memberstab2"]').count()).toBe(0);
      expect(await 屉.locator('a[href="/customers?ownerId=u1"]').innerText()).toContain("7");
      expect(await 屉.locator('a[href="/projects?ownerId=u1"]').innerText()).toContain("3");
      expect(await 屉.innerText()).toContain("待认领 4");
      expect(await 屉.innerText()).toContain("login-u1");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("改姓名和部门一次保存：调 saveUser 和 设成员 各一次；账号字段照原样带上", async () => {
    const { page, errors } = await 开();
    try {
      await 开抽屉(page, "销售乙");
      await page.locator('.member-drawer [data-set-id="member.form.name"]').fill("销售乙改");
      await 选项(page, "org.member.dept", "内贸");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      const [[u]] = (await 调(page, "saveUser")) as [Record<string, unknown>][];
      expect(u).toMatchObject({ id: "u2", name: "销售乙改", email: "login-u2", title: "销售", role: "SALES", active: true });
      expect(await 调(page, "设成员")).toEqual([["u2", { deptId: "d1" }]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("只改了账号字段没保存就关：先问", async () => {
    const { page } = await 开();
    try {
      await 开抽屉(page, "销售乙");
      await page.locator('.member-drawer [data-set-id="member.form.password"]').click();
      await page.locator('.member-drawer input[type="password"]').fill("abcdefgh");
      await page.locator(".member-drawer .ant-drawer-close").click();
      await page.getByRole("button", { name: "放弃改动" }).click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      expect(await 调(page, "saveUser")).toEqual([]);
    } finally { await page.close(); }
  });

  it("停用的人：底部是「恢复」，账号字段照旧能改", async () => {
    const { page, errors } = await 开();
    try {
      await 选项(page, "member.status_filter", "已停用");
      await 开抽屉(page, "走了的丁");
      await page.locator('[data-set-id="members.act.memberstab4"]').click();
      await page.locator(".ant-modal").getByRole("button", { name: "恢复", exact: true }).click(); // T-1477：先确认入职日期
      await page.waitForFunction(() => ((window as unknown as { __calls?: [string][] }).__calls ?? []).some(([n]) => n === "reactivateUser"));
      expect(await page.locator('.member-drawer [data-set-id="member.form.name"]').count()).toBe(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("恢复后抽屉不关：归属换成 TA 原来的，没有待保存的改动（T-1474）", async () => {
    const { page, errors } = await 开();
    try {
      await 选项(page, "member.status_filter", "已停用");
      await 开抽屉(page, "走了的丁");
      await page.evaluate(() => (window as unknown as { __render: (p: object) => void }).__render({ 宽: 886, 丁恢复: true }));
      const 屉 = page.locator(".member-drawer");
      await 屉.locator('[data-set-id="org.member.dept"]').first().waitFor();
      const 字 = (await 屉.innerText()).replace(/\s+/g, "");
      expect(字).toContain("内贸");
      expect(字).toContain("销售甲");
      expect(字).not.toMatch(/保存（\d+项）/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("新增成员用同一个抽屉：建账号后带上部门和上级", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "saveUser" ? { ok: true, id: "new1" } : { ok: true }); });
      await page.locator('[data-set-id="member.add"]').click();
      const 屉 = page.locator(".member-drawer");
      await 屉.locator('[data-set-id="member.form.name"]').fill("新人");
      expect(await page.locator(".ant-modal").count()).toBe(0);
      await 屉.locator('[data-set-id="member.form.login"]').fill("xinren");
      await 屉.locator('[data-set-id="member.form.password"]').fill("abcdefgh");
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByTestId("member-drawer").waitFor({ state: "detached" });
      const [[u]] = (await 调(page, "saveUser")) as [Record<string, unknown>][];
      expect(u).toMatchObject({ name: "新人", email: "xinren", role: "SALES", active: true });
      expect(await 调(page, "设成员")).toEqual([["new1", { deptId: "d3" }]]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("清单号", () => {
  it("U367 抽屉顶部名下：客户、项目、待认领三个数都能点过去", async () => {
    const { page } = await 开();
    try {
      await 开抽屉(page, "销售甲");
      const 链 = page.locator(".member-drawer-stats a");
      expect((await 链.allInnerTexts()).map((t) => t.replace(/\D/g, ""))).toEqual(["7", "3", "4"]);
      expect(await 链.evaluateAll((es) => es.map((e) => e.getAttribute("href")))).toEqual(["/customers?ownerId=u1", "/projects?ownerId=u1", "/projects?pc=1&ownerId=u1"]);
    } finally { await page.close(); }
  });

  it("U368 默认不列停用；能搜姓名、筛角色和状态；飞书筛选还在", async () => {
    const { page } = await 开();
    try {
      expect(await 名们(page)).not.toContain("走了的丁");
      for (const 锚 of ["member.search", "member.role_filter", "member.status_filter", "member.fs_filter"]) {
        expect(await page.locator(`[data-set-id="${锚}"]`).count(), 锚).toBeGreaterThan(0);
      }
    } finally { await page.close(); }
  });

  it("U369 「账号权限」只有系统管理员的抽屉里有；新建不开弹窗", async () => {
    const 管 = await 开();
    try {
      await 开抽屉(管.page, "销售甲");
      expect(await 管.page.locator('.member-drawer [data-set-id="member.form.role"]').count()).toBe(1);
      expect(await 管.page.locator(".ant-modal").count()).toBe(0);
    } finally { await 管.page.close(); }
    const 看 = await 开(1366, { 能改: false });
    try {
      await 开抽屉(看.page, "销售甲");
      expect(await 看.page.locator('[data-set-id="member.form.role"]').count()).toBe(0);
    } finally { await 看.page.close(); }
  });

  it("新建成功但部门没存上：写明人已建好，停在这位的抽屉里；Esc 有没保存的字先问", async () => {
    const { page, errors } = await 开();
    try {
      await page.evaluate(() => { (window as unknown as { __act: (n: string) => unknown }).__act = (n) => (n === "saveUser" ? { ok: true, id: "new1" } : n === "设成员" ? { ok: false, error: "稍后再试" } : { ok: true }); });
      await page.locator('[data-set-id="member.add"]').click();
      const 屉 = page.locator(".member-drawer");
      await 屉.locator('[data-set-id="member.form.name"]').fill("新人");
      await 屉.locator('[data-set-id="member.form.login"]').fill("xinren");
      await 屉.locator('[data-set-id="member.form.password"]').fill("abcdefgh");
      await 选项(page, "org.member.dept", "外贸一组");
      await page.locator('[data-set-id="member.drawer.save"]').click();
      await page.getByText("人已建好，部门没存上：稍后再试").waitFor();
      expect(await 屉.locator(".ant-drawer-title").innerText()).toBe("成员 · 新人");
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "放弃改动" }).waitFor();
      expect(await 调(page, "saveUser")).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});

describe("390 宽", () => {
  it("不横滚；工具条、行、抽屉底部的点击区不小于 40", async () => {
    const { page, errors } = await 开(390);
    try {
      const 横 = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(await 横()).toBeLessThanOrEqual(0);
      const 小 = (选择器: string) => page.locator(选择器).evaluateAll((es) => es.map((e) => ({ 名: (e as HTMLElement).dataset.setId ?? e.textContent, 高: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.高 < 40));
      expect(await 小('.member-bar .ant-btn, .member-bar .ant-select, .member-bar .ant-input-affix-wrapper, .member-tree-sel .ant-select, .member-tree-sel .ant-btn, .member-table tr.ant-table-row')).toEqual([]);
      await page.locator('[data-set-id="member.tree_manage"]').click();
      expect(await 小('.member-tree-item, [data-set-id="org.dept.more"], [data-set-id="org.dept.new"]')).toEqual([]);
      expect(await page.locator('[data-set-id="org.dept.more"]').first().evaluate((e) => getComputedStyle(e).opacity), "触屏常显").toBe("1");
      await 开抽屉(page, "销售乙");
      await page.waitForFunction(() => document.querySelector(".member-drawer .ant-drawer-content-wrapper")!.getAnimations({ subtree: true }).every((a) => a.playState !== "running"));
      expect(await 小(".member-drawer-foot .ant-btn")).toEqual([]);
      expect(await 横()).toBeLessThanOrEqual(0);
      const 屉 = await page.locator(".member-drawer-body").evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(屉).toBeLessThanOrEqual(0);
      expect(await page.locator(".member-drawer .ant-drawer-body").evaluate((e) => e.scrollWidth - e.clientWidth), "抽屉本身也不横滚").toBeLessThanOrEqual(0);
      { // 电脑宽：按钮条压在滚过它底下的内容上面
        const 宽 = await 开(1440);
        await 开抽屉(宽.page, "销售乙");
        await 宽.page.waitForFunction(() => document.querySelector(".member-drawer .ant-drawer-content-wrapper")!.getAnimations({ subtree: true }).every((a) => a.playState !== "running"));
        await 宽.page.waitForFunction(() => { const r = document.querySelector(".member-drawer-foot")!.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5; });
        expect(await 宽.page.locator(".member-drawer-foot").evaluate((f) => { const r = f.getBoundingClientRect(); return Array.from({ length: 40 }, (_, i) => document.elementFromPoint(r.left + (r.width * (i + 0.5)) / 40, r.top + r.height / 2)).filter((e) => !f.contains(e)).map((e) => e?.textContent?.slice(0, 20)); })).toEqual([]);
        const 边 = await 宽.page.locator(".member-drawer-foot").evaluate((f) => { const 框 = f.closest(".ant-drawer-body")!.getBoundingClientRect(), r = f.getBoundingClientRect(); return [r.left - 框.left, 框.right - r.right, 框.bottom - r.bottom].map(Math.round); });
        expect(边, "底栏左、右、下都贴满抽屉").toEqual([0, 0, 0]);
        await 宽.page.close();
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});
