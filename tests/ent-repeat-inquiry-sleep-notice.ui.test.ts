/**
 * 出口 C（RepeatInquiryKey，E-706 / G08；T-0180）：
 * 出现「不新建线索」沉睡预告时，隐藏上方旧说明「负责人接不了新线索，新建线索自动分配…」（两段不同时出现）；
 * 没有沉睡预告时照旧显示旧说明。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { 出口C沉睡预告话 } from "@/lib/enterprise/repeat-inquiry";

let browser: Browser, bundle: string;
const plugin: Plugin = {
  name: "repeat-inquiry-sleep-notice-ui",
  setup(b) {
    const stub = (filter: RegExp, code: string) =>
      b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){}});");
    stub(/^next\/dynamic$/, "export default ()=>()=>null;");
    stub(
      /(^|\/)repeat-inquiry-actions$/,
      补全动作桩(
        "src/actions/repeat-inquiry-actions.ts",
        `export const 出口C框数据=async()=>window.__框;export const 出口C建线索=async()=>({ok:true,提示:'ok',负责人:'乙'});`,
      ),
    );
    stub(/pool-claim-actions$|dedupe-claim-actions$|(^|\/)pool-actions$/, 补全动作桩("src/app/(app)/customers/pool-actions.ts"));
    stub(
      /follow-method-actions$/,
      补全动作桩(
        "src/actions/follow-method-actions.ts",
        "export const 沟通方式选项=async()=>null;export const 发起主体选项=async()=>null;export const 我常用的沟通方式=async()=>null;export const 沟通判定须知=async()=>null;",
        "async()=>null",
      ),
    );
    b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  },
};

beforeAll(async () => {
  bundle = (
    await build({
      stdin: {
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { App, ConfigProvider } from 'antd';
          import zhCN from 'antd/locale/zh_CN';
          import { BusinessProvider } from '@/lib/business-client';
          import { DEFAULT_BUSINESS } from '@/lib/business-config';
          import RepeatInquiryKey from '@/components/customer/RepeatInquiryKey';
          let root;
          window.__render = (p) => (root ??= createRoot(document.getElementById('root'))).render(
            <ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
              <RepeatInquiryKey 类型="手机号" 值="13800001111" 负责人名="乙" 交销售={!!p.交销售} />
            </BusinessProvider></App></ConfigProvider>
          );
        `,
        loader: "tsx",
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: "iife",
      jsx: "automatic",
      alias: { "@": path.resolve("src") },
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [plugin],
      logLevel: "silent",
    })
  ).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

async function 打开弹框(框数据: Record<string, unknown>, 交销售 = false): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://repeat.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://repeat.test");
  await page.addStyleTag({ content: 读全局样式() });
  await page.evaluate((d) => { (window as unknown as { __框: unknown }).__框 = d; }, 框数据);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => { (window as unknown as { __render: (p: { 交销售: boolean }) => void }).__render({ 交销售: x }); }, 交销售);
  await page.getByTestId("repeat-inquiry").click();
  await page.getByTestId("repeat-inquiry-form").waitFor();
  return { page, errors };
}

it("出现「不新建线索」沉睡预告时，隐藏上方旧说明（交销售 true / false 均不共存）", async () => {
  for (const 交销售 of [true, false]) {
    const { page, errors } = await 打开弹框(
      { ok: true, 负责人名: "乙", 交销售, 渠道们: [{ id: "ch1", name: "展会" }], 有撞上的联系人: true, 沉睡预告: 出口C沉睡预告话 },
      交销售,
    );
    try {
      await page.getByTestId("repeat-inquiry-sleep-notice").waitFor();
      expect(await page.getByTestId("repeat-inquiry-sleep-notice").innerText()).toContain("不新建线索");
      expect(await page.getByTestId("repeat-inquiry-explain").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  }
});

it("没有沉睡预告时，照旧显示旧说明", async () => {
  const { page, errors } = await 打开弹框(
    { ok: true, 负责人名: "乙", 交销售: true, 渠道们: [{ id: "ch1", name: "展会" }], 有撞上的联系人: true },
    true,
  );
  try {
    await page.getByTestId("repeat-inquiry-explain").waitFor();
    expect(await page.getByTestId("repeat-inquiry-explain").innerText()).toContain("现在接不了新线索");
    expect(await page.getByTestId("repeat-inquiry-sleep-notice").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
});
