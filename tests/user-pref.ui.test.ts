/**
 * 列显示、哪些筛选摆外面跟账号走（T-0289）的界面这一半：真 DataList + 真 useCustomFilters + 真 UserPrefProvider，存 是假的（window.__act）。
 *  - 服务端带下来的第一眼就对（renderToString，不靠 effect）；改了调一次 存，本机旧键不动
 *  - 首次带上只一次；同一台电脑第二个账号看到默认、不上传；账号已有行以库为准；存失败界面留着刚点的
 *  - 切换视图：看被看的人那份，点列只在本页生效、不调 存、不带本机旧勾选
 *  - 没有 Provider（个人版）：照旧读写本机，文字照旧
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {renderToString} from 'react-dom/server';import {App} from 'antd';
    import DataList from '@/components/DataList';
    import {useCustomFilters} from '@/components/CustomFilters';
    import {UserPrefProvider} from '@/lib/user-pref-client';
    const 行=[{id:'r1',name:'甲'}];
    const 列=[{title:'名字',key:'name',常驻:true},{title:'列A',key:'a'},{title:'列B',key:'b'},{title:'列C',key:'c',默认:false}];
    const 项=[['owner','负责人',true],['level','级别',false]].map(([键,名,默认外露])=>({键,名,默认外露,有值:false,宽:100,渲染:(style)=><span data-f={键} style={style}>{名}</span>}));
    function 筛(){const {外露,更多按钮}=useCustomFilters('customers',项);return <div id='f'>{外露}{更多按钮}</div>}
    const 存=async(...a)=>{(window.__存??=[]).push(a);if(window.__断网)throw new Error('断网');return {ok:true,值:window.__库里!==undefined?window.__库里:a[1]}};
    const 树=(p)=><App><UserPrefProvider value={p.偏好?{人:'甲',视图中:false,值:{},...p.偏好,存}:null}><筛/><DataList 页='customers' 列={列} 行={行} 空库={false} 空态={{title:'空'}}/></UserPrefProvider></App>;
    let root;
    window.__render=(p)=>{window.__html=renderToString(树(p));(root??=createRoot(document.getElementById('root'))).render(树(p))};
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 偏好 = { 人?: string; 视图中?: boolean; 值?: Record<string, string[] | null> };
type 窗 = { __存?: unknown[][]; __html: string; __render: (p: unknown) => void; __断网?: boolean; __库里?: unknown };
const 开 = async (偏好?: 偏好, 本机: Record<string, unknown> = {}, 窗值: Partial<窗> = {}) => {
  const { page, errors } = await 开页(browser, 包, { 偏好 }, 1280, "", (p) => p.addInitScript(([l, w]) => { for (const [k, v] of Object.entries(l)) localStorage.setItem(k, JSON.stringify(v)); Object.assign(window, w); }, [本机, 窗值] as const));
  await page.locator(".ant-table-row").first().waitFor();
  return { page, errors };
};
const 换 = async (page: Page, 偏好?: 偏好) => { await page.evaluate((p) => (window as unknown as 窗).__render(p), { 偏好 }); };
const 表头 = (page: Page) => page.locator(".ant-table-thead th").allInnerTexts().then((a) => a.map((s) => s.trim()).filter(Boolean));
const 存过 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__存 ?? []);
const 本机 = (page: Page, k: string) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) ?? "null") as unknown, k);
const 点列 = async (page: Page, 名: string) => {
  const 项 = page.locator(".ant-dropdown:visible .ant-checkbox-wrapper", { hasText: 名 });
  if (!(await 项.count())) await page.getByRole("button", { name: "列", exact: false }).first().click();
  await 项.click();
};
const 旧 = "list-cols:customers", 带过 = `crm:pref-claimed:${旧}`;

it("账号存过的：服务端出的 HTML 就是那几列（不闪），不上传、不看本机旧键", async () => {
  const { page, errors } = await 开({ 值: { "cols:customers": ["c", "-a", "-b"], "shown:customers": ["level", "-owner"] } }, { [旧]: ["a", "-b"] });
  const html = await page.evaluate(() => (window as unknown as 窗).__html);
  expect(html).toContain("列C"); expect(html).not.toContain("列A"); expect(html).toContain('data-f="level"'); expect(html).not.toContain('data-f="owner"');
  expect(await 表头(page)).toEqual(["名字", "列C"]);
  expect(await 存过(page)).toEqual([]);
  expect(errors).toEqual([]);
  await page.close();
});

it("改列：马上变、存一次到账号，本机旧键一个字不写；存失败也留着刚点的", async () => {
  for (const __断网 of [false, true]) {
    const { page, errors } = await 开({}, {}, { __断网 });
    await 点列(page, "列B");
    await expect.poll(() => 表头(page)).toEqual(["名字", "列A"]);
    await expect.poll(async () => (await 存过(page)).length).toBe(1);
    const [键, 值] = (await 存过(page))[0] as [string, string[]];
    expect(键).toBe("cols:customers"); expect(值).toContain("a"); expect(值).toContain("-b");
    expect(await 本机(page, 旧)).toBeNull();
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("首次带上：上传一次并记下；同一台电脑换第二个账号看到默认、不再上传；旧键留着", async () => {
  const { page } = await 开({ 人: "甲" }, { [旧]: ["b", "-a"] });
  await expect.poll(() => 本机(page, 带过)).toBe(true);
  expect(await 存过(page)).toEqual([["cols:customers", ["b", "-a"], true]]);
  expect(await 表头(page)).toEqual(["名字", "列B"]);
  await 换(page, { 人: "乙" });
  await expect.poll(() => 表头(page)).toEqual(["名字", "列A", "列B"]);
  expect(await 存过(page)).toHaveLength(1);
  expect(await 本机(page, 旧)).toEqual(["b", "-a"]);
  await page.close();
});

it("首次带上没成：照旧勾选显示、不记（下次打开再试），不反复试；库里已被另一台先存：以库为准", async () => {
  const 断 = await 开({}, { [旧]: ["b", "-a"] }, { __断网: true });
  await expect.poll(async () => (await 存过(断.page)).length).toBe(1);
  await 换(断.page, {});
  expect(await 表头(断.page)).toEqual(["名字", "列B"]);
  expect(await 存过(断.page)).toHaveLength(1);
  expect(await 本机(断.page, 带过)).toBeNull();
  await 断.page.close();
  const 先 = await 开({}, { [旧]: ["b", "-a"] }, { __库里: ["a", "-b"] });
  await expect.poll(() => 表头(先.page)).toEqual(["名字", "列A"]);
  await 先.page.close();
});

it("切换视图：看被看的人那份（没存过就是默认，不拿本机的）；点列只在本页变、不调 存；退出回到自己那份", async () => {
  const { page } = await 开({ 人: "乙", 视图中: true, 值: { "cols:customers": ["b", "-a"] } }, { [旧]: ["c", "-a", "-b"], "list-filters:customers": ["level"] });
  expect(await 表头(page)).toEqual(["名字", "列B"]);
  expect(await page.locator("[data-f=level]").count()).toBe(0);
  await 点列(page, "列A");
  await expect.poll(() => 表头(page)).toEqual(["名字", "列A", "列B"]);
  expect(await 存过(page)).toEqual([]);
  expect(await 本机(page, 带过)).toBeNull();
  await 换(page, { 人: "甲", 值: { "cols:customers": ["c", "-a", "-b"], "shown:customers": null } });
  await expect.poll(() => 表头(page)).toEqual(["名字", "列C"]);
  expect(await 存过(page)).toEqual([]);
  await page.close();
});

it("筛选摆外面：账号版写「换设备登录也一样」并存到账号；没有 Provider 照旧只写本机、文字照旧", async () => {
  for (const 有 of [true, false]) {
    const { page, errors } = await 开(有 ? {} : undefined);
    await page.getByRole("button", { name: "更多筛选" }).click();
    await page.getByRole("button", { name: "自定义筛选项" }).click();
    await page.getByText(有 ? "勾上的摆在外面，换设备登录也一样" : "勾上的摆在外面，只在这台电脑生效").waitFor();
    await page.locator(".cf-more-scroll .ant-checkbox-wrapper", { hasText: "级别" }).click();
    await page.locator("#f > [data-f=level]").waitFor();
    if (有) {
      await expect.poll(async () => (await 存过(page)).length).toBe(1);
      expect((await 存过(page))[0][0]).toBe("shown:customers");
      expect(await 本机(page, "list-filters:customers")).toBeNull();
    } else {
      expect(await 存过(page)).toEqual([]);
      expect(await 本机(page, "list-filters:customers")).toContain("level");
      expect(await 本机(page, "crm:pref-claimed:list-filters:customers")).toBeNull();
    }
    expect(errors).toEqual([]);
    await page.close();
  }
});

it("旧勾选里混了坏值（T-0848）：账号版、只存本机版列表都照常打开，坏的滤掉、好的留着；带上账号的那份也是滤过的；本机旧键不改", async () => {
  const 坏 = ["b", 1, null, "-a", { x: 1 }];
  for (const 有 of [true, false]) {
    const { page, errors } = await 开(有 ? {} : undefined, { [旧]: 坏, "list-filters:customers": [1, null, "level", "-owner"] });
    expect(await 表头(page)).toEqual(["名字", "列B"]);
    expect(await page.locator("[data-f=level]").count()).toBe(1);
    expect(await page.locator("[data-f=owner]").count()).toBe(0);
    if (有) await expect.poll(async () => (await 存过(page)).slice().sort()).toEqual([["cols:customers", ["b", "-a"], true], ["shown:customers", ["level", "-owner"], true]]);
    expect(await 本机(page, 旧)).toEqual(坏);
    expect(errors).toEqual([]);
    await page.close();
  }
  // 一个好的都没有、或根本不是清单：当没存过，看默认，不带上账号
  for (const 全坏 of [[1, null], { a: 1 }, "abc", 7]) {
    for (const 有 of [true, false]) {
      const { page, errors } = await 开(有 ? {} : undefined, { [旧]: 全坏 });
      expect(await 表头(page), JSON.stringify(全坏)).toEqual(["名字", "列A", "列B"]);
      expect(await 存过(page)).toEqual([]);
      expect(errors).toEqual([]);
      await page.close();
    }
  }
});
