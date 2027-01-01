/**
 * 1215A-25（UI-10）：记沟通表单——没填 / 服务端拒绝：原因写在对应字段下面并聚焦（对不上写按钮上方一行）、保存键的字不变、
 * 已填的不丢、改了那一格旧错当场消失；手机宽 390 同样成立。不涉及日期，不依赖真实今天。
 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "follow-err-1215a25", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>window.__方式们;export const 发起主体选项=async()=>window.__主体们??null;export const 我常用的沟通方式=async()=>window.__习惯??null;", "async()=>null"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false}),记项目沟通Action=async()=>({ok:true});"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, "export const 读同客户上一条=async()=>({ok:true,上一条:window.__上一条??null});export const saveFollowUp=async x=>{window.__calls.push(x);(window.__写??=new Set()).add(x.提交号);if(window.__丢回应){window.__丢回应=0;throw new Error('Failed to fetch')}if(window.__抛)throw new Error(window.__抛);return window.__回??{ok:true,id:'f1'}}; export const completePlan=async()=>({ok:true});export const saveTask=async()=>({ok:true,id:'t1'}),savePlan=async()=>({ok:true,id:'n1'});");
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no'});");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {App} from 'antd'; import C from '@/app/(app)/customers/[id]/FollowUpForm'; createRoot(document.getElementById('root')).render(<App><C open={true} onClose={()=>{}} onSaved={()=>{}} customerId="c1" aiEnabled={false}/></App>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });


const 开 = async (回: unknown, 宽 = 1024) => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://follow-err.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://follow-err.test");
  await page.addScriptTag({ content: `window.__calls=[];window.__回=${JSON.stringify(回)};window.__方式们=null;` });
  await page.addScriptTag({ content: bundle });
  await page.getByRole("button", { name: /保\s*存/ }).first().waitFor();
  return page;
};
/** 发生时间没默认值：点日期框里的「此刻」，不写死日期 */
const 填发生时间 = async (page: Page) => {
  await page.locator("#occurredAt").click();
  // 窄屏下弹出的日期面板超出这个简易页的可视区，直接触发点击
  // 检查机忙时「此刻」刚出来、还没接上点击就被点了（1216 班车 CI 红过）：没填上就再点，直到填上
  await expect.poll(async () => {
    const 值 = await page.locator("#occurredAt").inputValue();
    if (!值) await page.locator(".ant-picker-now-btn").first().evaluate((e) => (e as HTMLElement).click());
    return 值;
  }, { timeout: 10000 }).not.toBe("");
};
const 键 = (page: Page) => page.getByRole("button", { name: /保\s*存|没保存上/ }).first();
const 键字 = async (page: Page) => ((await 键(page).innerText()) || "").replace(/\s/g, "");
const 格 = (page: Page, 名: string) => page.locator(".ant-form-item").filter({ has: page.locator(`#${名}`) });

for (const 宽 of [1024, 390]) {
  it(`记沟通：没填内容点保存，红字在内容下面、焦点落内容、键字不变（宽 ${宽}）`, async () => {
    const page = await 开(null, 宽);
    try {
      await 填发生时间(page);
      await 键(page).click();
      await expect.poll(() => 格(page, "content").locator(".ant-form-item-explain-error").count(), { timeout: 5000 }).toBe(1);
      await expect.poll(() => page.evaluate(() => document.activeElement?.id), { timeout: 5000 }).toBe("content");
      expect(await 键字(page)).toBe("保存");
      expect(await page.locator(".save-why, .fm-foot-err").count()).toBe(0);
      await page.locator("#content").fill("聊了报价");
      await expect.poll(() => 格(page, "content").locator(".ant-form-item-explain-error").count(), { timeout: 5000 }).toBe(0);
    } finally { await page.close(); }
  });

  it(`记沟通：服务端拒绝提到内容，落在内容格下面、键字不变、内容不丢；改内容旧错消失（宽 ${宽}）`, async () => {
    const 话 = "这条内容和上一条重复，请写清这次聊了什么新的";
    const page = await 开({ ok: false, error: 话 }, 宽);
    try {
      await 填发生时间(page);
      await page.locator("#content").fill("聊了报价和交期");
      await 键(page).click();
      await expect.poll(() => 格(page, "content").locator(".ant-form-item-explain-error").allInnerTexts(), { timeout: 5000 }).toEqual([话]);
      expect(await 键字(page)).toBe("保存");
      expect(await page.locator(".save-why, .fm-foot-err").count()).toBe(0);
      expect(await page.locator("#content").inputValue()).toBe("聊了报价和交期");
      await page.locator("#content").fill("聊了报价和交期，周五前发");
      await expect.poll(() => 格(page, "content").locator(".ant-form-item-explain-error").count(), { timeout: 5000 }).toBe(0);
    } finally { await page.close(); }
  });

  it(`记沟通：服务端原因对不上任何格，写在按钮上方一行、键字不变、改一格就收（宽 ${宽}）`, async () => {
    const 话 = "这位客户现在不能记沟通，请联系管理员";
    const page = await 开({ ok: false, error: 话 }, 宽);
    try {
      await 填发生时间(page);
      await page.locator("#content").fill("聊了报价");
      await 键(page).click();
      const 行 = page.locator(".fm-foot-err");
      await expect.poll(() => 行.allInnerTexts(), { timeout: 5000 }).toEqual([话]);
      expect(await 键字(page)).toBe("保存");
      expect(await page.locator(".save-why").count()).toBe(0);
      const r = (await 行.boundingBox())!, k = (await 键(page).boundingBox())!;
      expect(r.y + r.height).toBeLessThanOrEqual(k.y);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(宽);
      await page.locator("#content").fill("聊了报价和交期");
      await expect.poll(() => 行.count(), { timeout: 5000 }).toBe(0);
    } finally { await page.close(); }
  });
}

/** 登录失效时点保存（T-1118）：保存动作抛错、认一次是 401 = 叫先复制写好的字、给复制钮，字不丢 */
for (const [状态, 话] of [[401, "登录已失效，先复制写好的字，再重新登录"], [200, "保存失败，请刷新确认结果后重试"]] as const) {
  it(`记沟通：保存动作抛错、page-version 回 ${状态}`, async () => {
    const page = await 开(null);
    try {
      await page.route("**/api/page-version", (r) => r.fulfill({ status: 状态, contentType: "application/json", body: "{}" }));
      await page.evaluate(() => { (window as unknown as { __抛: string }).__抛 = "unexpected response"; });
      await 填发生时间(page);
      await page.locator("#content").fill("聊了报价和交期");
      await 键(page).click();
      await expect.poll(() => page.locator(".fm-foot-err").innerText(), { timeout: 5000 }).toContain(话);
      expect(await page.locator("#content").inputValue()).toBe("聊了报价和交期");
      expect(await page.getByTestId("login-expired-copy").count()).toBe(状态 === 401 ? 1 : 0);
      if (状态 === 401) {
        await page.getByTestId("login-expired-copy").click();
        await expect.poll(() => page.getByTestId("login-expired-copy").innerText()).toMatch(/已复制|复制不了/);
      }
    } finally { await page.close(); }
  });
}

/** 新记沟通时断网（T-1218）：说没记上、字还在，不叫人去刷新（刷新反倒丢字） */
it("记沟通：断网保存", async () => {
  const page = await 开(null);
  try {
    await page.route("**/api/page-version", (r) => r.abort("internetdisconnected"));
    await page.evaluate(() => { (window as unknown as { __抛: string }).__抛 = "Failed to fetch"; });
    await 填发生时间(page);
    await page.locator("#content").fill("聊了报价和交期");
    await 键(page).click();
    await expect.poll(() => page.locator(".fm-foot-err").innerText(), { timeout: 5000 }).toContain("没记上，字还在，再点一次");
    expect(await page.locator("#content").inputValue()).toBe("聊了报价和交期");
  } finally { await page.close(); }
});

/** T-1218：客户上记沟通，写成了、回应丢了，再点带同一个提交号 */
for (const 宽 of [1440, 390]) {
  it(`客户上记沟通：先写成再抛 Failed to fetch，再点只有一条（宽 ${宽}）`, async () => {
    const page = await 开(null, 宽);
    try {
      await page.route("**/api/page-version", (r) => r.abort("internetdisconnected"));
      await 填发生时间(page);
      await page.locator("#content").fill("聊了报价和交期");
      await page.evaluate(() => Reflect.set(window, "__丢回应", 1));
      await 键(page).click();
      await expect.poll(() => page.locator(".fm-foot-err").innerText(), { timeout: 5000 }).toContain("再点一次");
      await 键(page).click();
      await expect.poll(() => page.evaluate(() => (Reflect.get(window, "__calls") as unknown[]).length)).toBe(2);
      expect(await page.evaluate(() => (Reflect.get(window, "__写") as Set<string>).size)).toBe(1);
      expect(await page.evaluate(() => Reflect.get(window, "__写") && [...(Reflect.get(window, "__写") as Set<string>)][0])).toBeTruthy();
    } finally { await page.close(); }
  });
}
