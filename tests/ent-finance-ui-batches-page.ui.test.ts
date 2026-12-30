/**
 * 财务页「平台批次」页面本身（界面-07 返修）：动作换成记录调用的假件，读法喂编的数，在真浏览器里点。
 * 数据都是编的；钱对不对由 ent-finance-ui-batches.test.ts 在服务端核。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const 动作 = ["建批次", "加订单", "填开票", "填优惠", "确认优惠", "确认退货", "登记到账", "确认到账", "作废到账", "结清批次", "作废批次", "改平台单留下金额"];
const 假件: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({href,children,...r}){return <a href={href} {...r}>{children}</a>};export const useLinkStatus=()=>({pending:false});");
  stub(/platform-actions$/, "export const 读平台总账Action=async()=>JSON.parse(JSON.stringify(window.__账));" + 动作.map((n) => `export const ${n}Action=async(...a)=>{(window.__调||=[]).push(['${n}',...a]);return window.__做?window.__做('${n}',a):{ok:true}};`).join(""));
  stub(/AttachmentsPanel$/, "export default (p)=><div data-att={JSON.stringify(p.归属)} data-ro={String(!!p.只读)} data-can={String(!!p.能删)} data-nodel={String(!!p.不删)}/>");
  b.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  const 入口 = `import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';import B from '@/packs/finance/ui/invoicing/board/Batches';import {我Provider} from '@/lib/me-client';
  createRoot(document.getElementById('root')).render(<App><我Provider value={{id:'u1',name:'甲'}}><B/></我Provider></App>);`;
  bundle = (await build({ stdin: { contents: 入口, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [假件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 单 = (id: string, 额 = 30, 补: object = {}) => ({ projectId: id, name: `编造订单${id}`, 订单金额: 额, currency: "CNY", 已取消: false, 留下: null, ...补 });
const 行 = (补: object = {}) => ({ projectId: "p1", name: "编造订单", 已删: false, 订单金额: 30, 退货: null, 退货已确认: false, 已取消: false, 留下: null, 能改留下: false, ...补 });
const 批 = (补: object = {}) => ({ id: "b1", platform: "编造平台甲", batchNo: "编造单号", currency: "CNY", status: "待核", note: null, voidReason: null, 期初: null, 开票: null, 优惠: 0, 优惠备注: null, 优惠已确认: false, 已收: null, 待确认: 0, 应收: 30, 待结算: 30, 还没登记的: 30, 多到待结转: 0, 差额: null, 累计: null, 开票差: null, 能作废: true, 订单: [行()], 到账: [], ...补 });
const 笔 = (补: object = {}) => ({ id: "r1", amount: 30, currency: "CNY", paidAt: "2000-01-01", receiptNo: null, note: null, 已确认: true, 已作废: false, voidReason: null, ...补 });
const 账 = (批次: object[] = [], 没进批次: object[] = [], 合计: object[] = []) => ({ 批次, 没进批次, 合计 });

const 页 = async (数据: object, 宽 = 1280): Promise<Page> => {
  const p = await browser.newPage({ viewport: { width: 宽, height: 860 } });
  p.setDefaultTimeout(5000);
  await p.route("http://t.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await p.goto("http://t.test/x");
  await p.addStyleTag({ content: 读全局样式() + readFileSync("src/packs/finance/ui/invoicing/board/batches.css", "utf8") });
  await p.evaluate((x) => { (window as unknown as { __账: unknown }).__账 = x; }, 数据);
  await p.addScriptTag({ content: bundle });
  await p.getByTestId("finance-batches").waitFor();
  return p;
};
const 调 = (p: Page): Promise<unknown[][]> => p.evaluate(() => (window as unknown as { __调?: unknown[][] }).__调 ?? []);
/** 下一次动作回「没办成」，同时库里的数换掉 */
const 下次拒 = (p: Page, 话: string, 新账: object) => p.evaluate(([错, 新]) => { const w = window as unknown as { __做: unknown; __账: unknown }; w.__做 = () => { w.__账 = 新; return { ok: false, error: 错 }; }; }, [话, 新账] as const);
const 开批 = async (p: Page) => { await p.locator(".bt-batch").first().click(); await p.getByTestId("batch-drawer").waitFor(); };
const 框 = (p: Page) => p.locator(".ant-modal").filter({ has: p.locator(".bt-form") });
const 主钮 = (p: Page) => 框(p).locator(".ant-modal-footer .ant-btn-primary").click();
const 等话 = (p: Page, 话: string) => p.getByText(话).first().waitFor();

describe("结清框", () => {
  const 开结清 = async (补: object) => {
    const p = await 页(账([批({ 到账: [笔()], ...补 })]));
    await 开批(p);
    await p.getByRole("button", { name: "按实际到账结清" }).click();
    return p;
  };
  it("多到写多到多少，抽屉概要有「多到待结转」，结清带上看到的数", async () => {
    const p = await 开结清({ 已收: 32, 待结算: 0, 多到待结转: 2 });
    expect(await 框(p).innerText()).toMatch(/多到 [^，]*2/);
    expect(await p.locator(".bt-nums").innerText()).toContain("多到待结转");
    await 主钮(p);
    await expect.poll(() => 调(p)).toEqual([["结清批次", "b1", { 单数: 1, 应收: 30, 已收: 32 }]]);
    await p.close();
  });
  it("少到写还差多少，正好写结平", async () => {
    let p = await 开结清({ 已收: 27, 待结算: 3 });
    expect(await 框(p).innerText()).toMatch(/还差 [^，]*3/);
    await p.close();
    p = await 开结清({ 已收: 30, 待结算: 0 });
    expect(await 框(p).innerText()).toContain("正好结平");
    await p.close();
  });
  const 优 = (已确认 = false) => ({ 优惠: 2, 优惠已确认: 已确认 });
  const 退 = (已确认 = false, 补: object = {}) => 行({ 退货: 3, 退货已确认: 已确认, ...补 });
  const 尾 = "没确认，结清后再确认会改应收";
  it("优惠、退货都没确认：写几笔；钮照旧能点", async () => {
    const p = await 开结清({ ...优(), 订单: [退(), 退(false, { projectId: "p2" }), 退(true, { projectId: "p3" })] });
    expect(await 框(p).innerText()).toContain(`还有 1 笔优惠、2 笔退货${尾}`);
    await 主钮(p);
    await expect.poll(async () => (await 调(p)).map((x) => x[0])).toEqual(["结清批次"]);
    await p.close();
  });
  it("只有一样没确认就只写一样", async () => {
    let p = await 开结清({ ...优(), 订单: [退(true)] });
    expect(await 框(p).innerText()).toContain(`还有 1 笔优惠${尾}`);
    await p.close();
    p = await 开结清({ ...优(true), 订单: [退()] });
    expect(await 框(p).innerText()).toContain(`还有 1 笔退货${尾}`);
    await p.close();
  });
  it("都确认了、没有优惠和退货、已取消单上的退货（不进应收）：不出这行", async () => {
    for (const 补 of [{ ...优(true), 订单: [退(true)] }, {}, { 订单: [退(false, { 已取消: true })] }]) {
      const p = await 开结清(补);
      expect(await 框(p).innerText()).not.toContain("没确认");
      await p.close();
    }
  });
});

describe("登记到账框", () => {
  it("默认金额是还没登记的；笔数在打开框时定住，被拒刷新后再点还是原来那个", async () => {
    const p = await 页(账([批({ 待确认: 10, 还没登记的: 20, 到账: [笔({ 已确认: false, amount: 10 })] })]));
    await 开批(p);
    await p.getByRole("button", { name: "登记到账" }).click();
    expect(await 框(p).locator(".bt-field input").first().inputValue()).toBe("20");
    await 下次拒(p, "这一批刚多了一笔到账", 账([批({ 还没登记的: 0, 到账: [笔(), 笔({ id: "r2" })] })]));
    await 主钮(p);
    await 等话(p, "这一批刚多了一笔到账");
    await 主钮(p);
    await expect.poll(async () => (await 调(p)).map((x) => (x[2] as { 看到笔数: number }).看到笔数)).toEqual([1, 1]);
    await p.close();
  });
});

describe("断网后刷新，旧草稿不带回已经可能登上的那笔", () => {
  /** 同一个页面重开（草稿在本机存着），换成刷新后读到的账 */
  const 刷新 = async (p: Page, 数据: object) => {
    await p.reload();
    await p.addStyleTag({ content: 读全局样式() });
    await p.evaluate((x) => { (window as unknown as { __账: unknown }).__账 = x; }, 数据);
    await p.addScriptTag({ content: bundle });
    await 开批(p);
    await p.getByRole("button", { name: "登记到账" }).click();
    await 框(p).waitFor();
  };
  const 填了没回话 = async () => {
    const p = await 页(账([批()]));
    await 开批(p);
    await p.getByRole("button", { name: "登记到账" }).click();
    await 框(p).locator(".bt-field input").first().fill("20");
    await 下次拒(p, "没办成，刷新看看再试", 账([批()]));
    await 主钮(p);
    await 等话(p, "没办成，刷新看看再试");
    return p;
  };
  const 话 = "刚才可能已经登上，先看下面的记录";
  it("笔数变了：金额是还没登记的，不带旧草稿，写一句", async () => {
    const p = await 填了没回话();
    await 刷新(p, 账([批({ 待确认: 20, 还没登记的: 10, 到账: [笔({ 已确认: false, amount: 20 })] })]));
    await 等话(p, 话);
    expect(await 框(p).locator(".bt-field input").first().inputValue()).toBe("10");
    await p.close();
  });
  it("笔数没变（没登上）：草稿照样带回，不写那句", async () => {
    const p = await 填了没回话();
    await 刷新(p, 账([批()]));
    await expect.poll(() => 框(p).locator(".bt-field input").first().inputValue()).toBe("20");
    expect(await p.getByText(话).count()).toBe(0);
    await p.close();
  });
});

describe("取消后留下金额", () => {
  it("按钮只认服务端标志：不能改的行不摆；不能作废的批次不摆作废", async () => {
    const p = await 页(账([批({ 能作废: false, 订单: [行({ 已取消: true, 留下: 5 })] })]));
    await 开批(p);
    expect(await p.getByTestId("batch-drawer").innerText()).toMatch(/已取消，留下 [^\n]*5/);
    expect(await p.getByRole("button", { name: "更多" }).count()).toBe(0);
    expect(await p.getByRole("button", { name: "作废批次" }).count()).toBe(0);
    await p.close();
  });
  it("框里带现值；空着不提交；清掉要再确认一次", async () => {
    const p = await 页(账([批({ 订单: [行({ 已取消: true, 留下: 5, 能改留下: true })] })]));
    await 开批(p);
    await p.getByRole("button", { name: "更多" }).click();
    await p.getByText("改取消后留下金额").click();
    const 入 = 框(p).locator(".bt-field input").first();
    expect(await 入.inputValue()).toBe("5");
    await 入.fill("");
    await 主钮(p);
    await 框(p).getByRole("alert").waitFor();
    expect(await 调(p)).toEqual([]);
    await 框(p).getByRole("button", { name: /清\s?掉/ }).click();
    await 等话(p, "清掉留下金额");
    expect(await 调(p)).toEqual([]);
    await 主钮(p);
    await expect.poll(() => 调(p)).toEqual([["改平台单留下金额", "p1", { keep: null, 清掉: true, currency: "CNY", 看到留下: 5 }]]);
    await p.close();
  });
});

describe("返修3", () => {
  it("留下金额填 0 要再点一次才发，发的带清掉和打开框时的数", async () => {
    const p = await 页(账([批({ 订单: [行({ 已取消: true, 留下: 5, 能改留下: true })] })]));
    await 开批(p);
    await p.getByRole("button", { name: "更多" }).click();
    await p.getByText("改取消后留下金额").click();
    await 框(p).locator(".bt-field input").first().fill("0");
    await 主钮(p);
    await 等话(p, "这单一分不留");
    expect(await 调(p)).toEqual([]);
    await 主钮(p);
    await expect.poll(() => 调(p)).toEqual([["改平台单留下金额", "p1", { keep: 0, 清掉: true, currency: "CNY", 看到留下: 5 }]]);
    await p.close();
  });
  it("记开票金额带打开框时的数", async () => {
    const p = await 页(账([批({ 开票: 18 })]));
    await 开批(p);
    await p.getByRole("button", { name: "记开票金额" }).click();
    await 框(p).locator(".bt-field input").first().fill("20");
    await 主钮(p);
    await expect.poll(() => 调(p)).toEqual([["填开票", "b1", 20, 18]]);
    await p.close();
  });
});

describe("优惠备注", () => {
  it("优惠那一行显示备注，再打开框里带着", async () => {
    const p = await 页(账([批({ 优惠: 2, 优惠备注: "编造备注" })]));
    await 开批(p);
    expect(await p.getByTestId("batch-drawer").innerText()).toContain("编造备注");
    await p.getByRole("button", { name: "记优惠" }).click();
    expect(await 框(p).locator(".bt-field input").nth(1).inputValue()).toBe("编造备注");
    await p.close();
  });
  it("只传动过的那格，带上看到的旧值；都没动不调", async () => {
    for (const [格, 填, 参] of [
      [0, "3", { amount: 3, 看到优惠: 2 }],
      [1, "新备注", { note: "新备注", 看到备注: "编造备注" }],
      [null, "", null],
    ] as const) {
      const p = await 页(账([批({ 优惠: 2, 优惠备注: "编造备注" })]));
      await 开批(p);
      await p.getByRole("button", { name: "记优惠" }).click();
      if (格 !== null) await 框(p).locator(".bt-field input").nth(格).fill(填);
      await 主钮(p);
      await 框(p).waitFor({ state: "detached" });
      expect(await 调(p)).toEqual(参 ? [["填优惠", "b1", 参]] : []);
      await p.close();
    }
  });
  it("库里的数换过了，上次没交成的草稿不带回来", async () => {
    const p = await 页(账([批({ 优惠: 2, 优惠备注: "旧备注" })]));
    await 开批(p);
    await p.getByRole("button", { name: "记优惠" }).click();
    await 框(p).locator(".bt-field input").nth(0).fill("3");
    await 下次拒(p, "内容刚改过，刷新再看", 账([批({ 优惠: 5, 优惠备注: "旧备注" })]));
    await 主钮(p);
    await 框(p).getByRole("alert").waitFor();
    await p.reload();
    await p.addStyleTag({ content: 读全局样式() });
    await p.evaluate((x) => { (window as unknown as { __账: unknown }).__账 = x; }, 账([批({ 优惠: 5, 优惠备注: "旧备注" })]));
    await p.addScriptTag({ content: bundle });
    await 开批(p);
    await p.getByRole("button", { name: "记优惠" }).click();
    expect(await 框(p).locator(".bt-field input").nth(0).inputValue()).toBe("5");
    await p.close();
  });
});

describe("建批次", () => {
  const 开建 = async (p: Page) => { await p.getByRole("button", { name: /建批次/ }).click(); await 框(p).waitFor(); };
  const 勾数 = (p: Page) => 框(p).locator(".bt-checks input:checked").count();
  it("全站只有一个平台：没勾也能点，框里默认全勾，写清几单和合计（已取消按留下的算）", async () => {
    const p = await 页(账([批()], [单("a", 30), 单("b", 20, { 已取消: true, 留下: 4 }), 单("u", 9, { currency: "USD" })]));
    expect(await p.locator(".bt-row input:checked").count()).toBe(0);
    await 开建(p);
    expect(await 勾数(p)).toBe(2);
    expect(await 框(p).innerText()).toMatch(/2 单，合计 [^\n]*34/);
    await 框(p).locator(".bt-checks input").nth(1).uncheck();
    expect(await 框(p).innerText()).toMatch(/1 单，合计 [^\n]*30/);
    await 主钮(p);
    await expect.poll(async () => (await 调(p))[0]?.[1]).toMatchObject({ platform: "编造平台甲", currency: "CNY", projectIds: ["a"] });
    await p.close();
  });
  it("两个平台：默认不勾，可一键全勾", async () => {
    const p = await 页(账([批(), 批({ id: "b2", platform: "编造平台乙" })], [单("a"), 单("b")]));
    await 开建(p);
    expect(await 勾数(p)).toBe(0);
    await 框(p).getByRole("checkbox", { name: /全选/ }).check();
    expect(await 勾数(p)).toBe(2);
    await p.close();
  });
  it("被拒时框留着显示原话，列表变了框里不跟着变", async () => {
    const p = await 页(账([], [单("a")]));
    await p.locator(".bt-row input").first().check();
    await 开建(p);
    await 框(p).locator(".bt-field input").first().fill("编造平台甲");
    await 下次拒(p, "「编造订单」已经在另一个批次里", 账([批()], [单("z")]));
    await 主钮(p);
    await 等话(p, "已经在另一个批次里");
    await expect.poll(() => p.locator(".bt-batch").count()).toBe(1);
    expect(await 框(p).count()).toBe(1);
    expect(await 框(p).locator(".bt-checks").innerText()).toContain("编造订单a");
    expect(await 框(p).locator(".bt-checks").innerText()).not.toContain("编造订单z");
    await p.close();
  });
});

describe("版面和附件", () => {
  it("一个批次都没有：写「还没有结算批次」", async () => {
    const p = await 页(账());
    await 等话(p, "还没有结算批次");
    await p.close();
  });
  it("390 宽合计竖着排，不横滚", async () => {
    const n = 1234567.89;
    const p = await 页(账([], [], [{ 平台: "编造平台甲", 币种: "CNY", 应收: n, 已收: n, 待结算: n, 待结转: -n, 多到待结转: n }]), 390);
    const [宽, 容] = await p.evaluate(() => { const s = document.querySelector(".bt-scroll")!; return [s.scrollWidth, s.clientWidth]; });
    expect(宽).toBeLessThanOrEqual(容);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await p.close();
  });
  it("到账凭证的删钮认服务端的「能删凭证」：已确认的不给删、还能补传；作废的只读能删", async () => {
    const p = await 页(账([批({ 到账: [笔({ id: "r1", 能删凭证: false }), 笔({ id: "r2", 已确认: false, 能删凭证: true }), 笔({ id: "r3", 已作废: true, 能删凭证: true })] })]));
    await 开批(p);
    const 读 = (id: string) => p.locator(`[data-att='${JSON.stringify({ settleReceiptId: id })}']`).evaluate((e) => [e.getAttribute("data-ro"), e.getAttribute("data-can"), e.getAttribute("data-nodel")]);
    expect(await 读("r1")).toEqual(["false", "false", "true"]);
    expect(await 读("r2")).toEqual(["false", "true", "false"]);
    expect(await 读("r3")).toEqual(["true", "true", "false"]);
    await p.close();
  });
  it("批次里有「附件」一格，挂在批次上；作废的批次只读", async () => {
    for (const [status, ro] of [["待核", "false"], ["已作废", "true"]]) {
      const p = await 页(账([批({ status })]));
      await 开批(p);
      const 格 = p.locator(`[data-att='${JSON.stringify({ settleId: "b1" })}']`);
      expect(await 格.count()).toBe(1);
      expect(await 格.getAttribute("data-ro")).toBe(ro);
      await p.close();
    }
  });
});

describe("抽屉里的钮靠右", () => {
  for (const 宽 of [390, 1440]) {
    it(`${宽}：记开票金额和记优惠右沿对齐、不单独掉行；作废和确认到账并排靠右`, async () => {
      const p = await 页(账([批({ 开票: 50000, 开票差: 13000, 到账: [笔({ amount: 30000, receiptNo: "DEMO000000000002", 已确认: false })] })]), 宽);
      await 开批(p);
      const 量 = await p.getByTestId("batch-drawer").evaluate((壳) => {
        const 钮 = (字: string) => [...壳.querySelectorAll("button")].find((b) => b.textContent!.replaceAll(" ", "") === 字)!.getBoundingClientRect();
        const 开票钮 = 钮("记开票金额"), 优惠钮 = 钮("记优惠"), 确认 = 钮("确认到账"), 作废 = 钮("作废");
        const 话 = [...壳.querySelectorAll("span.bt-one")].find((s) => s.textContent!.startsWith("开票"))!.getBoundingClientRect();
        const 中 = (r: DOMRect) => (r.top + r.bottom) / 2;
        return {
          开票钮右差: Math.round(优惠钮.right - 开票钮.right), 开票钮同行: 中(开票钮) > 话.top && 中(开票钮) < 话.bottom,
          作废右差: Math.round(优惠钮.right - 作废.right), 并排: Math.abs(中(确认) - 中(作废)) < 2 && 确认.right < 作废.left,
          钱拆开: [...壳.querySelectorAll("span.bt-one .bt-keep")].filter((s) => s.getClientRects().length > 1).length,
        };
      });
      expect(量).toEqual({ 开票钮右差: 0, 开票钮同行: true, 作废右差: 0, 并排: true, 钱拆开: 0 });
      await p.close();
    });
  }
});
