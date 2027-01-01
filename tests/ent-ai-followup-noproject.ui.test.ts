/**
 * 首页 AI 记沟通卡（企业版沟通必须挂项目，11-17 客户答复第 1 问 A「不能记，必须先建项目」）：
 *   这位客户没有我能挂的在推项目：卡上写明先建项目，确认点不了（不悄悄记到客户上）；
 *     我能新建项目 → 给「去建项目」，链到客户页并直接打开新建项目（?建项目=1）；不能 → 写「请联系负责人先建项目」
 *   待办卡不受影响（照样只挂客户）
 *   Windows 1024 / 1280 / 1366：那一句和入口不横向撑出卡片
 *   不足 4 个字（E-259 对齐 F-052）：开关「无意义沟通不能保存」开着说不能保存、确认不了；关着说不算有效沟通、照存；占位词两态都照存
 *   AI 项目沟通卡（project_followup，11-26 班车审查）：开关开着卡上就拦、写「还差有效的沟通内容」；只有零宽字符的当空（不出那一行、还差沟通内容）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "ai-followup-noproject", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/^next\/link$/, "export default function L({children,prefetch,...p}){return <a {...p}>{children}</a>}");
  // 项目卡那几格（ProjectProposalFields）是 dynamic 进来的：照样渲染（同 ent-ai-card-oneline），AI 项目沟通卡的用例要它（11-26）
  stub(/^next\/dynamic$/, "import React from 'react';export default (f)=>{const C=React.lazy(()=>f().then(m=>({default:m.default??m})));return (p)=><React.Suspense fallback={null}><C {...p}/></React.Suspense>;};");
  stub(/customer-detail-actions$|follow-pick-actions$|customers\/\[id\]\/actions$/, 补全动作桩("src/actions/customer-detail-actions.ts", "export const 沟通可选项目=async()=>(window.__可选??{ok:true,项目们:[],能建项目:true});"));
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 读项目客户上一条=async()=>({ok:true,复制:false});"));
  // F-052：AI 项目沟通卡（ProjectProposalFields）自己取无意义沟通开关；回 null 按默认（开着）
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通判定须知=async()=>window.__可选?.判定??null;", "async()=>null"));
  stub(/(^|\/)candidates$/, "export const 取候选客户们=async()=>null;export const 取换人现值=async()=>null;");
  stub(/ai-apply$|dashboard\/apply$/, "export const 记AI有用=async()=>({ok:true});export const applyProposal=async p=>{window.__交=p;return{ok:true}};export const undoProposal=async()=>({ok:true});");
  stub(/card-scan\/originals$/, "export const 图的分类=()=>null,有名片原图=()=>false,取走名片原图=()=>null,记下刚建的=()=>{},忘掉刚建的=()=>{};");
  stub(/attachment-upload$/, "export const 传附件=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/project\/AttachEntry$/, "export default function A(p){return <button data-testid=\x27attach-stub\x27>{p.露出.负责人.姓名}</button>}");
  stub(/(^|\/)RestoreInvalidKey$/, "export default function R(){return null}");
  stub(/customer\/RepeatInquiryKey$/, "export default function R(){return null}");
  stub(/(^|\/)DedupeClaimKey$/, "export default function D(){return null}");
  stub(/(^|\/)SalesClaimKey$/, "export default function S(){return null}");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ProposalCard from '@/components/ProposalCard';import {QuickNurtureProvider} from '@/components/QuickNurture';
    const 一键={能建:async()=>window.__可选?.原因?{能:false,原因:window.__可选.原因}:{能:!!window.__可选?.一键},建:async()=>({ok:true,projectId:'n1',项目们:[{id:'n1',name:'新培育'}],进程:'潜客培育',提示:'请在 今天 10:30 前记录一条有效沟通'})};
    const root=createRoot(document.getElementById('root'));
    window.__render=(补={})=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <QuickNurtureProvider value={一键}><div className="cli-col"><ProposalCard proposal={{id:'p1',kind:'add_followup',customerId:'c1',customerName:'某某超长贸易进出口有限公司'.repeat(4),reason:'x',type:'PHONE',title:'',content:'电话聊了报价',occurredAt:'2023-11-15T02:00:00.000Z',...补}}/></div></QuickNurtureProvider>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, 可选: unknown, 补: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://noproject.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://noproject.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(([可选, 补]) => { Reflect.set(window, "__可选", 可选); (window as unknown as { __render: (a: unknown) => void }).__render(补); }, [可选, 补] as const);
  await page.locator(".prop-ok").waitFor();
  return { page, errors };
}

it("没项目、我能建项目：写明先建项目 + 「去建项目」链到客户页直接开新建项目；确认点不了、不交（1024 / 1280 / 1366）", async () => {
  for (const w of [1024, 1280, 1366]) {
    const { page, errors } = await open(w, { ok: true, 项目们: [], 能建项目: true });
    try {
      const 说 = page.getByRole("note").filter({ hasText: "这位客户还没有项目，先建一个项目再记沟通" });
      await 说.waitFor();
      expect(await 说.getByRole("link", { name: "去建项目" }).getAttribute("href")).toBe("/customers/c1?建项目=1");
      expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
      const 量 = await page.evaluate(() => {
        const 卡 = document.querySelector(".prop")!.getBoundingClientRect();
        const n = document.querySelector(".prop [role=note]")!.getBoundingClientRect();
        return { 页: document.documentElement.scrollWidth <= window.innerWidth, 句在卡里: n.right <= 卡.right + 1 };
      });
      expect(量).toEqual({ 页: true, 句在卡里: true });
      expect(await page.evaluate(() => Reflect.get(window, "__交") ?? null)).toBeNull();
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("没项目、我不能建项目：不给入口，写「请联系负责人先建项目」", async () => {
  const { page, errors } = await open(1280, { ok: true, 项目们: [], 能建项目: false });
  try {
    const 说 = page.getByRole("note").filter({ hasText: "这位客户还没有项目，先建一个项目再记沟通" });
    await 说.waitFor();
    expect(await 说.innerText()).toContain("请联系负责人先建项目");
    expect(await 说.getByRole("link").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("项目都在公海（T-0849）：说项目在公海，不说还没有项目；能建的给入口，不能建的只说请负责人处理，不撑宽（390 / 1280）", async () => {
  for (const w of [390, 1280]) for (const 能建项目 of [true, false]) {
    const 话 = 能建项目 ? "这位客户的项目在公海，先领取项目或新建一个，再记沟通" : "这位客户的项目在公海，请联系负责人处理";
    const { page, errors } = await open(w, { ok: true, 项目们: [], 能建项目, 没项目话: 话 });
    try {
      const 说 = page.getByRole("note").filter({ hasText: 话 });
      await 说.waitFor();
      expect(await page.getByText("还没有项目").count()).toBe(0);
      expect(await 说.getByRole("link", { name: "去建项目" }).count()).toBe(能建项目 ? 1 : 0);
      if (!能建项目) expect((await 说.innerText()).trim()).toBe(话);
      expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("待办卡：没项目也不出这句，照样能确认", async () => {
  const { page, errors } = await open(1280, { ok: true, 项目们: [], 能建项目: true }, { type: "TASK" });
  try {
    expect(await page.getByText("先建一个项目再记沟通").count()).toBe(0);
    expect(await page.locator(".prop-ok").isDisabled()).toBe(false);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// E-259 对齐 F-052：AI 记沟通卡不足 4 个字按开关「无意义沟通不能保存」两态——开着（默认）不能确认，关着照存；占位词两态都照存
it("内容不足 4 个字（E-259「加微信」）开关开着：内容框下说不能保存、还差 1 个字，确认不了；够 4 个字那一行就没了（1024 / 1280 / 1366、390）", async () => {
  for (const w of [390, 1024, 1280, 1366]) {
    const { page, errors } = await open(w, { ok: true, 项目们: [{ id: "pj1", name: "某项目" }], 能建项目: true, 判定: { 拦: true } }, { content: "加微信" });
    try {
      const 行 = page.getByTestId("follow-meaning");
      await expect.poll(() => 行.innerText()).toMatch(/^不能保存\s*还差 1 个字，暂不算$/u);
      const 量 = await page.evaluate(() => {
        const 卡 = document.querySelector(".prop")!.getBoundingClientRect();
        const r = document.querySelector("[data-testid=follow-meaning]")!.getBoundingClientRect();
        return { 页: document.documentElement.scrollWidth <= window.innerWidth, 在卡里: r.right <= 卡.right + 1 };
      });
      expect(量).toEqual({ 页: true, 在卡里: true });
      expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
      if (w === 1280) {
        const 框 = page.locator(".prop textarea").first();
        await 框.fill("加了微信");
        await 行.waitFor({ state: "detached" });
        await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
        // 只有表情 / 标点：同样判为无意义，确认不了
        await 框.fill("👍");
        await expect.poll(() => 行.innerText()).toMatch(/^不能保存\s*还差 4 个字，暂不算$/u);
        expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
        // 占位词连写（够 4 个字也不算有效）：照存，只说不算有效沟通
        await 框.fill("已联系跟进");
        await expect.poll(() => 行.innerText()).toBe("无效沟通\n这是占位词，不算");
        await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
        await page.locator(".prop-ok").click();
        await page.waitForFunction(() => Reflect.get(window, "__交"));
        expect(await page.evaluate(() => (Reflect.get(window, "__交") as { content: string }).content)).toBe("已联系跟进");
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("内容不足 4 个字开关关着：只说不算有效沟通，照样能确认、原样交上去；只有零宽字符的还是存不了（1280）", async () => {
  const { page, errors } = await open(1280, { ok: true, 项目们: [{ id: "pj1", name: "某项目" }], 能建项目: true, 判定: { 拦: false } }, { content: "加微信" });
  try {
    const 行 = page.getByTestId("follow-meaning");
    await expect.poll(() => 行.innerText()).toBe("无效沟通\n还差 1 个字，暂不算");
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    const 框 = page.locator(".prop textarea").first();
    // 只有零宽字符：空的照样拦（还差沟通内容）
    await 框.fill("\u200b");
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(true);
    await 框.fill("加微信");
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    await page.locator(".prop-ok").click();
    await page.waitForFunction(() => Reflect.get(window, "__交"));
    expect(await page.evaluate(() => (Reflect.get(window, "__交") as { content: string }).content)).toBe("加微信");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

// 11-26 班车审查：AI 项目沟通卡（project_followup）原来开关开着也先能点、服务端再退
const 项目沟通卡 = (补: Record<string, unknown> = {}) => ({ kind: "project_followup", customerId: "", customerName: "", targetId: "pj1", targetName: "某项目",
  type: "PHONE", content: "加微信", 下一步: "下周再报价", 下一步时间: "", 要时间: false, 要卡点: false, 卡点类型: "", 影响等级: "", 阻碍原因: [], ...补 });
it("AI 项目沟通卡开关开着：太短卡上就拦，确认键旁写「还差有效的沟通内容」；写够了能确认、交上去（1280、390）", async () => {
  for (const w of [1280, 390]) {
    const { page, errors } = await open(w, { 判定: { 拦: true, 占位词: [] } }, 项目沟通卡());
    try {
      const 行 = page.getByTestId("follow-meaning");
      await expect.poll(() => 行.innerText()).toMatch(/^不能保存\s*还差 1 个字，暂不算$/u);
      expect(await page.locator(".prop-ok").isDisabled()).toBe(true);
      expect(await page.locator(".prop-foot .prop-note").innerText()).toBe("还差有效的沟通内容");
      // 只有表情：同样无意义
      const 框 = page.locator(".prop textarea").first();
      await 框.fill("👍");
      await expect.poll(() => page.locator(".prop-foot .prop-note").innerText()).toBe("还差有效的沟通内容");
      // 真空着：还是「还差沟通内容」
      await 框.fill("");
      await expect.poll(() => page.locator(".prop-foot .prop-note").innerText()).toBe("还差沟通内容");
      await 框.fill("加了微信");
      await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
      expect(await page.locator(".prop-foot").innerText()).not.toContain("还差");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.locator(".prop-ok").click();
      await page.waitForFunction(() => Reflect.get(window, "__交"));
      expect(await page.evaluate(() => (Reflect.get(window, "__交") as { content: string }).content)).toBe("加了微信");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("AI 项目沟通卡开关关着：太短只说不算有效沟通、照样能确认；只有零宽字符的当空——不出那一行、确认不了、还差沟通内容", async () => {
  const { page, errors } = await open(1280, { 判定: { 拦: false, 占位词: [] } }, 项目沟通卡());
  try {
    const 行 = page.getByTestId("follow-meaning");
    await expect.poll(() => 行.innerText()).toBe("无效沟通\n还差 1 个字，暂不算");
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    const 框 = page.locator(".prop textarea").first();
    await 框.fill("\u200b\ufeff\u200b");
    await 行.waitFor({ state: "detached" });
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(true);
    expect(await page.locator(".prop-foot .prop-note").innerText()).toBe("还差沟通内容");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("AI 项目沟通卡旧卡带卡点描述：提示行和拦截量同一段（内容「加微信」+ 描述「价格太高」开关开着也能确认，不出「不能保存」）", async () => {
  const { page, errors } = await open(1280, { 判定: { 拦: true, 占位词: [] } }, 项目沟通卡({ 卡点描述: "价格太高" }));
  try {
    // 判定是异步取回的：先等判定生效（内容框改成太短会出提示行）再改回，量的才是取回判定之后的样子
    const 框 = page.locator(".prop textarea").first();
    await 框.fill("加");
    await expect.poll(() => page.getByTestId("follow-meaning").count()).toBe(0); // 加 + 卡点：价格太高 并进后够长
    await 框.fill("加微信");
    await page.waitForTimeout(300);
    await expect.poll(() => page.locator(".prop-ok").isDisabled()).toBe(false);
    expect(await page.getByTestId("follow-meaning").count()).toBe(0);
    expect(await page.locator(".prop-foot").innerText()).not.toContain("还差");
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("能一键建（T-0763）：「去建项目」旁多一颗「建一个培育项目」，点了写上关联项目、内容还在、能确认（390 / 1280）", async () => {
  for (const w of [390, 1280]) {
    const { page, errors } = await open(w, { ok: true, 项目们: [], 能建项目: true, 一键: true });
    try {
      await page.getByRole("button", { name: "建一个培育项目" }).waitFor();
      expect(await page.getByRole("link", { name: "去建项目" }).count()).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.getByRole("button", { name: "建一个培育项目" }).click();
      await page.locator(".prop-proj-one").filter({ hasText: "新培育" }).waitFor();
      expect(await page.getByRole("note").allInnerTexts()).toContain("已建好培育项目（潜客培育），接着写完保存就行；请在 今天 10:30 前记录一条有效沟通");
      expect(await page.locator(".prop-ok").isDisabled()).toBe(false);
      await page.locator(".prop-ok").click();
      await page.waitForFunction(() => Reflect.get(window, "__交"));
      expect((await page.evaluate(() => Reflect.get(window, "__交") as Record<string, unknown>)).content).toBe("电话聊了报价");
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }
});

it("不能一键建但说得清原因的（T-0763）：不摆按钮，写那一句，「去建项目」还在", async () => {
  const { page } = await open(390, { ok: true, 项目们: [], 能建项目: true, 原因: "要先判定，请用「新建项目」" });
  try {
    await page.getByText("要先判定，请用「新建项目」").waitFor();
    expect(await page.getByRole("button", { name: "建一个培育项目" }).count()).toBe(0);
    expect(await page.getByRole("link", { name: "去建项目" }).count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await page.close(); }
});
