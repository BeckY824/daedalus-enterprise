/**
 * 列表默认显示列（1214A，T-0171 第 2 条）：真 DataList + 真设置卡 + 全局样式。数据全是编的，不用日期。
 *  - DataList：没设 = 和以前一样；管理员设了、没自己调过 = 用管理员那套；自己调过的不变；「恢复默认」回到管理员那套；没设的页不多「恢复默认」
 *  - 设置卡 1440 / 1280 / 390：两个下拉 + 列名格 + 保存都在视口内、不横滚；只读（能改 = false）时勾选和保存都不给；保存把整份配置交给动作
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页, 调用们 } from "./settings-ui-kit";

let browser: Browser, 表包: string, 卡包: string;
beforeAll(async () => {
  表包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import DataList from '@/components/DataList';
    import {列表默认列Provider} from '@/lib/list-cols-client';
    const 行=[{id:'r1',name:'甲'}];
    const 列=[
      {title:'名字',key:'name',常驻:true},
      {title:'列A',key:'a'},{title:'列B',key:'b'},{title:'列C',key:'c',默认:false},{title:'列D',key:'d'},
      {title:'操作',key:'act',常驻:true},
    ];
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App>
      <列表默认列Provider value={p.管理员||{}}><DataList 页="ui-cols-t" 列={列} 行={行} 空库={false} 空态={{title:'空'}}/></列表默认列Provider>
    </App>);
  `);
  卡包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/seg/ListCols';
    window.__render=(p)=>{
      const ctx={value:{列表默认列:p.表,功能开关:p.开关},能改:p.能改,忙:()=>false,存:async(k,f)=>f()};
      createRoot(document.getElementById('root')).render(<App><div className='shell'><main className='main app-content'><div className='set'><C ctx={ctx}/></div></main></div></App>);
    };
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 表头 = (page: Page) => page.locator(".ant-table-thead th").allInnerTexts().then((a) => a.map((s) => s.trim()).filter(Boolean));
async function 开表(props: unknown, 存?: string[]) {
  const { page, errors } = await 开页(browser, 表包, props, 1280, "", 存 ? (p) => p.addInitScript((v) => localStorage.setItem("list-cols:ui-cols-t", JSON.stringify(v)), 存) : undefined);
  await page.locator(".ant-table-row").first().waitFor();
  return { page, errors };
}

it("DataList：没设管理员默认 = 各列自己的默认（A B D）", async () => {
  const { page, errors } = await 开表({});
  expect(await 表头(page)).toEqual(["名字", "列A", "列B", "列D", "操作"]);
  expect(errors).toEqual([]);
  await page.close();
});

it("DataList：管理员设了、没自己调过 = 管理员那套（A C）；设的列这页一列都对不上 = 照旧", async () => {
  const { page } = await 开表({ 管理员: { "ui-cols-t": ["a", "c"] } });
  expect(await 表头(page)).toEqual(["名字", "列A", "列C", "操作"]);
  await page.close();
  const 空 = await 开表({ 管理员: { "ui-cols-t": ["没有的列"] } });
  expect(await 表头(空.page)).toEqual(["名字", "列A", "列B", "列D", "操作"]);
  await 空.page.close();
});

it("DataList：自己调过列的人不受管理员默认影响（和没设时完全一样）", async () => {
  const 存 = ["b", "-a"];
  const 无 = await 开表({}, 存);
  const 有 = await 开表({ 管理员: { "ui-cols-t": ["a", "c"] } }, 存);
  expect(await 表头(有.page)).toEqual(await 表头(无.page));
  expect(await 表头(有.page)).toEqual(["名字", "列B", "列D", "操作"]);
  await 无.page.close(); await 有.page.close();
});

it("DataList：「恢复默认」回到管理员那套；没设过管理员默认的页不出现这一项", async () => {
  const { page } = await 开表({ 管理员: { "ui-cols-t": ["a", "c"] } }, ["b", "-a"]);
  expect(await 表头(page)).toEqual(["名字", "列B", "列D", "操作"]);
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.getByTestId("list-cols-reset").click();
  expect(await 表头(page)).toEqual(["名字", "列A", "列C", "操作"]);
  expect([null, "null"]).toContain(await page.evaluate(() => localStorage.getItem("list-cols:ui-cols-t"))); // 存的是「没调过」
  expect(await page.getByTestId("list-cols-reset").count()).toBe(0); // 已是默认，不再多这一项
  await page.close();
  const 没设 = await 开表({}, ["b", "-a"]);
  await 没设.page.getByRole("button", { name: "选择要显示的列" }).click();
  await 没设.page.locator(".ant-dropdown-menu-item").first().waitFor();
  expect(await 没设.page.getByTestId("list-cols-reset").count()).toBe(0);
  await 没设.page.close();
});

it("DataList：管理员设了、个人第一次勾一列 = 只多这一列（管理员没选的默认列不冒出来）；之后管理员改默认不影响；恢复默认回管理员那套", async () => {
  const 管 = { "ui-cols-t": ["a", "c"] };
  const { page } = await 开表({ 管理员: 管 });
  expect(await 表头(page)).toEqual(["名字", "列A", "列C", "操作"]);
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.getByRole("checkbox", { name: "列D" }).check();
  expect(await 表头(page)).toEqual(["名字", "列A", "列C", "列D", "操作"]);
  const 存 = JSON.parse((await page.evaluate(() => localStorage.getItem("list-cols:ui-cols-t"))) as string) as string[];
  await page.close();
  // 之后管理员改了默认：自己调过的人不变（和刚才一样）
  const 改后 = await 开表({ 管理员: { "ui-cols-t": ["b"] } }, 存);
  expect(await 表头(改后.page)).toEqual(["名字", "列A", "列C", "列D", "操作"]);
  // 恢复默认 = 回到管理员（新）那一套
  await 改后.page.getByRole("button", { name: "选择要显示的列" }).click();
  await 改后.page.getByTestId("list-cols-reset").click();
  expect(await 表头(改后.page)).toEqual(["名字", "列B", "操作"]);
  await 改后.page.close();
});

it("DataList：管理员设了、个人第一次去掉一列 = 只少这一列", async () => {
  const { page } = await 开表({ 管理员: { "ui-cols-t": ["a", "c"] } });
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.getByRole("checkbox", { name: "列A" }).uncheck();
  expect(await 表头(page)).toEqual(["名字", "列C", "操作"]);
  await page.close();
});

it("DataList：没设管理员默认的公司，第一次勾一列和从前一样（A B D + 勾的 C）；老数据读回不变", async () => {
  const { page } = await 开表({});
  await page.getByRole("button", { name: "选择要显示的列" }).click();
  await page.getByRole("checkbox", { name: "列C" }).check();
  expect(await 表头(page)).toEqual(["名字", "列A", "列B", "列C", "列D", "操作"]);
  await page.close();
  const 老 = await 开表({}, ["b", "-a"]);
  expect(await 表头(老.page)).toEqual(["名字", "列B", "列D", "操作"]);
  await 老.page.close();
});

const 卡props = (能改: boolean) => ({ 能改, 表: { customers: { sales: ["phone", "customerNo"] } } });
for (const w of [1440, 1280, 390]) {
  it(`设置卡 ${w}：下拉、列名格、保存都在视口内不横滚；选角色、勾列、保存交出整份`, async () => {
    const { page, errors } = await 开页(browser, 卡包, 卡props(true), w);
    try {
      await page.addStyleTag({ content: "body{margin:0}" });
      const 卡 = page.getByTestId("org-list-cols");
      await 卡.waitFor();
      const 量 = await page.evaluate(() => {
        const 盒 = (s: string) => { const e = document.querySelector(s)!; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; };
        const 选 = [...document.querySelectorAll("[data-testid=org-list-cols] .ant-select")].map((e) => e.getBoundingClientRect());
        return { vw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, 卡: 盒("[data-testid=org-list-cols]"), 格: 盒("[data-testid=org-list-cols-grid]"), 选: 选.map((r) => ({ l: r.left, r: r.right })) };
      });
      expect(量.sw, "整页不横滚").toBeLessThanOrEqual(量.vw);
      expect(量.卡.r).toBeLessThanOrEqual(量.vw);
      expect(量.格.r).toBeLessThanOrEqual(量.卡.r);
      for (const s of 量.选) { expect(s.l).toBeGreaterThanOrEqual(0); expect(s.r).toBeLessThanOrEqual(量.vw); }
      // 选角色 = 销售成员，已设的两列是勾着的
      await page.getByRole("combobox", { name: "选角色" }).click();
      await page.locator(".ant-select-item-option", { hasText: "销售成员" }).first().click();
      // 先切到客户（默认就是客户，列表第一个）
      expect(await page.getByRole("checkbox", { name: "联系电话" }).isChecked()).toBe(true);
      await page.getByRole("checkbox", { name: "地址" }).check();
      await page.getByTestId("org-list-cols-save").click();
      await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
      const 调 = await 调用们(page);
      expect(调[0][0]).toBe("设列表默认列");
      expect(调[0][1][0]).toEqual({ customers: { sales: ["customerNo", "phone", "address"] } });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

it("设置卡：选「项目」时说清市场身份那页的锁定列；别的列表没有这句", async () => {
  const { page } = await 开页(browser, 卡包, 卡props(true), 1280);
  try {
    await page.getByTestId("org-list-cols").waitFor();
    expect(await page.getByTestId("org-list-cols-note").count()).toBe(0);
    await page.getByRole("combobox", { name: "选列表" }).click();
    await page.locator(".ant-select-item-option", { hasText: "项目" }).first().click();
    const 说 = await page.getByTestId("org-list-cols-note").innerText();
    for (const 字 of ["阶段", "进程", "验证结果", "负责人", "锁定"]) expect(说).toContain(字);
    await page.getByRole("combobox", { name: "选列表" }).click();
    await page.locator(".ant-select-item-option", { hasText: "新线索" }).first().click();
    expect(await page.getByTestId("org-list-cols-note").count()).toBe(0);
    expect(await page.getByRole("checkbox", { name: "阶段" }).count()).toBe(0);
  } finally { await page.close(); }
});

it("设置卡：只读（不是系统管理员）= 勾选灰掉、没有保存和清掉键，并说只有系统管理员能改", async () => {
  const { page, errors } = await 开页(browser, 卡包, 卡props(false), 1280);
  try {
    await page.getByTestId("org-list-cols").waitFor();
    expect(await page.getByRole("checkbox", { name: "联系电话" }).isDisabled()).toBe(true);
    expect(await page.getByTestId("org-list-cols-save").count()).toBe(0);
    expect(await page.getByText("清掉这一套").count()).toBe(0);
    expect(await page.getByText("只有系统管理员能改").count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

/** 渠道列表在设置里选好：开关 market_judge 关着，MQL / SQL 两列不出勾；已存的这两个键保存时不丢 */
async function 选渠道(page: Page) {
  await page.getByTestId("org-list-cols").waitFor();
  await page.getByRole("combobox", { name: "选列表" }).click();
  await page.locator(".ant-select-item-option", { hasText: "渠道" }).click();
}
it("设置卡：市场判定开关关着，渠道的 MQL 合格率 / SQL 有效率不出现；开着出现", async () => {
  const 关 = await 开页(browser, 卡包, { 能改: true, 表: {}, 开关: { market_judge: false } }, 1280);
  try {
    await 选渠道(关.page);
    const 字 = await 关.page.getByTestId("org-list-cols-grid").innerText();
    expect(字).toContain("有效线索");
    expect(字).not.toContain("MQL 合格率");
    expect(字).not.toContain("SQL 有效率");
  } finally { await 关.page.close(); }
  const 开 = await 开页(browser, 卡包, { 能改: true, 表: {}, 开关: { market_judge: true } }, 1280);
  try {
    await 选渠道(开.page);
    const 字 = await 开.page.getByTestId("org-list-cols-grid").innerText();
    expect(字).toContain("MQL 合格率");
    expect(字).toContain("SQL 有效率");
  } finally { await 开.page.close(); }
});
it("设置卡：开关关着时已存的 MQL / SQL 键保存不丢（别的列照常勾）", async () => {
  const { page, errors } = await 开页(browser, 卡包, { 能改: true, 表: { channels: { all: ["关联线索", "市场合格率", "SQL有效率"] } }, 开关: { market_judge: false } }, 1280);
  try {
    await 选渠道(page);
    await page.getByRole("checkbox", { name: "有效线索" }).check();
    await page.getByTestId("org-list-cols-save").click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 0);
    const 调 = await 调用们(page);
    expect(调[0][0]).toBe("设列表默认列");
    expect((调[0][1][0] as { channels: { all: string[] } }).channels.all.slice().sort()).toEqual(["SQL有效率", "关联线索", "市场合格率", "有效线索"].sort());
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
