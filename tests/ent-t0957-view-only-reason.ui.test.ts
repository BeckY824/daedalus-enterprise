/**
 * T-0957：设了「只看某人」的人，联系人页「添加联系人」、导入页的上传框 / 报告里的下拉 / 恢复都灰着写原因；没设的人照旧能点、不出说明。
 * T-0954：已经撤回过的批次（旧窗口）再点撤回，只提示「这批已经撤回过」，不把上次的明细再弹一遍；服务端不重复写。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { build, type Plugin } from "esbuild";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { 只看某人话 } from "@/lib/biz-core/permissions";
import { prisma } from "@/lib/prisma";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { resetDb } from "./reset";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
let browser: Browser; let bundle: string; let css: string;
const 时刻 = new Date(0).toISOString();
const plugin: Plugin = { name: "view-only", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L(p){return <a {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){}});export const usePathname=()=>location.pathname;");
  stub(/components\/DataList$/, "export default function D(p){return <div data-testid='empty'>{p.空库&&p.空态.primary?p.空态.primary.label:''}</div>}");
  stub(/\/ContactForm$/, "export default function F(p){return p.open===false?null:<div data-testid='form'>表单</div>}");
  stub(/customer-detail-actions$/, "export const deleteUnassignedContact=async()=>({ok:true}),restoreContact=async()=>({ok:true}),deleteContact=restoreContact,detachContact=restoreContact,undoDetachContact=restoreContact;");
  stub(/\/enterprise-import-actions$/, `const n=async()=>null;const w=window;
    export const 企业版导入概况=async()=>w.概况, 取试跑报告=async()=>({状态:"preview",报告:w.报告}), 撤回一段=async()=>Array.isArray(w.撤回)?w.撤回.shift():w.撤回,
      丢掉试跑=n,正式导入一段=n,恢复一段=n,冲突列表=async()=>({总数:0,条目:[]}),定这些冲突=n,改同步=n,立即同步=n,从接口拉全量=n,切换这个来源=n,下载快照=n,
      改映射重新试跑=n,下载对照表=async()=>{w.下载过=true;return "a"},填回对照表=n;`);
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Contacts from '@/app/(app)/contacts/ContactsView';import Import from '@/app/(app)/settings/EnterpriseImportTab';
    const 挡=window.挡话;
    createRoot(document.getElementById('root')).render(<App>{window.哪页==='联系人'
      ?<Contacts rows={[]} 总数={0} keyword="" 学员们={[]} 有客户 新建挡话={挡??undefined} users={[{id:'a',name:'甲'}]}/>
      :<Import/>}</App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; css = readFileSync("src/app/styles/04-common.css", "utf8"); browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 批 = (id: string, 状态: string) => ({ id, 来源: "excel", 类型: "full", 状态, 总数: 1, 写到: 1, 新建: 1, 更新: 0, 跳过: 0, 冲突: 0, 失败: 0, 人名: "甲", 时间: 时刻, 完成时间: null, 撤回时间: null, 撤回账: null, 没写格: { 数: 0, 满: false }, 失败明细: [] });
const 数 = { 待写: 1, 跳过: 0, 提醒: 0, 没变: 0, 新建: 1, 更新: 0 };
const 报告 = {
  来源: "excel", 生成于: 时刻, 文件: [{ 名: "客户.xlsx", 实体: "customer", 行数: 1, 提醒: [] }], 提醒: [], 合计: { 记录: 1, 待写: 1, 跳过: 0, 提醒: 0 },
  按类: { customer: 数, contact: 数, lead: 数, opportunity: 数, followup: 数 }, 问题: [], 问题总数: 0, 问题分类: [],
  映射: { 列: { customer: [{ 表头: "名称", 字段: "name", 字段名: "名称", 样例: [] }] }, 值: [], 负责人: [{ 写法: "张三", 成员Id: "", 成员名: "" }], 默认负责人: { id: "", 名: "" } },
  样例: {}, 预演: null,
};

async function 开(哪页: string, 挡话: string | null, 批次们: unknown[] = [], 撤回: unknown = null): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } }); page.setDefaultTimeout(5000);
  await page.route("http://vo.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://vo.test"); await page.addStyleTag({ content: css });
  await page.evaluate((x) => { Object.assign(window, x); }, { 哪页, 挡话, 撤回, 报告, 概况: { 写挡话: 挡话, 批次们, 同步: [], 待定冲突: 0, 快照们: [], 成员们: [{ id: "a", name: "甲" }], 全部成员名: {}, 合法值们: {} } });
  await page.addScriptTag({ content: bundle });
  return page;
}
const 壳 = (l: Locator) => l.locator("xpath=ancestor::span[contains(concat(' ',@class,' '),' why-off ')][1]");
/** 鼠标真停上去，看得到那句 */
async function 有原因(page: Page, l: Locator) {
  await page.mouse.move(0, 0);
  await expect.poll(() => page.locator(".ant-tooltip:visible").count()).toBe(0);
  expect(await 壳(l).getAttribute("aria-description")).toBe(只看某人话);
  await l.scrollIntoViewIfNeeded(); await l.hover({ force: true });
  await expect.poll(() => page.locator(".ant-tooltip:visible").allInnerTexts()).toEqual([只看某人话]);
}
const 去批次 = (page: Page) => page.getByRole("tab", { name: "批次" }).click();
const 下拉们 = ["file_kind", "col_target", "default_owner", "owner_pick"];
async function 开报告(page: Page) {
  await page.getByRole("button", { name: "看报告" }).click();
  const 收着 = page.locator(".ant-collapse-header[aria-expanded=false], .ant-collapse-header:has([aria-expanded=false])");
  await page.locator(".ant-collapse-header").first().waitFor();
  while (await 收着.count()) await 收着.first().click();
}

describe("设了「只看某人」：灰着写原因；没设的照旧", () => {
  it("联系人页「添加联系人」", async () => {
    const 设 = await 开("联系人", 只看某人话), 钮 = 设.getByRole("button", { name: "添加联系人" });
    expect(await 钮.isDisabled()).toBe(true);
    await 有原因(设, 钮);
    expect(await 设.getByTestId("empty").innerText()).toBe("");
    await 设.close();
    const 没 = await 开("联系人", null), 能 = 没.getByRole("button", { name: "添加联系人" });
    expect(await 能.isDisabled()).toBe(false);
    expect(await 没.locator("[data-off]").count()).toBe(0);
    expect(await 没.getByTestId("empty").innerText()).toBe("添加第一位联系人");
    await 能.click(); await 没.getByTestId("form").waitFor(); await 没.close();
  }, 60_000);

  it("导入页：上传框、三颗恢复、报告里的下拉；看报告、下载对照表照旧能点", async () => {
    const 批次们 = [批("p", "preview"), 批("r1", "reverted"), 批("r2", "reverted"), 批("r3", "reverted")];
    for (const 挡 of [只看某人话, null]) {
      const page = await 开("导入", 挡, 批次们);
      const 框 = page.locator(".ant-upload-drag"), 恢复 = page.getByRole("button", { name: /^恢\s*复$/ });
      await 框.waitFor();
      // 外面包一层不许把上传框挤窄
      expect((await 框.boundingBox())!.width).toBeGreaterThan(1000);
      if (挡) await 有原因(page, 框); else expect(await 壳(框).getAttribute("data-off")).toBeNull();
      await 去批次(page); await expect.poll(() => 恢复.count()).toBe(3);
      if (挡) for (const x of await 恢复.all()) await 有原因(page, x);
      else expect(await 恢复.first().isDisabled()).toBe(false);
      await 开报告(page);
      for (const id of 下拉们) {
        const 拉 = page.locator(`.ant-select[data-set-id="enterprise.rep.${id}"]`).first();
        await 拉.waitFor();
        expect(await 拉.evaluate((e) => e.classList.contains("ant-select-disabled")), id).toBe(!!挡);
        if (挡) await 有原因(page, 拉); else expect(await 壳(拉).getAttribute("data-off"), id).toBeNull();
      }
      await page.getByRole("button", { name: "下载对照表" }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { 下载过?: boolean }).下载过)).toBe(true);
      await page.close();
    }
  }, 90_000);
});

describe("同一批再撤一次", () => {
  const 点撤 = async (page: Page) => {
    await 去批次(page);
    await page.getByRole("button", { name: /^撤\s*回$/ }).click();
    await page.locator(".csq").getByRole("button", { name: /^撤\s*回$/ }).click();
  };
  const 账 = { 状态: "reverted", 完了: true, 删掉: 7, 还原: 0, 恢复: 0, 留下数: 1, 留下: ["客户「甲」：又被改过"] };
  it("旧窗口再撤：只说已经撤回过，不列上次明细；头一次撤照旧弹结果", async () => {
    const 旧 = await 开("导入", null, [批("b", "done")], { ...账, 早撤过: true });
    await 点撤(旧);
    await 旧.getByText("这批已经撤回过").waitFor();
    expect(await 旧.locator(".ant-modal-confirm").count()).toBe(0); // 只看结果弹框；撤回的后果框此刻还在收起
    expect(await 旧.getByText("又被改过").count()).toBe(0);
    await 旧.close();
    const 新 = await 开("导入", null, [批("b", "done")], 账);
    await 点撤(新);
    await 新.locator(".ant-modal-confirm-title", { hasText: "撤回完成，1 条没撤" }).waitFor();
    expect(await 新.getByText("这批已经撤回过").count()).toBe(0);
    await 新.close();
  }, 60_000);

  it("两人跨段同时撤：中途别人先收尾，照旧弹这次的结果，不说「已经撤回过」", async () => {
    const page = await 开("导入", null, [批("b", "done")], [{ ...账, 状态: "reverting", 完了: false }, { ...账, 早撤过: true }]);
    await 点撤(page);
    await page.locator(".ant-modal-confirm-title", { hasText: "撤回完成，1 条没撤" }).waitFor();
    expect(await page.getByText("这批已经撤回过").count()).toBe(0);
    await page.close();
  }, 60_000);

  it("服务端：头一次不带「早撤过」，再撤带上，账和批次一个字不变", async () => {
    await resetDb();
    const u = await prisma.user.create({ data: { email: "t@x", name: "测试员", title: "管理员", role: "ADMIN", password: "x" } });
    const b = await prisma.entImportBatch.create({ data: { source: "excel", kind: "full", status: "done", userId: u.id } });
    const 我 = { id: u.id, name: u.name };
    const 头 = await 撤回一批(b.id, 我);
    expect(头).toMatchObject({ 状态: "reverted", 完了: true }); expect(头.早撤过).toBeUndefined();
    const 前 = await prisma.entImportBatch.findUnique({ where: { id: b.id } });
    expect(await 撤回一批(b.id, 我)).toMatchObject({ 状态: "reverted", 完了: true, 早撤过: true });
    expect(await prisma.entImportBatch.findUnique({ where: { id: b.id } })).toEqual(前);
  });
});
