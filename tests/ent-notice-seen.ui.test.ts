/** 点开某件事即读（消息联动）：各处点开发给服务端动作的参数；真标掉了只发一次失效事件，没标到不发 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "ent-notice-seen", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,onClick,...p}){return <a href={href} {...p} onClick={(e)=>{e.preventDefault();onClick&&onClick(e)}}/>}");
  stub(/^next\/navigation$/, "const r={push(){},replace(){},refresh(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/notice-seen-actions$/, "export const 看过消息=async(...a)=>{(window.__看过||(window.__看过=[])).push(a);return window.__标了!==false};");
  stub(/^\.\/giveup-actions$/, 补全动作桩("src/actions/giveup-actions.ts", ""));
  stub(/^\.\/share-confirm-actions$/, 补全动作桩("src/actions/share-confirm-actions.ts", ""));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|^\.\/actions$/, 补全动作桩("src/actions/project-actions.ts", ""));
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", ""));
  stub(/^\.\/todo-actions$/, 补全动作桩("src/app/(app)/dashboard/todo-actions.ts",
    "export const 取首页待办=async()=>({项:[{id:'plan-1',kind:'plan',标题:'回访',客户:'某某公司',customerId:'c1',能勾:true,时间:null,明确钟点:false,状态:''},{id:'task-1',kind:'task',标题:'整理',客户:'另一公司',customerId:'c2',能勾:true,时间:null,明确钟点:false,状态:''}],总数:2,到期:{逾期:0,今天:0},项目:0});"));
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import NoticeSeenListener from '@/components/NoticeSeenListener';
    import GiveUp from '@/app/(app)/dashboard/GiveUpHomeTodo';
    import Del from '@/app/(app)/dashboard/DeleteRequestHomeTodo';
    import Legacy from '@/app/(app)/dashboard/LegacyTransferHomeTodo';
    import Share from '@/app/(app)/dashboard/ShareConfirmHomeTodo';
    import Invite from '@/app/(app)/projects/InviteInbox';
    import TodoList from '@/app/(app)/dashboard/TodoList';
    window.__事件 = 0; window.addEventListener('crm:data-stale', () => window.__事件++);
    createRoot(document.getElementById('root')).render(<App>
      <NoticeSeenListener />
      <GiveUp 们={[{ projectId: 'p1', name: '华东项目', 接手于: '2020-01-02T00:00:00.000Z', 时限话: '还剩 1 小时' }]} />
      <Del 们={[{ 申请人: '甲', 名: '某某' }]} />
      <Legacy 们={[{ 申请人: '甲', 项目名: '某某' }]} />
      <Share 们={[{ projectId: 'p2', 项目名: '项目二', 客户名: '某某公司', 建的人名: '乙', 确认人名: '甲', 状态: '待确认', 剩余: '还剩 1 小时' }]} />
      <Invite 邀请们={[{ id: 'm1', projectId: 'p3', 项目: '项目三', 负责人: '甲', 邀请人: '甲', 角色: null, createdAt: '2020-01-02T00:00:00.000Z' }]} />
      <TodoList 开 去了={() => {}} />
    </App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty" }, plugins: [plugin], logLevel: "silent" });
  bundle = "window.process = { env: {} };\n" + r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(): Promise<Page> {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://ent.test/dashboard");
  await page.addScriptTag({ content: bundle });
  return page;
}
const 看过 = (page: Page) => page.evaluate(() => (window as unknown as { __看过?: unknown[] }).__看过 ?? []);
const 事件 = (page: Page) => page.evaluate(() => (window as unknown as { __事件: number }).__事件);
/** 动作排在 setTimeout(0) 之后：让页面再转一圈 */
const 过一拍 = (page: Page) => page.evaluate(() => new Promise<void>((r) => setTimeout(r, 30)));

const 点法: [string, (p: Page) => Promise<void>, unknown[]][] = [
  ["线索去跟进", (p) => p.getByTestId("home-giveup-go").click(), ["分给我的线索", "p1"]],
  ["删除申请去处理", (p) => p.getByTestId("home-delete-request").getByRole("link").click(), ["删除申请", null]],
  ["划转去审核", (p) => p.getByTestId("home-legacy-transfer").getByRole("link").click(), ["划转审核", null]],
  ["共享确认点拒绝", (p) => p.getByTestId("share-confirm-no").click(), ["共享确认", "p2"]],
  ["邀请点拒绝", async (p) => { // 先写理由、确认了才算拒绝（T-1853）
    await p.locator(".proj-inbox").getByRole("button", { name: /^拒\s*绝$/ }).click();
    await p.getByLabel("驳回理由").fill("编的理由");
    await p.getByRole("button", { name: "确认拒绝" }).click();
  }, ["邀请", "p3"]],
  ["待办里点计划那一行", (p) => p.getByRole("link", { name: "某某公司" }).click(), ["跟进计划", "plan-1"]],
];
for (const [名, 点, 参数] of 点法) {
  it(`${名}：标一次、失效事件一次`, async () => {
    const page = await 打开();
    try {
      await 点(page); await 过一拍(page);
      const 实 = (await 看过(page)) as unknown[][];
      expect(实.map((a) => [a[0], a[1] ?? null])).toEqual([参数]);
      expect(await 事件(page)).toBe(1);
    } finally { await page.close(); }
  });
}
it("没标到消息不发事件；待办里点手工待办不调", async () => {
  const page = await 打开();
  try {
    await page.getByRole("link", { name: "另一公司" }).click(); await 过一拍(page);
    expect(await 看过(page)).toEqual([]);
    await page.evaluate(() => { (window as unknown as { __标了: boolean }).__标了 = false; });
    await page.getByTestId("home-giveup-go").click(); await 过一拍(page);
    expect(((await 看过(page)) as unknown[]).length).toBe(1);
    expect(await 事件(page)).toBe(0);
  } finally { await page.close(); }
});
