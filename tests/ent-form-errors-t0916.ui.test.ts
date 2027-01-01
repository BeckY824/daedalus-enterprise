/**
 * T-0916：联系人、待办、计划、合同四张表单——服务端拒绝对得上格子的写在那一格下面（滚到、聚焦、改了就消），
 * 对不上的（查重、没权限、别人改过）留在按钮上方、不自动消失；手机宽 390 同样成立。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "form-err-t0916", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/todo-project-actions$/, "export const 待办项目选项=async()=>({当前:null,可选:[]});");
  stub(/customer-detail-actions$|^\.\/actions$/, `const f=async x=>{window.__次=(window.__次||0)+1;await window.__等;return window.__回};
    export const saveTask=f,savePlan=f,saveContact=f,saveUnassignedContact=f,deletePlan=async()=>({ok:true}),联系人号码先查=async()=>({ok:true,撞了:[]});`);
  stub(/customer-actions$|^\.\.\/actions$/, `export const saveContract=async x=>{window.__次=(window.__次||0)+1;return window.__回},listContractLinks=async()=>({商机:[],计划:[],待办:[]});`);
  stub(/^\.\/contact-link-actions$/, "export const 挂到客户=async()=>({ok:true});");
  stub(/(^|\/)RescueKey$/, "export default function R(){return null}");
  stub(/(^|\/)CustomerPick$/, "export default function P(){return null}");
  stub(/(^|\/)customer-pick$/, "export const 搜客户=async()=>[],取客户选项=async()=>null;");
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import ContactForm from '@/app/(app)/customers/[id]/ContactForm';import TaskForm from '@/app/(app)/customers/[id]/TaskForm';
    import PlanForm from '@/app/(app)/customers/[id]/PlanForm';import ContractForm from '@/app/(app)/customers/[id]/ContractForm';
    const 空=()=>{},关=()=>{window.__关=(window.__关||0)+1},种类=[{名:'手机',kind:'phone',active:true},{名:'微信',kind:'wechat',active:true}];
    const 号码们=[{kind:'wechat',value:'wx_test_a'},{kind:'phone',value:'12345'}];
    const 人={id:'p1',name:'测试人甲',position:null,phone:null,email:null,wechat:null,isPrimary:false,remark:null};
    const 表={
      联系人:()=><ContactForm open onClose={关} onSaved={空} customerId='k0' record={人}/>,
      企业联系人:()=><ContactForm open onClose={空} onSaved={空} customerId='k0' record={{...人,gender:'男',号码们}} 号码种类={种类}/>,
      可删联系人:()=><ContactForm open 未归属 onClose={空} onSaved={空} record={人} onDelete={async()=>({ok:true})}/>,
      待办:()=><TaskForm open onClose={关} onSaved={空} customerId='k0' record={{id:'t1',title:'测试待办',dueAt:'2000-01-02T09:00:00.000Z',dueHasTime:true}}/>,
      计划:()=><PlanForm open onClose={关} onSaved={空} customerId='k0' record={{id:'l1',subject:'测试计划',plannedAt:'2000-01-02T09:00:00.000Z',plannedHasTime:true,method:'电话沟通'}}/>,
      合同:()=><ContractForm open onClose={空} customerId='k0' editing={{id:'c1',amount:100,currency:'CNY',signedAt:'2000-01-02T00:00:00.000Z',remark:null}}/>,
    };
    createRoot(document.getElementById('root')).render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>{表[window.__哪张]()}</BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(哪张: string, 话: string, 宽 = 1280, 高 = 800, 多: object = {}) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 高 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://t0916.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://t0916.test/"); await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((s) => Object.assign(window, s), { __哪张: 哪张, __回: { ok: false, error: 话, ...多 } });
  await page.addScriptTag({ content: bundle });
  await 键(page).waitFor();
  return { page, errors };
}
const 键 = (page: Page) => page.getByRole("dialog").getByRole("button", { name: /保\s*存/ });
const 轮询 = <T,>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 });
const 红字 = (page: Page) => page.locator(".ant-form-item-explain-error");
const 拍 = async (page: Page, 名: string) => { if (process.env.SHOT_DIR) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT_DIR}/T-0916-${名}.png` }); } };
/** 整块在窗口里，且中心没被别的盖住（底栏、弹层） */
const 看得见 = (page: Page, 选: string) => page.locator(选).first().evaluate((el) => {
  const r = el.getBoundingClientRect(), 顶 = document.elementFromPoint(r.x + Math.min(r.width / 2, 20), r.y + r.height / 2);
  return r.height > 0 && r.y >= 0 && r.bottom <= innerHeight && r.x >= 0 && r.right <= innerWidth && !!顶 && (el.contains(顶) || 顶.contains(el));
});

/** 哪张、服务端原话、该聚焦的控件 id（币种那格控件没有同名 id，认 aria-label）、改成什么 */
const 对得上: [string, string, string, string][] = [
  ["联系人", "电话里不能有 *", "phone", "13800000000"],
  ["企业联系人", "手机「12345」：位数不对", "号码们_1_value", "13800000000"],
  ["企业联系人", "地址最多 200 个字", "address", "测试路"],
  ["待办", "请填写待办内容", "title", "改过的"],
  ["待办", "截止时间格式不正确", "dueAt", ""],
  ["计划", "请填写跟进主题", "subject", "改过的"],
  ["计划", "计划日期或钟点选择不正确", "plannedAt", ""],
  ["合同", "签约金额太大了，单笔最多 21 亿", "amount", "200"],
  ["合同", "日期格式不对或日期不存在", "signedAt", ""],
  ["合同", "不认识这个币种", "currency", ""],
];
describe("T-0916 对得上格子：写在那一格下面", () => {
  for (const [哪张, 话, id, 改成] of 对得上) for (const 宽 of [1280, 390]) {
    it(`${哪张}（宽 ${宽}）：${话}`, async () => {
      const { page, errors } = await 开(哪张, 话, 宽, 宽 === 390 ? 480 : 800);
      try {
        await 键(page).click();
        await 轮询(() => 红字(page).allInnerTexts()).toEqual([话]);
        await 轮询(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "币种" ? "currency" : document.activeElement?.id)).toBe(id);
        expect(await page.locator(".ant-form-item").filter({ has: page.locator(id === "currency" ? '[aria-label="币种"]' : `[id="${id}"]`) }).filter({ has: 红字(page) }).count()).toBeGreaterThan(0);
        await 轮询(() => 看得见(page, ".ant-form-item-explain-error")).toBe(true);
        expect(await page.locator(".save-why, .fm-foot-err").count()).toBe(0);
        await 拍(page, `${哪张}-${id}-${宽}`);
        if (改成) {
          await page.locator(`[id="${id}"]`).fill(改成);
          await 轮询(() => 红字(page).count()).toBe(0);
        }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }
});

const 改过了 = "打开编辑框之后这条又变过了，这次没保存。关掉重新打开看最新的，再改一次";
describe("T-0916 对不上格子：留在按钮上方，不自动消失", () => {
  for (const 哪张 of ["联系人", "可删联系人", "待办", "计划", "合同"]) for (const 宽 of [1280, 1024, 390]) {
    it(`${哪张}（宽 ${宽}）：别人改过`, async () => {
      const { page, errors } = await 开(哪张, 改过了, 宽, 宽 === 390 ? 480 : 800);
      try {
        await 键(page).click();
        // 未归属联系人走右侧抽屉（T-1238），其余是居中弹窗
        const 行 = page.locator(`${哪张 === "可删联系人" ? ".ant-drawer-footer" : ".ant-modal-footer"} .fm-foot-err`);
        await 轮询(() => 行.allInnerTexts()).toEqual([改过了]);
        // 原来的浮签停 4 秒就没：过了这段还在
        await page.waitForTimeout(宽 === 1280 ? 5000 : 0);
        expect(await 行.count()).toBe(1);
        await 轮询(() => 看得见(page, ".fm-foot-err")).toBe(true);
        expect((await 行.boundingBox())!.y).toBeLessThan((await 键(page).boundingBox())!.y);
        expect(await page.locator(".save-why").count()).toBe(0);
        expect(await 红字(page).count()).toBe(0);
        await 拍(page, `${哪张}-底部-${宽}`);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }

  it("企业联系人撞号：框顶列出撞到的，底部那句也留着；再点一次照样有", async () => {
    const { page } = await 开("企业联系人", "撞了", 390, 480, { 撞了: [{ contactId: null, name: null, customerId: null, customerName: null, 同事: "销售B", kind: "phone", value: "12345" }] });
    try {
      for (const 次 of [1, 2]) {
        await 键(page).click();
        await 轮询(() => page.evaluate(() => Reflect.get(window, "__次"))).toBe(次);
        await 轮询(() => page.locator(".fm-foot-err").allInnerTexts()).toEqual(["号码撞了，看框顶上"]);
      }
      expect(await page.getByTestId("contact-dup-advice").count()).toBe(1);
    } finally { await page.close(); }
  });

  it("第二次换了一格被拦：上一格的红字收掉，不同时留两处", async () => {
    const { page } = await 开("企业联系人", "地址最多 200 个字");
    try {
      await 键(page).click();
      await 轮询(() => 红字(page).allInnerTexts()).toEqual(["地址最多 200 个字"]);
      await page.evaluate(() => Reflect.set(window, "__回", { ok: false, error: "爱好最多 50 个字" }));
      await 键(page).click();
      await 轮询(() => 红字(page).allInnerTexts()).toEqual(["爱好最多 50 个字"]);
    } finally { await page.close(); }
  });
});

describe("T-0916 审查补：保存中不让关、红字收得干净", () => {
  for (const [哪张, 话, 在格下] of [["联系人", "电话里不能有 *", true], ["计划", "请填写跟进主题", true], ["待办", 改过了, false]] as const) {
    it(`${哪张}：慢回失败，中途点取消、按 Esc 都不关，原因照常显示`, async () => {
      const { page, errors } = await 开(哪张, 话);
      try {
        await page.evaluate(() => { Reflect.set(window, "__等", new Promise((r) => Reflect.set(window, "__放", r))); });
        await 键(page).click();
        await 轮询(() => page.evaluate(() => Reflect.get(window, "__次"))).toBe(1);
        // 直接派发点击：取消键就算在保存中禁用了，也不该等它可点
        await page.getByRole("dialog").getByRole("button", { name: /取\s*消/ }).dispatchEvent("click");
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => Reflect.get(window, "__关") ?? 0)).toBe(0);
        await page.evaluate(() => (Reflect.get(window, "__放") as () => void)());
        await 轮询(() => (在格下 ? 红字(page) : page.locator(".fm-foot-err")).allInnerTexts()).toEqual([话]);
        expect(await page.evaluate(() => Reflect.get(window, "__关") ?? 0)).toBe(0);
        // 回来之后照旧能关
        await page.getByRole("dialog").getByRole("button", { name: /取\s*消/ }).click();
        await 轮询(() => page.evaluate(() => Reflect.get(window, "__关"))).toBe(1);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    });
  }

  it("去掉前面一行号码：后面那行的红字一起收，不留在挪上来的行上", async () => {
    const { page, errors } = await 开("企业联系人", "手机「12345」：位数不对");
    try {
      await 键(page).click();
      await 轮询(() => 红字(page).allInnerTexts()).toEqual(["手机「12345」：位数不对"]);
      await page.getByRole("button", { name: "去掉这一行" }).first().click();
      await 轮询(() => page.getByLabel("号码", { exact: true }).count()).toBe(1);
      await 轮询(() => 红字(page).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("下拉清空（值变成 undefined）：那一格的红字也收", async () => {
    const { page, errors } = await 开("企业联系人", "性别选择不正确");
    try {
      await 键(page).click();
      await 轮询(() => 红字(page).allInnerTexts()).toEqual(["性别选择不正确"]);
      const 格 = page.locator(".ant-form-item").filter({ has: page.locator('[id="gender"]') });
      await 格.locator(".ant-select").hover();
      await 格.locator(".ant-select-clear").click();
      await 轮询(() => 红字(page).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("「手机」开头的话：非企业版写在手机号那一格下面", async () => {
    const { page } = await 开("联系人", "手机「12345」：位数不对");
    try {
      await 键(page).click();
      await 轮询(() => 红字(page).allInnerTexts()).toEqual(["手机「12345」：位数不对"]);
      expect(await page.locator(".ant-form-item").filter({ has: page.locator('[id="phone"]') }).filter({ has: 红字(page) }).count()).toBeGreaterThan(0);
    } finally { await page.close(); }
  });
});
