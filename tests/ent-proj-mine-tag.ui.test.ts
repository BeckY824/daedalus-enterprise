/**
 * T-1801 看板点进名单（open=mine）挂的「只看」标签：收的是谁看得到；点叉去掉 open，别的条件留着。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩, 客户项目动作 } from "./helpers/action-stubs";
import { 时间线动作桩 } from "./helpers/timeline-actions";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "proj-mine-tag", setup(b) { 时间线动作桩(b);
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  const 好 = "async()=>({ok:true})";
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(u){(window.__去过||=[]).push(u)},refresh(){},replace(u){(window.__去过||=[]).push(u)},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;", "async()=>null"));
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", "", 好));
  stub(/project-profile-actions$|project-edit-actions$|^\.\.\/actions$|^@\/app\/\(app\)\/projects\/actions$/, `const f=${好};export const 编辑项目=f,改项目画像Action=f,勾项目交付=f,补填项目底价=f;`);
  stub(/assign-actions$/, `const f=${好};export const 分配线索=f,自动分配线索=async()=>({ok:true,toUserId:'u1',接手人:'王1',已分:1,配额:null,为什么:'按顺序',还原:{原:'u1',待分配:null,公海:null}}),撤销自动分配=f,批量自动分配=f,分配候选人=async()=>({月:'2026-11',人:[]}),我分出去的线索=async()=>[],项目分配线=async()=>null,分配带走的项目=async()=>({项目数:0,项目:[]});`);
  stub(/blocker-actions$/, `const f=${好};export const 发布卡点Action=f,认领卡点Action=f,完成卡点Action=f,卡点登记料Action=f,删卡点Action=f,存卡点默认Action=f,存卡点角色开关Action=f,新增原因Action=f,改原因名Action=f,改原因状态Action=f,删原因Action=f,合并原因Action=f;`);
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null,取客户近况=async()=>null;");
  stub(客户项目动作, 补全动作桩("src/actions/customer-project-actions.ts", "export const 给客户建项目=async()=>({ok:true});export const 新项目分配数据=async()=>null;export const 建项目带走的项目=async()=>({项目数:0,项目:[]});export const 一键建培育项目=async()=>({ok:true});export const 能一键建培育=async()=>({能:false});"));
  stub(/new\/wizard-actions$/, "export const 取建档数据=async()=>null;");
  stub(/new\/ProjectWizard$/, "export const 建档弹窗=()=>null;");
  stub(/board-actions$/, "export const 再看一列=async()=>({ok:true,行:[],总:0}),再看项目页一列=async()=>({ok:true,行:[],总:0}),项目标签筛选项=async()=>[];");
  stub(/^next\/dynamic$/, "export default function d(){return function D(){return null}}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import Projects from '@/app/(app)/projects/ProjectsView';import {themeConfig} from '@/lib/theme';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__render=({filters,名下})=>createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN} theme={themeConfig} button={{autoInsertSpace:false}}><App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true,currency:'CNY'}}>
      <Projects 行={[]} 列={[]} 总数={0} 页={1} 每页={20} users={[]} filters={{keyword:'',ownerId:'',pool:'',phase:'',...filters}} 名下={名下} 阶段="" 项目视图 企业版 能新建/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(filters: Record<string, string>, 名下: "自己" | "本组" | undefined, 做: (page: Page) => Promise<void>) {
  const page = await browser.newPage(); page.setDefaultTimeout(8000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.route("http://t1801.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://t1801.test/projects");
    await page.addScriptTag({ content: 包 });
    await page.evaluate((p) => (window as unknown as { __render: (p: unknown) => void }).__render(p), { filters, 名下 });
    await 做(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}

/** 点叉之后最后一次改到的地址上的参数 */
async function 点叉(page: Page, 读屏名: string) {
  await page.getByLabel(读屏名, { exact: true }).click();
  const 去过 = () => page.evaluate(() => (window as unknown as { __去过?: string[] }).__去过 ?? []);
  await expect.poll(async () => (await 去过()).length).toBeGreaterThan(0);
  return new URL((await 去过()).at(-1)!, "http://t1801.test").searchParams;
}

const 标 = (page: Page, 字: string) => page.getByText(字, { exact: true }).waitFor();

it("名下自己、open=mine：说清只看自己名下没结局的；点叉去掉 open，阶段和关键词还在", async () => {
  await 开({ open: "mine", phase: "商机", keyword: "样机" }, "自己", async (page) => {
    await 标(page, "只看：自己名下没结局的");
    const q = await 点叉(page, "去掉「自己名下没结局的」");
    expect(q.has("open")).toBe(false);
    expect(q.get("phase")).toBe("商机");
    expect(q.get("keyword")).toBe("样机");
  });
});

it("名下本组、异常状态：写「本组的」，不写没结局；点叉去掉 open", async () => {
  await 开({ open: "mine", node: "异常状态" }, "本组", async (page) => {
    await 标(page, "只看：本组的");
    const q = await 点叉(page, "去掉「本组的」");
    expect(q.has("open")).toBe(false);
  });
});

it("open=1：只看没结局的", async () => {
  await 开({ open: "1" }, undefined, (page) => 标(page, "只看：没结局的"));
});
