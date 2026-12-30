/**
 * 1212A-70g 离职交接 / 回收站接上服务端新字段（接口约定 70-接口.md 第 3、5 节）：
 *   - 离职交接页发起前不再提「留在原处」（T-1752：别线项目在确认框里选线一起走）；回执带 留别线 时卡顶照写
 *   - 发起后的回执：带 留别线 时，卡顶写出回执那句（另有 N 个别线项目留在原负责人名下…）
 *   - 接手人确认后的回执：确认交接 回的 说 末尾带同一句，横幅里写出来
 *   - 回收站恢复后：服务端回了 说明（别线不跟客户走的原因）就用提醒样式原样写出
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

const 留话 = "另有 2 个别线项目留在原负责人名下，请单独交给那条线的人";
let browser: Browser, 包: string;
const plugin: Plugin = { name: "70g-notice", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  stub(/^\.\/actions$/, `
    const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return window.__回||{ok:true,message:'好了'}};
    export const 交接分线=async()=>({ok:true}),交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定');`);
  stub(/handover-actions$/, `
    const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了'}};
    export const 确认交接=async()=>window.__确认,撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  stub(/^\.\/trash-actions$/, `
    export const 回收站列表动作=async()=>({ok:true,能彻底删除:false,条目:[{表:'Customer',id:'k1',名称:'某客户',客户:null,deletedAt:new Date(0).toISOString(),剩几天:20}]});
    export const 恢复回收站=async()=>window.__恢复;export const 彻底删除回收站=async()=>({ok:true});`);
  stub(/projects\/actions$/, "export const 撤回验证Action=async()=>({ok:true});");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import HandoverView from '@/app/(app)/projects/handover/HandoverView';
    import HandoverPending from '@/app/(app)/customers/HandoverPending';
    import TrashTab from '@/app/(app)/settings/TrashTab';
    const root=createRoot(document.getElementById('root'));
    const 外=(n)=>(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>{n}</BusinessProvider></App></ConfigProvider>);
    const 客户=[1,2].map((i)=>({id:'c'+i,name:'客户'+i,项目数:1}));
    const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,客户,项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
    const 候选=[{id:'a',name:'离职甲'},{id:'x',name:'接手甲'}];
    window.__交接页=()=>root.render(外(<HandoverView 人们={人们} 候选={候选} 平均候选={{a:[{id:'x',name:'接手甲'}]}} 人工={window.__人工} 项目模式={false} 系统管理员 下属={[]}/>));
    const 行={id:'h1',kind:'离职',要理由:false,从:'离职甲',给:'接手甲',发起人:'上级',自己的:false,way:'客户',reason:null,个数:{},确认说明:'确认后转给你',客户:['客户1'],客户总数:2,离职说:'2 位客户',createdAt:new Date(0).toISOString(),我能确认:true,我能撤回:false,我能改接手人:false,接手人id:'x',状态:'待确认'};
    window.__确认页=()=>root.render(外(<HandoverPending 等我确认={[行]} 我发起的={[]} 候选={[]} 我='x'/>));
    window.__回收站=()=>root.render(外(<TrashTab/>));
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(入口: string, 设: Record<string, unknown>, width = 1280): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://notice.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://notice.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: 包 });
  await page.evaluate(([e, s]) => { Object.assign(window, s as object); (Reflect.get(window, e as string) as () => void)(); }, [入口, 设] as const);
  return { page, errors };
}
const 调 = (page: Page) => page.evaluate(() => (Reflect.get(window, "__调") as unknown[][] | undefined) ?? []);
const 不横滚 = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function 选接手(page: Page) {
  await page.locator(".ant-card-body > div").first().locator(".ant-select").first().click();
  await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲$/ }).click();
}

it("离职交接 全部交给：后果框不写「留在原处」；点确认才交；回执带 留别线 时卡顶写出来（1280 / 390 不横滚）", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await 开("__交接页", { __回: { ok: true, message: `已把 2 位客户交给 接手甲，等 TA 确认后才转过去；${留话}`, 留别线: 2 } }, w);
    try {
      await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
      await 选接手(page);
      await page.getByRole("button", { name: /^全部交给/ }).click();
      const 弹 = page.locator(".ant-modal:visible");
      await 弹.waitFor();
      expect(await 弹.innerText()).not.toContain("留在原处");
      expect(await 调(page)).toEqual([]);
      await 弹.getByRole("button", { name: "全部交给" }).click();
      await expect.poll(() => 调(page)).toEqual([["交接全部", "a", "x"]]);
      expect(await page.getByTestId("ho-left-line").innerText()).toContain(留话);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("离职交接 交这一位客户：点了直接交，不弹「留在原处」", async () => {
  const { page } = await 开("__交接页", {});
  try {
    await page.locator(".ant-table-tbody tr.ant-table-row").first().waitFor();
    const 行 = page.locator(".ant-table-tbody tr.ant-table-row").first();
    await 行.locator(".ant-select").click();
    await page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲$/ }).click();
    await 行.getByRole("button", { name: "交给 接手甲" }).click();
    await expect.poll(() => 调(page)).toEqual([["交接客户", "a", "c1", "x"]]);
    expect(await page.locator(".ant-modal:visible").count()).toBe(0);
  } finally { await page.close(); }
}, 60_000);

it.each(["交这行", "平均交", "人工指定"] as const)("T-1752 %s：发起成功后卡顶写交了几位客户、几个项目；失败不写已交", async (路) => {
  const 成话 = "已把 2 位客户、3 个项目 交给 接手甲，等 TA 确认后才转过去";
  for (const 成 of [false, true]) {
    const { page, errors } = await 开("__交接页", {
      __回: 成 ? { ok: true, message: 成话 } : { ok: false, error: "接手甲暂停接收" },
      ...(路 === "人工指定" ? { __人工: { 候选: [{ id: "x", name: "接手甲", 话: "暂停接收" }] } } : {}),
    });
    try {
      const 行 = page.locator(".ant-table-tbody tr.ant-table-row").first();
      await 行.waitFor();
      const 选 = () => page.locator(".ant-select-dropdown:visible .ant-select-item-option").filter({ hasText: /^接手甲/ }).click();
      if (路 === "交这行") {
        await 行.locator(".ant-select").click(); await 选();
        await 行.getByRole("button", { name: "交给 接手甲" }).click();
      } else if (路 === "平均交") {
        await page.getByRole("button", { name: "平均移交" }).click();
        await page.locator(".ls-ho-avg-pop .ant-modal-footer .ant-btn-primary").click();
      } else {
        const 区 = page.getByTestId("ho-manual-a");
        await 区.locator(".ofb-manual-pick").click(); await 选();
        await 区.getByPlaceholder("原因（必填）").fill("编造的原因");
        await 区.getByRole("button", { name: "人工指定并全部交给" }).click();
      }
      await expect.poll(async () => (await 调(page)).map((x) => x[0])).toEqual([{ 交这行: "交接客户", 平均交: "交接平均", 人工指定: "交接人工指定" }[路]]);
      if (成) await page.getByTestId("ho-left-line").filter({ hasText: "已把 2 位客户、3 个项目 交给 接手甲" }).waitFor();
      else {
        await page.getByRole("alert").filter({ hasText: "接手甲暂停接收" }).first().waitFor();
        expect(await page.locator("body").innerText()).not.toContain("已把");
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 90_000);

it("接手人确认后：回执 说 末尾带 留别线 那句，横幅里写出来（1280 / 390 不横滚）", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await 开("__确认页", { __确认: { ok: true, 客户: 2, 说: `已接手 2 位客户；${留话}` } }, w);
    try {
      await page.getByTestId("cu-handover-toggle").click();
      await page.getByRole("button", { name: "确认接手" }).click();
      await expect.poll(async () => (await page.locator(".cu-ho-said").allInnerTexts()).join("|")).toContain(留话);
      expect(await 不横滚(page)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
}, 60_000);

it("回收站恢复：带 说明 → 提醒样式写出原因；不带 → 成功样式", async () => {
  const 有 = await 开("__回收站", { __恢复: { ok: true, 连带: 0, 说明: "别线项目不跟客户走，仍留在原负责人名下" } });
  try {
    await 有.page.getByRole("button", { name: /^恢\s*复$/ }).click();
    const 条 = 有.page.locator(".set-note");
    await 条.waitFor();
    expect(await 条.innerText()).toContain("别线项目不跟客户走，仍留在原负责人名下");
    expect(await 条.getAttribute("data-tone")).toBe("提醒");
  } finally { await 有.page.close(); }
  const 无 = await 开("__回收站", { __恢复: { ok: true, 连带: 0 } });
  try {
    await 无.page.getByRole("button", { name: /^恢\s*复$/ }).click();
    const 条 = 无.page.locator(".set-note");
    await 条.waitFor();
    expect(await 条.getAttribute("data-tone")).toBe("成");
    expect(await 条.innerText()).not.toContain("别线");
  } finally { await 无.page.close(); }
});
