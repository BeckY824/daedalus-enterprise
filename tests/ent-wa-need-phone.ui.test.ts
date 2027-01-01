/** 外贸 WhatsApp 沟通缺手机号（T-0958）：提示写在「沟通方式」那格下、正文不丢、改方式就收；能改联系人的给「去补手机号」，不能的「请负责人补」；1280 / 390 不横滚 */
import { beforeAll, afterAll, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 缺手机号话 } from "@/lib/biz-core/wa-need-phone-text";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "actions", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/follow-method-actions$/, 补全动作桩("src/actions/follow-method-actions.ts", "export const 沟通方式选项=async()=>['手机通话','微信沟通','WhatsApp'];export const 发起主体选项=async()=>null;export const 去补手机号=async()=>window.__去;"));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
  stub(/board-fill-action$|\/project-actions$|project-member-actions$|project-rule-actions$|project-verify-actions$|project-create-actions$|project-profile-actions$|project-edit-actions$|project-followup-actions$|projects\/actions$/, 补全动作桩("src/actions/project-actions.ts", "export const 项目沟通须知=async()=>({ok:true,能记:false});"));
  stub(/customer-detail-actions$|follow-pick-actions$|^\.\/actions$|actions\/task-actions$/, `export const 读同客户上一条=async()=>({ok:true,上一条:null});export const saveFollowUp=async x=>{window.__calls.push(x);return x.method==='WhatsApp'&&!window.__有号?{ok:false,error:${JSON.stringify(缺手机号话)},缺手机号:true}:{ok:true,id:'f1'}};export const completePlan=async()=>({ok:true}),saveTask=completePlan,savePlan=completePlan;`);
  stub(/follow-draft-actions$/, "export const parseFollowUpDraft=async()=>({ok:false,error:'no'});");
  stub(/^\.\/CustomerPick$/, "export default function C(){return null}");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {App} from 'antd'; import C from '@/app/(app)/customers/[id]/FollowUpForm'; createRoot(document.getElementById('root')).render(<App><C open={true} onClose={()=>{}} onSaved={()=>{}} customerId="c1" aiEnabled={false}/></App>);`, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

for (const [宽, 去] of [[1280, "/customers/c1?补手机号=1"], [390, null]] as const) it(`${宽}：提示在沟通方式下，正文不丢，${去 ? "给去补手机号、补完接着存" : "不能改联系人的写请负责人补"}`, async () => {
  const page = await browser.newPage({ viewport: { width: 宽, height: 900 } }); page.setDefaultTimeout(8000);
  await page.route("http://need-phone.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://need-phone.test");
  await page.addScriptTag({ content: `window.__calls=[];window.__有号=false;window.__去=${JSON.stringify(去)};` });
  await page.addScriptTag({ content: bundle });
  const 选 = async (名: string) => { await page.getByRole("combobox", { name: "沟通方式" }).click(); await page.getByTitle(名, { exact: true }).last().click(); };
  await 选("WhatsApp");
  // 发生时间没默认值，点「此刻」填上；没接上点击就再点
  await page.locator("#occurredAt").click();
  await expect.poll(async () => {
    const 值 = await page.locator("#occurredAt").inputValue();
    if (!值) await page.locator(".ant-picker-now-btn").first().evaluate((e) => (e as HTMLElement).click());
    return 值;
  }, { timeout: 10_000 }).not.toBe("");
  await page.locator("#content").fill("客户问了交期和包装方式，约好再报价");
  await page.getByRole("button", { name: /保\s*存/ }).click();
  const 格 = page.locator(".ant-form-item").filter({ has: page.getByRole("combobox", { name: "沟通方式" }) }).getByTestId("need-phone");
  await expect.poll(() => 格.innerText()).toContain(去 ? "去补手机号" : "请负责人补");
  expect(await page.getByText(缺手机号话).count()).toBe(1);
  expect(await page.locator("#content").inputValue()).toBe("客户问了交期和包装方式，约好再报价");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (去) {
    expect(await 格.getByRole("link").getAttribute("href")).toBe(去);
    await page.evaluate(() => { (window as unknown as { __有号: boolean }).__有号 = true; });
    await page.getByRole("button", { name: /保\s*存/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __calls: unknown[] }).__calls.length)).toBe(2);
  } else {
    await 选("手机通话");
    await expect.poll(() => page.getByTestId("need-phone").count()).toBe(0);
  }
  await page.close();
}, 60_000);
